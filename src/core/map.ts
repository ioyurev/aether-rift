import type {
	BushZone,
	JungleAnchor,
	Lane,
	RectObstacle,
	Team,
	TowerState,
	Vec2,
} from "./types";

export const MAP_SCALE = 1.4;
export const MAP_SIZE = Math.round(4000 * MAP_SCALE);
export const CHAMPION_RADIUS = 26;

function sc(n: number): number {
	return Math.round(n * MAP_SCALE);
}

export const FOUNTAINS: Readonly<
	Record<Team, { readonly pos: Vec2; readonly radius: number }>
> = {
	blue: { pos: { x: sc(240), y: sc(3760) }, radius: sc(210) },
	red: { pos: { x: sc(3760), y: sc(240) }, radius: sc(210) },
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
	{ id: "w_top_outer_b", x: sc(520), y: sc(1200), w: sc(220), h: sc(720) },
	{ id: "w_top_inner_b", x: sc(960), y: sc(2150), w: sc(320), h: sc(240) },
	{ id: "w_mid_nw_b", x: sc(1120), y: sc(1520), w: sc(260), h: sc(240) },
	{ id: "w_bot_inner_b", x: sc(1620), y: sc(2820), w: sc(260), h: sc(320) },
	{ id: "w_bot_outer_b", x: sc(2060), y: sc(3260), w: sc(720), h: sc(220) },
	{ id: "w_mid_se_b", x: sc(2240), y: sc(2440), w: sc(260), h: sc(240) },
];

export const MAP_WALLS: readonly RectObstacle[] = [
	...BLUE_SIDE_WALLS,
	...BLUE_SIDE_WALLS.map((r) => mirrorRect(`${r.id}_m`, r.x, r.y, r.w, r.h)),
];

const BLUE_BUSHES: readonly BushZone[] = [
	{ id: "b_top_lane_b", x: sc(300), y: sc(1750), radius: sc(70) },
	{ id: "b_mid_river_b", x: sc(1720), y: sc(2280), radius: sc(66) },
	{ id: "b_bot_lane_b", x: sc(2250), y: sc(3700), radius: sc(70) },
	{ id: "b_jungle_nw_b", x: sc(1020), y: sc(2560), radius: sc(66) },
	{ id: "b_jungle_se_b", x: sc(2560), y: sc(2980), radius: sc(66) },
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
		pos: { x: sc(1180), y: sc(2040) },
	},
	{
		id: "red_buff_blue",
		kind: "red_buff",
		team: "blue",
		pos: { x: sc(2140), y: sc(2960) },
	},
	{
		id: "blue_buff_red",
		kind: "blue_buff",
		team: "red",
		pos: mirrorPoint({ x: sc(1180), y: sc(2040) }),
	},
	{
		id: "red_buff_red",
		kind: "red_buff",
		team: "red",
		pos: mirrorPoint({ x: sc(2140), y: sc(2960) }),
	},
	{
		id: "void_pit",
		kind: "void_pit",
		team: "neutral",
		pos: { x: sc(1220), y: sc(1220) },
	},
	{
		id: "dragon_pit",
		kind: "dragon_pit",
		team: "neutral",
		pos: { x: sc(2780), y: sc(2780) },
	},
];

const BLUE_WAYPOINTS: Readonly<Record<Lane, readonly Vec2[]>> = {
	top: [
		{ x: sc(420), y: sc(3320) },
		{ x: sc(320), y: sc(2400) },
		{ x: sc(320), y: sc(1100) },
		{ x: sc(420), y: sc(420) },
		{ x: sc(1100), y: sc(320) },
		{ x: sc(2400), y: sc(320) },
		{ x: sc(3440), y: sc(560) },
	],
	mid: [
		{ x: sc(760), y: sc(3240) },
		{ x: sc(1450), y: sc(2550) },
		{ x: sc(2000), y: sc(2000) },
		{ x: sc(2550), y: sc(1450) },
		{ x: sc(3440), y: sc(560) },
	],
	bot: [
		{ x: sc(680), y: sc(3580) },
		{ x: sc(1600), y: sc(3680) },
		{ x: sc(2900), y: sc(3680) },
		{ x: sc(3580), y: sc(3580) },
		{ x: sc(3680), y: sc(2900) },
		{ x: sc(3680), y: sc(1600) },
		{ x: sc(3440), y: sc(560) },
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
		{ lane: "top", tier: 1, pos: { x: sc(320), y: sc(1420) } },
		{ lane: "top", tier: 2, pos: { x: sc(320), y: sc(2340) } },
		{ lane: "top", tier: 3, pos: { x: sc(420), y: sc(3060) } },
		{ lane: "mid", tier: 1, pos: { x: sc(1520), y: sc(2480) } },
		{ lane: "mid", tier: 2, pos: { x: sc(1120), y: sc(2880) } },
		{ lane: "mid", tier: 3, pos: { x: sc(840), y: sc(3160) } },
		{ lane: "bot", tier: 1, pos: { x: sc(2580), y: sc(3680) } },
		{ lane: "bot", tier: 2, pos: { x: sc(1660), y: sc(3680) } },
		{ lane: "bot", tier: 3, pos: { x: sc(940), y: sc(3580) } },
		{ lane: "nexus", tier: 4, pos: { x: sc(560), y: sc(3440) } },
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
