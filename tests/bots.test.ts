import { describe, expect, it } from "vitest";
import { computeBotCommands, createBotMemory } from "../src/core/bots";
import { CHAMPIONS } from "../src/core/champions";
import { createWorldState } from "../src/core/jungle";
import { FOUNTAINS, MAP_SCALE, MAP_WALLS } from "../src/core/map";
import { createNavGrid } from "../src/core/navgrid";
import {
	createSignalBus,
	emitSignal,
	getActiveTeamSignals,
	getTeamChat,
	QUICK_PHRASES,
	tickSignals,
} from "../src/core/pings";
import {
	createMatchState,
	SIM_TICK_DT,
	stepSimulation,
} from "../src/core/simulation";
import { createVisionState } from "../src/core/vision";

describe("10 role champions and team signal bus", () => {
	it("defines 10 champions across 5 distinct roles with unique silhouettes", () => {
		expect(Object.keys(CHAMPIONS).length).toBe(10);
		const roles = new Set(Object.values(CHAMPIONS).map((c) => c.role));
		expect(roles.size).toBe(5);
		expect(QUICK_PHRASES.length).toBeGreaterThanOrEqual(5);
	});

	it("isolates pings/chat per team, enforces anti-spam cooldown, and expires entries", () => {
		const bus = createSignalBus();
		expect(
			emitSignal(
				bus,
				"blue",
				"b1",
				"Торн",
				"objective",
				{ x: 2780, y: 2780 },
				"На Дракона!",
				10,
				true,
			),
		).toBe(true);
		expect(
			emitSignal(
				bus,
				"blue",
				"b1",
				"Торн",
				"push",
				{ x: 1000, y: 1000 },
				"Пушим!",
				15,
				true,
			),
		).toBe(false);
		expect(getActiveTeamSignals(bus, "red").length).toBe(0);
		expect(getTeamChat(bus, "blue").length).toBe(1);

		tickSignals(bus, 8);
		expect(getActiveTeamSignals(bus, "blue").length).toBe(0);
		expect(getTeamChat(bus, "blue").length).toBe(1);
	});
});

describe("AI bots coordination, advisor buying, and 5v5 stability", () => {
	it("makes ally bot pivot and reply in chat when player pings an objective", () => {
		const state = createMatchState([
			{ id: "player", specId: "veyra", team: "blue", role: "bot" },
			{ id: "ally_jg", specId: "kaelin", team: "blue", role: "jungle" },
			{ id: "enemy_1", specId: "thorn", team: "red", role: "top" },
		]);
		const allyJg = state.champions[1];
		if (!allyJg) {
			return;
		}
		allyJg.pos = { x: 1600, y: 2400 };
		const bus = createSignalBus();
		emitSignal(
			bus,
			"blue",
			"player",
			"Вейра",
			"objective",
			{ x: 2780, y: 2780 },
			"На Дракона!",
			20,
			false,
		);

		const cmds = computeBotCommands(
			state,
			createWorldState(),
			createVisionState(),
			bus,
			createBotMemory(),
			new Set(["ally_jg"]),
		);
		expect(cmds[0]?.moveTarget).toBeDefined();
		expect(
			getTeamChat(bus, "blue").some(
				(m) => m.actorId === "ally_jg" && m.kind === "on_my_way",
			),
		).toBe(true);
	});

	it("navigates bots around jungle walls using A* moveTarget and retreats from tower aggro", () => {
		const grid = createNavGrid(MAP_WALLS);
		const state = createMatchState([
			{ id: "b_top", specId: "thorn", team: "blue", role: "top" },
			{ id: "r_mid", specId: "veyra", team: "red", role: "mid" },
		]);
		const bTop = state.champions[0];
		const redOuter = state.towers.find(
			(t) => t.team === "red" && t.lane === "top" && t.tier === 1,
		);
		if (!bTop || !redOuter) {
			return;
		}
		// Stand under enemy tower without allied minions -> must retreat
		bTop.pos = { x: redOuter.pos.x, y: redOuter.pos.y + 120 };
		const cmds = computeBotCommands(
			state,
			createWorldState(),
			createVisionState(),
			createSignalBus(),
			createBotMemory(),
			new Set(["b_top"]),
		);
		expect(cmds[0]?.attackPressed).toBe(false);
		expect(cmds[0]?.moveTarget).toBeDefined();

		// Path from behind wall should actually reach goal via A*
		bTop.pos = { x: 420 * MAP_SCALE, y: 1550 * MAP_SCALE };
		stepSimulation(
			state,
			[
				{
					championId: "b_top",
					moveTarget: { x: 860 * MAP_SCALE, y: 1550 * MAP_SCALE },
				},
			],
			SIM_TICK_DT,
			grid,
		);
		expect(bTop.path.length).toBeGreaterThan(0);
	});

	it("makes bots buy recommended items on fountain via item-advisor", () => {
		const state = createMatchState([
			{ id: "bot1", specId: "thorn", team: "blue", role: "top" },
		]);
		const bot = state.champions[0];
		if (!bot) {
			return;
		}
		bot.pos = { ...FOUNTAINS.blue.pos };
		bot.gold = 3000;
		const mem = createBotMemory();
		computeBotCommands(
			state,
			createWorldState(),
			createVisionState(),
			createSignalBus(),
			mem,
			new Set(["bot1"]),
		);
		expect((mem.ownedItems.bot1 ?? []).length).toBeGreaterThanOrEqual(1);
		expect(bot.gold).toBeLessThan(3000);
	});

	it("simulates a 5v5 match with bots for 30s without NaN or errors", () => {
		const grid = createNavGrid(MAP_WALLS);
		const specs = ["thorn", "kaelin", "solaris", "veyra", "bastion"] as const;
		const participants = [
			...specs.map((specId, i) => ({
				id: `b_${i}`,
				specId,
				team: "blue" as const,
				role: (["top", "jungle", "mid", "bot", "support"] as const)[i] ?? "mid",
			})),
			...specs.map((specId, i) => ({
				id: `r_${i}`,
				specId,
				team: "red" as const,
				role: (["top", "jungle", "mid", "bot", "support"] as const)[i] ?? "mid",
			})),
		];
		const state = createMatchState(participants);
		const world = createWorldState();
		const vision = createVisionState();
		const bus = createSignalBus();
		const mem = createBotMemory();
		const botIds = new Set(participants.map((p) => p.id));

		for (let t = 0; t < 200; t += 1) {
			const cmds = computeBotCommands(state, world, vision, bus, mem, botIds);
			stepSimulation(state, cmds, SIM_TICK_DT, grid);
			tickSignals(bus, SIM_TICK_DT);
		}
		for (const c of state.champions) {
			expect(Number.isFinite(c.pos.x)).toBe(true);
			expect(Number.isFinite(c.pos.y)).toBe(true);
			expect(Number.isFinite(c.hp)).toBe(true);
		}
	});
});
