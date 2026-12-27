import type { JungleMonster, WorldState } from "./jungle";
import { MAP_BUSHES, MAP_SIZE } from "./map";
import type {
	AbilitySlot,
	GameState,
	MinionState,
	PlayerCommand,
	Team,
	Vec2,
} from "./types";
import {
	filterVisibleForTeam,
	isPositionVisibleToTeam,
	type VisionState,
} from "./vision";

export const PROTO_VERSION = 3;
const PACKET_INPUT = 1;
const PACKET_SNAPSHOT = 2;

const ABILITY_SLOTS: readonly AbilitySlot[] = ["q", "w", "e", "r"];
const FOCUS_MODES: readonly NonNullable<PlayerCommand["focusPreference"]>[] = [
	"auto",
	"minion",
	"tower",
];
const MINION_KINDS: readonly MinionState["kind"][] = [
	"melee",
	"ranged",
	"cannon",
	"super",
];
const MONSTER_KINDS: readonly JungleMonster["kind"][] = [
	"blue_buff",
	"red_buff",
	"camp",
	"scuttler",
	"dragon_fire",
	"dragon_earth",
	"dragon_ocean",
	"elder_dragon",
	"void_ram",
	"rift_lord",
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
	readonly moveTarget?: Vec2;
	readonly attackPressed: boolean;
	readonly focusPreference: NonNullable<PlayerCommand["focusPreference"]>;
	readonly castSlot?: AbilitySlot;
	readonly castDir?: Vec2;
	readonly summonerIndex?: 0 | 1;
	readonly recall: boolean;
	readonly levelUpSlot?: AbilitySlot;
}

