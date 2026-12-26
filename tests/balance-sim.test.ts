import { describe, expect, it } from "vitest";
import { computeBotCommands, createBotMemory } from "../src/core/bots";
import { createWorldState, stepWorld } from "../src/core/jungle";
import { MAP_WALLS } from "../src/core/map";
import { createNavGrid } from "../src/core/navgrid";
import { createSignalBus, tickSignals } from "../src/core/pings";
import {
	createMatchState,
	SIM_TICK_DT,
	stepSimulation,
} from "../src/core/simulation";
import { createVisionState, tickVision } from "../src/core/vision";

describe("Headless 5v5 balance simulation", () => {
	it("runs 3 minutes of automated 5v5 bot play with balanced gold progression", () => {
		const grid = createNavGrid(MAP_WALLS);
		const specs = ["thorn", "kaelin", "solaris", "veyra", "bastion"] as const;
		const roles = ["top", "jungle", "mid", "bot", "support"] as const;
		const participants = [
			...specs.map((specId, i) => ({
				id: `blue_${i}`,
				specId,
				team: "blue" as const,
				role: roles[i] ?? "mid",
			})),
			...specs.map((specId, i) => ({
				id: `red_${i}`,
				specId,
				team: "red" as const,
				role: roles[i] ?? "mid",
			})),
		];
		const state = createMatchState(participants);
		const world = createWorldState();
		const vision = createVisionState();
		const bus = createSignalBus();
		const mem = createBotMemory();
		const botIds = new Set(participants.map((p) => p.id));

		for (let tick = 0; tick < 3600; tick += 1) {
			const cmds =
				tick % 4 === 0
					? computeBotCommands(state, world, vision, bus, mem, botIds)
					: [];
			stepSimulation(state, cmds, SIM_TICK_DT, grid);
			stepWorld(state, world, SIM_TICK_DT);
			tickVision(vision, SIM_TICK_DT);
			tickSignals(bus, SIM_TICK_DT);
			if (state.phase === "ended") {
				break;
			}
		}

		expect(state.time).toBeGreaterThanOrEqual(60);
		expect(state.champions.every((c) => c.gold >= 500)).toBe(true);
		expect(state.waveIndex).toBeGreaterThanOrEqual(3);
	});
});
