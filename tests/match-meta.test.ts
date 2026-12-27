import { describe, expect, it } from "vitest";
import {
	canSurrender,
	computeMvp,
	MultiKillTracker,
} from "../src/core/match-meta";
import { createMatchState } from "../src/core/simulation";

describe("MVP calculation and surrender timing", () => {
	it("rewards role-appropriate contribution and gates surrender at 5:00", () => {
		const state = createMatchState([
			{ id: "sup", specId: "lira", team: "blue", role: "support" },
			{ id: "adc", specId: "veyra", team: "blue", role: "bot" },
		]);
		const sup = state.champions[0];
		const adc = state.champions[1];
		if (!sup || !adc) {
			return;
		}
		sup.assists = 12;
		sup.kills = 1;
		adc.kills = 4;
		adc.deaths = 5;

		const mvp = computeMvp(state.champions);
		expect(mvp?.championId).toBe("sup");
		expect(mvp?.medal).toBe("Щит Эфира");
		expect(canSurrender(299)).toBe(false);
		expect(canSurrender(300)).toBe(true);
	});

	it("tracks multi-kill streaks strictly per champion rather than team-wide", () => {
		const tracker = new MultiKillTracker();
		expect(tracker.recordKill("s0", 10)).toBe(1);
		expect(tracker.recordKill("s1", 12)).toBe(1);
		expect(tracker.recordKill("s0", 18)).toBe(2);
		expect(tracker.recordKill("s0", 35)).toBe(1);
		tracker.reset("s0");
		expect(tracker.recordKill("s0", 36)).toBe(1);
	});
});
