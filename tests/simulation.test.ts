import { describe, expect, it } from "vitest";
import {
	applyHeal,
	castSummonerSpell,
	mitigateDamage,
} from "../src/core/abilities";
import { CHAMPIONS, getChampionSpec } from "../src/core/champions";
import {
	CHAMPION_RADIUS,
	JUNGLE_ANCHORS,
	MAP_BUSHES,
	MAP_SIZE,
	MAP_WALLS,
	toClientCoords,
	toWorldCoords,
	toWorldDir,
} from "../src/core/map";
import {
	createNavGrid,
	findPath,
	isPointWalkable,
	resolveWallCollision,
} from "../src/core/navgrid";
import {
	createMatchState,
	SIM_TICK_DT,
	stepSimulation,
} from "../src/core/simulation";

describe("3-lane map and 180-degree client rotation", () => {
	it("rotates Red team coordinates and direction vectors as exact involutions", () => {
		const sample = { x: 1120, y: 2740 };
		expect(toWorldCoords(toClientCoords(sample, "blue"), "blue")).toEqual(
			sample,
		);
		expect(toWorldCoords(toClientCoords(sample, "red"), "red")).toEqual(sample);
		expect(toClientCoords(sample, "red")).toEqual({
			x: MAP_SIZE - 1120,
			y: MAP_SIZE - 2740,
		});
		expect(toWorldDir({ x: 1, y: -0.5 }, "red")).toEqual({ x: -1, y: 0.5 });
		expect(MAP_WALLS.length).toBe(22);
		expect(MAP_BUSHES.length).toBe(16);
		expect(JUNGLE_ANCHORS.length).toBe(10);
	});

	it("routes paths around jungle walls via NavGrid A* without clipping obstacles", () => {
		const grid = createNavGrid(MAP_WALLS);
		const start = { x: 520, y: 2020 };
		const goal = { x: 1020, y: 2020 };
		const path = findPath(grid, start, goal);
		expect(path.length).toBeGreaterThan(1);
		for (const wp of path) {
			expect(isPointWalkable(grid, wp, CHAMPION_RADIUS - 2)).toBe(true);
		}
		const pushed = resolveWallCollision(
			{ x: 740, y: 2000 },
			CHAMPION_RADIUS,
			MAP_WALLS,
		);
		expect(isPointWalkable(grid, pushed, CHAMPION_RADIUS - 1)).toBe(true);
	});
});

describe("Combat math, abilities, and static balance invariants", () => {
	it("enforces hyperbolic armor mitigation and role stat-budget invariants", () => {
		expect(mitigateDamage(100, 100, "physical")).toBeCloseTo(50, 5);
		expect(mitigateDamage(100, 100, "true")).toBe(100);

		const thorn = getChampionSpec("thorn");
		const veyra = getChampionSpec("veyra");
		expect(thorn.maxHp * (1 + thorn.armor / 100)).toBeGreaterThan(
			veyra.maxHp * (1 + veyra.armor / 100),
		);
		expect(veyra.attackRange).toBeGreaterThan(thorn.attackRange);

		for (const spec of Object.values(CHAMPIONS)) {
			for (const ab of Object.values(spec.abilities)) {
				expect(ab.cooldown).toBeGreaterThan(0);
				expect(ab.manaCost).toBeLessThan(spec.maxMana);
			}
		}
	});

	it("applies Ignite Grievous Wounds (-50% heal) and interrupts Recall on damage", () => {
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{
				id: "p1",
				specId: "thorn",
				team: "blue",
				role: "top",
				summonerSpells: ["flash", "ignite"],
			},
			{
				id: "p2",
				specId: "veyra",
				team: "red",
				role: "bot",
				summonerSpells: ["flash", "heal"],
			},
		]);
		const blue = state.champions[0];
		const red = state.champions[1];
		expect(blue).toBeDefined();
		expect(red).toBeDefined();
		if (!blue || !red) {
			return;
		}
		blue.pos = { x: 2000, y: 2000 };
		red.pos = { x: 2150, y: 2000 };

		stepSimulation(
			state,
			[{ championId: "p2", recall: true }],
			SIM_TICK_DT,
			grid,
		);
		expect(red.recallRemaining).toBeGreaterThan(0);

		const ignited = castSummonerSpell(
			state,
			blue,
			1,
			{ x: 1, y: 0 },
			"p2",
			grid,
		);
		expect(ignited).toBe(true);
		expect(red.recallRemaining).toBe(0);

		red.hp = 100;
		const healed = applyHeal(red, 100);
		expect(healed).toBeCloseTo(50, 5);
	});

	it("starts with Q unlocked, 0 spare points, and blocks R level-up before level 5", () => {
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{ id: "p1", specId: "thorn", team: "blue", role: "top" },
		]);
		const p1 = state.champions[0];
		expect(p1).toBeDefined();
		if (!p1) {
			return;
		}
		expect(p1.abilityLevels).toEqual({ q: 1, w: 0, e: 0, r: 0 });
		expect(p1.skillPoints).toBe(0);

		p1.skillPoints = 1;
		stepSimulation(
			state,
			[{ championId: "p1", levelUpSlot: "r" }],
			SIM_TICK_DT,
			grid,
		);
		expect(p1.abilityLevels.r).toBe(0);

		p1.level = 5;
		stepSimulation(
			state,
			[{ championId: "p1", levelUpSlot: "r" }],
			SIM_TICK_DT,
			grid,
		);
		expect(p1.abilityLevels.r).toBe(1);
	});

	it("smart-taps Flash along facing and offensive skills toward nearest enemy champion or minion", () => {
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{ id: "p1", specId: "solaris", team: "blue", role: "mid" },
			{ id: "e1", specId: "thorn", team: "red", role: "top" },
		]);
		const p1 = state.champions[0];
		const e1 = state.champions[1];
		if (!p1 || !e1) {
			return;
		}
		p1.pos = { x: 2800, y: 2800 };
		p1.facing = { x: 0, y: -1 };
		e1.pos = { x: 2800, y: 3100 };

		// Quick-tap Q (no castDir) auto-aims south toward enemy champion instead of north facing
		stepSimulation(
			state,
			[{ championId: "p1", castSlot: "q" }],
			SIM_TICK_DT,
			grid,
		);
		const proj = state.projectiles[0];
		expect(proj).toBeDefined();
		expect(proj?.dir.y ?? 0).toBeGreaterThan(0.9);

		// Quick-tap Flash blinks along movement facing (north)
		const yBefore = p1.pos.y;
		stepSimulation(
			state,
			[{ championId: "p1", summonerIndex: 0 }],
			SIM_TICK_DT,
			grid,
		);
		expect(p1.pos.y).toBeLessThan(yBefore - 200);
	});
});

