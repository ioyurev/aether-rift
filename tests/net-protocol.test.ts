import { describe, expect, it } from "vitest";
import {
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

		const hiddenSnap = decodeSnapshot(
			encodeSnapshotForTeam(state, vision, "blue"),
		);
		expect(hiddenSnap.champions.map((c) => c.id)).toEqual(["blue_p"]);

		red.pos = { x: 450, y: 3550 };
		const visibleSnap = decodeSnapshot(
			encodeSnapshotForTeam(state, vision, "blue"),
		);
		expect(visibleSnap.champions.map((c) => c.id).sort()).toEqual([
			"blue_p",
			"red_hidden",
		]);
	});
});
