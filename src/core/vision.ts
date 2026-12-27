import { dist } from "./map";
import type {
	BushZone,
	ChampionState,
	GameState,
	MinionState,
	Team,
	TrinketId,
	Vec2,
} from "./types";

interface VisionRevealPulse {
	readonly team: Team;
	readonly pos: Vec2;
	readonly radius: number;
	remaining: number;
}

interface VisionSource {
	readonly team: Team;
	readonly pos: Vec2;
	readonly radius: number;
	remaining: number;
}

export interface VisionWard {
	readonly id: number;
	readonly ownerId: string;
	readonly team: Team;
	readonly kind: "ward" | "control_ward";
	readonly pos: Vec2;
	readonly radius: number;
	hp: number;
	readonly maxHp: number;
	remaining: number;
	disabledUntil: number;
}

export interface VisionState {
	pulses: VisionRevealPulse[];
	extraSources: VisionSource[];
	wards: VisionWard[];
	nextWardId: number;
	trinkets: Record<string, TrinketId>;
	wardCharges: Record<string, { charges: number; recharge: number }>;
	controlCd: Record<string, number>;
	sweeperCd: Record<string, number>;
	sweeperActiveUntil: Record<string, number>;
	revealedChampionsUntil: Record<string, number>;
}

const CHAMP_VISION_RANGE = 680;
const MINION_VISION_RANGE = 380;
const TOWER_VISION_RANGE = 520;
const WARD_RADIUS = 560;
const WARD_DURATION = 90;
const CONTROL_WARD_RADIUS = 620;
const SWEEPER_RADIUS = 600;
const SWEEPER_DURATION = 10;
const SWEEPER_COOLDOWN = 75;

function getWardRechargeSec(matchTime: number): number {
	return matchTime >= 660 ? 110 : 120;
}

function getControlCooldownSec(matchTime: number): number {
	return matchTime >= 660 ? 90 : 100;
}

export function createVisionState(): VisionState {
	return {
		pulses: [],
		extraSources: [],
		wards: [],
		nextWardId: 1,
		trinkets: {},
		wardCharges: {},
		controlCd: {},
		sweeperCd: {},
		sweeperActiveUntil: {},
		revealedChampionsUntil: {},
	};
}

export function getChampionTrinket(
	vision: VisionState,
	championId: string,
): TrinketId {
	return vision.trinkets[championId] ?? "ward";
}

export function setChampionTrinket(
	vision: VisionState,
	championId: string,
	trinket: TrinketId,
): void {
	vision.trinkets[championId] = trinket;
}

function getTrinketCooldownRatio(
	vision: VisionState,
	championId: string,
	trinket: TrinketId,
	matchTime: number,
): number {
	if (trinket === "ward") {
		const e = vision.wardCharges[championId];
		if (!e || e.charges >= 2) {
			return 0;
		}
		return Math.max(0, Math.min(1, e.recharge / getWardRechargeSec(matchTime)));
	}
	if (trinket === "control_ward") {
		return Math.max(
			0,
			Math.min(
				1,
				(vision.controlCd[championId] ?? 0) / getControlCooldownSec(matchTime),
			),
		);
	}
	return Math.max(
		0,
		Math.min(1, (vision.sweeperCd[championId] ?? 0) / SWEEPER_COOLDOWN),
	);
}

export function swapTrinketOnBase(
	vision: VisionState,
	championId: string,
	nextTrinket: TrinketId,
	matchTime: number,
): void {
	const prev = getChampionTrinket(vision, championId);
	if (prev === nextTrinket) {
		return;
	}
	const ratio = getTrinketCooldownRatio(vision, championId, prev, matchTime);
	vision.trinkets[championId] = nextTrinket;
	if (ratio <= 0) {
		return;
	}
	if (nextTrinket === "ward") {
		vision.wardCharges[championId] = {
			charges: 0,
			recharge: ratio * getWardRechargeSec(matchTime),
		};
	} else if (nextTrinket === "control_ward") {
		vision.controlCd[championId] = ratio * getControlCooldownSec(matchTime);
	} else {
		vision.sweeperCd[championId] = ratio * SWEEPER_COOLDOWN;
	}
}

export function isWardRevealedToTeam(
	state: GameState,
	vision: VisionState,
	ward: VisionWard,
	viewerTeam: Team,
): boolean {
	if (ward.team === viewerTeam || ward.kind === "control_ward") {
		return true;
	}
	for (const ally of vision.wards) {
		if (
			ally.team === viewerTeam &&
			ally.kind === "control_ward" &&
			ally.remaining > 0 &&
			dist(ally.pos, ward.pos) <= ally.radius
		) {
			return true;
		}
	}
	for (const c of state.champions) {
		if (
			c.team === viewerTeam &&
			c.deadTimer <= 0 &&
			(vision.sweeperActiveUntil[c.id] ?? 0) > state.time &&
			dist(c.pos, ward.pos) <= SWEEPER_RADIUS
		) {
			return true;
		}
	}
	return false;
}

