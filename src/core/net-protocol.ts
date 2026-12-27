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
	isWardRevealedToTeam,
	type VisionState,
} from "./vision";

export const PROTO_VERSION = 4;
const PACKET_INPUT = 1;
const PACKET_SNAPSHOT = 2;
const STATUS_TYPES = [
	"stun",
	"root",
	"slow",
	"silence",
	"knockback",
	"stasis",
] as const;
const BUFF_KINDS = [
	"shield",
	"move_speed",
	"attack_speed",
	"armor_mr",
	"grievous_wounds",
	"fountain_recall_regen",
	"bonus_on_hit",
] as const;
const ABILITY_FX_KINDS = [
	"volley",
	"cleave",
	"dash_trail",
	"bolt_beam",
	"spin_vortex",
	"aura_ring",
] as const;
const DRAGON_ELEMENTS = [
	"dragon_fire",
	"dragon_earth",
	"dragon_ocean",
] as const;
const EVENT_KINDS = [
	"kill",
	"first_blood",
	"tower_plate",
	"tower_destroyed",
	"nexus_shield",
	"match_end",
] as const;
const TRINKET_KINDS = ["ward", "control_ward", "sweeper"] as const;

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
	readonly xp: number;
	readonly gold: number;
	readonly ad: number;
	readonly ap: number;
	readonly armor: number;
	readonly mr: number;
	readonly moveSpeed: number;
	readonly skillPoints: number;
	readonly abilityLevels: Record<AbilitySlot, number>;
	readonly abilityCooldowns: Record<AbilitySlot, number>;
	readonly summonerCooldowns: [number, number];
	readonly kills: number;
	readonly deaths: number;
	readonly assists: number;
	readonly cs: number;
	readonly deadTimer: number;
	readonly recallRemaining: number;
	readonly statuses: Array<{
		readonly type: (typeof STATUS_TYPES)[number];
		readonly remaining: number;
	}>;
	readonly buffs: Array<{
		readonly kind: (typeof BUFF_KINDS)[number];
		readonly remaining: number;
		readonly value: number;
	}>;
	readonly ownedItems: string[];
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
	readonly dir: Vec2;
	readonly width: number;
	readonly color?: string;
}

interface SnapshotZone {
	readonly team: Team;
	readonly pos: Vec2;
	readonly radius: number;
	readonly color?: string;
}

interface SnapshotAbilityFx {
	readonly kind: (typeof ABILITY_FX_KINDS)[number];
	readonly from: Vec2;
	readonly to: Vec2;
	readonly dir: Vec2;
	readonly radius: number;
	readonly color: string;
	readonly accent: string;
	readonly remaining: number;
	readonly maxLife: number;
}

interface SnapshotWard {
	readonly id: number;
	readonly team: Team;
	readonly kind: "ward" | "control_ward";
	readonly pos: Vec2;
	readonly hp: number;
	readonly remaining: number;
	readonly disabled: boolean;
}

interface SnapshotTeamBuff {
	readonly dragonsKilled: number;
	readonly dragonElements: Array<(typeof DRAGON_ELEMENTS)[number]>;
	readonly elderRemaining: number;
	readonly lordRemaining: number;
}

interface SnapshotChampBuff {
	readonly id: string;
	readonly red: number;
	readonly blue: number;
	readonly evolvedRed: boolean;
	readonly evolvedBlue: boolean;
}

interface SnapshotTrinket {
	readonly id: string;
	readonly kind: (typeof TRINKET_KINDS)[number];
	readonly charges: number;
	readonly recharge: number;
	readonly controlCd: number;
	readonly sweeperCd: number;
}

