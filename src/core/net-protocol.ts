import { MAP_BUSHES, MAP_SIZE } from "./map";
import type {
	AbilitySlot,
	GameState,
	PlayerCommand,
	Team,
	Vec2,
} from "./types";
import { filterVisibleForTeam, type VisionState } from "./vision";

export const PROTO_VERSION = 1;
const PACKET_INPUT = 1;
const PACKET_SNAPSHOT = 2;

const ABILITY_SLOTS: readonly AbilitySlot[] = ["q", "w", "e", "r"];
const FOCUS_MODES: readonly NonNullable<PlayerCommand["focusPreference"]>[] = [
	"auto",
	"minion",
	"tower",
];

const enc = new TextEncoder();
const dec = new TextDecoder();

function qCoord(val: number): number {
	return Math.max(0, Math.min(65535, Math.round((val / MAP_SIZE) * 65535)));
}

function uqCoord(q: number): number {
	return (q / 65535) * MAP_SIZE;
}

function qDir(val: number): number {
	return Math.max(-127, Math.min(127, Math.round(val * 127)));
}

function uqDir(q: number): number {
	return q / 127;
}

export interface ClientInputPacket {
	readonly seq: number;
	readonly moveDir?: Vec2;
	readonly attackPressed: boolean;
	readonly focusPreference: NonNullable<PlayerCommand["focusPreference"]>;
	readonly castSlot?: AbilitySlot;
	readonly castDir?: Vec2;
	readonly summonerIndex?: 0 | 1;
	readonly recall: boolean;
	readonly levelUpSlot?: AbilitySlot;
}

export function encodeClientInput(pkt: ClientInputPacket): ArrayBuffer {
	const buf = new ArrayBuffer(12);
	const view = new DataView(buf);
	view.setUint8(0, PROTO_VERSION);
	view.setUint8(1, PACKET_INPUT);
	view.setUint16(2, pkt.seq & 0xffff, true);

	let flags = 0;
	if (pkt.moveDir) {
		flags |= 1;
	}
	if (pkt.attackPressed) {
		flags |= 2;
	}
	if (pkt.recall) {
		flags |= 4;
	}
	if (pkt.castSlot) {
		flags |= 8;
	}
	if (pkt.summonerIndex !== undefined) {
		flags |= 16;
		if (pkt.summonerIndex === 1) {
			flags |= 32;
		}
	}
	if (pkt.levelUpSlot) {
		flags |= 64;
	}
	view.setUint8(4, flags);

	const focusIdx = FOCUS_MODES.indexOf(pkt.focusPreference);
	const castIdx = pkt.castSlot ? ABILITY_SLOTS.indexOf(pkt.castSlot) : 0;
	const lvlIdx = pkt.levelUpSlot ? ABILITY_SLOTS.indexOf(pkt.levelUpSlot) : 0;
	view.setUint8(
		5,
		(Math.max(0, focusIdx) & 3) |
			((Math.max(0, castIdx) & 3) << 2) |
			((Math.max(0, lvlIdx) & 3) << 4),
	);

	view.setInt8(6, pkt.moveDir ? qDir(pkt.moveDir.x) : 0);
	view.setInt8(7, pkt.moveDir ? qDir(pkt.moveDir.y) : 0);
	view.setInt8(8, pkt.castDir ? qDir(pkt.castDir.x) : 0);
	view.setInt8(9, pkt.castDir ? qDir(pkt.castDir.y) : 0);
	return buf;
}

export function decodeClientInput(buf: ArrayBuffer): ClientInputPacket {
	if (buf.byteLength < 10) {
		throw new Error("Input packet too short");
	}
	const view = new DataView(buf);
	const ver = view.getUint8(0);
	if (ver !== PROTO_VERSION) {
		throw new Error(`Protocol version mismatch: ${ver} !== ${PROTO_VERSION}`);
	}
	if (view.getUint8(1) !== PACKET_INPUT) {
		throw new Error("Unexpected packet type for ClientInput");
	}
	const seq = view.getUint16(2, true);
	const flags = view.getUint8(4);
	const packed = view.getUint8(5);
	const hasMove = (flags & 1) !== 0;
	const hasCast = (flags & 8) !== 0;
	const hasSummoner = (flags & 16) !== 0;
	const hasLevel = (flags & 64) !== 0;

	return {
		seq,
		moveDir: hasMove
			? { x: uqDir(view.getInt8(6)), y: uqDir(view.getInt8(7)) }
			: undefined,
		attackPressed: (flags & 2) !== 0,
		recall: (flags & 4) !== 0,
		focusPreference: FOCUS_MODES[packed & 3] ?? "auto",
		castSlot: hasCast ? ABILITY_SLOTS[(packed >> 2) & 3] : undefined,
		castDir:
			hasCast || hasSummoner
				? { x: uqDir(view.getInt8(8)), y: uqDir(view.getInt8(9)) }
				: undefined,
		summonerIndex: hasSummoner ? ((flags & 32) !== 0 ? 1 : 0) : undefined,
		levelUpSlot: hasLevel ? ABILITY_SLOTS[(packed >> 4) & 3] : undefined,
	};
}

interface SnapshotChampion {
	readonly id: string;
	readonly team: Team;
	readonly pos: Vec2;
	readonly hp: number;
	readonly maxHp: number;
	readonly mana: number;
	readonly maxMana: number;
	readonly level: number;
	readonly gold: number;
	readonly kills: number;
	readonly deaths: number;
}

interface SnapshotMinion {
	readonly id: string;
	readonly team: Team;
	readonly pos: Vec2;
	readonly hpRatio: number;
}

