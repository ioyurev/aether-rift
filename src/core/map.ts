import type {
	BushZone,
	JungleAnchor,
	Lane,
	RectObstacle,
	Team,
	TowerState,
	Vec2,
} from "./types";

export const MAP_SIZE = 5600;
export const CHAMPION_RADIUS = 26;

export const FOUNTAINS: Readonly<
	Record<Team, { readonly pos: Vec2; readonly radius: number }>
> = {
	blue: { pos: { x: 300, y: 5300 }, radius: 210 },
	red: { pos: { x: 5300, y: 300 }, radius: 210 },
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

// Hand-crafted 5600x5600 jungle corridors with normal-sized walls (no uniform stretching)
const BLUE_SIDE_WALLS: readonly RectObstacle[] = [
	{ id: "w_top_north_b", x: 660, y: 1720, w: 200, h: 620 },
	{ id: "w_top_south_b", x: 660, y: 2620, w: 200, h: 480 },
	{ id: "w_blue_alcove_b", x: 1320, y: 2880, w: 210, h: 320 },
	{ id: "w_blue_cap_b", x: 1580, y: 2240, w: 320, h: 190 },
	{ id: "w_mid_pocket_b", x: 2160, y: 3720, w: 200, h: 250 },
	{ id: "w_river_ridge_b", x: 3020, y: 3320, w: 240, h: 190 },
	{ id: "w_bot_west_b", x: 2460, y: 4580, w: 540, h: 200 },
	{ id: "w_bot_east_b", x: 3320, y: 4580, w: 480, h: 200 },
	// 3-sided U-shaped enclosure for Dragon Pit (single entrance facing river NW)
	{ id: "w_dragon_s", x: 3560, y: 4040, w: 560, h: 120 },
	{ id: "w_dragon_e", x: 4020, y: 3560, w: 120, h: 520 },
	{ id: "w_dragon_w", x: 3540, y: 3880, w: 110, h: 220 },
];

export const MAP_WALLS: readonly RectObstacle[] = [
	...BLUE_SIDE_WALLS,
	...BLUE_SIDE_WALLS.map((r) => mirrorRect(`${r.id}_m`, r.x, r.y, r.w, r.h)),
];

const BLUE_BUSHES: readonly BushZone[] = [
	{ id: "b_top_lane_b", x: 360, y: 2480, radius: 72 },
	{ id: "b_top_tri_b", x: 1020, y: 1620, radius: 68 },
	{ id: "b_blue_pit_b", x: 1420, y: 2640, radius: 68 },
	{ id: "b_mid_west_b", x: 2340, y: 3120, radius: 70 },
	{ id: "b_mid_east_b", x: 3120, y: 3620, radius: 70 },
	{ id: "b_dragon_lip_b", x: 3560, y: 3960, radius: 68 },
	{ id: "b_bot_tri_b", x: 2160, y: 4460, radius: 68 },
	{ id: "b_bot_lane_b", x: 3160, y: 5240, radius: 72 },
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
		pos: { x: 1660, y: 2720 },
	},
	{
		id: "red_buff_blue",
		kind: "red_buff",
		team: "blue",
		pos: { x: 2880, y: 4160 },
	},
	{
		id: "camp_north_blue",
		kind: "camp",
		team: "blue",
		pos: { x: 1120, y: 2160 },
	},
	{
		id: "camp_south_blue",
		kind: "camp",
		team: "blue",
		pos: { x: 2240, y: 4220 },
	},
	{
		id: "blue_buff_red",
		kind: "blue_buff",
		team: "red",
		pos: mirrorPoint({ x: 1660, y: 2720 }),
	},
	{
		id: "red_buff_red",
		kind: "red_buff",
		team: "red",
		pos: mirrorPoint({ x: 2880, y: 4160 }),
	},
	{
		id: "camp_north_red",
		kind: "camp",
		team: "red",
		pos: mirrorPoint({ x: 1120, y: 2160 }),
	},
	{
		id: "camp_south_red",
		kind: "camp",
		team: "red",
		pos: mirrorPoint({ x: 2240, y: 4220 }),
	},
	{
		id: "void_pit",
		kind: "void_pit",
		team: "neutral",
		pos: { x: 1780, y: 1780 },
	},
	{
		id: "dragon_pit",
		kind: "dragon_pit",
		team: "neutral",
		pos: { x: 3820, y: 3820 },
	},
];

const BLUE_WAYPOINTS: Readonly<Record<Lane, readonly Vec2[]>> = {
	top: [
		{ x: 520, y: 4680 },
		{ x: 360, y: 3400 },
		{ x: 360, y: 1600 },
		{ x: 520, y: 520 },
		{ x: 1600, y: 360 },
		{ x: 3400, y: 360 },
		{ x: 4840, y: 760 },
	],
	mid: [
		{ x: 1080, y: 4520 },
		{ x: 2040, y: 3560 },
		{ x: 2800, y: 2800 },
		{ x: 3560, y: 2040 },
		{ x: 4840, y: 760 },
	],
	bot: [
		{ x: 920, y: 5080 },
		{ x: 2200, y: 5240 },
		{ x: 4000, y: 5240 },
		{ x: 5080, y: 5080 },
		{ x: 5240, y: 4000 },
		{ x: 5240, y: 2200 },
		{ x: 4840, y: 760 },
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
		{ lane: "top", tier: 1, pos: { x: 360, y: 2100 } },
		{ lane: "top", tier: 2, pos: { x: 360, y: 3350 } },
		{ lane: "top", tier: 3, pos: { x: 460, y: 4420 } },
		{ lane: "mid", tier: 1, pos: { x: 2180, y: 3420 } },
		{ lane: "mid", tier: 2, pos: { x: 1640, y: 3960 } },
		{ lane: "mid", tier: 3, pos: { x: 1160, y: 4440 } },
		{ lane: "bot", tier: 1, pos: { x: 3500, y: 5240 } },
		{ lane: "bot", tier: 2, pos: { x: 2250, y: 5240 } },
		{ lane: "bot", tier: 3, pos: { x: 1180, y: 5140 } },
		{ lane: "nexus", tier: 4, pos: { x: 760, y: 4840 } },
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
