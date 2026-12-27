import { applyDamage, applyHeal } from "./abilities";
import { dist, JUNGLE_ANCHORS, LANE_WAYPOINTS, normalize } from "./map";
import { type NavGrid, resolveWallCollision } from "./navgrid";
import type { ChampionState, GameState, Lane, Team, Vec2 } from "./types";
import {
	createVisionPulse,
	markChampionRevealed,
	type VisionState,
} from "./vision";

type MonsterKind =
	| "blue_buff"
	| "red_buff"
	| "camp"
	| "scuttler"
	| "dragon_fire"
	| "dragon_earth"
	| "dragon_ocean"
	| "elder_dragon"
	| "void_ram"
	| "rift_lord";

type PlantKind = "healing_fruit" | "blast_cone" | "scryer_bloom";

export interface JungleMonster {
	readonly id: string;
	kind: MonsterKind;
	readonly home: Vec2;
	pos: Vec2;
	hp: number;
	maxHp: number;
	ad: number;
	readonly radius: number;
	evolved: boolean;
	alive: boolean;
	respawnTimer: number;
	attackCooldown: number;
	aggroTargetId: string | null;
	aggroTimer: number;
	fleeing: boolean;
	readonly goldReward: number;
	readonly xpReward: number;
}

export interface JunglePlant {
	readonly id: string;
	readonly kind: PlantKind;
	readonly pos: Vec2;
	alive: boolean;
	respawnTimer: number;
}

type DragonElement = "dragon_fire" | "dragon_earth" | "dragon_ocean";

interface TeamEpicBuffs {
	dragonsKilled: number;
	dragonElements: DragonElement[];
	elderRemaining: number;
	lordRemaining: number;
}

interface SummonedRam {
	readonly id: string;
	readonly team: Team;
	readonly lane: Lane;
	pos: Vec2;
	hp: number;
	maxHp: number;
	waypointIndex: number;
}

export interface WorldState {
	monsters: JungleMonster[];
	plants: JunglePlant[];
	teamBuffs: Record<Team, TeamEpicBuffs>;
	champBuffs: Record<
		string,
		{ red: number; blue: number; evolvedRed: boolean; evolvedBlue: boolean }
	>;
	smiteKills: Record<string, number>;
	ramCharges: Record<string, number>;
	summonedRams: SummonedRam[];
	dragonRotation: number;
	nextMonsterId: number;
}

export const EPIC_BUFF_NAMES: Readonly<Record<MonsterKind, string>> = {
	blue_buff: "Синий страж",
	red_buff: "Красный великан",
	camp: "Лесной страж",
	scuttler: "Речной краб",
	dragon_fire: "Огненный дракон",
	dragon_earth: "Горный дракон",
	dragon_ocean: "Океанский дракон",
	elder_dragon: "Древний дракон",
	void_ram: "Таран Бездны",
	rift_lord: "Владыка Разлома",
};

const DRAGON_CYCLE: ReadonlyArray<
	"dragon_fire" | "dragon_earth" | "dragon_ocean"
> = ["dragon_fire", "dragon_earth", "dragon_ocean"];

function makeMonster(
	id: string,
	kind: MonsterKind,
	pos: Vec2,
	evolved = false,
): JungleMonster {
	const isEpic =
		kind === "dragon_fire" ||
		kind === "dragon_earth" ||
		kind === "dragon_ocean" ||
		kind === "elder_dragon" ||
		kind === "void_ram" ||
		kind === "rift_lord";
	const baseHp =
		kind === "rift_lord"
			? 6200
			: kind === "elder_dragon"
				? 5600
				: kind === "void_ram"
					? 3600
					: isEpic
						? 3200
						: kind === "scuttler"
							? 950
							: evolved
								? 2100
								: 1450;
	const ad = kind === "scuttler" ? 0 : isEpic ? 110 : evolved ? 72 : 52;
	return {
		id,
		kind,
		home: { x: pos.x, y: pos.y },
		pos: { x: pos.x, y: pos.y },
		hp: baseHp,
		maxHp: baseHp,
		ad,
		radius: isEpic ? 46 : kind === "scuttler" ? 24 : 32,
		evolved,
		alive: true,
		respawnTimer: 0,
		attackCooldown: 0,
		aggroTargetId: null,
		aggroTimer: 0,
		fleeing: false,
		goldReward: isEpic ? 220 : kind === "scuttler" ? 95 : 115,
		xpReward: isEpic ? 260 : kind === "scuttler" ? 110 : 140,
	};
}