export function placeWard(
	vision: VisionState,
	actor: ChampionState,
	pos: Vec2,
	matchTime = 0,
	kind: "ward" | "control_ward" = "ward",
): boolean {
	if (actor.deadTimer > 0) {
		return false;
	}
	if (kind === "control_ward") {
		if ((vision.controlCd[actor.id] ?? 0) > 0) {
			return false;
		}
		vision.controlCd[actor.id] = getControlCooldownSec(matchTime);
		// WR limit: 1 active Control Ward per player (oldest replaced)
		vision.wards = vision.wards.filter(
			(w) => !(w.ownerId === actor.id && w.kind === "control_ward"),
		);
		vision.wards.push({
			id: vision.nextWardId,
			ownerId: actor.id,
			team: actor.team,
			kind: "control_ward",
			pos: { x: pos.x, y: pos.y },
			radius: CONTROL_WARD_RADIUS,
			hp: 3,
			maxHp: 3,
			remaining: Number.POSITIVE_INFINITY,
			disabledUntil: 0,
		});
		vision.nextWardId += 1;
		return true;
	}

	const entry = vision.wardCharges[actor.id] ?? { charges: 2, recharge: 0 };
	vision.wardCharges[actor.id] = entry;
	if (entry.charges <= 0) {
		return false;
	}
	entry.charges -= 1;
	if (entry.recharge <= 0) {
		entry.recharge = getWardRechargeSec(matchTime);
	}
	// WR limit: 2 active Stealth Wards per player (oldest removed)
	const ownWards = vision.wards.filter(
		(w) => w.ownerId === actor.id && w.kind === "ward",
	);
	if (ownWards.length >= 2) {
		const oldest = ownWards[0];
		if (oldest) {
			vision.wards = vision.wards.filter((w) => w.id !== oldest.id);
		}
	}
	vision.wards.push({
		id: vision.nextWardId,
		ownerId: actor.id,
		team: actor.team,
		kind: "ward",
		pos: { x: pos.x, y: pos.y },
		radius: WARD_RADIUS,
		hp: 3,
		maxHp: 3,
		remaining: WARD_DURATION,
		disabledUntil: 0,
	});
	vision.nextWardId += 1;
	return true;
}

export function useSweeper(
	vision: VisionState,
	actor: ChampionState,
	matchTime = 0,
): number {
	if (actor.deadTimer > 0 || (vision.sweeperCd[actor.id] ?? 0) > 0) {
		return 0;
	}
	vision.sweeperCd[actor.id] = SWEEPER_COOLDOWN;
	vision.sweeperActiveUntil[actor.id] = matchTime + SWEEPER_DURATION;
	createVisionPulse(
		vision,
		actor.team,
		actor.pos,
		SWEEPER_RADIUS,
		SWEEPER_DURATION,
	);
	let exposed = 0;
	for (const w of vision.wards) {
		if (
			w.team !== actor.team &&
			w.kind === "ward" &&
			dist(w.pos, actor.pos) <= SWEEPER_RADIUS
		) {
			w.disabledUntil = Math.max(w.disabledUntil, matchTime + 4);
			exposed += 1;
		}
	}
	return exposed;
}

export function damageEnemyWard(
	vision: VisionState,
	ward: VisionWard,
	attacker: ChampionState,
): boolean {
	if (ward.team === attacker.team || ward.hp <= 0) {
		return false;
	}
	ward.hp -= 1;
	if (ward.hp > 0) {
		return false;
	}
	attacker.gold += ward.kind === "control_ward" ? 30 : 10;
	vision.wards = vision.wards.filter((w) => w.id !== ward.id);
	return true;
}

export function activateTrinket(
	vision: VisionState,
	actor: ChampionState,
	pos: Vec2,
	matchTime: number,
): boolean {
	const kind = getChampionTrinket(vision, actor.id);
	if (kind === "sweeper") {
		if ((vision.sweeperCd[actor.id] ?? 0) > 0 || actor.deadTimer > 0) {
			return false;
		}
		useSweeper(vision, actor, matchTime);
		return true;
	}
	return placeWard(vision, actor, pos, matchTime, kind);
}

export function createVisionPulse(
	vision: VisionState,
	team: Team,
	pos: Vec2,
	radius: number,
	duration = 4.0,
): void {
	vision.pulses.push({
		team,
		pos: { x: pos.x, y: pos.y },
		radius,
		remaining: duration,
	});
}

export function markChampionRevealed(
	vision: VisionState,
	championId: string,
	matchTime: number,
	duration = 2.0,
): void {
	vision.revealedChampionsUntil[championId] = Math.max(
		vision.revealedChampionsUntil[championId] ?? 0,
		matchTime + duration,
	);
}