interface SnapshotEvent {
	readonly time: number;
	readonly kind: (typeof EVENT_KINDS)[number];
	readonly actorId?: string;
	readonly targetId?: string;
	readonly team?: Team;
	readonly value?: number;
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
	readonly abilityFx: SnapshotAbilityFx[];
	readonly monsters: SnapshotMonster[];
	readonly plants: SnapshotPlant[];
	readonly wards: SnapshotWard[];
	readonly teamBuffs: Record<Team, SnapshotTeamBuff>;
	readonly champBuffs: SnapshotChampBuff[];
	readonly ramCharges: Array<{ readonly id: string; readonly rem: number }>;
	readonly trinkets: SnapshotTrinket[];
	readonly events: SnapshotEvent[];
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
	ownedItemsMap: Readonly<Record<string, readonly string[]>> = {},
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
		w.u16(c.xp);
		w.u16(c.gold);
		w.u16(c.ad);
		w.u16(c.ap);
		w.u16(c.armor);
		w.u16(c.mr);
		w.u16(c.moveSpeed);
		w.u8(c.skillPoints);
		w.u8((c.abilityLevels.q & 15) | ((c.abilityLevels.w & 15) << 4));
		w.u8((c.abilityLevels.e & 15) | ((c.abilityLevels.r & 15) << 4));
		w.u8(Math.min(255, Math.round(c.abilityCooldowns.q * 4)));
		w.u8(Math.min(255, Math.round(c.abilityCooldowns.w * 4)));
		w.u8(Math.min(255, Math.round(c.abilityCooldowns.e * 4)));
		w.u8(Math.min(255, Math.round(c.abilityCooldowns.r * 4)));
		w.u8(Math.min(255, Math.round(c.summonerCooldowns[0])));
		w.u8(Math.min(255, Math.round(c.summonerCooldowns[1])));
		w.u8(c.kills);
		w.u8(c.deaths);
		w.u8(c.assists);
		w.u16(c.cs);
		w.u8(Math.min(255, Math.round(c.deadTimer * 4)));
		w.u8(Math.min(255, Math.round(c.recallRemaining * 20)));
		const sts = c.statuses.slice(0, 6);
		w.u8(sts.length);
		for (const st of sts) {
			w.u8(Math.max(0, STATUS_TYPES.indexOf(st.type)));
			w.u8(Math.min(255, Math.round(st.remaining * 10)));
		}
		const bfs = c.buffs.slice(0, 8);
		w.u8(bfs.length);
		for (const bf of bfs) {
			w.u8(Math.max(0, BUFF_KINDS.indexOf(bf.kind)));
			w.u8(Math.min(255, Math.round(bf.remaining * 10)));
			w.u16(Math.round(bf.value));
		}
		const items = (ownedItemsMap[c.id] ?? []).slice(0, 6);
		w.u8(items.length);
		for (const id of items) {
			w.str(id);
		}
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
		w.i8(qDir(p.dir.x));
		w.i8(qDir(p.dir.y));
		w.u8(Math.min(255, Math.round(p.width)));
		w.str(p.color ?? "");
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
		w.str(z.color ?? "");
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

	const visAfx = state.abilityFx.slice(0, 24);
	w.u8(visAfx.length);
	for (const afx of visAfx) {
		w.u8(Math.max(0, ABILITY_FX_KINDS.indexOf(afx.kind)));
		w.u16(qCoord(afx.from.x));
		w.u16(qCoord(afx.from.y));
		w.u16(qCoord(afx.to.x));
		w.u16(qCoord(afx.to.y));
		w.i8(qDir(afx.dir.x));
		w.i8(qDir(afx.dir.y));
		w.u16(Math.round(afx.radius));
		w.str(afx.color);
		w.str(afx.accent);
		w.u8(Math.min(255, Math.round(afx.remaining * 255)));
		w.u8(Math.max(1, Math.min(255, Math.round(afx.maxLife * 255))));
	}

	const visWards = vision.wards
		.filter(
			(wd) =>
				wd.remaining > 0 &&
				wd.hp > 0 &&
				isWardRevealedToTeam(state, vision, wd, viewerTeam),
		)
		.slice(0, 24);
	w.u8(visWards.length);
	for (const wd of visWards) {
		w.u16(wd.id);
		w.u8(
			(wd.team === "blue" ? 0 : 1) |
				(wd.kind === "control_ward" ? 2 : 0) |
				(wd.disabledUntil > state.time ? 4 : 0),
		);
		w.u16(qCoord(wd.pos.x));
		w.u16(qCoord(wd.pos.y));
		w.u8(Math.min(255, wd.hp));
		w.u8(
			Number.isFinite(wd.remaining)
				? Math.min(254, Math.round(wd.remaining))
				: 255,
		);
	}

	for (const t of ["blue", "red"] as const) {
		const tb = world.teamBuffs[t];
		w.u8(Math.min(255, tb.dragonsKilled));
		const els = tb.dragonElements.slice(0, 6);
		w.u8(els.length);
		for (const el of els) {
			w.u8(Math.max(0, DRAGON_ELEMENTS.indexOf(el)));
		}
		w.u8(Math.min(255, Math.round(tb.elderRemaining)));
		w.u8(Math.min(255, Math.round(tb.lordRemaining)));
	}

