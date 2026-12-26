import { describe, expect, it } from "vitest";
import { electBestHost, scoreHostCandidate } from "../src/core/host-election";

describe("Automatic P2P host election", () => {
	it("prefers low-latency desktop peer over slower mobile peer", () => {
		const desktop = {
			peerId: "peer_z",
			isDesktop: true,
			effectiveType: "4g" as const,
			downlinkMbps: 20,
			avgRttMs: 40,
		};
		const mobile = {
			peerId: "peer_a",
			isDesktop: false,
			effectiveType: "3g" as const,
			downlinkMbps: 3,
			avgRttMs: 130,
		};
		expect(scoreHostCandidate(desktop)).toBeGreaterThan(
			scoreHostCandidate(mobile),
		);
		expect(electBestHost([mobile, desktop])).toBe("peer_z");
	});

	it("breaks equal scores deterministically by peerId", () => {
		const a = {
			peerId: "peer_a",
			isDesktop: true,
			effectiveType: "4g" as const,
			downlinkMbps: 10,
			avgRttMs: 50,
		};
		const b = { ...a, peerId: "peer_b" };
		expect(electBestHost([b, a])).toBe("peer_a");
	});
});
