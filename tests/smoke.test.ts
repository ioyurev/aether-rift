import { describe, expect, it } from "vitest";
import { RU_STRINGS } from "../src/i18n/ru";

describe("RU_STRINGS dictionary", () => {
	it("provides non-empty core UI copy and control hints", () => {
		expect(RU_STRINGS.appTitle.length).toBeGreaterThan(0);
		expect(RU_STRINGS.tagline.length).toBeGreaterThan(0);
		expect(RU_STRINGS.p2pSummary.length).toBeGreaterThan(0);
		expect(RU_STRINGS.controls.length).toBe(3);
		for (const item of RU_STRINGS.controls) {
			expect(item.label.trim().length).toBeGreaterThan(0);
			expect(item.detail.trim().length).toBeGreaterThan(0);
		}
	});
});