	const activeCb = Object.entries(world.champBuffs).filter(
		([, b]) => b.red > 0 || b.blue > 0,
	);
	w.u8(Math.min(255, activeCb.length));
	for (const [id, b] of activeCb.slice(0, 20)) {
		w.str(id);
		w.u8(Math.min(255, Math.round(b.red)));
		w.u8(Math.min(255, Math.round(b.blue)));
		w.u8((b.evolvedRed ? 1 : 0) | (b.evolvedBlue ? 2 : 0));
	}

	const activeRams = Object.entries(world.ramCharges).filter(([, v]) => v > 0);
	w.u8(Math.min(255, activeRams.length));
	for (const [id, rem] of activeRams.slice(0, 10)) {
		w.str(id);
		w.u8(Math.min(255, Math.round(rem)));
	}

	const allyChamps = state.champions.filter((c) => c.team === viewerTeam);
	w.u8(Math.min(255, allyChamps.length));
	for (const c of allyChamps.slice(0, 10)) {
		w.str(c.id);
		const tk = vision.trinkets[c.id] ?? "ward";
		w.u8(Math.max(0, TRINKET_KINDS.indexOf(tk)));
		const wc = vision.wardCharges[c.id] ?? { charges: 2, recharge: 0 };
		w.u8(Math.min(255, wc.charges));
		w.u8(Math.min(255, Math.round(wc.recharge)));
		w.u8(Math.min(255, Math.round(vision.controlCd[c.id] ?? 0)));
		w.u8(Math.min(255, Math.round(vision.sweeperCd[c.id] ?? 0)));
	}

