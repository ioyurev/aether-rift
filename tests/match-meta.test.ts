import { describe, expect, it } from "vitest";
import { canSurrender, computeMvp } from "../src/core/match-meta";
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
		expect(mvp?.medal).toBe("Мастер поддержки");
		expect(canSurrender(299)).toBe(false);
		expect(canSurrender(300)).toBe(true);
	});
});
