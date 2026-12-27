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
});