interface SnapshotTower {
	readonly id: string;
	readonly hpRatio: number;
	readonly plates: number;
	readonly destroyed: boolean;
}

export interface DecodedSnapshot {
	readonly time: number;
	readonly phase: GameState["phase"];
	readonly winner: Team | null;
	readonly champions: SnapshotChampion[];
	readonly minions: SnapshotMinion[];
	readonly towers: SnapshotTower[];
}

class BinaryWriter {
	private bytes: number[] = [];

	u8(v: number): void {
		this.bytes.push(v & 0xff);
	}

	u16(v: number): void {
		const c = Math.max(0, Math.min(65535, Math.round(v)));
		this.bytes.push(c & 0xff, (c >> 8) & 0xff);
	}

	f32(v: number): void {
		const tmp = new ArrayBuffer(4);
		new DataView(tmp).setFloat32(0, v, true);
		for (const b of new Uint8Array(tmp)) {
			this.bytes.push(b);
		}
	}

	str(s: string): void {
		const data = enc.encode(s).slice(0, 64);
		this.u8(data.length);
		for (const b of data) {
			this.bytes.push(b);
		}
	}

	toBuffer(): ArrayBuffer {
		return Uint8Array.from(this.bytes).buffer;
	}
}

class BinaryReader {
	private readonly view: DataView;
	private readonly arr: Uint8Array;
	private offset = 0;

	constructor(buf: ArrayBuffer) {
		this.view = new DataView(buf);
		this.arr = new Uint8Array(buf);
	}

	u8(): number {
		const v = this.view.getUint8(this.offset);
		this.offset += 1;
		return v;
	}

	u16(): number {
		const v = this.view.getUint16(this.offset, true);
		this.offset += 2;
		return v;
	}

	f32(): number {
		const v = this.view.getFloat32(this.offset, true);
		this.offset += 4;
		return v;
	}

	str(): string {
		const len = this.u8();
		const slice = this.arr.subarray(this.offset, this.offset + len);
		this.offset += len;
		return dec.decode(slice);
	}
}

export function encodeSnapshotForTeam(
	state: GameState,
	vision: VisionState,
	viewerTeam: Team,
): ArrayBuffer {
	const visible = filterVisibleForTeam(state, vision, viewerTeam, MAP_BUSHES);
	const w = new BinaryWriter();
	w.u8(PROTO_VERSION);
	w.u8(PACKET_SNAPSHOT);
	w.f32(state.time);
	w.u8(state.phase === "ended" ? 1 : 0);
	w.u8(state.winner === "blue" ? 1 : state.winner === "red" ? 2 : 0);

	w.u8(visible.champions.length);
	for (const c of visible.champions) {
		w.str(c.id);
		w.u8(c.team === "blue" ? 0 : 1);
		w.u16(qCoord(c.pos.x));
		w.u16(qCoord(c.pos.y));
		w.u16(c.hp);
		w.u16(c.maxHp);
		w.u16(c.mana);
		w.u16(c.maxMana);
		w.u8(c.level);
		w.u16(c.gold);
		w.u8(c.kills);
		w.u8(c.deaths);
	}

	w.u16(visible.minions.length);
	for (const m of visible.minions) {
		w.str(m.id);
		w.u8(m.team === "blue" ? 0 : 1);
		w.u16(qCoord(m.pos.x));
		w.u16(qCoord(m.pos.y));
		w.u8(Math.round((m.hp / m.maxHp) * 255));
	}

	w.u8(state.towers.length);
	for (const t of state.towers) {
		w.str(t.id);
		w.u8(Math.round((t.hp / t.maxHp) * 255));
		w.u8(t.platesRemaining | (t.destroyed ? 128 : 0));
	}
	return w.toBuffer();
}

export function decodeSnapshot(buf: ArrayBuffer): DecodedSnapshot {
	const r = new BinaryReader(buf);
	const ver = r.u8();
	if (ver !== PROTO_VERSION) {
		throw new Error(`Protocol version mismatch: ${ver} !== ${PROTO_VERSION}`);
	}
	if (r.u8() !== PACKET_SNAPSHOT) {
		throw new Error("Unexpected packet type for Snapshot");
	}
	const time = r.f32();
	const phase = r.u8() === 1 ? "ended" : "playing";
	const winByte = r.u8();
	const winner: Team | null =
		winByte === 1 ? "blue" : winByte === 2 ? "red" : null;

	const champCount = r.u8();
	const champions: SnapshotChampion[] = [];
	for (let i = 0; i < champCount; i += 1) {
		champions.push({
			id: r.str(),
			team: r.u8() === 0 ? "blue" : "red",
			pos: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			hp: r.u16(),
			maxHp: r.u16(),
			mana: r.u16(),
			maxMana: r.u16(),
			level: r.u8(),
			gold: r.u16(),
			kills: r.u8(),
			deaths: r.u8(),
		});
	}

	const minionCount = r.u16();
	const minions: SnapshotMinion[] = [];
	for (let i = 0; i < minionCount; i += 1) {
		minions.push({
			id: r.str(),
			team: r.u8() === 0 ? "blue" : "red",
			pos: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			hpRatio: r.u8() / 255,
		});
	}

	const towerCount = r.u8();
	const towers: SnapshotTower[] = [];
	for (let i = 0; i < towerCount; i += 1) {
		const id = r.str();
		const hpRatio = r.u8() / 255;
		const packed = r.u8();
		towers.push({
			id,
			hpRatio,
			plates: packed & 127,
			destroyed: (packed & 128) !== 0,
		});
	}
	return { time, phase, winner, champions, minions, towers };
}