export function createWorldState(): WorldState {
	const monsters: JungleMonster[] = [];
	let seq = 1;
	for (const anchor of JUNGLE_ANCHORS) {
		if (anchor.kind === "blue_buff") {
			monsters.push(makeMonster(`jm_${seq}`, "blue_buff", anchor.pos));
			seq += 1;
		} else if (anchor.kind === "red_buff") {
			monsters.push(makeMonster(`jm_${seq}`, "red_buff", anchor.pos));
			seq += 1;
		} else if (anchor.kind === "camp") {
			const minor = makeMonster(`jm_${seq}`, "camp", anchor.pos);
			minor.ad = 28;
			minor.hp = 1050;
			minor.maxHp = 1050;
			minor.fleeing = false;
			monsters.push(minor);
			seq += 1;
		} else if (anchor.kind === "dragon_pit") {
			monsters.push(makeMonster(`jm_${seq}`, "dragon_fire", anchor.pos));
			seq += 1;
		} else if (anchor.kind === "void_pit") {
			monsters.push(makeMonster(`jm_${seq}`, "void_ram", anchor.pos));
			seq += 1;
		}
	}
	monsters.push(makeMonster(`jm_${seq}`, "scuttler", { x: 2360, y: 2360 }));
	seq += 1;
	monsters.push(makeMonster(`jm_${seq}`, "scuttler", { x: 3240, y: 3240 }));
	seq += 1;

	const plants: JunglePlant[] = [
		{
			id: "pl_heal_1",
			kind: "healing_fruit",
			pos: { x: 2080, y: 2080 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_heal_2",
			kind: "healing_fruit",
			pos: { x: 3520, y: 3520 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_heal_3",
			kind: "healing_fruit",
			pos: { x: 640, y: 3120 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_heal_4",
			kind: "healing_fruit",
			pos: { x: 4960, y: 2480 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_blast_1",
			kind: "blast_cone",
			pos: { x: 1260, y: 2540 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_blast_2",
			kind: "blast_cone",
			pos: { x: 4340, y: 3060 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_blast_3",
			kind: "blast_cone",
			pos: { x: 2640, y: 4040 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_blast_4",
			kind: "blast_cone",
			pos: { x: 2960, y: 1560 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_scry_1",
			kind: "scryer_bloom",
			pos: { x: 2040, y: 2920 },
			alive: true,
			respawnTimer: 0,
		},
		{
			id: "pl_scry_2",
			kind: "scryer_bloom",
			pos: { x: 3560, y: 2680 },
			alive: true,
			respawnTimer: 0,
		},
	];

	return {
		monsters,
		plants,
		teamBuffs: {
			blue: {
				dragonsKilled: 0,
				dragonElements: [],
				elderRemaining: 0,
				lordRemaining: 0,
			},
			red: {
				dragonsKilled: 0,
				dragonElements: [],
				elderRemaining: 0,
				lordRemaining: 0,
			},
		},
		champBuffs: {},
		smiteKills: {},
		ramCharges: {},
		summonedRams: [],
		dragonRotation: 1,
		nextMonsterId: seq,
	};
}

export function transferJungleBuffsOnKill(
	world: WorldState,
	victimId: string,
	killerId: string | undefined,
): void {
	const v = world.champBuffs[victimId];
	if (!v) {
		return;
	}
	if (killerId) {
		const k = world.champBuffs[killerId] ?? {
			red: 0,
			blue: 0,
			evolvedRed: false,
			evolvedBlue: false,
		};
		if (v.red > 0) {
			k.red = Math.max(k.red, v.red);
			k.evolvedRed = k.evolvedRed || v.evolvedRed;
		}
		if (v.blue > 0) {
			k.blue = Math.max(k.blue, v.blue);
			k.evolvedBlue = k.evolvedBlue || v.evolvedBlue;
		}
		world.champBuffs[killerId] = k;
	}
	v.red = 0;
	v.blue = 0;
}

export function damageMonster(
	state: GameState,
	world: WorldState,
	vision: VisionState,
	monster: JungleMonster,
	amount: number,
	killer: ChampionState,
): boolean {
	if (!monster.alive || amount <= 0) {
		return false;
	}
	monster.hp = Math.max(0, monster.hp - amount);
	if (monster.kind === "scuttler") {
		monster.fleeing = true;
	} else if (monster.ad > 0) {
		monster.aggroTargetId = killer.id;
		monster.aggroTimer = 5.5;
	}
	if (monster.hp > 0) {
		return false;
	}

	monster.alive = false;
	monster.fleeing = false;
	killer.gold += monster.goldReward;
	killer.xp += monster.xpReward;
	world.smiteKills[killer.id] = (world.smiteKills[killer.id] ?? 0) + 1;

	const entry = world.champBuffs[killer.id] ?? {
		red: 0,
		blue: 0,
		evolvedRed: false,
		evolvedBlue: false,
	};
	world.champBuffs[killer.id] = entry;

	if (monster.kind === "red_buff") {
		entry.red = 90;
		entry.evolvedRed = monster.evolved;
		monster.respawnTimer = 110;
	} else if (monster.kind === "blue_buff") {
		entry.blue = 90;
		entry.evolvedBlue = monster.evolved;
		monster.respawnTimer = 110;
	} else if (monster.kind === "scuttler") {
		vision.extraSources.push({
			team: killer.team,
			pos: { x: monster.home.x, y: monster.home.y },
			radius: 420,
			remaining: 75,
		});
		monster.respawnTimer = 110;
	} else if (monster.kind === "void_ram") {
		world.ramCharges[killer.id] = 120;
		monster.respawnTimer = 180;
	} else if (monster.kind === "rift_lord") {
		world.teamBuffs[killer.team].lordRemaining = 120;
		monster.respawnTimer = 180;
	} else if (monster.kind === "elder_dragon") {
		world.teamBuffs[killer.team].elderRemaining = 120;
		monster.respawnTimer = 180;
	} else {
		const tb = world.teamBuffs[killer.team];
		tb.dragonsKilled += 1;
		const el: DragonElement =
			monster.kind === "dragon_earth" || monster.kind === "dragon_ocean"
				? monster.kind
				: "dragon_fire";
		tb.dragonElements.push(el);
		if (el === "dragon_fire") {
			for (const ally of state.champions) {
				if (ally.team === killer.team) {
					ally.ad = Math.round(ally.ad * 1.06);
					ally.ap = Math.round(ally.ap * 1.06);
				}
			}
		} else if (el === "dragon_earth") {
			for (const ally of state.champions) {
				if (ally.team === killer.team) {
					ally.armor = Math.round(ally.armor * 1.08);
					ally.mr = Math.round(ally.mr * 1.08);
				}
			}
		} else {
			for (const ally of state.champions) {
				if (ally.team === killer.team) {
					ally.manaRegen += 2.5;
				}
			}
		}
		monster.respawnTimer = 150;
	}

	return true;
}

export function castUpgradedSmite(
	state: GameState,
	world: WorldState,
	caster: ChampionState,
	targetChamp: ChampionState,
): boolean {
	if (
		(world.smiteKills[caster.id] ?? 0) < 4 ||
		targetChamp.team === caster.team
	) {
		return false;
	}
	if (dist(caster.pos, targetChamp.pos) > 300 || targetChamp.deadTimer > 0) {
		return false;
	}
	applyDamage(state, targetChamp, 80 + caster.level * 14, "true", caster.id);
	targetChamp.statuses.push({ type: "slow", remaining: 2.0, magnitude: 0.35 });
	return true;
}

export function summonVoidRam(
	world: WorldState,
	caster: ChampionState,
	lane: Lane,
): boolean {
	if ((world.ramCharges[caster.id] ?? 0) <= 0) {
		return false;
	}
	world.ramCharges[caster.id] = 0;
	world.nextMonsterId += 1;
	world.summonedRams.push({
		id: `ram_${world.nextMonsterId}`,
		team: caster.team,
		lane,
		pos: { x: caster.pos.x, y: caster.pos.y },
		hp: 1600,
		maxHp: 1600,
		waypointIndex: 1,
	});
	return true;
}

export function hitPlant(
	state: GameState,
	vision: VisionState,
	plant: JunglePlant,
	actor: ChampionState,
	aimDir: Vec2,
	navGrid: NavGrid,
): boolean {
	if (!plant.alive || dist(actor.pos, plant.pos) > 220) {
		return false;
	}
	plant.alive = false;
	plant.respawnTimer = 95;

	if (plant.kind === "healing_fruit") {
		applyHeal(actor, actor.maxHp * 0.24);
		actor.mana = Math.min(actor.maxMana, actor.mana + actor.maxMana * 0.2);
		return true;
	}
	if (plant.kind === "blast_cone") {
		const dir = normalize(
			aimDir.x === 0 && aimDir.y === 0
				? { x: actor.pos.x - plant.pos.x, y: actor.pos.y - plant.pos.y }
				: aimDir,
		);
		for (const c of state.champions) {
			if (c.deadTimer <= 0 && dist(c.pos, plant.pos) <= 180) {
				c.pos = resolveWallCollision(
					{ x: c.pos.x + dir.x * 260, y: c.pos.y + dir.y * 260 },
					c.radius,
					navGrid.walls,
				);
			}
		}
		return true;
	}
	const coneDir = normalize(
		aimDir.x === 0 && aimDir.y === 0 ? actor.facing : aimDir,
	);
	const pulseCenter = {
		x: plant.pos.x + coneDir.x * 420,
		y: plant.pos.y + coneDir.y * 420,
	};
	createVisionPulse(vision, actor.team, pulseCenter, 540, 5.0);
	for (const enemy of state.champions) {
		if (
			enemy.team !== actor.team &&
			enemy.deadTimer <= 0 &&
			dist(enemy.pos, pulseCenter) <= 540
		) {
			markChampionRevealed(vision, enemy.id, state.time, 4.0);
		}
	}
	return true;
}

export function stepWorld(
	state: GameState,
	world: WorldState,
	dt: number,
): void {
	const totalDragons =
		world.teamBuffs.blue.dragonsKilled + world.teamBuffs.red.dragonsKilled;
	const elderPhase = state.time >= 600 || totalDragons >= 3;
	const lordPhase = state.time >= 480;
	const evolvedPhase = state.time >= 450;

	for (const m of world.monsters) {
		if (!m.alive) {
			m.respawnTimer = Math.max(0, m.respawnTimer - dt);
			if (m.respawnTimer === 0) {
				let nextKind = m.kind;
				if (m.kind === "void_ram" && lordPhase) {
					nextKind = "rift_lord";
				} else if (
					(m.kind === "dragon_fire" ||
						m.kind === "dragon_earth" ||
						m.kind === "dragon_ocean") &&
					elderPhase
				) {
					nextKind = "elder_dragon";
				} else if (
					m.kind === "dragon_fire" ||
					m.kind === "dragon_earth" ||
					m.kind === "dragon_ocean"
				) {
					nextKind =
						DRAGON_CYCLE[world.dragonRotation % DRAGON_CYCLE.length] ??
						"dragon_fire";
					world.dragonRotation += 1;
				}
				const reborn = makeMonster(
					m.id,
					nextKind,
					m.home,
					evolvedPhase && (nextKind === "red_buff" || nextKind === "blue_buff"),
				);
				Object.assign(m, reborn);
			}
			continue;
		}
		if (m.kind === "scuttler" && m.fleeing) {
			const dy = Math.sin(state.time * 2.5) * 90 * dt;
			m.pos = { x: m.pos.x + 70 * dt, y: m.pos.y + dy };
		} else if (m.ad > 0 && m.aggroTargetId && m.aggroTimer > 0) {
			m.aggroTimer = Math.max(0, m.aggroTimer - dt);
			m.attackCooldown = Math.max(0, m.attackCooldown - dt);
			const target = state.champions.find(
				(c) => c.id === m.aggroTargetId && c.deadTimer <= 0,
			);
			if (!target || dist(target.pos, m.pos) > 380) {
				m.aggroTargetId = null;
				m.aggroTimer = 0;
			} else if (m.attackCooldown <= 0 && dist(target.pos, m.pos) <= 260) {
				state.attackFx.push({
					from: { x: m.pos.x, y: m.pos.y },
					to: { x: target.pos.x, y: target.pos.y },
					kind: "slash",
					team: target.team === "blue" ? "red" : "blue",
					remaining: 0.2,
					maxLife: 0.2,
				});
				applyDamage(state, target, m.ad, "physical", undefined);
				m.attackCooldown = 1.35;
			}
		}
	}

	for (const p of world.plants) {
		if (!p.alive) {
			p.respawnTimer = Math.max(0, p.respawnTimer - dt);
			if (p.respawnTimer === 0) {
				p.alive = true;
			}
		}
	}

	for (const team of ["blue", "red"] as const) {
		world.teamBuffs[team].elderRemaining = Math.max(
			0,
			world.teamBuffs[team].elderRemaining - dt,
		);
		world.teamBuffs[team].lordRemaining = Math.max(
			0,
			world.teamBuffs[team].lordRemaining - dt,
		);
	}
	for (const id of Object.keys(world.champBuffs)) {
		const b = world.champBuffs[id];
		if (!b) {
			continue;
		}
		b.red = Math.max(0, b.red - dt);
		b.blue = Math.max(0, b.blue - dt);
	}
	for (const id of Object.keys(world.ramCharges)) {
		world.ramCharges[id] = Math.max(0, (world.ramCharges[id] ?? 0) - dt);
	}

	for (const ram of world.summonedRams) {
		const wps = LANE_WAYPOINTS[ram.team][ram.lane];
		const wp = wps[ram.waypointIndex];
		if (wp) {
			const d = dist(ram.pos, wp);
			const dir = normalize({ x: wp.x - ram.pos.x, y: wp.y - ram.pos.y });
			ram.pos = {
				x: ram.pos.x + dir.x * 260 * dt,
				y: ram.pos.y + dir.y * 260 * dt,
			};
			if (d < 40 && ram.waypointIndex < wps.length - 1) {
				ram.waypointIndex += 1;
			}
		}
	}
	world.summonedRams = world.summonedRams.filter((r) => r.hp > 0);
}