	const recentEv = state.events
		.filter((ev) => state.time - ev.time <= 3.5)
		.slice(-6);
	w.u8(recentEv.length);
	for (const ev of recentEv) {
		w.f32(ev.time);
		w.u8(Math.max(0, EVENT_KINDS.indexOf(ev.kind)));
		w.str(ev.actorId ?? "");
		w.str(ev.targetId ?? "");
		w.u8(ev.team === "blue" ? 1 : ev.team === "red" ? 2 : 0);
		w.u16(Math.round(ev.value ?? 0));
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
		const id = r.str();
		const team = r.u8() === 0 ? "blue" : "red";
		const pos = { x: uqCoord(r.u16()), y: uqCoord(r.u16()) };
		const facing = { x: uqDir(r.i8()), y: uqDir(r.i8()) };
		const hp = r.u16();
		const maxHp = r.u16();
		const mana = r.u16();
		const maxMana = r.u16();
		const level = r.u8();
		const xp = r.u16();
		const gold = r.u16();
		const ad = r.u16();
		const ap = r.u16();
		const armor = r.u16();
		const mr = r.u16();
		const moveSpeed = r.u16();
		const skillPoints = r.u8();
		const qw = r.u8();
		const er = r.u8();
		const abilityLevels: Record<AbilitySlot, number> = {
			q: qw & 15,
			w: (qw >> 4) & 15,
			e: er & 15,
			r: (er >> 4) & 15,
		};
		const abilityCooldowns: Record<AbilitySlot, number> = {
			q: r.u8() / 4,
			w: r.u8() / 4,
			e: r.u8() / 4,
			r: r.u8() / 4,
		};
		const summonerCooldowns: [number, number] = [r.u8(), r.u8()];
		const kills = r.u8();
		const deaths = r.u8();
		const assists = r.u8();
		const cs = r.u16();
		const deadTimer = r.u8() / 4;
		const recallRemaining = r.u8() / 20;
		const stCount = r.u8();
		const statuses: SnapshotChampion["statuses"] = [];
		for (let j = 0; j < stCount; j += 1) {
			statuses.push({
				type: STATUS_TYPES[r.u8()] ?? "slow",
				remaining: r.u8() / 10,
			});
		}
		const bfCount = r.u8();
		const buffs: SnapshotChampion["buffs"] = [];
		for (let j = 0; j < bfCount; j += 1) {
			buffs.push({
				kind: BUFF_KINDS[r.u8()] ?? "shield",
				remaining: r.u8() / 10,
				value: r.u16(),
			});
		}
		const itemCount = r.u8();
		const ownedItems: string[] = [];
		for (let j = 0; j < itemCount; j += 1) {
			ownedItems.push(r.str());
		}
		champions.push({
			id,
			team,
			pos,
			facing,
			hp,
			maxHp,
			mana,
			maxMana,
			level,
			xp,
			gold,
			ad,
			ap,
			armor,
			mr,
			moveSpeed,
			skillPoints,
			abilityLevels,
			abilityCooldowns,
			summonerCooldowns,
			kills,
			deaths,
			assists,
			cs,
			deadTimer,
			recallRemaining,
			statuses,
			buffs,
			ownedItems,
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
		const team = r.u8() === 0 ? "blue" : "red";
		const pos = { x: uqCoord(r.u16()), y: uqCoord(r.u16()) };
		const dir = { x: uqDir(r.i8()), y: uqDir(r.i8()) };
		const width = r.u8();
		const color = r.str();
		projectiles.push({ team, pos, dir, width, color: color || undefined });
	}

	const zoneCount = r.u8();
	const zones: SnapshotZone[] = [];
	for (let i = 0; i < zoneCount; i += 1) {
		const team = r.u8() === 0 ? "blue" : "red";
		const pos = { x: uqCoord(r.u16()), y: uqCoord(r.u16()) };
		const radius = r.u16();
		const color = r.str();
		zones.push({ team, pos, radius, color: color || undefined });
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

	const afxCount = r.u8();
	const abilityFx: SnapshotAbilityFx[] = [];
	for (let i = 0; i < afxCount; i += 1) {
		abilityFx.push({
			kind: ABILITY_FX_KINDS[r.u8()] ?? "aura_ring",
			from: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			to: { x: uqCoord(r.u16()), y: uqCoord(r.u16()) },
			dir: { x: uqDir(r.i8()), y: uqDir(r.i8()) },
			radius: r.u16(),
			color: r.str(),
			accent: r.str(),
			remaining: r.u8() / 255,
			maxLife: r.u8() / 255,
		});
	}

	const wardCount = r.u8();
	const wards: SnapshotWard[] = [];
	for (let i = 0; i < wardCount; i += 1) {
		const id = r.u16();
		const flags = r.u8();
		const pos = { x: uqCoord(r.u16()), y: uqCoord(r.u16()) };
		const hp = r.u8();
		const remRaw = r.u8();
		wards.push({
			id,
			team: (flags & 1) === 0 ? "blue" : "red",
			kind: (flags & 2) !== 0 ? "control_ward" : "ward",
			disabled: (flags & 4) !== 0,
			pos,
			hp,
			remaining: remRaw === 255 ? Number.POSITIVE_INFINITY : remRaw,
		});
	}

	const readTeamBuff = (): SnapshotTeamBuff => {
		const dragonsKilled = r.u8();
		const elCount = r.u8();
		const dragonElements: SnapshotTeamBuff["dragonElements"] = [];
		for (let i = 0; i < elCount; i += 1) {
			dragonElements.push(DRAGON_ELEMENTS[r.u8()] ?? "dragon_fire");
		}
		return {
			dragonsKilled,
			dragonElements,
			elderRemaining: r.u8(),
			lordRemaining: r.u8(),
		};
	};
	const teamBuffs: Record<Team, SnapshotTeamBuff> = {
		blue: readTeamBuff(),
		red: readTeamBuff(),
	};

	const cbCount = r.u8();
	const champBuffs: SnapshotChampBuff[] = [];
	for (let i = 0; i < cbCount; i += 1) {
		const id = r.str();
		const red = r.u8();
		const blue = r.u8();
		const flags = r.u8();
		champBuffs.push({
			id,
			red,
			blue,
			evolvedRed: (flags & 1) !== 0,
			evolvedBlue: (flags & 2) !== 0,
		});
	}

	const ramCount = r.u8();
	const ramCharges: Array<{ readonly id: string; readonly rem: number }> = [];
	for (let i = 0; i < ramCount; i += 1) {
		ramCharges.push({ id: r.str(), rem: r.u8() });
	}

	const tkCount = r.u8();
	const trinkets: SnapshotTrinket[] = [];
	for (let i = 0; i < tkCount; i += 1) {
		trinkets.push({
			id: r.str(),
			kind: TRINKET_KINDS[r.u8()] ?? "ward",
			charges: r.u8(),
			recharge: r.u8(),
			controlCd: r.u8(),
			sweeperCd: r.u8(),
		});
	}

	const evCount = r.u8();
	const events: SnapshotEvent[] = [];
	for (let i = 0; i < evCount; i += 1) {
		const evTime = r.f32();
		const evKind = EVENT_KINDS[r.u8()] ?? "kill";
		const actorRaw = r.str();
		const targetRaw = r.str();
		const teamByte = r.u8();
		const value = r.u16();
		events.push({
			time: evTime,
			kind: evKind,
			actorId: actorRaw || undefined,
			targetId: targetRaw || undefined,
			team: teamByte === 1 ? "blue" : teamByte === 2 ? "red" : undefined,
			value: value > 0 ? value : undefined,
		});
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
		abilityFx,
		monsters,
		plants,
		wards,
		teamBuffs,
		champBuffs,
		ramCharges,
		trinkets,
		events,
	};
}

export function applySnapshotToState(
	state: GameState,
	world: WorldState,
	snap: DecodedSnapshot,
	vision?: VisionState,
	ownedItemsOut?: Record<string, string[]>,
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
			target.xp = sc.xp;
			target.gold = sc.gold;
			target.ad = sc.ad;
			target.ap = sc.ap;
			target.armor = sc.armor;
			target.mr = sc.mr;
			target.moveSpeed = sc.moveSpeed;
			target.skillPoints = sc.skillPoints;
			target.abilityLevels = { ...sc.abilityLevels };
			target.abilityCooldowns = { ...sc.abilityCooldowns };
			target.summonerCooldowns = [...sc.summonerCooldowns];
			target.kills = sc.kills;
			target.deaths = sc.deaths;
			target.assists = sc.assists;
			target.cs = sc.cs;
			target.deadTimer = sc.deadTimer;
			target.recallRemaining = sc.recallRemaining;
			target.statuses = sc.statuses.map((s) => ({
				type: s.type,
				remaining: s.remaining,
				magnitude: 0.3,
			}));
			target.buffs = sc.buffs.map((b) => ({ ...b }));
		}
		if (ownedItemsOut) {
			ownedItemsOut[sc.id] = [...sc.ownedItems];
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
		dir: p.dir,
		speed: 0,
		maxRange: 0,
		width: p.width,
		color: p.color,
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
		color: z.color,
		remaining: 0.2,
		damage: 0,
		damageType: "magic",
	}));

