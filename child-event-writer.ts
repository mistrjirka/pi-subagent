/**
 * Bounded append-only child stream writer.
 *
 * Owns file creation, assistant-message boundaries, event coalescing,
 * cap enforcement, delayed flush and bounded retries under storage pressure.
 * It never changes child lifecycle or publishes status, and all I/O failures remain best effort.
 */
import * as fs from "node:fs";
import type { AgentEvent } from "./event-interpret.js";

/** O_NOFOLLOW where the platform defines it (0 elsewhere — open still applies). */
function openNoFollow(): number {
	return typeof fs.constants.O_NOFOLLOW === "number" ? fs.constants.O_NOFOLLOW : 0;
}

/**
 * Map one interpreted event onto an `events.jsonl` record. Undefined = no new
 * stream content (settle/message/question/tree/failure and model argument
 * generation). Tool lifecycle rows come only from actual execution events. Block identity derives from the
 * wire contentIndex so consecutive lines sharing (runId, blockId) accumulate
 * into one in-flight item on the reader side.
 */
function toStreamRecord(event: AgentEvent):
	| {
			kind: ChildStreamLine["kind"];
			blockId?: string;
			text?: string;
			toolName?: string;
			toolCallId?: string;
			argsPreview?: string;
			timeoutSeconds?: number;
			isError?: boolean;
	  }
	| undefined {
	switch (event.type) {
		case "thinking":
			if (event.text === undefined) return undefined;
			return { kind: "thinking", blockId: `think-${event.contentIndex ?? 0}`, text: event.text };
		case "text_delta":
			return { kind: "text", blockId: `text-${event.contentIndex ?? 0}`, text: event.delta };
		case "tool_execution_start":
			return {
				kind: "tool_start",
				toolName: event.toolName,
				toolCallId: event.toolCallId,
				argsPreview: event.argsPreview,
				...(event.timeoutSeconds !== undefined ? { timeoutSeconds: event.timeoutSeconds } : {}),
			};
		case "tool_execution_end":
			return { kind: "tool_end", toolName: event.toolName, toolCallId: event.toolCallId, isError: event.isError };
		case "tool_result_end":
			return { kind: "tool_end", toolName: event.toolName, toolCallId: event.toolCallId, isError: event.isError };
		default:
			return undefined;
	}
}

/** Tuning knobs for the `events.jsonl` appender (all optional; defaults implement the frozen contract). */
export interface ExternalControlOptions {
	/** Stop writing thinking/text lines after this many file bytes (tool lines continue). Default 2 MiB. */
	eventsCapBytes?: number;
	/** Coalescing window: a non-empty buffer is flushed at most this often. Default 250 ms. */
	flushIntervalMs?: number;
	/** Flush as soon as the buffered bytes exceed this. Default ~4 KiB. */
	maxBufferedBytes?: number;
}

/** One `events.jsonl` line as written (v: 1 envelope; readers ignore unknown fields). */
export interface ChildStreamLine {
	v: 1;
	seq: number;
	ts: number;
	runId: string;
	/** 1-based assistant message sequence. Optional for backward compatibility. */
	messageSeq?: number;
	kind: "thinking" | "text" | "tool_start" | "tool_end";
	blockId?: string;
	text?: string;
	toolName?: string;
	toolCallId?: string;
	argsPreview?: string;
	timeoutSeconds?: number;
	isError?: boolean;
}

const EVENTS_CAP_BYTES = 2 * 1024 * 1024;
const EVENTS_FLUSH_MS = 250;
const EVENTS_BUFFER_BYTES = 4 * 1024;
const STORAGE_RETRY_MS = 1_000;
const MAX_EXTRA_BUFFERED_BYTES = 256 * 1024;

function isStoragePressure(error: unknown): boolean {
	const code = (error as NodeJS.ErrnoException | undefined)?.code;
	return code === "ENOSPC" || code === "EDQUOT";
}

export class ChildEventWriter {
	private seq = 0;
	private assistantMessageSeq = 0;
	private currentAssistantMessageSeq: number | undefined;
	private fileBytes = 0;
	private buf: Array<{ line: string; kind: ChildStreamLine["kind"]; bytes: number }> = [];
	private bufBytes = 0;
	private bufKey = "";
	private lastFlush = Date.now();
	private flushTimer: NodeJS.Timeout | undefined;
	private eventsWritable = true;
	private eventsCreated = false;
	private retryAt = 0;
	private readonly eventsCap: number;
	private readonly flushInterval: number;
	private readonly maxBuffered: number;

	constructor(
		readonly eventsPath: string,
		private readonly runId: string,
		options: ExternalControlOptions = {},
	) {
		this.eventsCap = options.eventsCapBytes ?? EVENTS_CAP_BYTES;
		this.flushInterval = options.flushIntervalMs ?? EVENTS_FLUSH_MS;
		this.maxBuffered = options.maxBufferedBytes ?? EVENTS_BUFFER_BYTES;
		this.createEventsFile();
	}