/** @public */
export function tickVision(
	vision: VisionState,
	dt: number,
	matchTime = 0,
): void {
	for (const p of vision.pulses) {
		p.remaining -= dt;
	}
	vision.pulses = vision.pulses.filter((p) => p.remaining > 0);
	for (const s of vision.extraSources) {
		s.remaining -= dt;
	}
	vision.extraSources = vision.extraSources.filter((s) => s.remaining > 0);
	for (const w of vision.wards) {
		if (Number.isFinite(w.remaining)) {
			w.remaining -= dt;
		}
		if (w.kind === "ward" && w.disabledUntil <= matchTime) {
			for (const c of Object.keys(vision.sweeperActiveUntil)) {
				const until = vision.sweeperActiveUntil[c] ?? 0;
				if (until > matchTime) {
					w.disabledUntil = Math.max(w.disabledUntil, matchTime + 0.25);
				}
			}
		}
	}
	vision.wards = vision.wards.filter((w) => w.remaining > 0 && w.hp > 0);
	const rechargeSec = getWardRechargeSec(matchTime);
	for (const id of Object.keys(vision.wardCharges)) {
		const e = vision.wardCharges[id];
		if (!e || e.charges >= 2) {
			continue;
		}
		e.recharge -= dt;
		if (e.recharge <= 0) {
			e.charges += 1;
			e.recharge = e.charges < 2 ? rechargeSec : 0;
		}
	}
	for (const id of Object.keys(vision.controlCd)) {
		vision.controlCd[id] = Math.max(0, (vision.controlCd[id] ?? 0) - dt);
	}
	for (const id of Object.keys(vision.sweeperCd)) {
		vision.sweeperCd[id] = Math.max(0, (vision.sweeperCd[id] ?? 0) - dt);
	}
}

export function isInBush(
	pos: Vec2,
	bushes: readonly BushZone[],
): BushZone | null {
	for (const b of bushes) {
		if (dist(pos, { x: b.x, y: b.y }) <= b.radius) {
			return b;
		}
	}
	return null;
}

export function isPositionVisibleToTeam(
	state: GameState,
	vision: VisionState,
	pos: Vec2,
	viewerTeam: Team,
): boolean {
	for (const c of state.champions) {
		if (
			c.team === viewerTeam &&
			c.deadTimer <= 0 &&
			dist(c.pos, pos) <= CHAMP_VISION_RANGE
		) {
			return true;
		}
	}
	for (const m of state.minions) {
		if (
			m.team === viewerTeam &&
			m.hp > 0 &&
			dist(m.pos, pos) <= MINION_VISION_RANGE
		) {
			return true;
		}
	}
	for (const t of state.towers) {
		if (
			t.team === viewerTeam &&
			!t.destroyed &&
			dist(t.pos, pos) <= TOWER_VISION_RANGE
		) {
			return true;
		}
	}
	for (const src of vision.extraSources) {
		if (
			src.team === viewerTeam &&
			src.remaining > 0 &&
			dist(src.pos, pos) <= src.radius
		) {
			return true;
		}
	}
	for (const p of vision.pulses) {
		if (
			p.team === viewerTeam &&
			p.remaining > 0 &&
			dist(p.pos, pos) <= p.radius
		) {
			return true;
		}
	}
	for (const w of vision.wards) {
		if (
			w.team === viewerTeam &&
			w.remaining > 0 &&
			w.disabledUntil <= state.time &&
			dist(w.pos, pos) <= w.radius
		) {
			return true;
		}
	}
	return false;
}

export function isChampionVisibleToTeam(
	state: GameState,
	vision: VisionState,
	target: ChampionState,
	viewerTeam: Team,
	bushes: readonly BushZone[],
): boolean {
	if (target.team === viewerTeam) {
		return true;
	}
	if (target.deadTimer > 0) {
		return false;
	}
	if ((vision.revealedChampionsUntil[target.id] ?? 0) > state.time) {
		return true;
	}
	if (!isPositionVisibleToTeam(state, vision, target.pos, viewerTeam)) {
		return false;
	}
	const bush = isInBush(target.pos, bushes);
	if (!bush) {
		return true;
	}
	const bushCenter = { x: bush.x, y: bush.y };
	const allyInSameBush = state.champions.some(
		(c) =>
			c.team === viewerTeam &&
			c.deadTimer <= 0 &&
			dist(c.pos, bushCenter) <= bush.radius,
	);
	if (allyInSameBush) {
		return true;
	}
	if (
		vision.pulses.some(
			(p) =>
				p.team === viewerTeam &&
				p.remaining > 0 &&
				dist(p.pos, target.pos) <= p.radius,
		)
	) {
		return true;
	}
	return vision.wards.some(
		(w) =>
			w.team === viewerTeam &&
			w.remaining > 0 &&
			w.disabledUntil <= state.time &&
			dist(w.pos, bushCenter) <= bush.radius + 90,
	);
}

export function filterVisibleForTeam(
	state: GameState,
	vision: VisionState,
	viewerTeam: Team,
	bushes: readonly BushZone[],
): { champions: ChampionState[]; minions: MinionState[] } {
	return {
		champions: state.champions.filter((c) =>
			isChampionVisibleToTeam(state, vision, c, viewerTeam, bushes),
		),
		minions: state.minions.filter(
			(m) =>
				m.team === viewerTeam ||
				isPositionVisibleToTeam(state, vision, m.pos, viewerTeam),
		),
	};
}
