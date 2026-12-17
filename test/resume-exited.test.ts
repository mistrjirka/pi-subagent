import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readWaitHistory, WAIT_STATE_ENTRY } from "../wait-history.js";

it("agent_send reopens a completed nonresident @arke under the same name and waits for new work", async (t) => {
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "pi-reopen-"));
	const sessions = path.join(cwd, "subagent-sessions");
	const file = path.join(sessions, "arke.jsonl");
	fs.mkdirSync(sessions);
	fs.writeFileSync(file, `${JSON.stringify({ type: "session", cwd })}\n`);
	const old = { ...process.env };
	t.after(() => {
		process.env = old;
		fs.rmSync(cwd, { recursive: true, force: true });
	});
	process.env.PI_CODING_AGENT_DIR = cwd;
	process.env.PI_SUBAGENT_SESSION_DIR = sessions;
	process.env.PATH = cwd + path.delimiter + old.PATH;
	fs.writeFileSync(
		path.join(cwd, "pi"),
		`#!/usr/bin/env node
const fs=require("node:fs");
const sessionFile=process.argv[process.argv.indexOf("--session")+1];
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
const c=JSON.parse(line);
if(c.type==="prompt")fs.appendFileSync("prompts",JSON.stringify([process.env.PI_SUBAGENT_AGENT_ID,sessionFile,c.message]));
console.log(JSON.stringify({id:c.id,type:"response",command:c.type,success:true,data:{sessionFile,totalMessages:2}}));
});
`,
		{ mode: 0o700 },
	);
	const entries: unknown[] = [
		{ type: "custom", customType: WAIT_STATE_ENTRY, data: { agentId: "arke", state: "running", sessionPath: file } },
		{
			role: "toolResult",
			toolName: "agent_spawn",
			details: { agentId: "arke", profile: "explore", state: "running", runInBackground: true },
		},
		{
			type: "custom",
			customType: WAIT_STATE_ENTRY,
			data: { agentId: "arke", state: "completed", output: "old answer", sessionPath: file },
		},
	];
	const tools = new Map<
		string,
		{ execute: (...args: unknown[]) => Promise<{ content: { text: string }[]; isError?: boolean }> }
	>();
	let shutdown: () => Promise<void> = async () => {};
	const pi = {
		events: { on() {} },
		on(name: string, fn: typeof shutdown) {
			if (name === "session_shutdown") shutdown = fn;
		},
		registerMessageRenderer() {},
		getThinkingLevel: () => "off",
		registerTool(tool: { name: string; execute: never }) {
			tools.set(tool.name, tool);
		},
		appendEntry(customType: string, data: unknown) {
			entries.push({ type: "custom", customType, data });
		},
	} as unknown as ExtensionAPI;
	(await import("../index.js")).default(pi);
	const ctx = {
		cwd,
		mode: "rpc",
		hasPendingMessages: () => false,
		ui: {},
		sessionManager: { getSessionId: () => "parent", getBranch: () => entries },
		modelRegistry: { getAvailable: () => [] },
	};
	const send = () =>
		tools.get("agent_send")?.execute("test", { to: "@arke", message: "continue" }, undefined, undefined, ctx);
	try {
		const list = await tools.get("agent_list")?.execute("list", {}, undefined, undefined, ctx);
		assert.match(list?.content[0].text ?? "", /@arke/);
		const [first, other] = await Promise.all([send(), send()]);
		assert.ok(first && !first.isError, JSON.stringify(first));
		assert.match(first.content[0].text, /Resumed background agent @arke/);
		assert.ok(other?.isError);
		assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cwd, "prompts"), "utf8")), ["arke", file, "continue"]);
		assert.equal(readWaitHistory(entries).get("arke")?.state, "running");
		const wait = await tools
			.get("agent_wait")
			?.execute("wait", { agent_id: "@arke", timeout_seconds: 0 }, undefined, undefined, ctx);
		assert.match(wait?.content[0].text ?? "", /still running/);
	} finally {
		await shutdown();
	}
});
