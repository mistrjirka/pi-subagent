/** Read only the current parent's session branch. Never revive a process or scan a child transcript. */
import type { AgentSettlement } from "./registry-contracts.js";
import { ANCESTOR_ID_PATTERN } from "./registry-contracts.js";
import { resultPreview } from "./result-output.js";

export const WAIT_STATE_ENTRY = "pi-subagent:wait-state:v1";
type ChildState = "running" | "waiting" | "completed" | "failed" | "stopped";
export interface WaitHistoryState {
	agentId: string;
	state: ChildState;
	sessionPath?: string;
	recoveryId?: string;
	profile?: string;
	model?: string;
	label?: string;
	generation?: number;
	receiptId?: string;
	output?: string;
	alreadyDelivered?: boolean;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const id = (v: unknown): string | undefined => {
	const name = str(v)?.replace(/^@/, "");
	return name && ANCESTOR_ID_PATTERN.test(name) ? name : undefined;
};
const childState = (v: unknown): ChildState | undefined =>
	v === "queued" || v === "running"
		? "running"
		: v === "waiting" || v === "completed" || v === "failed" || v === "stopped"
			? v
			: undefined;
const terminal = (v: ChildState) => v === "completed" || v === "failed" || v === "stopped";

export function settlementHistory(agentId: string, settlement: AgentSettlement): WaitHistoryState {
	const { completion } = settlement;
	const preview = resultPreview(completion.output);
	return {
		agentId,
		state: settlement.waitingForParent ? "waiting" : completion.status,
		...(completion.sessionPath ? { sessionPath: completion.sessionPath } : {}),
		...(completion.generation !== undefined ? { generation: completion.generation } : {}),
		// The durable transcript holds the full answer. Do not copy unbounded output into the parent log.
		output: preview + (preview === completion.output ? "" : "\n\n[Full output remains in the child session.]"),
	};
}

/** Custom entries are authoritative for new lifecycles; ordinary persisted results also support old sessions. */
export function readWaitHistory(entries: readonly unknown[]): Map<string, WaitHistoryState> {
	const states = new Map<string, WaitHistoryState>();
	const journaled = new Set<string>();
	function set(agentId: string, state: ChildState, data: Obj = {}, delivered = false, output?: string, reset = false) {
		const prior = reset ? undefined : states.get(agentId);
		const sessionPath = str(data.sessionPath ?? data.session_path) ?? prior?.sessionPath;
		const recoveryId = str(data.recoveryId) ?? prior?.recoveryId;
		const profile = str(data.profile) ?? prior?.profile;
		const model = str(data.model) ?? prior?.model;
		const label = str(data.label) ?? prior?.label;
		const generation =
			typeof data.generation === "number" ? data.generation : state === "running" ? undefined : prior?.generation;
		const receiptId = str(data.receiptId) ?? (state === "running" ? undefined : prior?.receiptId);
		states.set(agentId, {
			agentId,
			state,
			...(profile ? { profile } : {}),
			...(model ? { model } : {}),
			...(label ? { label } : {}),
			...(sessionPath ? { sessionPath } : {}),
			...(recoveryId ? { recoveryId } : {}),
			...(generation !== undefined ? { generation } : {}),
			...(receiptId ? { receiptId } : {}),
			...(output !== undefined ? { output } : {}),
			...(delivered ? { alreadyDelivered: true } : {}),
		});
	}
	function delivered(agentId: string, state: ChildState, data: Obj, output?: string) {
		const prior = states.get(agentId);
		// A delayed result for an older turn cannot replace a newer journaled running turn.
		if (
			journaled.has(agentId) &&
			(prior?.state !== state || (prior.generation !== undefined && data.generation !== prior.generation))
		)
			return;
		set(agentId, state, data, true, output ?? prior?.output);
	}
	for (const item of entries) {
		const entry = obj(item);
		if (!entry) continue;
		if (entry.type === "custom" && entry.customType === WAIT_STATE_ENTRY) {
			const data = obj(entry.data);
			const name = id(data?.agentId);
			const state = childState(data?.state);
			if (!name || !state || !data) continue;
			journaled.add(name);
			set(name, state, { ...data, receiptId: entry.id }, data.alreadyDelivered === true, str(data.output));
			continue;
		}
		const message = entry.type === "message" ? obj(entry.message) : entry;
		if (!message) continue;
		const details = obj(message.details) ?? {};
		if (message.customType === "subagent-notification") {
			const name = id(details.agent_id);
			const state = childState(details.status);
			if (name && state && terminal(state)) delivered(name, state, details);
			continue;
		}
		if (message.customType === "subagent-question") {
			const name = id(details.agentId);
			if (name && !journaled.has(name)) set(name, "waiting", details);
			continue;
		}
		if (message.role !== "toolResult") continue;
		const name = id(details.agentId);
		const state = childState(details.state);
		const content = Array.isArray(message.content) ? message.content : [];
		if (name) {
			if (message.toolName === "agent_spawn" && state) {
				// Older background spawn results carried the recovery id only in the text.
				const first = str(obj(content[0])?.text);
				const recoveryId =
					str(details.recoveryId) ?? first?.match(/Recovery id: ([a-f0-9-]{36}) \(list with agent_recover\)/i)?.[1];
				const data = { ...details, recoveryId };
				const existing = states.get(name);
				if (existing && journaled.has(name))
					Object.assign(existing, {
						...(str(details.profile) ? { profile: details.profile } : {}),
						...(str(details.model) ? { model: details.model } : {}),
						...(str(details.label) ? { label: details.label } : {}),
					});
				if (!journaled.has(name)) {
					const prior = states.get(name);
					// A background launch receipt contains no final answer, even if the worker finished very quickly.
					if (details.runInBackground && terminal(state)) {
						if (!prior) set(name, "running", data, false, undefined, true);
					} else set(name, state, data, terminal(state), undefined, true);
				} else if (terminal(state) && !details.runInBackground) delivered(name, state, data);
				else {
					const prior = states.get(name);
					if (prior)
						states.set(name, {
							...prior,
							...(recoveryId ? { recoveryId } : {}),
							...(str(details.sessionPath) ? { sessionPath: str(details.sessionPath) } : {}),
						});
				}
			} else if (message.toolName === "agent_wait" && state) {
				if (terminal(state)) delivered(name, state, details);
				else if (!journaled.has(name)) set(name, state, details);
			} else if (
				message.toolName === "agent_inspect" &&
				state &&
				terminal(state) &&
				details.alreadyDelivered === true
			) {
				delivered(name, state, details);
			} else if (
				message.toolName === "agent_send" &&
				message.isError !== true &&
				!details.error &&
				!details.suppressedDuplicate &&
				!journaled.has(name)
			) {
				set(name, "running", details);
			} else if (message.toolName === "agent_stop" && message.isError !== true && !details.error) {
				delivered(name, "stopped", details);
			}
		}
		// Older versions embedded deferred completion receipts as a final text block in another tool result.
		const updates = str(obj(content.at(-1))?.text);
		if (updates?.startsWith("[Subagent updates received during this turn]\n")) {
			for (const line of updates.split("\n")) {
				if (!line.startsWith("Completion: ")) continue;
				try {
					const data = obj(JSON.parse(line.slice("Completion: ".length)));
					const child = id(data?.agent_id);
					const status = childState(data?.status);
					if (data && child && states.has(child) && status && terminal(status)) delivered(child, status, data);
				} catch {
					/* malformed historical text is not evidence */
				}
			}
		}
	}
	return states;
}

export function historicalWaitResult(state: WaitHistoryState, canRecover = true) {
	const { agentId, sessionPath, recoveryId } = state;
	const metadata = {
		agentId,
		historical: true,
		...(state.generation !== undefined ? { generation: state.generation } : {}),
		...(sessionPath ? { sessionPath } : {}),
		...(recoveryId ? { recoveryId } : {}),
	};
	if (terminal(state.state)) {
		if (state.alreadyDelivered)
			return {
				content: [
					{
						type: "text" as const,
						text: `Agent @${agentId} ${state.state}; its result was already delivered in this session.`,
					},
				],
				details: { ...metadata, state: state.state, alreadyDelivered: true },
			};
		const text = state.output || `Agent @${agentId} ${state.state}.`;
		return {
			content: [{ type: "text" as const, text }],
			details: {
				...metadata,
				state: state.state,
				taskOutcome: "not_assessed",
				...(state.state === "completed" ? {} : { error: text }),
			},
			...(state.state === "completed" ? {} : { isError: true as const }),
		};
	}
	return {
		content: [
			{
				type: "text" as const,
				text: `Agent @${agentId} is not running in this Pi process. Last recorded state: ${state.state}; completion was not confirmed before the session ended. ${recoveryId ? `Recovery id: ${recoveryId}. ` : ""}${sessionPath ? `Child transcript: ${sessionPath}. ` : ""}${canRecover ? "If it was persistent, use agent_recover to check whether its context can be resumed with a fresh prompt." : "Inspect the saved transcript or coordinate with your parent before continuing."} Do not assume the previous task finished or restart it blindly.`,
			},
		],
		details: { ...metadata, state: "interrupted", lastKnownState: state.state, taskOutcome: "not_assessed" },
	};
}
