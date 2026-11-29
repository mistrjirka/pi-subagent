import { randomAgentName } from "./name-gen.js";
import { ANCESTOR_ID_PATTERN } from "./registry-contracts.js";

/**
 * Allocate short human-readable child names (max, zoe, kai…) instead of
 * machine IDs. Reserve every ancestor name and every name already used in
 * this process, so nested workers never collide in the shared tree display.
 */
export class AgentNameAllocator {
	private readonly reserved = new Set<string>();

	constructor(seeds: readonly string[]) {
		this.reserve(seeds);
	}

	reserve(seeds: Iterable<string>): void {
		for (const name of seeds) {
			if (ANCESTOR_ID_PATTERN.test(name)) this.reserved.add(name);
		}
	}

	next(): string {
		let name = randomAgentName(this.reserved);
		// Long-lived sessions may exhaust the short-name pool. Keep ids unique.
		if (this.reserved.has(name)) {
			let n = 0;
			do {
				let suffix = "";
				for (let value = ++n; value > 0; value = Math.floor((value - 1) / 26))
					suffix = String.fromCharCode(97 + ((value - 1) % 26)) + suffix;
				name = `agent${suffix}`;
			} while (this.reserved.has(name));
		}
		this.reserved.add(name);
		return name;
	}
}
