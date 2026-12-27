import { dist } from "./map";
import type {
	BushZone,
	ChampionState,
	GameState,
	MinionState,
	Team,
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

interface VisionWard {
	readonly id: number;
	readonly team: Team;
	readonly pos: Vec2;
	readonly radius: number;
	remaining: number;
}

export interface VisionState {
	pulses: VisionRevealPulse[];
	extraSources: VisionSource[];
	wards: VisionWard[];
	nextWardId: number;
	wardCharges: Record<string, { charges: number; recharge: number }>;
	sweeperCd: Record<string, number>;
	revealedChampionsUntil: Record<string, number>;
}

const CHAMP_VISION_RANGE = 680;
const MINION_VISION_RANGE = 380;
const TOWER_VISION_RANGE = 520;
const WARD_RADIUS = 560;
const WARD_DURATION = 90;
const SWEEPER_RADIUS = 480;
const SWEEPER_COOLDOWN = 45;

export function createVisionState(): VisionState {
	return {
		pulses: [],
		extraSources: [],
		wards: [],
		nextWardId: 1,
		wardCharges: {},
		sweeperCd: {},
		revealedChampionsUntil: {},
	};
}

export function placeWard(
	vision: VisionState,
	actor: ChampionState,
	pos: Vec2,
): boolean {
	if (actor.deadTimer > 0) {
		return false;
	}
	const entry = vision.wardCharges[actor.id] ?? { charges: 2, recharge: 0 };
	vision.wardCharges[actor.id] = entry;
	if (entry.charges <= 0) {
		return false;
	}
	entry.charges -= 1;
	if (entry.recharge <= 0) {
		entry.recharge = 45;
	}
	vision.wards.push({
		id: vision.nextWardId,
		team: actor.team,
		pos: { x: pos.x, y: pos.y },
		radius: WARD_RADIUS,
		remaining: WARD_DURATION,
	});
	vision.nextWardId += 1;
	return true;
}

export function useSweeper(vision: VisionState, actor: ChampionState): number {
	if (actor.deadTimer > 0 || (vision.sweeperCd[actor.id] ?? 0) > 0) {
		return 0;
	}
	vision.sweeperCd[actor.id] = SWEEPER_COOLDOWN;
	createVisionPulse(vision, actor.team, actor.pos, SWEEPER_RADIUS, 5.0);
	const before = vision.wards.length;
	vision.wards = vision.wards.filter(
		(w) => w.team === actor.team || dist(w.pos, actor.pos) > SWEEPER_RADIUS,
	);
	const destroyed = before - vision.wards.length;
	if (destroyed > 0) {
		actor.gold += destroyed * 30;
	}
	return destroyed;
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
export function tickVision(vision: VisionState, dt: number): void {
	for (const p of vision.pulses) {
		p.remaining -= dt;
	}
	vision.pulses = vision.pulses.filter((p) => p.remaining > 0);
	for (const s of vision.extraSources) {
		s.remaining -= dt;
	}
	vision.extraSources = vision.extraSources.filter((s) => s.remaining > 0);
	for (const w of vision.wards) {
		w.remaining -= dt;
	}
	vision.wards = vision.wards.filter((w) => w.remaining > 0);
	for (const id of Object.keys(vision.wardCharges)) {
		const e = vision.wardCharges[id];
		if (!e || e.charges >= 2) {
			continue;
		}
		e.recharge -= dt;
		if (e.recharge <= 0) {
			e.charges += 1;
			e.recharge = e.charges < 2 ? 45 : 0;
		}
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
