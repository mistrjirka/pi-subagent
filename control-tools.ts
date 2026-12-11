/** Tool registration for stop, direct messaging, and ask_parent. */
import type { ExtensionAPI, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { QUESTION_STATUS_KEY } from "./event-interpret.js";
import type { MessageRouteResult } from "./message-router.js";
import type { AgentMessage, AgentQuestion } from "./protocol.js";
import type { AgentRegistry } from "./registry.js";
import { AskParentParamsSchema, buildSendParamsSchema, StopParamsSchema } from "./tool-params.js";
import { atId, sendView, stopView } from "./views.js";

export interface ControlToolsPorts {
	registry: Pick<
		AgentRegistry,
		| "lookup"
		| "stopAndRemove"
		| "wasDiagnosticSentRecently"
		| "recordSentDiagnostic"
		| "startSupervision"
		| "describeMessageTargets"
	>;
	agentId: string;
	hasParent: boolean;
	canManageChildren?: boolean;
	captureUi: (ctx: { mode: string; ui: ExtensionUIContext }) => void;
	setStatus: (key: string, value: string) => void;
	routeMessage: (message: AgentMessage, outbound: boolean, answerToQuestion?: boolean) => Promise<MessageRouteResult>;
	removeFromTree: (agentId: string) => void;
	retireRecovery: (agentId: string) => void;
	toErrorResult: (error: unknown) => {
		content: { type: "text"; text: string }[];
		details: Record<string, unknown>;
		isError: true;
	};
}

export function registerControlTools(pi: ExtensionAPI, ports: ControlToolsPorts): void {
	// Leaf children still need agent_send and ask_parent, not child-management tools.
	if (ports.canManageChildren !== false)
		pi.registerTool({
			name: "agent_stop",
			label: "Stop Agent",
			description:
				"Stop a running or idle child and remove its resident process. Existing file changes remain. Deliberate stops suppress the completion notification.",
			promptSnippet: "Stop a running or idle sub-agent",
			promptGuidelines: [
				"Steer recoverable scope mistakes with agent_send. Use agent_stop when execution must end; inspect existing changes before deciding whether a replacement is needed.",
				"Stop a persistent agent when you no longer need it — an idle agent still holds a resident process until stopped.",
			],
			parameters: StopParamsSchema,

			async execute(_toolCallId, raw, _signal, onUpdate) {
				// No captureUi here: agent_stop never sends upward (no child→parent path).
				const params = raw;
				// Honour the @ reference form we teach — strip once, use everywhere
				// (lookup, stopAndRemove, details) so no @@ double prefix appears.
				const agentId = params.agent_id.replace(/^@/, "");
				const agent = ports.registry.lookup(agentId);

				if (!agent) {
					// Card title needs the id: details.agentId drives titleFrom (the
					// args key is snake_case agent_id, which titleFrom does not read).
					return {
						content: [{ type: "text", text: `agent ${params.agent_id} not found or already finished.` }],
						details: { agentId, error: `agent ${params.agent_id} not found or already finished` },
						isError: true,
					};
				}

				// Partial update first — drives the `⠋ agent_stop <label> stopping…`
				// spinner line while the child is being stopped.
				onUpdate?.({
					content: [{ type: "text", text: `Stopping ${agent.label}\u2026` }],
					details: { label: agent.label, agentId },
				});
				try {
					const stopped = await ports.registry.stopAndRemove(agentId);
					if (stopped) {
						ports.removeFromTree(agentId);
						ports.retireRecovery(agentId);
					}
					if (!stopped) {
						// Finished between lookup and removal (rare) — don't claim
						// a stop that never happened.
						const message = `agent ${params.agent_id} already finished.`;
						return {
							content: [{ type: "text", text: message }],
							details: { agentId, label: agent.label, error: message },
							isError: true,
						};
					}
					return {
						content: [{ type: "text", text: `Stopped agent @${agentId}.` }],
						details: { agentId, label: agent.label },
					};
				} catch (err) {
					// Child died mid-stop (e.g. write-after-end): surface it as a
					// proper status line, not a bare thrown error.
					const message = err instanceof Error ? err.message : String(err);
					return {
						content: [{ type: "text", text: message }],
						details: { agentId, label: agent.label, error: message },
						isError: true,
					};
				}
			},

			...stopView,
		});

	// ── agent_send ──────────────────────────────────────
	pi.registerTool({
		name: "agent_send",
		label: ports.canManageChildren !== false ? "Assign / Resume Agent" : "Send Message",
		description:
			ports.canManageChildren !== false
				? "Start a new assignment or resume work on an existing agent with its full existing context. An idle agent starts a new turn; a running agent receives steering. Prefer this over agent_spawn for suitable idle implementers."
				: "Send actionable instructions, dependencies, ownership conflicts or urgent risks to another agent.",
		promptSnippet:
			ports.canManageChildren !== false
				? "Assign a new task or resume an existing agent without losing context"
				: "Coordinate with your parent or a known agent",
		promptGuidelines: [
			"Send actionable follow-up instructions to a running or idle agent; its context is intact.",
			"Work silently by default. Send only when the recipient must act, an urgent risk needs attention, or the parent explicitly requests status. Do not send routine progress, successful checks, acknowledgements or completion summaries. Continue the assignment after sending unless paused.",
			...(ports.hasParent ? ["Use ask_parent for a blocking decision."] : []),
			...(ports.canManageChildren !== false
				? [
						"Use kind=instruction (the default) to wake a completed, idle resident implementer for a new assignment. Include the new goal, scope and acceptance criteria; the prior conversation and code knowledge remain available. Then use agent_wait or its completion notification to obtain the new result, not the previous result.",
						"For a waiting child, use agent_send kind=answer to that exact id. Ordinary instructions do not wake it.",
					]
				: []),
			...(ports.canManageChildren !== false
				? [
						"Messages are snapshots. Check newer evidence before correcting a running child; steer running work only for actionable blockers, scope drift or coordination.",
					]
				: []),
			"Do not echo a child’s tool output or transient pi-lens warning. Only forward a current, verified, still-actionable diagnostic using kind=diagnostic with concrete evidence. Identical findings to the same child are deduplicated for ten minutes.",
			"Use kind=urgent for safety violations, destructive scope mistakes, or immediate cross-owner conflicts. Urgent steering is never deduplicated.",
		],
		parameters: buildSendParamsSchema(ports.hasParent),

		async execute(_toolCallId, raw, _signal, onUpdate, ctx) {
			ports.captureUi(ctx);
			const params = raw;
			const to = params.to?.trim();
			const message = params.message?.trim();
			// Honour the @ reference form we teach — but never strip @parent
			// (the protocol layer routes on the literal value). Plain agent
			// ids get stripped once, so lookup and the card title resolve and
			// no @@ double prefix appears.
			const target = to ? (to === "@parent" ? to : to.replace(/^@/, "")) : to;
			if (!to) {
				return {
					content: [{ type: "text", text: "`to` is required." }],
					details: { error: "`to` is required." },
					isError: true,
				};
			}
			if (!message) {
				return {
					content: [{ type: "text", text: "`message` is required." }],
					details: { error: "`message` is required." },
					isError: true,
				};
			}

			if (params.kind === "diagnostic") {
				if (!params.evidence?.trim() || params.evidence.trim().length < 15) {
					return ports.toErrorResult(
						"Diagnostic steering needs current evidence: file, finding, and validation source. Do not relay unverified pi-lens output.",
					);
				}
				if (ports.registry.lookup(target) && ports.registry.wasDiagnosticSentRecently(target, message)) {
					return {
						content: [
							{ type: "text", text: `Same diagnostic already sent to ${atId(target)} within ten minutes; not resent.` },
						],
						details: { to: target, suppressedDuplicate: true },
					};
				}
			}
			onUpdate?.({
				content: [{ type: "text", text: `Sending to ${atId(target)}\u2026` }],
				details: { to: target },
			});
			const waiting = ports.registry.lookup(target)?.awaitingParent === true;
			if (waiting && params.kind !== "answer")
				return ports.toErrorResult(
					`${atId(target)} is waiting for an ask_parent answer. Use agent_send kind=answer only when explicitly resolving its question.`,
				);
			if (params.kind === "answer" && !waiting)
				return ports.toErrorResult(
					`${atId(target)} is not waiting for an ask_parent answer; use a normal instruction instead.`,
				);
			const r = await ports.routeMessage(
				{ to: target, from: ports.agentId, message, sentAt: Date.now(), ...(params.kind ? { kind: params.kind } : {}) },
				true,
				params.kind === "answer",
			);
			if (r.ok && params.kind === "diagnostic") ports.registry.recordSentDiagnostic(target, message);
			if (r.ok && !ports.hasParent && target !== "@parent" && ports.registry.lookup(target))
				ports.registry.startSupervision(target);
			if (!r.ok) {
				const reason = r.error ?? "delivery failed";
				const isUnknownChild =
					target !== "@parent" && (reason.startsWith("no such agent:") || reason.startsWith("delivery to "));
				const text = isUnknownChild
					? `${reason}

${ports.registry.describeMessageTargets(target)}`
					: reason;
				return {
					content: [{ type: "text", text }],
					details: { to: target, error: reason },
					isError: true,
				};
			}
			return {
				content: [{ type: "text", text: `${r.verb} to ${atId(target)}.` }],
				// Card title shows @id — target label (uniform with agent_stop).
				details: {
					to: target,
					message,
					label: ports.registry.lookup(target)?.label,
					agentId: ports.registry.lookup(target)?.agentId,
				},
			};
		},

		...sendView,
	});

	// ── ask_parent ──────────────────────────────────────
	if (ports.hasParent) {
		pi.registerTool({
			name: "ask_parent",
			label: "Ask Parent",
			description:
				"Request a material decision or missing information that only the parent can resolve. The current turn yields and this same context resumes when the parent answers.",
			promptSnippet: "Request missing parent input that blocks completion",
			promptGuidelines: [
				"Investigate and resolve problems within your assigned scope. Use ask_parent only when parent input is necessary to proceed and no independent assigned work remains.",
				"Include the smallest safe reproduction or exact reproduction steps (or why reproduction is unsafe/impractical), the decisive evidence, what requirement or route it blocks or invalidates, and the specific decision/question for the parent.",
				"Use the escalation only to resolve that blocker; do not broaden the artifact, add adjacent behavior, or raise its engineering scale.",
				"After ask_parent succeeds, stop work and end the turn. Do not continue on an assumption. The parent will answer this same resident context with agent_send kind=answer.",
			],
			parameters: AskParentParamsSchema,

			async execute(_toolCallId, raw, _signal, _onUpdate, ctx) {
				ports.captureUi(ctx);
				const params = raw;
				const question = params.question?.trim();
				const context = params.context?.trim();
				if (!question) return ports.toErrorResult("`question` is required.");
				const payload: AgentQuestion = {
					from: ports.agentId,
					question,
					...(context ? { context } : {}),
				};
				ports.setStatus(QUESTION_STATUS_KEY, JSON.stringify(payload));
				return {
					content: [
						{
							type: "text",
							text: "Question sent to your spawning agent. End this turn now and wait; do not guess or continue the blocked work. Your parent will answer with agent_send kind=answer and this same context will resume.",
						},
					],
					details: { waitingForParent: true, question, ...(context ? { context } : {}) },
				};
			},
		});
	}
}