	append(event: AgentEvent): void {
		if (!this.eventsWritable) return;
		if (event.type === "assistant_start") {
			// A contentIndex such as think-0/text-1 is only unique inside one
			// assistant message. Flush any previous buffer before advancing the
			// turn so equal block ids from adjacent messages never coalesce.
			this.flush();
			this.currentAssistantMessageSeq = ++this.assistantMessageSeq;
			return;
		}
		if (event.type === "assistant_end") {
			this.flush();
			this.currentAssistantMessageSeq = undefined;
			return;
		}
		const record = toStreamRecord(event);
		if (!record) return;
		// 2 MB cap: drop thinking/text, keep tool_start/tool_end.
		if ((record.kind === "thinking" || record.kind === "text") && this.fileBytes >= this.eventsCap) return;
		const key = `${this.currentAssistantMessageSeq ?? 0}\0${record.kind}\0${record.blockId ?? ""}`;
		// Flush when the kind (or blockId) changes so a reader never sees a
		// stale open block interleaved with a new one.
		if (this.buf.length > 0 && key !== this.bufKey) this.flush();
		if (!this.eventsWritable) return;
		this.seq += 1;
		const line: ChildStreamLine = {
			v: 1,
			seq: this.seq,
			ts: Date.now(),
			runId: this.runId,
			...(this.currentAssistantMessageSeq !== undefined ? { messageSeq: this.currentAssistantMessageSeq } : {}),
			kind: record.kind,
			...(record.blockId !== undefined ? { blockId: record.blockId } : {}),
			...(record.text !== undefined ? { text: record.text } : {}),
			...(record.toolName !== undefined ? { toolName: record.toolName } : {}),
			...(record.toolCallId !== undefined ? { toolCallId: record.toolCallId } : {}),
			...(record.argsPreview !== undefined ? { argsPreview: record.argsPreview } : {}),
			...(record.timeoutSeconds !== undefined ? { timeoutSeconds: record.timeoutSeconds } : {}),
			...(record.isError !== undefined ? { isError: record.isError } : {}),
		};
		const serialized = `${JSON.stringify(line)}\n`;
		const bytes = Buffer.byteLength(serialized, "utf8");
		// Bound memory even if the quota stays exhausted. Prefer retaining the
		// complete pending stream rather than silently losing text inside a turn.
		if (this.retryAt && this.bufBytes + bytes > this.eventsCap + MAX_EXTRA_BUFFERED_BYTES) {
			this.close();
			return;
		}
		this.buf.push({ line: serialized, kind: record.kind, bytes });
		this.bufBytes += bytes;
		this.bufKey = key;
		if (this.bufBytes >= this.maxBuffered) {
			this.flush();
		} else if (Date.now() - this.lastFlush >= this.flushInterval) {
			this.flush();
		} else {
			this.scheduleFlush();
		}
	}

	/** Write the buffered lines (one O_APPEND open per flush, never per token, never fsync). */
	flush(): void {
		if (this.flushTimer) {
			clearTimeout(this.flushTimer);
			this.flushTimer = undefined;
		}
		if (this.buf.length === 0 || !this.eventsWritable) return;
		if (Date.now() < this.retryAt) {
			this.scheduleFlush();
			return;
		}
		if (!this.eventsCreated) {
			this.createEventsFile();
			if (!this.eventsCreated) {
				this.scheduleFlush();
				return;
			}
		}
		// Apply the text cap against bytes actually written, not attempted.
		let chunk = "";
		let bytes = 0;
		for (const entry of this.buf) {
			if (
				(entry.kind === "thinking" || entry.kind === "text") &&
				this.fileBytes + bytes + entry.bytes >= this.eventsCap
			) continue;
			chunk += entry.line;
			bytes += entry.bytes;
		}
		try {
			if (chunk) {
				const fd = fs.openSync(this.eventsPath, fs.constants.O_WRONLY | fs.constants.O_APPEND | openNoFollow());
				try {
					const stat = fs.fstatSync(fd);
					if (!stat.isFile()) throw new Error("Child stream is not a regular file");
					try {
						// writeFileSync completes short writes; undo a partial failed append
						// before retry so the JSONL stream never contains duplicated fragments.
						fs.writeFileSync(fd, chunk);
					} catch (error) {
						try {
							if (fs.fstatSync(fd).size !== stat.size) fs.ftruncateSync(fd, stat.size);
						} catch {
							this.close();
						}
						throw error;
					}
				} finally {
					fs.closeSync(fd);
				}
			}
			this.fileBytes += bytes;
			this.buf = [];
			this.bufBytes = 0;
			this.bufKey = "";
			this.lastFlush = Date.now();
			this.retryAt = 0;
		} catch (error) {
			if (this.eventsWritable && isStoragePressure(error) && this.bufBytes <= this.eventsCap + MAX_EXTRA_BUFFERED_BYTES) {
				this.retryAt = Date.now() + STORAGE_RETRY_MS;
				this.scheduleFlush();
			} else {
				// Permissions, a removed/replaced file, or failed rollback must fail closed.
				this.close();
			}
		}
	}

	/** Create once, with exclusive creation and no symlink following. */
	private createEventsFile(): void {
		try {
			const fd = fs.openSync(
				this.eventsPath,
				fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_APPEND | openNoFollow(),
				0o600,
			);
			try { fs.fchmodSync(fd, 0o600); } catch { /* Best effort on non-POSIX filesystems. */ }
			fs.closeSync(fd);
			this.eventsCreated = true;
		} catch (error) {
			if (isStoragePressure(error)) this.retryAt = Date.now() + STORAGE_RETRY_MS;
			else this.close();
		}
	}

	close(): void {
		this.eventsWritable = false;
		if (this.flushTimer) clearTimeout(this.flushTimer);
		this.flushTimer = undefined;
		this.buf = [];
		this.bufBytes = 0;
		this.bufKey = "";
	}

	private scheduleFlush(): void {
		if (!this.eventsWritable || this.flushTimer || this.buf.length === 0) return;
		const now = Date.now();
		const wait = Math.max(0, this.flushInterval - (now - this.lastFlush), this.retryAt - now);
		this.flushTimer = setTimeout(() => {
			this.flushTimer = undefined;
			this.flush();
		}, wait);
		this.flushTimer.unref?.();
	}
}
