import { getChampionSpec } from "./champions";
import { computeItemAdvice, type EnemySummary } from "./item-advisor";
import { getItemSpec } from "./items";
import { damageMonster, hitPlant, type WorldState } from "./jungle";
import {
	dist,
	FOUNTAINS,
	LANE_WAYPOINTS,
	MAP_BUSHES,
	MAP_SIZE,
	normalize,
} from "./map";
import type { NavGrid } from "./navgrid";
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
	lastGoal: Record<string, { pos: Vec2; setAt: number }>;
	lastCheck: Record<string, { pos: Vec2; at: number }>;
	towerRetreatUntil: Record<string, number>;
}

export function createBotMemory(): BotRosterMemory {
	return {
		ownedItems: {},
		lastGoal: {},
		lastCheck: {},
		towerRetreatUntil: {},
	};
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
		const isAp =
			e.specId === "solaris" || e.specId === "morvena" || e.specId === "lira";
		return {
			specId: e.specId,
			level: e.level,
			kills: e.kills,
			physicalThreat: isAp ? 0.2 : 0.85,
			magicThreat: isAp ? 0.95 : 0.2,
			tankiness: isTank ? 0.85 : 0.25,
			healThreat: e.specId === "thorn" || e.specId === "lira" ? 0.75 : 0.2,
			ccThreat: e.specId === "bastion" || e.specId === "gromgar" ? 0.9 : 0.4,
			lateScaling:
				e.specId === "veyra" || e.specId === "solaris" || e.specId === "zir"
					? 0.9
					: 0.45,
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
	if (dist(bot.pos, fountain.pos) > fountain.radius + 70) {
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

function maybePlanTarget(
	bot: ChampionState,
	memory: BotRosterMemory,
	goal: Vec2,
	matchTime: number,
): Vec2 | undefined {
	const check = memory.lastCheck[bot.id];
	let stuck = false;
	if (!check) {
		memory.lastCheck[bot.id] = { pos: { ...bot.pos }, at: matchTime };
	} else if (matchTime - check.at >= 0.6) {
		stuck = dist(bot.pos, check.pos) < 14 && dist(bot.pos, goal) > 85;
		memory.lastCheck[bot.id] = { pos: { ...bot.pos }, at: matchTime };
	}

	const prev = memory.lastGoal[bot.id];
	if (
		stuck ||
		!prev ||
		bot.path.length === 0 ||
		dist(prev.pos, goal) > 130 ||
		matchTime - prev.setAt > 2.2
	) {
		const jitterGoal = stuck
			? {
					x: goal.x + (Math.random() - 0.5) * 160,
					y: goal.y + (Math.random() - 0.5) * 160,
				}
			: goal;
		memory.lastGoal[bot.id] = { pos: { ...jitterGoal }, setAt: matchTime };
		return jitterGoal;
	}
	return undefined;
}

function pickSafeRetreatPoint(bot: ChampionState, state: GameState): Vec2 {
	const ownLane = getAssignedLane(bot.role);
	const allyTower = state.towers.find(
		(t) =>
			t.team === bot.team &&
			(t.lane === ownLane || t.tier === 4) &&
			!t.destroyed,
	);
	if (!allyTower) {
		return FOUNTAINS[bot.team].pos;
	}
	const f = FOUNTAINS[bot.team].pos;
	const toBase = normalize({
		x: f.x - allyTower.pos.x,
		y: f.y - allyTower.pos.y,
	});
	return {
		x: allyTower.pos.x + toBase.x * 160,
		y: allyTower.pos.y + toBase.y * 160,
	};
}

function pickWaveFrontAnchor(bot: ChampionState, state: GameState): Vec2 {
	const lane = getAssignedLane(bot.role);
	const enemyTeam: Team = bot.team === "blue" ? "red" : "blue";
	const enemyNexus = state.towers.find(
		(t) => t.team === enemyTeam && t.tier === 4,
	);
	const enemyGoal = enemyNexus?.pos ?? { x: MAP_SIZE * 0.5, y: MAP_SIZE * 0.5 };

	// Follow the furthest living allied minion on this lane
	let leadMinionPos: Vec2 | null = null;
	let bestDistToEnemy = Number.POSITIVE_INFINITY;
	for (const m of state.minions) {
		if (m.team === bot.team && m.lane === lane && m.hp > 0) {
			const d = dist(m.pos, enemyGoal);
			if (d < bestDistToEnemy) {
				bestDistToEnemy = d;
				leadMinionPos = m.pos;
			}
		}
	}
	if (leadMinionPos) {
		const f = FOUNTAINS[bot.team].pos;
		const back = normalize({
			x: f.x - leadMinionPos.x,
			y: f.y - leadMinionPos.y,
		});
		return {
			x: leadMinionPos.x + back.x * 115,
			y: leadMinionPos.y + back.y * 115,
		};
	}

	// No wave ahead: hold near the next intact enemy lane midpoint or safe ally tower
	const allyTower = state.towers.find(
		(t) => t.team === bot.team && t.lane === lane && !t.destroyed,
	);
	if (allyTower) {
		const wps = LANE_WAYPOINTS[bot.team][lane];
		return wps[2] ?? allyTower.pos;
	}
	return enemyGoal;
}

function chooseAbility(
	bot: ChampionState,
	enemyChamp: ChampionState | undefined,
	allies: readonly ChampionState[],
): { slot?: AbilitySlot; dir?: Vec2; pos?: Vec2; targetId?: string } {
	const spec = getChampionSpec(bot.specId);
	const hpRatio = bot.hp / bot.maxHp;
	for (const slot of ["r", "e", "w", "q"] as const) {
		if (bot.abilityLevels[slot] <= 0 || bot.abilityCooldowns[slot] > 0) {
			continue;
		}
		const ab = spec.abilities[slot];
		if (bot.mana < ab.manaCost) {
			continue;
		}
		if (ab.kind === "ally_cast") {
			const hurtAlly = allies.find(
				(a) =>
					a.deadTimer <= 0 &&
					a.hp / a.maxHp < 0.78 &&
					dist(a.pos, bot.pos) <= ab.range + 60,
			);
			if (hurtAlly) {
				return { slot, targetId: hurtAlly.id };
			}
			continue;
		}
		if (ab.kind === "self_buff") {
			if (
				hpRatio < 0.7 ||
				(enemyChamp && dist(enemyChamp.pos, bot.pos) <= bot.attackRange + 170)
			) {
				return { slot };
			}
			continue;
		}
		if (!enemyChamp) {
			continue;
		}
		const d = dist(enemyChamp.pos, bot.pos);
		if (d <= Math.max(ab.range, ab.radius ?? 160) + 40) {
			const dir = normalize({
				x: enemyChamp.pos.x - bot.pos.x,
				y: enemyChamp.pos.y - bot.pos.y,
			});
			if (ab.kind === "dash" && hpRatio < 0.35 && !ab.backwardDash) {
				const f = FOUNTAINS[bot.team].pos;
				return {
					slot,
					dir: normalize({ x: f.x - bot.pos.x, y: f.y - bot.pos.y }),
				};
			}
			return { slot, dir, pos: enemyChamp.pos, targetId: enemyChamp.id };
		}
	}
	return {};
}

function chooseSummoner(
	bot: ChampionState,
	enemyChamp: ChampionState | undefined,
): { idx?: 0 | 1; dir?: Vec2; targetId?: string } {
	const hpRatio = bot.hp / bot.maxHp;
	if (bot.summonerCooldowns[1] <= 0) {
		const sp = bot.summonerSpells[1];
		if (sp === "heal" && hpRatio < 0.45) {
			return { idx: 1 };
		}
		if (
			sp === "ignite" &&
			enemyChamp &&
			enemyChamp.hp / enemyChamp.maxHp < 0.42 &&
			dist(bot.pos, enemyChamp.pos) <= 320
		) {
			return { idx: 1, targetId: enemyChamp.id };
		}
	}
	if (
		bot.summonerCooldowns[0] <= 0 &&
		bot.summonerSpells[0] === "flash" &&
		hpRatio < 0.24 &&
		enemyChamp
	) {
		const f = FOUNTAINS[bot.team].pos;
		return {
			idx: 0,
			dir: normalize({ x: f.x - bot.pos.x, y: f.y - bot.pos.y }),
		};
	}
	return {};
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
		const enemyTeam: Team = bot.team === "blue" ? "red" : "blue";
		const allies = state.champions.filter((c) => c.team === bot.team);
		const enemyChamps = vis.champions.filter(
			(c) => c.team === enemyTeam && c.deadTimer <= 0,
		);
		const enemyMinions = vis.minions.filter(
			(m) => m.team === enemyTeam && m.hp > 0,
		);
		buyWithAdvisor(bot, memory, state, enemyChamps);

		const levelUpSlot = pickSkillToUpgrade(bot);
		const hpRatio = bot.hp / bot.maxHp;
		const manaRatio = bot.mana / bot.maxMana;
		const fountain = FOUNTAINS[bot.team];
		const onFountain = dist(bot.pos, fountain.pos) <= fountain.radius + 70;
		const teamSignals = getActiveTeamSignals(signals, bot.team);

		// Wait on fountain until topped off
		if (onFountain && (hpRatio < 0.88 || manaRatio < 0.8)) {
			commands.push({ championId: bot.id, levelUpSlot });
			continue;
		}

		// Danger: enemy tower targeting bot OR entering enemy tower without allied minions
		const dangerousTower = state.towers.find((t) => {
			if (t.team !== enemyTeam || t.destroyed) {
				return false;
			}
			const inside = dist(bot.pos, t.pos) <= t.attackRange + 55;
			if (!inside) {
				return false;
			}
			const hasAlliedMinions = state.minions.some(
				(m) =>
					m.team === bot.team &&
					m.hp > 0 &&
					dist(m.pos, t.pos) <= t.attackRange + 75,
			);
			return t.targetId === bot.id || !hasAlliedMinions;
		});
		if (dangerousTower) {
			memory.towerRetreatUntil[bot.id] = state.time + 1.6;
		}
		if ((memory.towerRetreatUntil[bot.id] ?? 0) > state.time) {
			const safe = pickSafeRetreatPoint(bot, state);
			commands.push({
				championId: bot.id,
				moveTarget: maybePlanTarget(bot, memory, safe, state.time),
				attackPressed: false,
				levelUpSlot,
			});
			continue;
		}

		// Healing fruit detour when moderately hurt
		if (hpRatio < 0.65) {
			const fruit = world.plants.find(
				(p) =>
					p.alive && p.kind === "healing_fruit" && dist(p.pos, bot.pos) <= 520,
			);
			if (fruit) {
				commands.push({
					championId: bot.id,
					moveTarget: maybePlanTarget(bot, memory, fruit.pos, state.time),
					attackPressed: false,
					levelUpSlot,
				});
				continue;
			}
		}

		// Recall on low HP or depleted mana behind allied tower
		if (
			bot.recallRemaining > 0 ||
			hpRatio < 0.3 ||
			(manaRatio < 0.14 && !enemyChamps.some((e) => dist(e.pos, bot.pos) < 350))
		) {
			if (hpRatio < 0.3) {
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
			}
			const safe = pickSafeRetreatPoint(bot, state);
			const enemyClose = enemyChamps.some((e) => dist(e.pos, bot.pos) <= 420);
			const shouldRecall = !enemyClose && dist(bot.pos, safe) <= 220;
			const sum = chooseSummoner(bot, enemyChamps[0]);
			commands.push({
				championId: bot.id,
				moveTarget: shouldRecall
					? undefined
					: maybePlanTarget(bot, memory, safe, state.time),
				recall: shouldRecall && bot.recallRemaining <= 0,
				summonerIndex: sum.idx,
				castDir: sum.dir,
				castTargetId: sum.targetId,
				attackPressed: false,
				levelUpSlot,
			});
			continue;
		}

		// React to ally / player tactical signals
		const prioritySignal = teamSignals.find(
			(s) =>
				s.actorId !== bot.id &&
				(s.kind === "objective" ||
					s.kind === "help" ||
					s.kind === "engage" ||
					s.kind === "push") &&
				dist(bot.pos, s.pos) <=
					(bot.role === "jungle" || bot.role === "support" ? 2800 : 1900),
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
			const nearEnemy = enemyChamps.find(
				(e) => dist(e.pos, bot.pos) <= Math.max(bot.attackRange + 140, 340),
			);
			const ab = chooseAbility(bot, nearEnemy, allies);
			const sum = chooseSummoner(bot, nearEnemy);
			commands.push({
				championId: bot.id,
				moveTarget:
					dist(bot.pos, prioritySignal.pos) > 130
						? maybePlanTarget(bot, memory, prioritySignal.pos, state.time)
						: undefined,
				attackPressed: Boolean(nearEnemy),
				attackTargetId: nearEnemy?.id,
				castSlot: ab.slot,
				castDir: ab.dir,
				castPos: ab.pos,
				castTargetId: ab.targetId ?? sum.targetId,
				summonerIndex: sum.idx,
				levelUpSlot,
			});
			continue;
		}

		// Support holds smoothly beside allied carry with hysteresis (prevents twitching)
		if (bot.role === "support") {
			const carry = allies.find(
				(a) => a.id !== bot.id && a.role === "bot" && a.deadTimer <= 0,
			);
			if (carry) {
				const nearEnemy = enemyChamps.find((e) => dist(e.pos, bot.pos) <= 360);
				const ab = chooseAbility(bot, nearEnemy, allies);
				const dCarry = dist(bot.pos, carry.pos);
				if (dCarry > 250 || (!nearEnemy && dCarry <= 250)) {
					const followSpot = { x: carry.pos.x - 90, y: carry.pos.y + 70 };
					commands.push({
						championId: bot.id,
						moveTarget:
							dCarry > 250
								? maybePlanTarget(bot, memory, followSpot, state.time)
								: undefined,
						attackPressed: Boolean(nearEnemy),
						castSlot: ab.slot,
						castDir: ab.dir,
						castPos: ab.pos,
						castTargetId: ab.targetId,
						levelUpSlot,
					});
					continue;
				}
			}
		}

		// Jungle farming & epic river calls
		if (bot.role === "jungle") {
			const epic =
				state.time >= 160 && hpRatio >= 0.68
					? world.monsters.find(
							(m) =>
								m.alive &&
								(m.kind === "dragon_fire" ||
									m.kind === "dragon_earth" ||
									m.kind === "dragon_ocean" ||
									m.kind === "elder_dragon" ||
									m.kind === "void_ram" ||
									m.kind === "rift_lord"),
						)
					: undefined;
			const camp =
				epic ??
				world.monsters.find(
					(m) =>
						m.alive &&
						(m.kind === "blue_buff" ||
							m.kind === "red_buff" ||
							m.kind === "scuttler"),
				);
			if (camp && enemyChamps.every((e) => dist(e.pos, bot.pos) > 360)) {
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
				}
				commands.push({
					championId: bot.id,
					moveTarget:
						dist(bot.pos, camp.pos) > bot.attackRange + camp.radius - 10
							? maybePlanTarget(bot, memory, camp.pos, state.time)
							: undefined,
					attackPressed: true,
					levelUpSlot,
				});
				continue;
			}
		}

		// Combat with visible enemies / minion wave
		const closeEnemy = enemyChamps.find(
			(e) => dist(e.pos, bot.pos) <= Math.max(bot.attackRange + 190, 380),
		);
		if (closeEnemy) {
			const ab = chooseAbility(bot, closeEnemy, allies);
			const sum = chooseSummoner(bot, closeEnemy);
			const d = dist(bot.pos, closeEnemy.pos);
			const goal = d > bot.attackRange * 0.85 ? closeEnemy.pos : undefined;
			commands.push({
				championId: bot.id,
				moveTarget: goal
					? maybePlanTarget(bot, memory, goal, state.time)
					: undefined,
				attackPressed: true,
				attackTargetId: closeEnemy.id,
				castSlot: ab.slot,
				castDir: ab.dir,
				castPos: ab.pos,
				castTargetId: ab.targetId ?? sum.targetId,
				summonerIndex: sum.idx,
				levelUpSlot,
			});
			continue;
		}

		const closeMinion = enemyMinions.find(
			(m) => dist(m.pos, bot.pos) <= bot.attackRange + 220,
		);
		if (closeMinion) {
			const d = dist(bot.pos, closeMinion.pos);
			commands.push({
				championId: bot.id,
				moveTarget:
					d > bot.attackRange * 0.85
						? maybePlanTarget(bot, memory, closeMinion.pos, state.time)
						: undefined,
				attackPressed: true,
				focusPreference: "minion",
				levelUpSlot,
			});
			continue;
		}

		// Advance with lane wave toward enemy base
		const anchor = pickWaveFrontAnchor(bot, state);
		commands.push({
			championId: bot.id,
			moveTarget:
				dist(bot.pos, anchor) > 95
					? maybePlanTarget(bot, memory, anchor, state.time)
					: undefined,
			attackPressed: true,
			levelUpSlot,
		});
	}
	return commands;
}

export function applyBotJungleInteractions(
	state: GameState,
	world: WorldState,
	vision: VisionState,
	navGrid: NavGrid,
	botIds: ReadonlySet<string>,
): void {
	for (const bot of state.champions) {
		if (!botIds.has(bot.id) || bot.deadTimer > 0) {
			continue;
		}
		if (bot.hp / bot.maxHp < 0.65) {
			const fruit = world.plants.find(
				(pl) =>
					pl.alive &&
					pl.kind === "healing_fruit" &&
					dist(pl.pos, bot.pos) <= 160,
			);
			if (fruit) {
				hitPlant(state, vision, fruit, bot, bot.facing, navGrid);
			}
		}
		if (bot.attackCooldown <= 0) {
			const monster = world.monsters.find(
				(jm) =>
					jm.alive && dist(jm.pos, bot.pos) <= bot.attackRange + jm.radius,
			);
			if (monster) {
				const smiteDmg =
					bot.role === "jungle" &&
					bot.summonerCooldowns[1] <= 0 &&
					monster.hp <= 420 + bot.level * 30
						? 420 + bot.level * 30
						: 0;
				if (smiteDmg > 0) {
					bot.summonerCooldowns[1] = 45;
				}
				state.attackFx.push({
					from: { x: bot.pos.x, y: bot.pos.y },
					to: { x: monster.pos.x, y: monster.pos.y },
					kind: bot.attackRange > 140 ? "bolt" : "slash",
					team: bot.team,
					remaining: 0.22,
					maxLife: 0.22,
				});
				damageMonster(state, world, vision, monster, bot.ad + smiteDmg, bot);
				bot.attackCooldown = 1 / bot.attackSpeed;
			}
		}
	}
}
