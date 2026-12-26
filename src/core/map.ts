import type {
	BushZone,
	JungleAnchor,
	Lane,
	RectObstacle,
	Team,
	TowerState,
	Vec2,
} from "./types";

export const MAP_SIZE = 4000;
export const CHAMPION_RADIUS = 26;

export const FOUNTAINS: Readonly<
	Record<Team, { readonly pos: Vec2; readonly radius: number }>
> = {
	blue: { pos: { x: 240, y: 3760 }, radius: 240 },
	red: { pos: { x: 3760, y: 240 }, radius: 240 },
};

function mirrorPoint(p: Vec2): Vec2 {
	return { x: MAP_SIZE - p.x, y: MAP_SIZE - p.y };
}

function mirrorRect(
	id: string,
	x: number,
	y: number,
	w: number,
	h: number,
): RectObstacle {
	return { id, x: MAP_SIZE - (x + w), y: MAP_SIZE - (y + h), w, h };
}

const BLUE_SIDE_WALLS: readonly RectObstacle[] = [
	{ id: "w_top_outer_b", x: 520, y: 1200, w: 220, h: 720 },
	{ id: "w_top_inner_b", x: 960, y: 2150, w: 320, h: 240 },
	{ id: "w_mid_nw_b", x: 1120, y: 1520, w: 260, h: 240 },
	{ id: "w_bot_inner_b", x: 1620, y: 2820, w: 260, h: 320 },
	{ id: "w_bot_outer_b", x: 2060, y: 3260, w: 720, h: 220 },
	{ id: "w_mid_se_b", x: 2240, y: 2440, w: 260, h: 240 },
];

export const MAP_WALLS: readonly RectObstacle[] = [
	...BLUE_SIDE_WALLS,
	...BLUE_SIDE_WALLS.map((r) => mirrorRect(`${r.id}_m`, r.x, r.y, r.w, r.h)),
];

const BLUE_BUSHES: readonly BushZone[] = [
	{ id: "b_top_lane_b", x: 300, y: 1750, radius: 75 },
	{ id: "b_mid_river_b", x: 1720, y: 2280, radius: 70 },
	{ id: "b_bot_lane_b", x: 2250, y: 3700, radius: 75 },
	{ id: "b_jungle_nw_b", x: 1020, y: 2560, radius: 70 },
	{ id: "b_jungle_se_b", x: 2560, y: 2980, radius: 70 },
];

export const MAP_BUSHES: readonly BushZone[] = [
	...BLUE_BUSHES,
	...BLUE_BUSHES.map((b) => {
		const m = mirrorPoint({ x: b.x, y: b.y });
		return { id: `${b.id}_m`, x: m.x, y: m.y, radius: b.radius };
	}),
];

export const JUNGLE_ANCHORS: readonly JungleAnchor[] = [
	{
		id: "blue_buff_blue",
		kind: "blue_buff",
		team: "blue",
		pos: { x: 1180, y: 2040 },
	},
	{
		id: "red_buff_blue",
		kind: "red_buff",
		team: "blue",
		pos: { x: 2140, y: 2960 },
	},
	{
		id: "blue_buff_red",
		kind: "blue_buff",
		team: "red",
		pos: mirrorPoint({ x: 1180, y: 2040 }),
	},
	{
		id: "red_buff_red",
		kind: "red_buff",
		team: "red",
		pos: mirrorPoint({ x: 2140, y: 2960 }),
	},
	{
		id: "void_pit",
		kind: "void_pit",
		team: "neutral",
		pos: { x: 1220, y: 1220 },
	},
	{
		id: "dragon_pit",
		kind: "dragon_pit",
		team: "neutral",
		pos: { x: 2780, y: 2780 },
	},
];

const BLUE_WAYPOINTS: Readonly<Record<Lane, readonly Vec2[]>> = {
	top: [
		{ x: 420, y: 3320 },
		{ x: 320, y: 2400 },
		{ x: 320, y: 1100 },
		{ x: 420, y: 420 },
		{ x: 1100, y: 320 },
		{ x: 2400, y: 320 },
		{ x: 3440, y: 560 },
	],
	mid: [
		{ x: 760, y: 3240 },
		{ x: 1450, y: 2550 },
		{ x: 2000, y: 2000 },
		{ x: 2550, y: 1450 },
		{ x: 3440, y: 560 },
	],
	bot: [
		{ x: 680, y: 3580 },
		{ x: 1600, y: 3680 },
		{ x: 2900, y: 3680 },
		{ x: 3580, y: 3580 },
		{ x: 3680, y: 2900 },
		{ x: 3680, y: 1600 },
		{ x: 3440, y: 560 },
	],
};

