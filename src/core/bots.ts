import { getChampionSpec } from "./champions";
import { computeItemAdvice, type EnemySummary } from "./item-advisor";
import { getItemSpec } from "./items";
import type { WorldState } from "./jungle";
import { dist, FOUNTAINS, LANE_WAYPOINTS, MAP_BUSHES, normalize } from "./map";
import { emitSignal, getActiveTeamSignals, type TeamSignalBus } from "./pings";
import type {
	AbilitySlot,
	ChampionState,
	GameState,
	Lane,
	PlayerCommand,
	Team,
	Vec2,
} from "./types";
import { filterVisibleForTeam, type VisionState } from "./vision";

export interface BotRosterMemory {
	ownedItems: Record<string, string[]>;
}

export function createBotMemory(): BotRosterMemory {
	return { ownedItems: {} };
}

function getAssignedLane(role: ChampionState["role"]): Lane {
	if (role === "top") {
		return "top";
	}
	if (role === "mid") {
		return "mid";
	}
	return "bot";
}

function buildEnemySummaries(
	visibleEnemies: readonly ChampionState[],
): EnemySummary[] {
	return visibleEnemies.map((e) => {
		const isTank = e.specId === "thorn" || e.specId === "bastion";
		const isAp = e.specId === "solaris";
		return {
			specId: e.specId,
			level: e.level,
			kills: e.kills,
			physicalThreat: isAp ? 0.2 : 0.85,
			magicThreat: isAp ? 0.95 : 0.2,
			tankiness: isTank ? 0.85 : 0.25,
			healThreat: e.specId === "thorn" ? 0.7 : 0.2,
			ccThreat: e.specId === "bastion" ? 0.9 : 0.4,
			lateScaling: e.specId === "veyra" || e.specId === "solaris" ? 0.9 : 0.45,
		};
	});
}

function buyWithAdvisor(
	bot: ChampionState,
	memory: BotRosterMemory,
	state: GameState,
	visibleEnemies: readonly ChampionState[],
): void {
	const fountain = FOUNTAINS[bot.team];
	if (dist(bot.pos, fountain.pos) > fountain.radius + 60) {
		return;
	}
	const owned = memory.ownedItems[bot.id] ?? [];
	memory.ownedItems[bot.id] = owned;
	const advice = computeItemAdvice({
		champion: bot,
		ownedIds: owned,
		matchTime: state.time,
		recentPhysicalDamageTaken: 220,
		recentMagicDamageTaken: 160,
		enemies: buildEnemySummaries(visibleEnemies),
	});
	if (advice.now && bot.gold >= advice.now.item.cost) {
		const item = getItemSpec(advice.now.item.id);
		bot.gold -= item.cost;
		owned.push(item.id);
		bot.ad += item.stats.ad ?? 0;
		bot.ap += item.stats.ap ?? 0;
		bot.maxHp += item.stats.hp ?? 0;
		bot.hp += item.stats.hp ?? 0;
		bot.maxMana += item.stats.mana ?? 0;
		bot.mana += item.stats.mana ?? 0;
		bot.armor += item.stats.armor ?? 0;
		bot.mr += item.stats.mr ?? 0;
		bot.moveSpeed += item.stats.moveSpeed ?? 0;
	}
}

function pickSkillToUpgrade(bot: ChampionState): AbilitySlot | undefined {
	if (bot.skillPoints <= 0) {
		return undefined;
	}
	if (bot.level >= 5 && bot.abilityLevels.r < 3) {
		return "r";
	}
	for (const slot of ["q", "w", "e"] as const) {
		if (bot.abilityLevels[slot] < 4) {
			return slot;
		}
	}
	return undefined;
}

