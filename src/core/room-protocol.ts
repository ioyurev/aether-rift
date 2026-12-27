import type { KeystoneId } from "./runes";
import type {
	MatchParticipantConfig,
	SummonerSpellId,
	Team,
	TrinketId,
} from "./types";

type Role = MatchParticipantConfig["role"];

const SLOT_ROLES: readonly Role[] = ["top", "jungle", "mid", "bot", "support"];

export interface RoomSlot {
	readonly slotId: string;
	readonly team: Team;
	readonly role: Role;
	peerId: string | null;
	nickname: string;
	specId: string;
	keystone: KeystoneId;
	spell2: SummonerSpellId;
	trinket?: TrinketId;
	ready: boolean;
	pingMs: number;
}

interface RoomChatMessage {
	readonly id: number;
	readonly sender: string;
	readonly text: string;
}

export interface RoomState {
	readonly code: string;
	hostPeerId: string;
	readonly autoHost: boolean;
	hostProtoVersion?: number;
	hostBuildHash?: string;
	versionMismatchPeers?: Record<string, string>;
	slots: RoomSlot[];
	chat: RoomChatMessage[];
	nextChatId: number;
	countdownSec: number | null;
	started: boolean;
}

const DEFAULT_SPECS: readonly string[] = [
	"thorn",
	"kaelin",
	"solaris",
	"veyra",
	"bastion",
];

export function createRoomState(
	code: string,
	hostPeerId: string,
	autoHost: boolean,
): RoomState {
	const slots: RoomSlot[] = [];
	for (let i = 0; i < 10; i += 1) {
		const team: Team = i < 5 ? "blue" : "red";
		const idx = i % 5;
		slots.push({
			slotId: `s${i}`,
			team,
			role: SLOT_ROLES[idx] ?? "mid",
			peerId: null,
			nickname: "Бот",
			specId: DEFAULT_SPECS[idx] ?? "thorn",
			keystone: "sustained",
			spell2: idx === 1 ? "smite" : "heal",
			trinket: "ward",
			ready: false,
			pingMs: 0,
		});
	}
	return {
		code,
		hostPeerId,
		autoHost,
		slots,
		chat: [],
		nextChatId: 1,
		countdownSec: null,
		started: false,
	};
}

export function assignPeerToFreeSlot(
	room: RoomState,
	peerId: string,
	nickname: string,
	specId: string,
	keystone: KeystoneId,
	spell2: SummonerSpellId,
	trinket: TrinketId = "ward",
): RoomSlot | null {
	const existing = room.slots.find((s) => s.peerId === peerId);
	if (existing) {
		existing.nickname = nickname;
		existing.specId = specId;
		existing.keystone = keystone;
		existing.spell2 = spell2;
		existing.trinket = trinket;
		return existing;
	}
	const blueCount = room.slots.filter(
		(s) => s.team === "blue" && s.peerId !== null,
	).length;
	const redCount = room.slots.filter(
		(s) => s.team === "red" && s.peerId !== null,
	).length;
	const preferredTeam: Team = blueCount <= redCount ? "blue" : "red";
	const free =
		room.slots.find((s) => s.team === preferredTeam && s.peerId === null) ??
		room.slots.find((s) => s.peerId === null);
	if (!free) {
		return null;
	}
	free.peerId = peerId;
	free.nickname = nickname.slice(0, 18) || "Игрок";
	free.specId = specId;
	free.keystone = keystone;
	free.spell2 = spell2;
	free.trinket = trinket;
	free.ready = false;
	return free;
}

export function movePeerToSlot(
	room: RoomState,
	peerId: string,
	targetSlotId: string,
): boolean {
	const current = room.slots.find((s) => s.peerId === peerId);
	const target = room.slots.find((s) => s.slotId === targetSlotId);
	if (!current || !target || target.peerId !== null) {
		return false;
	}
	target.peerId = current.peerId;
	target.nickname = current.nickname;
	target.specId = current.specId;
	target.keystone = current.keystone;
	target.spell2 = current.spell2;
	target.trinket = current.trinket;
	target.ready = false;
	target.pingMs = current.pingMs;

	current.peerId = null;
	current.nickname = "Бот";
	current.ready = false;
	current.pingMs = 0;
	room.countdownSec = null;
	return true;
}

export function removePeerFromRoom(room: RoomState, peerId: string): void {
	for (const s of room.slots) {
		if (s.peerId === peerId) {
			s.peerId = null;
			s.nickname = "Бот";
			s.ready = false;
			s.pingMs = 0;
		}
	}
	room.countdownSec = null;
}

export function setPeerReady(
	room: RoomState,
	peerId: string,
	ready: boolean,
): void {
	const slot = room.slots.find((s) => s.peerId === peerId);
	if (slot) {
		slot.ready = ready;
		if (!ready) {
			room.countdownSec = null;
		}
	}
}

export function allPlayersReady(room: RoomState): boolean {
	const humans = room.slots.filter((s) => s.peerId !== null);
	return humans.length >= 1 && humans.every((s) => s.ready);
}

export function shuffleRoomTeams(room: RoomState): void {
	const humans = room.slots
		.filter((s) => s.peerId !== null)
		.map((s) => ({ ...s }));
	for (const s of room.slots) {
		s.peerId = null;
		s.nickname = "Бот";
		s.ready = false;
		s.pingMs = 0;
	}
	for (let i = humans.length - 1; i > 0; i -= 1) {
		const j = Math.floor(Math.random() * (i + 1));
		const tmp = humans[i];
		const swap = humans[j];
		if (tmp && swap) {
			humans[i] = swap;
			humans[j] = tmp;
		}
	}
	for (let i = 0; i < humans.length; i += 1) {
		const h = humans[i];
		const team: Team = i % 2 === 0 ? "blue" : "red";
		const dest = room.slots.find((s) => s.team === team && s.peerId === null);
		if (h && dest) {
			dest.peerId = h.peerId;
			dest.nickname = h.nickname;
			dest.specId = h.specId;
			dest.keystone = h.keystone;
			dest.spell2 = h.spell2;
			dest.trinket = h.trinket;
			dest.pingMs = h.pingMs;
		}
	}
	room.countdownSec = null;
}

export function appendRoomChat(
	room: RoomState,
	sender: string,
	text: string,
): void {
	const clean = text.trim().slice(0, 160);
	if (!clean) {
		return;
	}
	room.chat.push({
		id: room.nextChatId,
		sender: sender.slice(0, 18),
		text: clean,
	});
	room.nextChatId += 1;
	if (room.chat.length > 24) {
		room.chat.splice(0, room.chat.length - 24);
	}
}

export function buildMatchParticipantsFromRoom(
	room: RoomState,
): MatchParticipantConfig[] {
	return room.slots.map((s) => ({
		id: s.slotId,
		specId: s.specId,
		team: s.team,
		role: s.role,
		keystone: s.keystone,
		trinket: s.trinket ?? "ward",
		summonerSpells: ["flash", s.spell2],
	}));
}