export const LANE_WAYPOINTS: Readonly<
	Record<Team, Readonly<Record<Lane, readonly Vec2[]>>>
> = {
	blue: BLUE_WAYPOINTS,
	red: {
		top: [...BLUE_WAYPOINTS.top]
			.reverse()
			.map((_, i, arr) => arr[i] ?? { x: 560, y: 3440 }),
		mid: [...BLUE_WAYPOINTS.mid]
			.reverse()
			.map((_, i, arr) => arr[i] ?? { x: 560, y: 3440 }),
		bot: [...BLUE_WAYPOINTS.bot]
			.reverse()
			.map((_, i, arr) => arr[i] ?? { x: 560, y: 3440 }),
	},
};

export function createInitialTowers(): TowerState[] {
	const blueSpecs: ReadonlyArray<{
		readonly lane: Lane | "nexus";
		readonly tier: 1 | 2 | 3 | 4;
		readonly pos: Vec2;
	}> = [
		{ lane: "top", tier: 1, pos: { x: 320, y: 1420 } },
		{ lane: "top", tier: 2, pos: { x: 320, y: 2340 } },
		{ lane: "top", tier: 3, pos: { x: 420, y: 3060 } },
		{ lane: "mid", tier: 1, pos: { x: 1520, y: 2480 } },
		{ lane: "mid", tier: 2, pos: { x: 1120, y: 2880 } },
		{ lane: "mid", tier: 3, pos: { x: 840, y: 3160 } },
		{ lane: "bot", tier: 1, pos: { x: 2580, y: 3680 } },
		{ lane: "bot", tier: 2, pos: { x: 1660, y: 3680 } },
		{ lane: "bot", tier: 3, pos: { x: 940, y: 3580 } },
		{ lane: "nexus", tier: 4, pos: { x: 560, y: 3440 } },
	];

	const makeTower = (
		team: Team,
		lane: Lane | "nexus",
		tier: 1 | 2 | 3 | 4,
		pos: Vec2,
	): TowerState => {
		const maxHp =
			tier === 4 ? 3600 : tier === 3 ? 2800 : tier === 2 ? 2500 : 2200;
		return {
			id: `tower_${team}_${lane}_${tier}`,
			team,
			lane,
			tier,
			pos,
			hp: maxHp,
			maxHp,
			ad: tier === 4 ? 220 : 185,
			attackRange: tier === 4 ? 420 : 380,
			radius: tier === 4 ? 64 : 44,
			attackCooldown: 0,
			targetId: null,
			consecutiveHits: 0,
			platesRemaining: tier === 1 ? 3 : 0,
			destroyed: false,
			respawnTimer: 0,
			nonAttackingRespawn: false,
			shield: 0,
			shieldRemaining: 0,
		};
	};

	const result: TowerState[] = [];
	for (const spec of blueSpecs) {
		result.push(makeTower("blue", spec.lane, spec.tier, spec.pos));
		result.push(makeTower("red", spec.lane, spec.tier, mirrorPoint(spec.pos)));
	}
	return result;
}

export function toClientCoords(worldPos: Vec2, viewerTeam: Team): Vec2 {
	if (viewerTeam === "blue") {
		return worldPos;
	}
	return mirrorPoint(worldPos);
}

export function toWorldCoords(clientPos: Vec2, viewerTeam: Team): Vec2 {
	if (viewerTeam === "blue") {
		return clientPos;
	}
	return mirrorPoint(clientPos);
}

export function toWorldDir(clientDir: Vec2, viewerTeam: Team): Vec2 {
	if (viewerTeam === "blue") {
		return clientDir;
	}
	return { x: -clientDir.x, y: -clientDir.y };
}

export function dist(a: Vec2, b: Vec2): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalize(v: Vec2): Vec2 {
	const len = Math.hypot(v.x, v.y);
	if (len <= 1e-6) {
		return { x: 0, y: 0 };
	}
	return { x: v.x / len, y: v.y / len };
}
