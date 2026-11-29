import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AgentRegistry } from "../registry.js";
import { historicalWaitResult, readWaitHistory, settlementHistory, WAIT_STATE_ENTRY } from "../wait-history.js";

const custom = (data: Record<string, unknown>, id = "entry") => ({
	type: "custom",
	customType: WAIT_STATE_ENTRY,
	data,
	id,
});
const result = (toolName: string, details: Record<string, unknown>, text = "", isError = false) => ({
	type: "message",
	message: { role: "toolResult", toolName, details, content: [{ type: "text", text }], isError },
});
const completed = {
	agentId: "elsa",
	state: "completed",
	generation: 2,
	output: "Verified result",
	sessionPath: "/child.jsonl",
};
const recoveryId = "1b2c3d4e-1234-4321-1234-abcdefabcdef";

describe("persisted wait history", () => {
	it("recovers an older parent session with an unanswered follow-up wait", () => {
		const entries = [
			result(
				"agent_spawn",
				{ agentId: "elsa", state: "running", runInBackground: true },
				`Started background agent @elsa. Recovery id: ${recoveryId} (list with agent_recover).`,
			),
			result(
				"agent_wait",
				{ agentId: "elsa", state: "completed", sessionPath: "/child.jsonl" },
				"Previous task result",
			),
			result("agent_send", { agentId: "elsa", to: "elsa" }, "accepted to @elsa."),
			{ type: "compaction", summary: "Task context compacted" },
			result("agent_wait", { agentId: "elsa", state: "running", timedOut: true }, "Still running"),
			result("agent_wait", { error: "Unknown or no-longer-waitable direct child @elsa." }, "Unknown", true),
		];
		const state = readWaitHistory(entries).get("elsa")!;
		assert.equal(state.state, "running");
		assert.equal(state.recoveryId, recoveryId);
		assert.equal(state.sessionPath, "/child.jsonl");
		assert.equal(historicalWaitResult(state).details.state, "interrupted");
	});
	it("does not infer completion from a background spawn receipt", () => {
		const state = readWaitHistory([
			result("agent_spawn", { agentId: "elsa", runInBackground: true, state: "completed" }),
		]).get("elsa")!;
		assert.equal(state.state, "running");
		assert.equal(state.alreadyDelivered, undefined);
	});
	it("uses the durable result until a matching persisted delivery arrives", () => {
		const entries = [custom(completed)];
		assert.equal(historicalWaitResult(readWaitHistory(entries).get("elsa")!).content[0]?.text, "Verified result");
		const delivered = readWaitHistory([
			...entries,
			result("agent_wait", { agentId: "elsa", state: "completed", generation: 2 }),
		]).get("elsa")!;
		assert.equal(delivered.alreadyDelivered, true);
		assert.doesNotMatch(historicalWaitResult(delivered).content[0]?.text ?? "", /Verified result/);
	});
	it("ignores a delayed notification for an earlier generation", () => {
		const entries = [
			custom(completed),
			{
				type: "custom_message",
				customType: "subagent-notification",
				details: { agent_id: "elsa", status: "completed", generation: 1 },
			},
		];
		assert.equal(readWaitHistory(entries).get("elsa")?.alreadyDelivered, undefined);
	});
	it("recognizes inline completion receipts without confusing child messages for completion", () => {
		const update = `[Subagent updates received during this turn]\nCompletion: ${JSON.stringify({ agent_id: "@elsa", status: "completed", generation: 2 })}`;
		assert.equal(readWaitHistory([custom(completed), result("bash", {}, update)]).get("elsa")?.alreadyDelivered, true);
	});
	it("does not replace a journaled completion with a delayed background-start receipt", () => {
		const state = readWaitHistory([
			custom(completed),
			result("agent_spawn", { agentId: "elsa", runInBackground: true, state: "running", recoveryId }),
		]).get("elsa")!;
		assert.equal(state.state, "completed");
		assert.equal(state.output, completed.output);
		assert.equal(state.recoveryId, recoveryId);
		assert.equal(state.alreadyDelivered, undefined);
	});
	it("does not replay a previous completion after new work starts", () => {
		const entries = [
			custom(completed),
			custom({ agentId: "elsa", state: "running" }, "next"),
			result("agent_wait", { agentId: "elsa", state: "completed", generation: 2 }),
		];
		assert.equal(readWaitHistory(entries).get("elsa")?.state, "running");
	});
	it("does not revive a failed or stopped task, and keeps unknown ids unknown", () => {
		const states = readWaitHistory([
			custom({ agentId: "elsa", state: "stopped", output: "Stopped" }),
			custom({ agentId: "rana", state: "failed", output: "Failed" }),
		]);
		assert.equal(historicalWaitResult(states.get("elsa")!).details.state, "stopped");
		assert.equal("isError" in historicalWaitResult(states.get("rana")!), true);
		assert.equal(states.get("missing"), undefined);
	});
	it("keeps persisted output bounded", () => {
		const snapshot = settlementHistory("elsa", {
			completion: { status: "completed", output: "x".repeat(50_000), stats: { tokens: 0, toolUses: 0, durationMs: 1 } },
		});
		assert.ok((snapshot.output?.length ?? 0) < 8_100);
		assert.match(snapshot.output ?? "", /Full output remains in the child session/);
	});
	it("reserves historical names even after the pool is exhausted", () => {
		const registry = new AgentRegistry({ notify() {}, supervisionIntervalMs: 0 });
		const names = new Set<string>();
		for (let i = 0; i < 300; i++) names.add(registry.nextAgentId(names));
		assert.equal(names.size, 300);
	});
});
