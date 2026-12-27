import { describe, expect, it } from "vitest";
import {
	castUpgradedSmite,
	createWorldState,
	damageMonster,
	EPIC_BUFF_NAMES,
	hitPlant,
	stepWorld,
	summonVoidRam,
	transferJungleBuffsOnKill,
} from "../src/core/jungle";
import { MAP_BUSHES, MAP_WALLS } from "../src/core/map";
import { createNavGrid } from "../src/core/navgrid";
import { createMatchState } from "../src/core/simulation";
import {
	createVisionState,
	damageEnemyWard,
	filterVisibleForTeam,
	isChampionVisibleToTeam,
	placeWard,
	swapTrinketOnBase,
	useSweeper,
} from "../src/core/vision";

describe("Fog of war, bushes, and Scryer's Bloom reveal", () => {
	it("hides enemies inside bushes until same bush or reveal pulse", () => {
		const state = createMatchState([
			{ id: "b1", specId: "thorn", team: "blue", role: "top" },
			{ id: "r1", specId: "veyra", team: "red", role: "bot" },
		]);
		const blue = state.champions[0];
		const red = state.champions[1];
		const bush = MAP_BUSHES[0];
		if (!blue || !red || !bush) {
			return;
		}
		const vision = createVisionState();
		blue.pos = { x: bush.x + bush.radius + 80, y: bush.y };
		red.pos = { x: bush.x, y: bush.y };
		expect(
			isChampionVisibleToTeam(state, vision, red, "blue", MAP_BUSHES),
		).toBe(false);
		expect(
			filterVisibleForTeam(state, vision, "blue", MAP_BUSHES).champions.length,
		).toBe(1);

		blue.pos = { x: bush.x + 10, y: bush.y };
		expect(
			isChampionVisibleToTeam(state, vision, red, "blue", MAP_BUSHES),
		).toBe(true);
	});

	it("places wards revealing bushes and clears enemy wards with sweeper for gold", () => {
		const state = createMatchState([
			{ id: "b1", specId: "thorn", team: "blue", role: "support" },
			{ id: "r1", specId: "veyra", team: "red", role: "bot" },
		]);
		const blue = state.champions[0];
		const red = state.champions[1];
		const bush = MAP_BUSHES[0];
		if (!blue || !red || !bush) {
			return;
		}
		const vision = createVisionState();
		blue.pos = { x: bush.x + 160, y: bush.y };
		red.pos = { x: bush.x, y: bush.y };
		expect(placeWard(vision, blue, { x: bush.x, y: bush.y })).toBe(true);
		expect(
			isChampionVisibleToTeam(state, vision, red, "blue", MAP_BUSHES),
		).toBe(true);

		const goldBefore = red.gold;
		expect(useSweeper(vision, red, 10)).toBe(1);
		const ward = vision.wards[0];
		expect(ward).toBeDefined();
		if (ward) {
			damageEnemyWard(vision, ward, red);
			damageEnemyWard(vision, ward, red);
			expect(damageEnemyWard(vision, ward, red)).toBe(true);
			expect(red.gold - goldBefore).toBe(10);
		}
		expect(
			placeWard(vision, red, { x: bush.x, y: bush.y }, 10, "control_ward"),
		).toBe(true);
		swapTrinketOnBase(vision, red.id, "sweeper", 10);
		expect(vision.sweeperCd[red.id]).toBeGreaterThan(0);
	});

	it("reveals enemies in fog/bush when hitting Scryer's Bloom", () => {
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{ id: "b1", specId: "thorn", team: "blue", role: "top" },
			{ id: "r1", specId: "veyra", team: "red", role: "bot" },
		]);
		const blue = state.champions[0];
		const red = state.champions[1];
		const world = createWorldState();
		const scry = world.plants.find((p) => p.kind === "scryer_bloom");
		if (!blue || !red || !scry) {
			return;
		}
		const vision = createVisionState();
		blue.pos = { x: scry.pos.x, y: scry.pos.y };
		red.pos = { x: scry.pos.x + 400, y: scry.pos.y };
		expect(hitPlant(state, vision, scry, blue, { x: 1, y: 0 }, grid)).toBe(
			true,
		);
		expect(
			isChampionVisibleToTeam(state, vision, red, "blue", MAP_BUSHES),
		).toBe(true);
	});
});

describe("Full jungle, plants, Smite upgrade, and 4 epic river objects", () => {
	it("transfers Red/Blue buffs on kill, upgrades Smite after 4 monsters, and flees scuttler", () => {
		const state = createMatchState([
			{ id: "b1", specId: "thorn", team: "blue", role: "jungle" },
			{ id: "r1", specId: "veyra", team: "red", role: "bot" },
		]);
		const blue = state.champions[0];
		const red = state.champions[1];
		const world = createWorldState();
		const vision = createVisionState();
		const redBuff = world.monsters.find((m) => m.kind === "red_buff");
		const scuttler = world.monsters.find((m) => m.kind === "scuttler");
		if (!blue || !red || !redBuff || !scuttler) {
			return;
		}

		expect(damageMonster(state, world, vision, scuttler, 100, blue)).toBe(
			false,
		);
		expect(scuttler.fleeing).toBe(true);
		expect(scuttler.ad).toBe(0);

		damageMonster(state, world, vision, redBuff, 5000, blue);
		expect(world.champBuffs.b1?.red).toBeGreaterThan(0);
		transferJungleBuffsOnKill(world, "b1", "r1");
		expect(world.champBuffs.b1?.red).toBe(0);
		expect(world.champBuffs.r1?.red).toBeGreaterThan(0);

		world.smiteKills.b1 = 4;
		red.pos = { x: blue.pos.x + 120, y: blue.pos.y };
		expect(castUpgradedSmite(state, world, blue, red)).toBe(true);
		expect(red.statuses.some((s) => s.type === "slow")).toBe(true);
	});

	it("transitions Void Ram to Rift Lord at 8:00 and Dragons to Elder Dragon at 10:00", () => {
		const state = createMatchState([
			{ id: "b1", specId: "thorn", team: "blue", role: "jungle" },
		]);
		const blue = state.champions[0];
		const world = createWorldState();
		const vision = createVisionState();
		const ram = world.monsters.find((m) => m.kind === "void_ram");
		const dragon = world.monsters.find((m) => m.kind === "dragon_fire");
		if (!blue || !ram || !dragon) {
			return;
		}

		expect(EPIC_BUFF_NAMES.rift_lord).toBe("Владыка Разлома");
		damageMonster(state, world, vision, ram, 10000, blue);
		expect(summonVoidRam(world, blue, "mid")).toBe(true);
		expect(world.summonedRams.length).toBe(1);

		const adBefore = blue.ad;
		damageMonster(state, world, vision, dragon, 10000, blue);
		expect(world.teamBuffs.blue.dragonElements).toEqual(["dragon_fire"]);
		expect(blue.ad).toBeGreaterThan(adBefore);
		state.time = 610;
		stepWorld(state, world, 200);
		expect(ram.kind).toBe("rift_lord");
		expect(dragon.kind).toBe("elder_dragon");
	});
});
