import { describe, expect, it } from "vitest";
import { createWorldState } from "../src/core/jungle";
import {
	applySnapshotToState,
	decodeClientInput,
	decodeSnapshot,
	encodeClientInput,
	encodeSnapshotForTeam,
	PROTO_VERSION,
} from "../src/core/net-protocol";
import { createMatchState } from "../src/core/simulation";
import { createVisionState } from "../src/core/vision";

describe("Binary P2P protocol codec", () => {
	it("round-trips ClientInput within quantization precision and checks version byte", () => {
		const buf = encodeClientInput({
			seq: 42,
			moveDir: { x: 0.75, y: -0.5 },
			moveTarget: { x: 2450, y: 1830 },
			attackPressed: true,
			focusPreference: "tower",
			castSlot: "q",
			castDir: { x: 1, y: 0 },
			summonerIndex: 1,
			recall: false,
			levelUpSlot: "r",
		});
		const decoded = decodeClientInput(buf);
		expect(decoded.seq).toBe(42);
		expect(decoded.attackPressed).toBe(true);
		expect(decoded.focusPreference).toBe("tower");
		expect(decoded.castSlot).toBe("q");
		expect(decoded.summonerIndex).toBe(1);
		expect(decoded.levelUpSlot).toBe("r");
		expect(decoded.moveDir?.x).toBeCloseTo(0.75, 2);
		expect(decoded.moveDir?.y).toBeCloseTo(-0.5, 2);
		expect(decoded.moveTarget?.x).toBeCloseTo(2450, 0);
		expect(decoded.moveTarget?.y).toBeCloseTo(1830, 0);

		const bad = new Uint8Array(buf.slice(0));
		bad[0] = PROTO_VERSION + 1;
		expect(() => decodeClientInput(bad.buffer)).toThrow(/version mismatch/i);
	});

	it("physically omits enemies hidden in fog of war from host snapshot buffer", () => {
		const state = createMatchState([
			{ id: "blue_p", specId: "thorn", team: "blue", role: "top" },
			{ id: "red_hidden", specId: "kaelin", team: "red", role: "jungle" },
		]);
		const blue = state.champions[0];
		const red = state.champions[1];
		if (!blue || !red) {
			return;
		}
		blue.pos = { x: 300, y: 3700 };
		red.pos = { x: 3600, y: 400 };
		const vision = createVisionState();

		const world = createWorldState();
		const hiddenSnap = decodeSnapshot(
			encodeSnapshotForTeam(state, world, vision, "blue"),
		);
		expect(hiddenSnap.champions.map((c) => c.id)).toEqual(["blue_p"]);
		expect(hiddenSnap.monsters.length).toBe(world.monsters.length);
		expect(hiddenSnap.plants.length).toBe(world.plants.length);

		red.pos = { x: 450, y: 3550 };
		state.attackFx.push({
			from: { x: 300, y: 3700 },
			to: { x: 450, y: 3550 },
			kind: "bolt",
			team: "blue",
			remaining: 0.2,
			maxLife: 0.2,
		});
		const visibleSnap = decodeSnapshot(
			encodeSnapshotForTeam(state, world, vision, "blue"),
		);
		expect(visibleSnap.champions.map((c) => c.id).sort()).toEqual([
			"blue_p",
			"red_hidden",
		]);
		expect(visibleSnap.attackFx.length).toBe(1);

		const clientState = createMatchState([
			{ id: "blue_p", specId: "thorn", team: "blue", role: "top" },
			{ id: "red_hidden", specId: "kaelin", team: "red", role: "jungle" },
		]);
		const clientWorld = createWorldState();
		applySnapshotToState(clientState, clientWorld, visibleSnap);
		expect(clientState.attackFx.length).toBe(1);
		expect(
			clientState.champions.find((c) => c.id === "red_hidden")?.pos.x,
		).toBeCloseTo(450, 0);
	});

	it("syncs ability cooldowns, levels, buffs, ownedItems, abilityFx, wards, and events", () => {
		const state = createMatchState([
			{ id: "s0", specId: "thorn", team: "blue", role: "top" },
		]);
		const c = state.champions[0];
		if (!c) {
			return;
		}
		c.abilityLevels = { q: 2, w: 1, e: 0, r: 1 };
		c.abilityCooldowns = { q: 3.5, w: 7.25, e: 0, r: 42 };
		c.skillPoints = 2;
		c.summonerCooldowns = [110, 45];
		c.statuses = [{ type: "slow", remaining: 1.5, magnitude: 0.35 }];
		c.buffs = [{ kind: "shield", remaining: 2.5, value: 180 }];
		state.time = 10;
		state.abilityFx.push({
			kind: "cleave",
			from: { x: 1000, y: 1000 },
			to: { x: 1120, y: 1000 },
			dir: { x: 1, y: 0 },
			radius: 175,
			color: "#c88a36",
			accent: "#e7d2a8",
			remaining: 0.3,
			maxLife: 0.36,
		});
		state.events.push({
			time: 9.5,
			kind: "first_blood",
			actorId: "s0",
			team: "blue",
			value: 150,
		});
		const world = createWorldState();
		world.teamBuffs.blue.dragonsKilled = 2;
		world.teamBuffs.blue.dragonElements = ["dragon_fire", "dragon_ocean"];
		world.champBuffs.s0 = {
			red: 60,
			blue: 0,
			evolvedRed: true,
			evolvedBlue: false,
		};
		world.ramCharges.s0 = 80;
		const vision = createVisionState();
		vision.wards.push({
			id: 7,
			ownerId: "s0",
			team: "blue",
			kind: "control_ward",
			pos: { x: 1200, y: 1200 },
			radius: 620,
			hp: 3,
			maxHp: 3,
			remaining: Number.POSITIVE_INFINITY,
			disabledUntil: 0,
		});
		const snap = decodeSnapshot(
			encodeSnapshotForTeam(state, world, vision, "blue", {
				s0: ["plated_boots", "rift_cleaver"],
			}),
		);
		const clientState = createMatchState([
			{ id: "s0", specId: "thorn", team: "blue", role: "top" },
		]);
		const clientWorld = createWorldState();
		const clientVision = createVisionState();
		const clientItems: Record<string, string[]> = {};
		applySnapshotToState(
			clientState,
			clientWorld,
			snap,
			clientVision,
			clientItems,
		);
		const cc = clientState.champions[0];
		expect(cc?.abilityLevels).toEqual({ q: 2, w: 1, e: 0, r: 1 });
		expect(cc?.abilityCooldowns.q).toBeCloseTo(3.5, 1);
		expect(cc?.abilityCooldowns.r).toBeCloseTo(42, 0);
		expect(cc?.skillPoints).toBe(2);
		expect(cc?.summonerCooldowns).toEqual([110, 45]);
		expect(cc?.statuses[0]?.type).toBe("slow");
		expect(cc?.buffs[0]?.value).toBe(180);
		expect(clientItems.s0).toEqual(["plated_boots", "rift_cleaver"]);
		expect(clientState.abilityFx.length).toBe(1);
		expect(clientState.events[0]?.kind).toBe("first_blood");
		expect(clientWorld.teamBuffs.blue.dragonElements).toEqual([
			"dragon_fire",
			"dragon_ocean",
		]);
		expect(clientWorld.champBuffs.s0?.evolvedRed).toBe(true);
		expect(clientWorld.ramCharges.s0).toBe(80);
		expect(clientVision.wards[0]?.kind).toBe("control_ward");
	});
});
