import { CHAMPION_RADIUS, MAP_SIZE } from "./map";
import type { RectObstacle, Vec2 } from "./types";

const CELL_SIZE = 100;
const GRID_DIM = MAP_SIZE / CELL_SIZE;

export interface NavGrid {
	readonly cellSize: number;
	readonly dim: number;
	readonly blocked: Uint8Array;
	readonly walls: readonly RectObstacle[];
}

function circleIntersectsRect(
	cx: number,
	cy: number,
	radius: number,
	r: RectObstacle,
): boolean {
	const closestX = Math.max(r.x, Math.min(cx, r.x + r.w));
	const closestY = Math.max(r.y, Math.min(cy, r.y + r.h));
	const dx = cx - closestX;
	const dy = cy - closestY;
	return dx * dx + dy * dy < radius * radius;
}

export function createNavGrid(
	walls: readonly RectObstacle[],
	padding = CHAMPION_RADIUS,
): NavGrid {
	const blocked = new Uint8Array(GRID_DIM * GRID_DIM);
	for (let gy = 0; gy < GRID_DIM; gy += 1) {
		for (let gx = 0; gx < GRID_DIM; gx += 1) {
			const cx = (gx + 0.5) * CELL_SIZE;
			const cy = (gy + 0.5) * CELL_SIZE;
			for (const w of walls) {
				if (circleIntersectsRect(cx, cy, padding, w)) {
					blocked[gy * GRID_DIM + gx] = 1;
					break;
				}
			}
		}
	}
	return { cellSize: CELL_SIZE, dim: GRID_DIM, blocked, walls };
}

function clampCell(v: number, dim: number): number {
	return Math.max(0, Math.min(dim - 1, Math.floor(v / CELL_SIZE)));
}

function cellCenter(gx: number, gy: number): Vec2 {
	return { x: (gx + 0.5) * CELL_SIZE, y: (gy + 0.5) * CELL_SIZE };
}

export function isPointWalkable(
	grid: NavGrid,
	pos: Vec2,
	radius = CHAMPION_RADIUS,
): boolean {
	if (
		pos.x < radius ||
		pos.y < radius ||
		pos.x > MAP_SIZE - radius ||
		pos.y > MAP_SIZE - radius
	) {
		return false;
	}
	for (const w of grid.walls) {
		if (circleIntersectsRect(pos.x, pos.y, radius, w)) {
			return false;
		}
	}
	return true;
}

function findNearestWalkableCell(
	grid: NavGrid,
	sx: number,
	sy: number,
): { gx: number; gy: number } {
	if (grid.blocked[sy * grid.dim + sx] === 0) {
		return { gx: sx, gy: sy };
	}
	for (let rad = 1; rad <= 6; rad += 1) {
		for (let dy = -rad; dy <= rad; dy += 1) {
			for (let dx = -rad; dx <= rad; dx += 1) {
				const nx = sx + dx;
				const ny = sy + dy;
				if (
					nx >= 0 &&
					ny >= 0 &&
					nx < grid.dim &&
					ny < grid.dim &&
					grid.blocked[ny * grid.dim + nx] === 0
				) {
					return { gx: nx, gy: ny };
				}
			}
		}
	}
	return { gx: sx, gy: sy };
}

function hasLineOfSight(grid: NavGrid, a: Vec2, b: Vec2): boolean {
	const distance = Math.hypot(b.x - a.x, b.y - a.y);
	const steps = Math.max(1, Math.ceil(distance / 32));
	for (let i = 1; i < steps; i += 1) {
		const t = i / steps;
		const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
		if (!isPointWalkable(grid, p, CHAMPION_RADIUS - 2)) {
			return false;
		}
	}
	return true;
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
	[1, 0, 1],
	[-1, 0, 1],
	[0, 1, 1],
	[0, -1, 1],
	[1, 1, Math.SQRT2],
	[1, -1, Math.SQRT2],
	[-1, 1, Math.SQRT2],
	[-1, -1, Math.SQRT2],
];