	state.attackFx = snap.attackFx.map((fx) => ({ ...fx }));
	state.abilityFx = snap.abilityFx.map((afx) => ({ ...afx }));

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

	for (const t of ["blue", "red"] as const) {
		world.teamBuffs[t] = {
			dragonsKilled: snap.teamBuffs[t].dragonsKilled,
			dragonElements: [...snap.teamBuffs[t].dragonElements],
			elderRemaining: snap.teamBuffs[t].elderRemaining,
			lordRemaining: snap.teamBuffs[t].lordRemaining,
		};
	}

	world.champBuffs = {};
	for (const cb of snap.champBuffs) {
		world.champBuffs[cb.id] = {
			red: cb.red,
			blue: cb.blue,
			evolvedRed: cb.evolvedRed,
			evolvedBlue: cb.evolvedBlue,
		};
	}

	world.ramCharges = {};
	for (const rc of snap.ramCharges) {
		world.ramCharges[rc.id] = rc.rem;
	}

	if (vision) {
		vision.wards = snap.wards.map((wd) => ({
			id: wd.id,
			ownerId: "",
			team: wd.team,
			kind: wd.kind,
			pos: wd.pos,
			radius: wd.kind === "control_ward" ? 620 : 560,
			hp: wd.hp,
			maxHp: 3,
			remaining: wd.remaining,
			disabledUntil: wd.disabled ? state.time + 2 : 0,
		}));
		for (const tk of snap.trinkets) {
			vision.trinkets[tk.id] = tk.kind;
			vision.wardCharges[tk.id] = {
				charges: tk.charges,
				recharge: tk.recharge,
			};
			vision.controlCd[tk.id] = tk.controlCd;
			vision.sweeperCd[tk.id] = tk.sweeperCd;
		}
	}

	for (const ev of snap.events) {
		const dup = state.events.some(
			(x) =>
				Math.abs(x.time - ev.time) < 0.05 &&
				x.kind === ev.kind &&
				x.actorId === ev.actorId &&
				x.targetId === ev.targetId,
		);
		if (!dup) {
			state.events.push({ ...ev });
		}
	}
}
