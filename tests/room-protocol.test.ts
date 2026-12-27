import { describe, expect, it } from "vitest";
import {
	allPlayersReady,
	appendRoomChat,
	assignPeerToFreeSlot,
	buildMatchParticipantsFromRoom,
	createRoomState,
	movePeerToSlot,
	removePeerFromRoom,
	setPeerReady,
	shuffleRoomTeams,
} from "../src/core/room-protocol";

describe("Canonical 10-slot pre-match P2P room", () => {
	it("assigns players into canonical s0..s9 slots, moves teams, and triggers ready", () => {
		const room = createRoomState("A7K9PQ", "host_1", false);
		expect(room.slots.length).toBe(10);
		expect(room.autoHost).toBe(false);

		assignPeerToFreeSlot(room, "host_1", "Host", "thorn", "sustained", "heal");
		assignPeerToFreeSlot(room, "peer_2", "Friend", "veyra", "tempo", "ignite");
		expect(allPlayersReady(room)).toBe(false);

		expect(movePeerToSlot(room, "peer_2", "s1")).toBe(true);
		expect(room.slots.find((s) => s.peerId === "peer_2")?.team).toBe("blue");

		setPeerReady(room, "host_1", true);
		setPeerReady(room, "peer_2", true);
		expect(allPlayersReady(room)).toBe(true);

		const participants = buildMatchParticipantsFromRoom(room);
		expect(participants.map((p) => p.id)).toEqual([
			"s0",
			"s1",
			"s2",
			"s3",
			"s4",
			"s5",
			"s6",
			"s7",
			"s8",
			"s9",
		]);
		expect(participants[1]?.specId).toBe("veyra");

		shuffleRoomTeams(room);
		expect(allPlayersReady(room)).toBe(false);
		appendRoomChat(room, "Host", "Привет!");
		expect(room.chat.length).toBe(1);
		removePeerFromRoom(room, "peer_2");
		expect(room.slots.filter((s) => s.peerId !== null).length).toBe(1);
	});

	it("normalizes relay base URLs cleanly and detects HTTP-only Yandex Functions", async () => {
		const { DEFAULT_RELAY_URL, normalizeRelayBaseUrl, supportsWsRelay } =
			await import("../src/shell/relay-config");
		expect(normalizeRelayBaseUrl("aether-rift.workers.dev/")).toBe(
			"https://aether-rift.workers.dev",
		);
		expect(normalizeRelayBaseUrl("https://relay.example.com///")).toBe(
			"https://relay.example.com",
		);
		expect(normalizeRelayBaseUrl("   ")).toBe("");
		expect(DEFAULT_RELAY_URL).toMatch(
			/^https:\/\/.*\.apigw\.yandexcloud\.net$/,
		);
		expect(supportsWsRelay(DEFAULT_RELAY_URL)).toBe(true);
		expect(
			supportsWsRelay("https://functions.yandexcloud.net/d4e1234567890"),
		).toBe(false);
		expect(supportsWsRelay("https://relay.example.com")).toBe(true);
	});
});
