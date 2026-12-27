import { describe, expect, it } from "vitest";
import { CHAMPIONS } from "../src/core/champions";
import { ITEMS } from "../src/core/items";
import { EPIC_BUFF_NAMES } from "../src/core/jungle";
import { KEYSTONES } from "../src/core/runes";
import {
	ABILITY_DESCRIPTIONS,
	CHAMPION_LORE,
	ITEM_LORE,
	MONSTER_LORE,
	PASSIVE_DESCRIPTIONS,
	RUNE_LORE,
	WORLD_MYTH,
} from "../src/i18n/lore";

describe("World lore completeness and role-label ban", () => {
	it("covers all 10 champions, 18 items, 5 keystones, and 9 jungle monsters", () => {
		expect(WORLD_MYTH.length).toBeGreaterThanOrEqual(3);
		for (const [id, spec] of Object.entries(CHAMPIONS)) {
			const lore = CHAMPION_LORE[id];
			expect(lore?.bio.length ?? 0).toBeGreaterThan(15);
			expect(lore?.greeting.length ?? 0).toBeGreaterThan(5);
			expect((PASSIVE_DESCRIPTIONS[id] ?? "").length).toBeGreaterThan(20);
			for (const ab of Object.values(spec.abilities)) {
				expect((ABILITY_DESCRIPTIONS[ab.id] ?? "").length).toBeGreaterThan(20);
			}
			const combined = `${lore?.epithet ?? ""} ${lore?.bio ?? ""}`;
			expect(combined).not.toMatch(
				/(?:^|\s)(топ|лес|мид|бот|саппорт)(?:\s|$)/iu,
			);
		}
		for (const item of ITEMS) {
			expect((ITEM_LORE[item.id] ?? "").length).toBeGreaterThan(10);
		}
		for (const id of Object.keys(KEYSTONES)) {
			expect((RUNE_LORE[id] ?? "").length).toBeGreaterThan(10);
		}
		for (const id of Object.keys(EPIC_BUFF_NAMES)) {
			expect((MONSTER_LORE[id] ?? "").length).toBeGreaterThan(10);
		}
	});
});
