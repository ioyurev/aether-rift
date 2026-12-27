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

export interface VisionState {
	pulses: VisionRevealPulse[];
	extraSources: VisionSource[];
	revealedChampionsUntil: Record<string, number>;
}

const CHAMP_VISION_RANGE = 680;
const MINION_VISION_RANGE = 380;
const TOWER_VISION_RANGE = 520;

export function createVisionState(): VisionState {
	return {
		pulses: [],
		extraSources: [],
		revealedChampionsUntil: {},
	};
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
	return vision.pulses.some(
		(p) =>
			p.team === viewerTeam &&
			p.remaining > 0 &&
			dist(p.pos, target.pos) <= p.radius,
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
