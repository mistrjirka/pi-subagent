/** Read-only registry discovery and persistent context recovery. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { RecoveryStore } from "./recovery.js";
import type { AgentRegistry } from "./registry.js";

import { readWaitHistory } from "./wait-history.js";

const DiscoveryParamsSchema = Type.Object({
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
});

type ToolError = {
	content: Array<{ type: "text"; text: string }>;
	details: Record<string, unknown>;
	isError: true;
};

export type DiscoveryToolsPorts = {
	registry: Pick<AgentRegistry, "describeMessageTargets"> & Partial<Pick<AgentRegistry, "lookup" | "peekSettlement">>;
	recovery?: RecoveryStore | undefined;
	toErrorResult: (error: unknown) => ToolError;
};

export function registerDiscoveryTools(pi: ExtensionAPI, ports: DiscoveryToolsPorts): void {
	// Context compaction replaces the parent's textual history, not the live
	// in-process children. Expose their current names without reading transcripts
	// so a compacted parent can rediscover them instead of spawning duplicates.
	pi.registerTool({
		name: "agent_list",
		label: "List Direct Agents",
		description:
			"Read-only list of running, waiting, resident/idle and recently finished direct child agents in this Pi process. Use before spawning when an appropriate idle implementer may already exist, after compaction or when an agent id is uncertain. " +
			(ports.recovery
				? "Includes completed children from this session after restart. Resume by name with agent_send."
				: "Only current-process children are available.") +
			"",
		promptSnippet: "Find idle agents for reuse and rediscover direct children after context compaction",
		parameters: DiscoveryParamsSchema,
		async execute(_callId, raw, _signal, _onUpdate, ctx) {
			const requested = raw.limit;
			const limit =
				typeof requested === "number" && Number.isSafeInteger(requested) ? Math.max(1, Math.min(100, requested)) : 20;
			let text = ports.registry.describeMessageTargets("", limit);
			if (ports.recovery) {
				const history = readWaitHistory(ctx.sessionManager.getBranch());
				const saved = [...history.values()]
					.filter(
						(s) =>
							s.state === "completed" &&
							(s.recoveryId || (s.sessionPath && s.profile)) &&
							!ports.registry.lookup?.(s.agentId) &&
							!ports.registry.peekSettlement?.(s.agentId),
					)
					.slice(-limit);
				if (saved.length)
					text +=
						"\nSaved in this session: " +
						saved.map((s) => `@${s.agentId} (${s.label ?? s.profile ?? "completed"})`).join(", ");
			}
			return {
				content: [{ type: "text", text }],
				details: { limit },
			};
		},
	});

	const recovery = ports.recovery;
	if (recovery) {
		pi.registerTool({
			name: "agent_recover",
			label: "Recover Agent Context",
			description: "List recoverable persistent transcripts for this project and branch. Read only.",
			promptSnippet: "Find recoverable persistent child contexts after a Pi restart",
			promptGuidelines: [
				"After restart check agent_recover before spawning unless fresh context is requested. Omit resume_id for fresh work.",
				"Match role and relevant context. A new related task is valid. Verify old changes and give current state, updated goal and acceptance criteria.",
				"Never resume an agent active in another Pi process.",
			],
			parameters: DiscoveryParamsSchema,
			async execute(_callId, raw, _signal, _onUpdate, ctx) {
				try {
					const matches = recovery.list(ctx.cwd, raw.limit ?? 20);
					const text = matches.length
						? matches
								.map(
									({ record, available }) =>
										`${record.id} — ${record.profile} (${record.label}), ${available ? "recoverable" : "active elsewhere"}, ${record.updatedAt}, model ${record.model}`,
								)
								.join("\n")
						: "No recorded persistent agent contexts for this project and Git branch.";
					return {
						content: [
							{
								type: "text",
								text:
									text +
									"\nTo resume: agent_spawn({agent: <role>, resume_id: <id>, persistent: true, prompt: <fresh instructions>}).",
							},
						],
						details: { count: matches.length },
					};
				} catch (error) {
					return ports.toErrorResult(error);
				}
			},
		});
	}
}
