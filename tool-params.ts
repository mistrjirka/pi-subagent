/** Pi model-facing tool argument schemas are the single source of static types. */
import { type Static, Type } from "typebox";
import { DEFAULT_WAIT_TIMEOUT_SECONDS } from "./wait-policy.js";

const SpawnAgentField = Type.String({
	description: "Exact available profile name. Unknown names fail.",
});
const SpawnPromptField = Type.String({
	description: "Child task, scope, constraints, evidence and required result. Exclude launch instructions.",
});
const SpawnLabelField = Type.Optional(
	Type.String({ description: "Optional short UI label. Defaults to the agent profile name." }),
);

/**
 * The model-facing spawn API intentionally has no model/thinking/tools/timeout
 * parameters. Those belong to settings/profile configuration; execution has no
 * framework-imposed task cap. Nested delegation is controlled by each profile's
 * allowed_subagents list.
 */
export function canDelegate(hasParent: boolean, allowedSubagents: readonly string[]): boolean {
	return !hasParent || allowedSubagents.length > 0;
}

export function shouldRunInBackground(hasParent: boolean, requested: boolean | undefined): boolean {
	return hasParent ? false : requested !== false;
}

const SpawnBaseFields = {
	agent: SpawnAgentField,
	prompt: SpawnPromptField,
	label: SpawnLabelField,
	persistent: Type.Optional(
		Type.Boolean({
			description:
				"Keep resident for agent_send. Defaults true for implementers, false otherwise. Recovered agents stay resident.",
		}),
	),
};
const SpawnRootFields = {
	run_in_background: Type.Optional(
		Type.Boolean({
			description: "Root defaults to background. False waits. Nested calls always wait.",
		}),
	),
	resume_id: Type.Optional(
		Type.String({
			description: "Matching project, branch and role from agent_recover. Starts a new turn with saved context.",
		}),
	),
};
const RootSpawnParamsSchema = Type.Object({ ...SpawnBaseFields, ...SpawnRootFields });
const ChildSpawnParamsSchema = Type.Object(SpawnBaseFields);

export function buildSpawnParamsSchema(hasParent: boolean) {
	return hasParent ? ChildSpawnParamsSchema : RootSpawnParamsSchema;
}

export const WaitParamsSchema = Type.Object({
	agent_id: Type.String({ description: 'The direct child id to wait for (e.g. "@max").' }),
	timeout_seconds: Type.Optional(
		Type.Number({
			minimum: 0,
			description: `Optional wait-window timeout in seconds. Expiry returns compact progress without stopping the child. Default ${DEFAULT_WAIT_TIMEOUT_SECONDS} seconds; 0 returns an immediate snapshot.`,
		}),
	),
});

export const InspectParamsSchema = Type.Object({
	mode: Type.Optional(
		Type.Union([Type.Literal("recent"), Type.Literal("full"), Type.Literal("diagnostics")], {
			description:
				"Recent compact evidence (default), full paginated evidence, or on-demand persisted context metadata including hidden custom-message types. Modes have independent reads.",
		}),
	),
	agent_id: Type.String({ description: 'The direct child id to inspect (e.g. "@max").' }),
	max_messages: Type.Optional(
		Type.Integer({
			minimum: 1,
			maximum: 30,
			description: "Unread page size. Defaults to 8 recent or 12 full.",
		}),
	),
});

export const StopParamsSchema = Type.Object({
	agent_id: Type.String({ description: 'The agent id to stop (e.g. "@max").' }),
});

export const SendParamsSchema = Type.Object({
	to: Type.String({
		description:
			'The agent id from agent_spawn (e.g. "@max" — a spawn result or completion ' +
			'notification carries it), or "@parent" to message the session that spawned you.',
	}),
	message: Type.String({ description: "The message text." }),
	kind: Type.Optional(
		Type.Union(
			[Type.Literal("instruction"), Type.Literal("diagnostic"), Type.Literal("urgent"), Type.Literal("answer")],
			{
				description:
					"Set answer only to explicitly resolve a waiting ask_parent question. Diagnostic and urgent are for other instructions. Default instruction.",
			},
		),
	),
	evidence: Type.Optional(
		Type.String({ description: "For kind=diagnostic, concrete fresh evidence: file, finding, and validation source." }),
	),
});

export function buildSendParamsSchema(hasParent: boolean) {
	return Type.Object({
		...SendParamsSchema.properties,
		to: Type.String({
			description: hasParent
				? 'Known in-tree agent id, or "@parent" for the immediate spawning agent.'
				: "Known direct child id from agent_spawn, agent_list, or a completion notification.",
		}),
	});
}

export const AskParentParamsSchema = Type.Object({
	question: Type.String({
		description: "The specific material question that blocks safe progress.",
	}),
	context: Type.Optional(
		Type.String({
			description: "Brief evidence/context explaining why the answer cannot safely be inferred.",
		}),
	),
});

/** Tool argument types come from the same schemas registered with Pi. */
export type SpawnParams = Static<typeof RootSpawnParamsSchema>;
export type WaitParams = Static<typeof WaitParamsSchema>;
export type InspectParams = Static<typeof InspectParamsSchema>;
export type StopParams = Static<typeof StopParamsSchema>;
export type SendParams = Static<typeof SendParamsSchema>;
export type AskParentParams = Static<typeof AskParentParamsSchema>;
