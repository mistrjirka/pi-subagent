import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { ExternalControlBridge, type ExternallyControllableAgent } from "../external-control.js";

function quotaError() {
	return Object.assign(new Error("Disk quota exceeded"), { code: "EDQUOT" });
}
function makeBridge() {
	const agent: ExternallyControllableAgent = {
		agentId: "quota-test", label: "quota-test", startedAt: Date.now(), status: "running",
		async sendMessage() { return true; }, async stop() {},
	};
	return new ExternalControlBridge(agent, { profile: "test", parentPid: process.pid, treeId: "quota-test", parentAgentId: "root" });
}

test("failed status snapshots do not leave temporary files and recover", () => {
	const bridge = makeBridge();
	const original = fs.writeFileSync;
	try {
		const previous = fs.readFileSync(bridge.statusPath, "utf8");
		fs.writeFileSync = ((file, data, options) => {
			if (typeof file === "string" && file.startsWith(bridge.statusPath + ".")) {
				original(file, "", options);
				throw quotaError();
			}
			return original(file, data, options);
		}) as typeof fs.writeFileSync;
		syncBuiltinESMExports();
		for (let i = 0; i < 10; i++) bridge.refresh();
		assert.equal(fs.readFileSync(bridge.statusPath, "utf8"), previous);
		assert.deepEqual(fs.readdirSync(bridge.controlDir).filter(name => name.endsWith(".tmp")), []);
		fs.writeFileSync = original;
		syncBuiltinESMExports();
		const later = Date.now() + 100;
		const now = Date.now;
		try {
			Date.now = () => later;
			bridge.refresh();
			assert.equal(JSON.parse(fs.readFileSync(bridge.statusPath, "utf8")).updatedAt, later);
		} finally { Date.now = now; }
	} finally {
		fs.writeFileSync = original;
		syncBuiltinESMExports();
		bridge.refresh();
		bridge.cleanup();
	}
});

test("event stream recovers after a transient disk quota failure", async () => {
	const bridge = makeBridge();
	const original = fs.openSync;
	try {
		fs.openSync = ((file, flags, mode) => {
			if (file === bridge.eventsPath && typeof flags === "number" && (flags & fs.constants.O_APPEND)) throw quotaError();
			return original(file, flags, mode);
		}) as typeof fs.openSync;
		syncBuiltinESMExports();
		bridge.appendEvents({ type: "assistant_start" });
		bridge.appendEvents({ type: "text_delta", delta: "before ", contentIndex: 0 });
		bridge.flushEvents();
		fs.openSync = original;
		syncBuiltinESMExports();
		bridge.appendEvents({ type: "text_delta", delta: "after", contentIndex: 0 });
		bridge.appendEvents({ type: "assistant_end" });
		const until = Date.now() + 3000;
		while (!fs.readFileSync(bridge.eventsPath, "utf8").includes("after") && Date.now() < until)
			await new Promise(resolve => setTimeout(resolve, 25));
		const events = fs.readFileSync(bridge.eventsPath, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
		assert.deepEqual(events.map(event => event.text), ["before ", "after"]);
		assert.deepEqual(events.map(event => event.seq), [1, 2]);
	} finally {
		fs.openSync = original;
		syncBuiltinESMExports();
		bridge.cleanup();
	}
});

test("partially written stream batch is rolled back and replayed once", async () => {
	const bridge = makeBridge();
	const original = fs.writeFileSync;
	try {
		bridge.appendEvents({ type: "assistant_start" });
		bridge.appendEvents({ type: "text_delta", delta: "first", contentIndex: 0 });
		bridge.flushEvents();
		const previous = fs.readFileSync(bridge.eventsPath, "utf8");
		fs.writeFileSync = ((file, data, options) => {
			if (typeof file === "number" && typeof data === "string" && data.includes('"text":"second"')) {
				original(file, data.slice(0, 20), options);
				throw quotaError();
			}
			return original(file, data, options);
		}) as typeof fs.writeFileSync;
		syncBuiltinESMExports();
		bridge.appendEvents({ type: "text_delta", delta: "second", contentIndex: 0 });
		bridge.flushEvents();
		assert.equal(fs.readFileSync(bridge.eventsPath, "utf8"), previous);
		fs.writeFileSync = original;
		syncBuiltinESMExports();
		const until = Date.now() + 3000;
		while (!fs.readFileSync(bridge.eventsPath, "utf8").includes("second") && Date.now() < until)
			await new Promise(resolve => setTimeout(resolve, 25));
		const events = fs.readFileSync(bridge.eventsPath, "utf8").trim().split("\n").map(line => JSON.parse(line));
		assert.deepEqual(events.map(event => event.text), ["first", "second"]);
		assert.deepEqual(events.map(event => event.seq), [1, 2]);
	} finally {
		fs.writeFileSync = original;
		syncBuiltinESMExports();
		bridge.cleanup();
	}
});
