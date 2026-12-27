import { describe, expect, it } from "vitest";
import {
	AdvisorSession,
	computeItemAdvice,
	type EnemySummary,
} from "../src/core/item-advisor";
import {
	canBuyItem,
	computeItemBonuses,
	getBuyableItems,
	getItemSpec,
	getItemStatEfficiency,
	ITEMS,
} from "../src/core/items";
import {
	CHAMPION_DEFAULT_KEYSTONE,
	getKeystoneSpec,
	KEYSTONES,
} from "../src/core/runes";
import { createMatchState } from "../src/core/simulation";

describe("18-item shop and gold efficiency invariants", () => {
	it("contains 3 unique boots + 15 main items within 95-105% efficiency", () => {
		expect(ITEMS.length).toBe(18);
		expect(ITEMS.filter((i) => i.category === "boots").length).toBe(3);
		expect(ITEMS.filter((i) => i.category !== "boots").length).toBe(15);
		expect(new Set(ITEMS.map((i) => i.id)).size).toBe(18);

		for (const item of ITEMS) {
			const eff = getItemStatEfficiency(item);
			expect(eff).toBeGreaterThanOrEqual(0.95);
			expect(eff).toBeLessThanOrEqual(1.05);
		}
	});

	it("enforces single boots slot and 5 main item limit", () => {
		const plated = getItemSpec("plated_boots");
		const runeBoots = getItemSpec("rune_boots");
		expect(canBuyItem([plated.id], 5000, runeBoots)).toBe(false);
		expect(canBuyItem([plated.id], 5000, plated)).toBe(false);

		const fiveMain = [
			"rift_cleaver",
			"shadow_dagger",
			"crimson_reaper",
			"infinity_edge",
			"giant_slayer",
		];
		expect(canBuyItem(fiveMain, 5000, getItemSpec("vortex_crossbow"))).toBe(
			false,
		);
		expect(
			getBuyableItems(fiveMain, 5000).every((i) => i.category === "boots"),
		).toBe(true);
		const bonuses = computeItemBonuses([
			"thorn_aegis",
			"aether_rod",
			"sun_carapace",
		]);
		expect(bonuses.hasAntiHeal).toBe(true);
		expect(bonuses.hasBurn).toBe(true);
		expect(bonuses.hasSunAura).toBe(true);
		expect(bonuses.ap).toBe(72);
	});
});

describe("Dynamic item advisor (current + future plan + hysteresis + pin)", () => {
	const healEnemies: EnemySummary[] = [
		{
			specId: "thorn",
			level: 8,
			kills: 4,
			physicalThreat: 0.9,
			magicThreat: 0.2,
			tankiness: 0.9,
			healThreat: 0.9,
			ccThreat: 0.5,
			lateScaling: 0.5,
		},
		{
			specId: "lira",
			level: 7,
			kills: 1,
			physicalThreat: 0.2,
			magicThreat: 0.4,
			tankiness: 0.2,
			healThreat: 0.9,
			ccThreat: 0.6,
			lateScaling: 0.4,
		},
	];

	it("recommends anti-heal counter-item and builds a 3-slot roadmap", () => {
		const state = createMatchState([
			{ id: "p1", specId: "thorn", team: "blue", role: "top" },
		]);
		const player = state.champions[0];
		expect(player).toBeDefined();
		if (!player) {
			return;
		}
		player.gold = 3200;

		const advice = computeItemAdvice({
			champion: player,
			ownedIds: ["plated_boots"],
			matchTime: 420,
			recentPhysicalDamageTaken: 650,
			recentMagicDamageTaken: 100,
			enemies: healEnemies,
		});
		expect(advice.now?.item.id).toBe("thorn_aegis");
		expect(advice.now?.isCounter).toBe(true);
		expect(advice.plan.length).toBe(3);
	});

	it("holds recommendation within hysteresis window and honors manual pin", () => {
		const state = createMatchState([
			{ id: "p1", specId: "veyra", team: "blue", role: "bot" },
		]);
		const player = state.champions[0];
		if (!player) {
			return;
		}
		const session = new AdvisorSession(8);
		const first = session.resolve({
			champion: player,
			ownedIds: [],
			matchTime: 100,
			recentPhysicalDamageTaken: 200,
			recentMagicDamageTaken: 50,
			enemies: healEnemies,
		});
		const held = session.resolve({
			champion: player,
			ownedIds: [],
			matchTime: 104,
			recentPhysicalDamageTaken: 100,
			recentMagicDamageTaken: 400,
			enemies: healEnemies,
		});
		expect(held.now?.item.id).toBe(first.now?.item.id);

		session.pinItem("archmage_crown");
		const pinned = session.resolve({
			champion: player,
			ownedIds: [],
			matchTime: 105,
			recentPhysicalDamageTaken: 0,
			recentMagicDamageTaken: 0,
			enemies: [],
		});
		expect(pinned.now?.item.id).toBe("archmage_crown");
		session.clearPin();
	});
});

describe("Keystone runes and 10-champion defaults", () => {
	it("provides 5 keystones and valid defaults for all 10 planned champions", () => {
		expect(Object.keys(KEYSTONES).length).toBe(5);
		expect(Object.keys(CHAMPION_DEFAULT_KEYSTONE).length).toBe(10);
		for (const id of Object.values(CHAMPION_DEFAULT_KEYSTONE)) {
			expect(getKeystoneSpec(id).name.length).toBeGreaterThan(0);
		}
	});

	it("applies burst keystone proc, vamp healing, and anti-heal grievous wounds in combat", async () => {
		const { MAP_WALLS } = await import("../src/core/map");
		const { createNavGrid } = await import("../src/core/navgrid");
		const { SIM_TICK_DT, stepSimulation } = await import(
			"../src/core/simulation"
		);
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{
				id: "a",
				specId: "veyra",
				team: "blue",
				role: "bot",
				keystone: "burst",
			},
			{
				id: "b",
				specId: "thorn",
				team: "red",
				role: "top",
				keystone: "sustained",
			},
		]);
		const a = state.champions[0];
		const b = state.champions[1];
		if (!a || !b) {
			return;
		}
		a.pos = { x: 2000, y: 2000 };
		b.pos = { x: 2150, y: 2000 };
		a.hp = 300;
		a.vampPct = 20;
		a.hasAntiHeal = true;

		for (let i = 0; i < 3; i += 1) {
			a.attackCooldown = 0;
			stepSimulation(
				state,
				[{ championId: "a", attackPressed: true }],
				SIM_TICK_DT,
				grid,
			);
		}
		expect(a.hp).toBeGreaterThan(300);
		expect(a.keystoneCd).toBeGreaterThan(0);
		expect(b.buffs.some((bf) => bf.kind === "grievous_wounds")).toBe(true);
	});
});