describe("Minion waves, Wild Rift last-hit, and tower rules", () => {
	it("spawns waves on all 3 lanes and awards 100% last-hit vs 40% passive gold", () => {
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{ id: "p1", specId: "veyra", team: "blue", role: "bot" },
			{ id: "p2", specId: "thorn", team: "red", role: "top" },
		]);
		const blue = state.champions[0];
		if (!blue) {
			return;
		}

		for (let i = 0; i < 105; i += 1) {
			stepSimulation(state, [], SIM_TICK_DT, grid);
		}
		expect(state.waveIndex).toBeGreaterThanOrEqual(1);
		expect(state.minions.length).toBeGreaterThanOrEqual(24);

		const enemyMinion = state.minions.find((m) => m.team === "red");
		expect(enemyMinion).toBeDefined();
		if (!enemyMinion) {
			return;
		}

		enemyMinion.hp = 10;
		blue.pos = { x: enemyMinion.pos.x - 100, y: enemyMinion.pos.y };
		const goldBefore = blue.gold;
		stepSimulation(
			state,
			[{ championId: "p1", attackPressed: true, focusPreference: "minion" }],
			SIM_TICK_DT,
			grid,
		);
		expect(blue.gold - goldBefore).toBeGreaterThanOrEqual(
			enemyMinion.goldValue,
		);
		expect(blue.cs).toBe(1);
		expect(blue.facing.x).toBeGreaterThan(0.5);
	});

	it("enforces Anti-Backdoor (-75%), escalating tower hits, and Nexus victory", () => {
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{ id: "p1", specId: "thorn", team: "blue", role: "top" },
			{ id: "p2", specId: "veyra", team: "red", role: "bot" },
		]);
		const blue = state.champions[0];
		const redOuter = state.towers.find(
			(t) => t.team === "red" && t.lane === "mid" && t.tier === 1,
		);
		const redNexus = state.towers.find((t) => t.team === "red" && t.tier === 4);
		if (!blue || !redOuter || !redNexus) {
			return;
		}

		state.time = 200;
		blue.pos = { x: redOuter.pos.x - 90, y: redOuter.pos.y };
		const hpBefore = redOuter.hp;
		stepSimulation(
			state,
			[{ championId: "p1", attackPressed: true, focusPreference: "tower" }],
			SIM_TICK_DT,
			grid,
		);
		const dmgWithoutMinions = hpBefore - redOuter.hp;
		expect(dmgWithoutMinions).toBeLessThan(blue.ad * 0.3);

		const firstHitHp = blue.hp;
		for (let i = 0; i < 45; i += 1) {
			stepSimulation(state, [], SIM_TICK_DT, grid);
		}
		expect(blue.hp).toBeLessThan(firstHitHp);
		expect(redOuter.consecutiveHits).toBeGreaterThanOrEqual(2);

		redNexus.hp = 5;
		blue.pos = { x: redNexus.pos.x - 90, y: redNexus.pos.y };
		blue.attackCooldown = 0;
		blue.hp = blue.maxHp;
		stepSimulation(
			state,
			[{ championId: "p1", attackPressed: true, focusPreference: "tower" }],
			SIM_TICK_DT,
			grid,
		);
		expect(state.phase).toBe("ended");
		expect(state.winner).toBe("blue");
	});
});