export function encodeClientInput(pkt: ClientInputPacket): ArrayBuffer {
	const buf = new ArrayBuffer(14);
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
	if (pkt.moveTarget) {
		flags |= 128;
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
	view.setUint16(10, pkt.moveTarget ? qCoord(pkt.moveTarget.x) : 0, true);
	view.setUint16(12, pkt.moveTarget ? qCoord(pkt.moveTarget.y) : 0, true);
	return buf;
}

export function decodeClientInput(buf: ArrayBuffer): ClientInputPacket {
	if (buf.byteLength < 14) {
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
	const hasMoveTarget = (flags & 128) !== 0;

	return {
		seq,
		moveDir: hasMove
			? { x: uqDir(view.getInt8(6)), y: uqDir(view.getInt8(7)) }
			: undefined,
		moveTarget: hasMoveTarget
			? {
					x: uqCoord(view.getUint16(10, true)),
					y: uqCoord(view.getUint16(12, true)),
				}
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
	readonly facing: Vec2;
	readonly hp: number;
	readonly maxHp: number;
	readonly mana: number;
	readonly maxMana: number;
	readonly level: number;
	readonly gold: number;
	readonly kills: number;
	readonly deaths: number;
	readonly assists: number;
	readonly cs: number;
	readonly deadTimer: number;
	readonly recallRemaining: number;
}

interface SnapshotMinion {
	readonly id: string;
	readonly team: Team;
	readonly kind: MinionState["kind"];
	readonly pos: Vec2;
	readonly hpRatio: number;
}

interface SnapshotTower {
	readonly id: string;
	readonly hpRatio: number;
	readonly plates: number;
	readonly destroyed: boolean;
	readonly shieldRatio: number;
	readonly targetId: string | null;
}

interface SnapshotProjectile {
	readonly team: Team;
	readonly pos: Vec2;
	readonly width: number;
}

interface SnapshotZone {
	readonly team: Team;
	readonly pos: Vec2;
	readonly radius: number;
}

interface SnapshotFx {
	readonly from: Vec2;
	readonly to: Vec2;
	readonly kind: "slash" | "bolt";
	readonly team: Team;
	readonly remaining: number;
	readonly maxLife: number;
}

interface SnapshotMonster {
	readonly id: string;
	readonly kind: JungleMonster["kind"];
	readonly pos: Vec2;
	readonly hpRatio: number;
	readonly alive: boolean;
}

interface SnapshotPlant {
	readonly id: string;
	readonly alive: boolean;
}

export interface DecodedSnapshot {
	readonly time: number;
	readonly phase: GameState["phase"];
	readonly winner: Team | null;
	readonly champions: SnapshotChampion[];
	readonly minions: SnapshotMinion[];
	readonly towers: SnapshotTower[];
	readonly projectiles: SnapshotProjectile[];
	readonly zones: SnapshotZone[];
	readonly attackFx: SnapshotFx[];
	readonly monsters: SnapshotMonster[];
	readonly plants: SnapshotPlant[];
}

class BinaryWriter {
	private bytes: number[] = [];

	u8(v: number): void {
		this.bytes.push(v & 0xff);
	}

	i8(v: number): void {
		this.bytes.push((v < 0 ? v + 256 : v) & 0xff);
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

	i8(): number {
		const v = this.view.getInt8(this.offset);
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
	world: WorldState,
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
		w.i8(qDir(c.facing.x));
		w.i8(qDir(c.facing.y));
		w.u16(c.hp);
		w.u16(c.maxHp);
		w.u16(c.mana);
		w.u16(c.maxMana);
		w.u8(c.level);
		w.u16(c.gold);
		w.u8(c.kills);
		w.u8(c.deaths);
		w.u8(c.assists);
		w.u16(c.cs);
		w.u8(Math.min(255, Math.round(c.deadTimer * 4)));
		w.u8(Math.min(255, Math.round(c.recallRemaining * 20)));
	}

	w.u16(visible.minions.length);
	for (const m of visible.minions) {
		w.str(m.id);
		const kIdx = Math.max(0, MINION_KINDS.indexOf(m.kind));
		w.u8((m.team === "blue" ? 0 : 1) | (kIdx << 1));
		w.u16(qCoord(m.pos.x));
		w.u16(qCoord(m.pos.y));
		w.u8(Math.round((m.hp / m.maxHp) * 255));
	}

	w.u8(state.towers.length);
	for (const t of state.towers) {
		w.str(t.id);
		w.u8(Math.round((t.hp / t.maxHp) * 255));
		w.u8(t.platesRemaining | (t.destroyed ? 128 : 0));
		w.u8(Math.round((t.shield / t.maxHp) * 255));
		w.str(t.targetId ?? "");
	}

	const visProj = state.projectiles.filter(
		(p) =>
			p.team === viewerTeam ||
			isPositionVisibleToTeam(state, vision, p.pos, viewerTeam),
	);
	w.u8(Math.min(255, visProj.length));
	for (const p of visProj.slice(0, 255)) {
		w.u8(p.team === "blue" ? 0 : 1);
		w.u16(qCoord(p.pos.x));
		w.u16(qCoord(p.pos.y));
		w.u8(Math.min(255, Math.round(p.width)));
	}

	const visZones = state.zones.filter(
		(z) =>
			z.team === viewerTeam ||
			isPositionVisibleToTeam(state, vision, z.pos, viewerTeam),
	);
	w.u8(Math.min(255, visZones.length));
	for (const z of visZones.slice(0, 255)) {
		w.u8(z.team === "blue" ? 0 : 1);
		w.u16(qCoord(z.pos.x));
		w.u16(qCoord(z.pos.y));
		w.u16(Math.round(z.radius));
	}

	const visFx = state.attackFx.slice(0, 60);
	w.u8(visFx.length);
	for (const fx of visFx) {
		w.u8((fx.team === "blue" ? 0 : 1) | (fx.kind === "bolt" ? 2 : 0));
		w.u16(qCoord(fx.from.x));
		w.u16(qCoord(fx.from.y));
		w.u16(qCoord(fx.to.x));
		w.u16(qCoord(fx.to.y));
		w.u8(Math.min(255, Math.round(fx.remaining * 255)));
		w.u8(Math.max(1, Math.min(255, Math.round(fx.maxLife * 255))));
	}

	w.u8(world.monsters.length);
	for (const jm of world.monsters) {
		w.str(jm.id);
		const mk = Math.max(0, MONSTER_KINDS.indexOf(jm.kind));
		w.u8((jm.alive ? 128 : 0) | (mk & 127));
		w.u16(qCoord(jm.pos.x));
		w.u16(qCoord(jm.pos.y));
		w.u8(Math.round((jm.hp / jm.maxHp) * 255));
	}

	w.u8(world.plants.length);
	for (const pl of world.plants) {
		w.str(pl.id);
		w.u8(pl.alive ? 1 : 0);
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
			facing: { x: uqDir(r.i8()), y: uqDir(r.i8()) },
			hp: r.u16(),
			maxHp: r.u16(),
			mana: r.u16(),
			maxMana: r.u16(),
			level: r.u8(),
			gold: r.u16(),
			kills: r.u8(),
			deaths: r.u8(),
			assists: r.u8(),
			cs: r.u16(),
			deadTimer: r.u8() / 4,
			recallRemaining: r.u8() / 20,
		});
	}

	const minionCount = r.u16();
	const minions: SnapshotMinion[] = [];
	for (let i = 0; i < minionCount; i += 1) {
		const id = r.str();
		const packed = r.u8();
		minions.push({
			id,
			team: (packed & 1) === 0 ? "blue" : "red",
			kind: MINION_KINDS[(packed >> 1) & 3] ?? "melee",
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
		const shieldRatio = r.u8() / 255;
		const targetRaw = r.str();
		towers.push({
			id,
			hpRatio,
			plates: packed & 127,
			destroyed: (packed & 128) !== 0,
			shieldRatio,
			targetId: targetRaw.length > 0 ? targetRaw : null,
		});
	}

	const projCount = r.u8();
	const projectiles: SnapshotProjectile[] = [];
	for (let i = 0; i < projCount; i += 1) {
		projectiles.push({
			team: r.u8() === 0 ? "blue" : "red",
			pos: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			width: r.u8(),
		});
	}

	const zoneCount = r.u8();
	const zones: SnapshotZone[] = [];
	for (let i = 0; i < zoneCount; i += 1) {
		zones.push({
			team: r.u8() === 0 ? "blue" : "red",
			pos: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			radius: r.u16(),
		});
	}

	const fxCount = r.u8();
	const attackFx: SnapshotFx[] = [];
	for (let i = 0; i < fxCount; i += 1) {
		const flags = r.u8();
		attackFx.push({
			team: (flags & 1) === 0 ? "blue" : "red",
			kind: (flags & 2) !== 0 ? "bolt" : "slash",
			from: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			to: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			remaining: r.u8() / 255,
			maxLife: r.u8() / 255,
		});
	}

	const monsterCount = r.u8();
	const monsters: SnapshotMonster[] = [];
	for (let i = 0; i < monsterCount; i += 1) {
		const id = r.str();
		const packed = r.u8();
		monsters.push({
			id,
			alive: (packed & 128) !== 0,
			kind: MONSTER_KINDS[packed & 127] ?? "scuttler",
			pos: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			hpRatio: r.u8() / 255,
		});
	}

	const plantCount = r.u8();
	const plants: SnapshotPlant[] = [];
	for (let i = 0; i < plantCount; i += 1) {
		plants.push({ id: r.str(), alive: r.u8() === 1 });
	}

	return {
		time,
		phase,
		winner,
		champions,
		minions,
		towers,
		projectiles,
		zones,
		attackFx,
		monsters,
		plants,
	};
}

export function applySnapshotToState(
	state: GameState,
	world: WorldState,
	snap: DecodedSnapshot,
): void {
	state.time = snap.time;
	state.phase = snap.phase;
	state.winner = snap.winner;

	for (const sc of snap.champions) {
		const target = state.champions.find((c) => c.id === sc.id);
		if (target) {
			target.pos = sc.pos;
			target.facing = sc.facing;
			target.hp = sc.hp;
			target.maxHp = sc.maxHp;
			target.mana = sc.mana;
			target.maxMana = sc.maxMana;
			target.level = sc.level;
			target.gold = sc.gold;
			target.kills = sc.kills;
			target.deaths = sc.deaths;
			target.assists = sc.assists;
			target.cs = sc.cs;
			target.deadTimer = sc.deadTimer;
			target.recallRemaining = sc.recallRemaining;
		}
	}

	state.minions = snap.minions.map((m) => ({
		id: m.id,
		team: m.team,
		lane: "mid",
		kind: m.kind,
		pos: m.pos,
		hp: Math.round(m.hpRatio * 400),
		maxHp: 400,
		ad: 0,
		attackRange: 0,
		moveSpeed: 0,
		radius: m.kind === "super" ? 24 : 18,
		waypointIndex: 0,
		attackCooldown: 0,
		goldValue: 0,
		xpValue: 0,
		firstWaveBoost: false,
	}));

	for (const st of snap.towers) {
		const t = state.towers.find((x) => x.id === st.id);
		if (t) {
			t.hp = st.hpRatio * t.maxHp;
			t.platesRemaining = st.plates;
			t.destroyed = st.destroyed;
			t.shield = st.shieldRatio * t.maxHp;
			t.targetId = st.targetId;
		}
	}

	state.projectiles = snap.projectiles.map((p, idx) => ({
		id: `sp_${idx}`,
		ownerId: "",
		team: p.team,
		pos: p.pos,
		origin: p.pos,
		dir: { x: 1, y: 0 },
		speed: 0,
		maxRange: 0,
		width: p.width,
		damage: 0,
		damageType: "magic",
		pierceLeft: 1,
		hitIds: [],
	}));

	state.zones = snap.zones.map((z, idx) => ({
		id: `sz_${idx}`,
		ownerId: "",
		team: z.team,
		pos: z.pos,
		radius: z.radius,
		remaining: 0.2,
		damage: 0,
		damageType: "magic",
	}));

	state.attackFx = snap.attackFx.map((fx) => ({ ...fx }));

	for (const sm of snap.monsters) {
		const jm = world.monsters.find((m) => m.id === sm.id);
		if (jm) {
			jm.kind = sm.kind;
			jm.pos = sm.pos;
			jm.hp = sm.hpRatio * jm.maxHp;
			jm.alive = sm.alive;
		}
	}

	for (const sp of snap.plants) {
		const pl = world.plants.find((p) => p.id === sp.id);
		if (pl) {
			pl.alive = sp.alive;
		}
	}
}