function pickLaneAnchor(bot: ChampionState, state: GameState): Vec2 {
	const lane = getAssignedLane(bot.role);
	const enemyTeam: Team = bot.team === "blue" ? "red" : "blue";
	const enemyTower = state.towers.find(
		(t) => t.team === enemyTeam && t.lane === lane && !t.destroyed,
	);
	if (enemyTower) {
		const wps = LANE_WAYPOINTS[bot.team][lane];
		return wps[1] ?? enemyTower.pos;
	}
	const enemyNexus = state.towers.find(
		(t) => t.team === enemyTeam && t.tier === 4,
	);
	return enemyNexus?.pos ?? { x: 2000, y: 2000 };
}

export function computeBotCommands(
	state: GameState,
	world: WorldState,
	vision: VisionState,
	signals: TeamSignalBus,
	memory: BotRosterMemory,
	botIds: ReadonlySet<string>,
): PlayerCommand[] {
	const commands: PlayerCommand[] = [];
	const visibleCache: Record<Team, ReturnType<typeof filterVisibleForTeam>> = {
		blue: filterVisibleForTeam(state, vision, "blue", MAP_BUSHES),
		red: filterVisibleForTeam(state, vision, "red", MAP_BUSHES),
	};

	for (const bot of state.champions) {
		if (!botIds.has(bot.id) || bot.deadTimer > 0) {
			continue;
		}
		const spec = getChampionSpec(bot.specId);
		const vis = visibleCache[bot.team];
		const enemyChamps = vis.champions.filter(
			(c) => c.team !== bot.team && c.deadTimer <= 0,
		);
		const enemyMinions = vis.minions.filter(
			(m) => m.team !== bot.team && m.hp > 0,
		);
		buyWithAdvisor(bot, memory, state, enemyChamps);

		const levelUpSlot = pickSkillToUpgrade(bot);
		const hpRatio = bot.hp / bot.maxHp;
		const teamSignals = getActiveTeamSignals(signals, bot.team);

		// Retreat on low HP and inform allies
		if (hpRatio < 0.28) {
			const fountain = FOUNTAINS[bot.team].pos;
			emitSignal(
				signals,
				bot.team,
				bot.id,
				spec.name,
				"retreat",
				bot.pos,
				"Ухожу на базу, мало HP!",
				state.time,
				true,
			);
			const dir = normalize({
				x: fountain.x - bot.pos.x,
				y: fountain.y - bot.pos.y,
			});
			commands.push({
				championId: bot.id,
				moveDir: dist(bot.pos, fountain) > 120 ? dir : undefined,
				recall:
					dist(bot.pos, fountain) > 650 &&
					enemyChamps.every((e) => dist(e.pos, bot.pos) > 360),
				levelUpSlot,
			});
			continue;
		}

		// React to ally / player tactical signals (objective, help, push, retreat)
		const prioritySignal = teamSignals.find(
			(s) =>
				s.actorId !== bot.id &&
				(s.kind === "objective" ||
					s.kind === "help" ||
					s.kind === "engage" ||
					s.kind === "push") &&
				dist(bot.pos, s.pos) <=
					(bot.role === "jungle" || bot.role === "support" ? 2600 : 1850),
		);
		if (prioritySignal && hpRatio >= 0.42) {
			emitSignal(
				signals,
				bot.team,
				bot.id,
				spec.name,
				"on_my_way",
				prioritySignal.pos,
				"В пути, помогаю!",
				state.time,
				true,
			);
			const dir = normalize({
				x: prioritySignal.pos.x - bot.pos.x,
				y: prioritySignal.pos.y - bot.pos.y,
			});
			const nearbyEnemy = enemyChamps.find(
				(e) => dist(e.pos, bot.pos) <= bot.attackRange + 90,
			);
			commands.push({
				championId: bot.id,
				moveDir: dist(bot.pos, prioritySignal.pos) > 110 ? dir : undefined,
				attackPressed: Boolean(nearbyEnemy),
				attackTargetId: nearbyEnemy?.id,
				castSlot:
					nearbyEnemy && bot.abilityCooldowns.q <= 0 && bot.abilityLevels.q > 0
						? "q"
						: undefined,
				castDir: nearbyEnemy
					? normalize({
							x: nearbyEnemy.pos.x - bot.pos.x,
							y: nearbyEnemy.pos.y - bot.pos.y,
						})
					: undefined,
				levelUpSlot,
			});
			continue;
		}

		// Retreat cautiously when danger signal is pinged right nearby
		const dangerSignal = teamSignals.find(
			(s) =>
				s.actorId !== bot.id &&
				(s.kind === "danger" || s.kind === "retreat") &&
				dist(bot.pos, s.pos) <= 680,
		);
		if (dangerSignal && hpRatio < 0.72) {
			const fountain = FOUNTAINS[bot.team].pos;
			commands.push({
				championId: bot.id,
				moveDir: normalize({
					x: fountain.x - bot.pos.x,
					y: fountain.y - bot.pos.y,
				}),
				levelUpSlot,
			});
			continue;
		}

		// Jungler calls team on epic river objective when alive and healthy
		if (bot.role === "jungle" && state.time >= 160 && hpRatio >= 0.7) {
			const epic = world.monsters.find(
				(m) =>
					m.alive &&
					(m.kind === "dragon_fire" ||
						m.kind === "dragon_earth" ||
						m.kind === "dragon_ocean" ||
						m.kind === "elder_dragon" ||
						m.kind === "rift_lord"),
			);
			if (epic) {
				emitSignal(
					signals,
					bot.team,
					bot.id,
					spec.name,
					"objective",
					epic.pos,
					"Собираемся на объект в реке!",
					state.time,
					true,
				);
				commands.push({
					championId: bot.id,
					moveDir:
						dist(bot.pos, epic.pos) > 120
							? normalize({
									x: epic.pos.x - bot.pos.x,
									y: epic.pos.y - bot.pos.y,
								})
							: undefined,
					levelUpSlot,
				});
				continue;
			}
		}

		// Standard lane combat against visible enemies
		const closeEnemy = enemyChamps.find(
			(e) => dist(e.pos, bot.pos) <= Math.max(bot.attackRange + 80, 320),
		);
		const closeMinion = enemyMinions.find(
			(m) => dist(m.pos, bot.pos) <= bot.attackRange + 140,
		);
		if (closeEnemy) {
			const dir = normalize({
				x: closeEnemy.pos.x - bot.pos.x,
				y: closeEnemy.pos.y - bot.pos.y,
			});
			const canQ =
				bot.abilityLevels.q > 0 &&
				bot.abilityCooldowns.q <= 0 &&
				bot.mana >= spec.abilities.q.manaCost;
			commands.push({
				championId: bot.id,
				moveDir:
					dist(bot.pos, closeEnemy.pos) > bot.attackRange * 0.85
						? dir
						: undefined,
				attackPressed: true,
				attackTargetId: closeEnemy.id,
				castSlot: canQ ? "q" : undefined,
				castDir: canQ ? dir : undefined,
				castTargetId: closeEnemy.id,
				levelUpSlot,
			});
			continue;
		}
		if (closeMinion) {
			const dir = normalize({
				x: closeMinion.pos.x - bot.pos.x,
				y: closeMinion.pos.y - bot.pos.y,
			});
			commands.push({
				championId: bot.id,
				moveDir:
					dist(bot.pos, closeMinion.pos) > bot.attackRange * 0.85
						? dir
						: undefined,
				attackPressed: true,
				focusPreference: "minion",
				levelUpSlot,
			});
			continue;
		}

		const anchor = pickLaneAnchor(bot, state);
		commands.push({
			championId: bot.id,
			moveDir:
				dist(bot.pos, anchor) > 90
					? normalize({ x: anchor.x - bot.pos.x, y: anchor.y - bot.pos.y })
					: undefined,
			attackPressed: true,
			levelUpSlot,
		});
	}
	return commands;
}