export function findPath(grid: NavGrid, start: Vec2, goal: Vec2): Vec2[] {
	const clampedGoal = resolveWallCollision(goal, CHAMPION_RADIUS, grid.walls);
	if (hasLineOfSight(grid, start, clampedGoal)) {
		return [clampedGoal];
	}

	const startCell = findNearestWalkableCell(
		grid,
		clampCell(start.x, grid.dim),
		clampCell(start.y, grid.dim),
	);
	const goalCell = findNearestWalkableCell(
		grid,
		clampCell(clampedGoal.x, grid.dim),
		clampCell(clampedGoal.y, grid.dim),
	);

	const total = grid.dim * grid.dim;
	const startIdx = startCell.gy * grid.dim + startCell.gx;
	const goalIdx = goalCell.gy * grid.dim + goalCell.gx;
	if (startIdx === goalIdx) {
		return [clampedGoal];
	}

	const gScore = new Float32Array(total).fill(Number.POSITIVE_INFINITY);
	const fScore = new Float32Array(total).fill(Number.POSITIVE_INFINITY);
	const cameFrom = new Int32Array(total).fill(-1);
	const closed = new Uint8Array(total);
	const open: number[] = [startIdx];

	gScore[startIdx] = 0;
	fScore[startIdx] = Math.hypot(
		goalCell.gx - startCell.gx,
		goalCell.gy - startCell.gy,
	);

	while (open.length > 0) {
		let bestPos = 0;
		let current = open[0] ?? startIdx;
		let bestF = fScore[current] ?? Number.POSITIVE_INFINITY;
		for (let i = 1; i < open.length; i += 1) {
			const idx = open[i] ?? startIdx;
			const score = fScore[idx] ?? Number.POSITIVE_INFINITY;
			if (score < bestF) {
				bestF = score;
				bestPos = i;
				current = idx;
			}
		}

		if (current === goalIdx) {
			const raw: Vec2[] = [clampedGoal];
			let trace = current;
			while (trace !== startIdx && trace !== -1) {
				const cx = trace % grid.dim;
				const cy = Math.floor(trace / grid.dim);
				raw.push(cellCenter(cx, cy));
				trace = cameFrom[trace] ?? -1;
			}
			raw.reverse();
			const smoothed: Vec2[] = [];
			let anchor = start;
			let i = 0;
			while (i < raw.length) {
				let farthest = i;
				for (let j = raw.length - 1; j > i; j -= 1) {
					const candidate = raw[j];
					if (candidate && hasLineOfSight(grid, anchor, candidate)) {
						farthest = j;
						break;
					}
				}
				const chosen = raw[farthest];
				if (chosen) {
					smoothed.push(chosen);
					anchor = chosen;
				}
				i = farthest + 1;
			}
			return smoothed;
		}

		open.splice(bestPos, 1);
		closed[current] = 1;

		const cx = current % grid.dim;
		const cy = Math.floor(current / grid.dim);
		const curG = gScore[current] ?? Number.POSITIVE_INFINITY;

		for (const [dx, dy, cost] of DIRS) {
			const nx = cx + dx;
			const ny = cy + dy;
			if (nx < 0 || ny < 0 || nx >= grid.dim || ny >= grid.dim) {
				continue;
			}
			const nIdx = ny * grid.dim + nx;
			if (closed[nIdx] === 1 || grid.blocked[nIdx] === 1) {
				continue;
			}
			if (dx !== 0 && dy !== 0) {
				if (
					grid.blocked[cy * grid.dim + nx] === 1 ||
					grid.blocked[ny * grid.dim + cx] === 1
				) {
					continue;
				}
			}
			const tentativeG = curG + cost;
			if (tentativeG < (gScore[nIdx] ?? Number.POSITIVE_INFINITY)) {
				cameFrom[nIdx] = current;
				gScore[nIdx] = tentativeG;
				fScore[nIdx] =
					tentativeG + Math.hypot(goalCell.gx - nx, goalCell.gy - ny);
				if (!open.includes(nIdx)) {
					open.push(nIdx);
				}
			}
		}
	}

	return [clampedGoal];
}

export function resolveWallCollision(
	pos: Vec2,
	radius: number,
	walls: readonly RectObstacle[],
): Vec2 {
	let x = Math.max(radius, Math.min(MAP_SIZE - radius, pos.x));
	let y = Math.max(radius, Math.min(MAP_SIZE - radius, pos.y));

	for (let pass = 0; pass < 2; pass += 1) {
		for (const r of walls) {
			const closestX = Math.max(r.x, Math.min(x, r.x + r.w));
			const closestY = Math.max(r.y, Math.min(y, r.y + r.h));
			const dx = x - closestX;
			const dy = y - closestY;
			const dSq = dx * dx + dy * dy;
			if (dSq >= radius * radius) {
				continue;
			}
			if (dSq > 1e-6) {
				const d = Math.sqrt(dSq);
				const push = radius - d;
				x += (dx / d) * push;
				y += (dy / d) * push;
			} else {
				const leftPen = x - r.x;
				const rightPen = r.x + r.w - x;
				const topPen = y - r.y;
				const botPen = r.y + r.h - y;
				const minPen = Math.min(leftPen, rightPen, topPen, botPen);
				if (minPen === leftPen) {
					x = r.x - radius;
				} else if (minPen === rightPen) {
					x = r.x + r.w + radius;
				} else if (minPen === topPen) {
					y = r.y - radius;
				} else {
					y = r.y + r.h + radius;
				}
			}
		}
	}

	return {
		x: Math.max(radius, Math.min(MAP_SIZE - radius, x)),
		y: Math.max(radius, Math.min(MAP_SIZE - radius, y)),
	};
}
