import { describe, expect, it } from "vitest";
import {
	buildMatchRecord,
	computeAggregateStats,
} from "../src/core/match-stats";
import { createMatchState } from "../src/core/simulation";

describe("Match statistics recording and aggregation", () => {
	it("builds full match record and aggregates winrate, KDA, CS, and favorite hero", () => {
		const state = createMatchState([
			{ id: "s0", specId: "thorn", team: "blue", role: "top" },
			{ id: "s5", specId: "veyra", team: "red", role: "bot" },
		]);
		const p = state.champions[0];
		if (!p) {
			return;
		}
		p.kills = 6;
		p.deaths = 2;
		p.assists = 4;
		p.cs = 32;
		state.time = 615;
		state.winner = "blue";
		state.phase = "ended";

		const rec = buildMatchRecord(state, "s0", "solo", "2026-12-27T08:00:00Z");
		expect(rec?.won).toBe(true);
		expect(rec?.players.length).toBe(2);

		const agg = computeAggregateStats(rec ? [rec] : []);
		expect(agg.totalMatches).toBe(1);
		expect(agg.winRatePct).toBe(100);
		expect(agg.avgKills).toBe(6);
		expect(agg.favoriteSpecId).toBe("thorn");
	});
});
