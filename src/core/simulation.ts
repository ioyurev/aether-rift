import {
	applyDamage,
	applyHeal,
	castAbility,
	castSummonerSpell,
	mitigateDamage,
} from "./abilities";
import { getChampionSpec, getMaxXpForLevel } from "./champions";
import {
	CHAMPION_RADIUS,
	createInitialTowers,
	dist,
	FOUNTAINS,
	LANE_WAYPOINTS,
	normalize,
} from "./map";
import { findPath, type NavGrid, resolveWallCollision } from "./navgrid";
import type {
	AbilitySlot,
	ChampionState,
	GameState,
	Lane,
	MatchParticipantConfig,
	MinionState,
	PlayerCommand,
	Team,
	TowerState,
} from "./types";

export const SIM_TICK_DT = 0.05;
const RECALL_DURATION = 6.0;
const PASSIVE_GOLD_PER_SEC = 3.0;
const PASSIVE_XP_PER_SEC = 4.5;
const WAVE_INTERVAL = 25.0;
const LANES: readonly Lane[] = ["top", "mid", "bot"];

export function createMatchState(
	participants: readonly MatchParticipantConfig[],
): GameState {
	const champions: ChampionState[] = participants.map((p, idx) => {
		const spec = getChampionSpec(p.specId);
		const fountain = FOUNTAINS[p.team].pos;
		const offsetAngle = (idx * Math.PI) / 3;
		return {
			id: p.id,
			specId: spec.id,
			team: p.team,
			role: p.role,
			pos: {
				x: fountain.x + Math.cos(offsetAngle) * 45,
				y: fountain.y + Math.sin(offsetAngle) * 45,
			},
			facing: p.team === "blue" ? { x: 1, y: -1 } : { x: -1, y: 1 },
			path: [],
			hp: spec.maxHp,
			maxHp: spec.maxHp,
			mana: spec.maxMana,
			maxMana: spec.maxMana,
			manaRegen: spec.manaRegen,
			ad: spec.ad,
			ap: spec.ap,
			armor: spec.armor,
			mr: spec.mr,
			moveSpeed: spec.moveSpeed,
			attackRange: spec.attackRange,
			attackSpeed: spec.attackSpeed,
			critPct: 0,
			vampPct: 0,
			abilityHaste: 0,
			armorPenPct: 0,
			hasAntiHeal: false,
			keystone: p.keystone ?? "sustained",
			keystoneStacks: 0,
			keystoneCd: 0,
			radius: CHAMPION_RADIUS,
			level: 1,
			xp: 0,
			gold: 500,
			skillPoints: 0,
			abilityLevels: { q: 1, w: 0, e: 0, r: 0 },
			abilityCooldowns: { q: 0, w: 0, e: 0, r: 0 },
			summonerSpells: p.summonerSpells ?? [
				"flash",
				p.role === "jungle" ? "smite" : "heal",
			],
			summonerCooldowns: [0, 0],
			attackCooldown: 0,
			recallRemaining: 0,
			deadTimer: 0,
			kills: 0,
			deaths: 0,
			assists: 0,
			cs: 0,
			killStreak: 0,
			passiveStacks: 0,
			statuses: [],
			buffs: [],
			recentDamagers: {},
		};
	});

	return {
		tick: 0,
		time: 0,
		phase: "playing",
		winner: null,
		firstBloodTaken: false,
		nexusShieldUsed: { blue: false, red: false },
		waveIndex: 0,
		nextWaveTime: 5.0,
		nextEntityId: 100,
		champions,
		minions: [],
		towers: createInitialTowers(),
		projectiles: [],
		zones: [],
		events: [],
		attackFx: [],
		abilityFx: [],
	};
}

function checkLevelUp(champ: ChampionState): void {
	const spec = getChampionSpec(champ.specId);
	while (champ.level < 15 && champ.xp >= getMaxXpForLevel(champ.level)) {
		champ.xp -= getMaxXpForLevel(champ.level);
		champ.level += 1;
		champ.skillPoints += 1;
		champ.maxHp += spec.hpPerLevel;
		champ.hp += spec.hpPerLevel;
		champ.maxMana += spec.manaPerLevel;
		champ.mana += spec.manaPerLevel;
		champ.ad += spec.adPerLevel;
		champ.armor += spec.armorPerLevel;
		champ.mr += spec.mrPerLevel;
	}
}

function spawnWave(state: GameState): void {
	state.waveIndex += 1;
	const isFirst = state.waveIndex === 1;
	const hasCannon = state.waveIndex % 3 === 0;

	for (const team of ["blue", "red"] as const) {
		const enemyTeam: Team = team === "blue" ? "red" : "blue";
		for (const lane of LANES) {
			const waypoints = LANE_WAYPOINTS[team][lane];
			const start = waypoints[0];
			if (!start) {
				continue;
			}
			const enemyInhib = state.towers.find(
				(t) => t.team === enemyTeam && t.lane === lane && t.tier === 3,
			);
			const spawnSuper = Boolean(enemyInhib?.destroyed);
			const kinds: Array<MinionState["kind"]> = spawnSuper
				? ["super", "melee", "melee", "ranged", "ranged"]
				: hasCannon
					? ["cannon", "melee", "melee", "ranged", "ranged"]
					: ["melee", "melee", "ranged", "ranged"];

			for (let i = 0; i < kinds.length; i += 1) {
				const kind = kinds[i];
				if (!kind) {
					continue;
				}
				state.nextEntityId += 1;
				const maxHp =
					kind === "super"
						? 1350
						: kind === "cannon"
							? 720
							: kind === "melee"
								? 420
								: 280;
				const spread = (i - 2) * 26;
				state.minions.push({
					id: `m_${state.nextEntityId}`,
					team,
					lane,
					kind,
					pos: { x: start.x + spread, y: start.y + spread * 0.5 },
					hp: maxHp,
					maxHp,
					ad:
						kind === "super"
							? 75
							: kind === "cannon"
								? 42
								: kind === "melee"
									? 18
									: 26,
					attackRange: kind === "ranged" ? 210 : 75,
					moveSpeed: isFirst && lane !== "mid" ? 310 : 240,
					radius: kind === "super" ? 24 : 18,
					waypointIndex: 1,
					attackCooldown: 0,
					goldValue:
						kind === "super" || kind === "cannon"
							? 85
							: kind === "melee"
								? 65
								: 40,
					xpValue: kind === "cannon" ? 75 : 52,
					firstWaveBoost: isFirst && lane !== "mid",
				});
			}
		}
	}
}

function handleMinionDeath(
	state: GameState,
	minion: MinionState,
	killerChampionId?: string,
): void {
	const enemyTeam: Team = minion.team === "blue" ? "red" : "blue";
	const killer = killerChampionId
		? state.champions.find(
				(c) => c.id === killerChampionId && c.team === enemyTeam,
			)
		: undefined;
	if (killer) {
		killer.gold += minion.goldValue;
		killer.cs += 1;
		killer.xp += minion.xpValue;
	}
	for (const champ of state.champions) {
		if (
			champ.team !== enemyTeam ||
			champ.deadTimer > 0 ||
			champ.id === killer?.id
		) {
			continue;
		}
		if (dist(champ.pos, minion.pos) <= 520) {
			if (!killer) {
				champ.gold += Math.round(minion.goldValue * 0.4);
			} else if (champ.role === "support") {
				// Support passive gold sharing when allied lane partner last-hits
				champ.gold += Math.round(minion.goldValue * 0.5);
			}
			champ.xp += Math.round(minion.xpValue * 0.65);
		}
	}
}

function damageTower(
	state: GameState,
	tower: TowerState,
	rawDamage: number,
	attackerTeam: Team,
	attackerId?: string,
): number {
	if (tower.destroyed || rawDamage <= 0) {
		return 0;
	}
	const hasMinionsNearby = state.minions.some(
		(m) =>
			m.team === attackerTeam &&
			m.hp > 0 &&
			dist(m.pos, tower.pos) <= tower.attackRange + 80,
	);
	const backdoorFactor = hasMinionsNearby ? 1.0 : tower.tier === 4 ? 0.2 : 0.25;
	const earlyFortification = state.time < 180 && tower.tier === 1 ? 65 : 0;
	const effectiveDamage = mitigateDamage(
		rawDamage * backdoorFactor,
		40 + earlyFortification,
		"physical",
	);

	let remaining = effectiveDamage;
	if (tower.shield > 0) {
		const absorbed = Math.min(tower.shield, remaining);
		tower.shield -= absorbed;
		remaining -= absorbed;
	}

	const prevHp = tower.hp;
	tower.hp = Math.max(0, tower.hp - remaining);

	if (tower.tier === 1 && tower.platesRemaining > 0 && state.time < 360) {
		const thresholdStep = tower.maxHp / 4;
		const expectedPlates = Math.max(
			0,
			Math.min(3, Math.ceil(tower.hp / thresholdStep) - 1),
		);
		while (tower.platesRemaining > expectedPlates) {
			tower.platesRemaining -= 1;
			const plateGold = 120;
			const killer = attackerId
				? state.champions.find((c) => c.id === attackerId)
				: undefined;
			if (killer) {
				killer.gold += plateGold;
			}
			state.events.push({
				time: state.time,
				kind: "tower_plate",
				actorId: attackerId,
				targetId: tower.id,
				team: attackerTeam,
				value: plateGold,
			});
		}
	}

	if (prevHp > 0 && tower.hp <= 0) {
		tower.destroyed = true;
		tower.targetId = null;
		tower.consecutiveHits = 0;
		state.events.push({
			time: state.time,
			kind: "tower_destroyed",
			actorId: attackerId,
			targetId: tower.id,
			team: attackerTeam,
		});

		if (tower.tier === 4) {
			state.phase = "ended";
			state.winner = attackerTeam;
			state.events.push({
				time: state.time,
				kind: "match_end",
				team: attackerTeam,
			});
		} else if (tower.tier === 3) {
			tower.respawnTimer = state.time < 780 ? 240 : 300;
			if (!state.nexusShieldUsed[tower.team] && state.time < 1080) {
				const nexus = state.towers.find(
					(t) => t.team === tower.team && t.tier === 4,
				);
				if (nexus && !nexus.destroyed) {
					nexus.shield = nexus.maxHp;
					nexus.shieldRemaining = 20;
					state.nexusShieldUsed[tower.team] = true;
					state.events.push({
						time: state.time,
						kind: "nexus_shield",
						team: tower.team,
					});
				}
			}
		}
	}

	return effectiveDamage;
}

function getEffectiveMoveSpeed(c: ChampionState): number {
	const bonus = c.buffs
		.filter((b) => b.kind === "move_speed")
		.reduce((s, b) => s + b.value, 0);
	const maxSlow = c.statuses
		.filter((s) => s.type === "slow")
		.reduce((m, s) => Math.max(m, s.magnitude), 0);
	return Math.max(120, (c.moveSpeed + bonus) * (1 - maxSlow));
}

function performAutoAttack(
	state: GameState,
	champ: ChampionState,
	cmd: PlayerCommand,
): void {
	if (champ.attackCooldown > 0 || champ.deadTimer > 0) {
		return;
	}
	const pref = cmd.focusPreference ?? "auto";
	const enemyTeam: Team = champ.team === "blue" ? "red" : "blue";
	const range = champ.attackRange;

	const findEnemyChamp = (): ChampionState | undefined =>
		state.champions.find(
			(c) =>
				(cmd.attackTargetId ? c.id === cmd.attackTargetId : true) &&
				c.team === enemyTeam &&
				c.deadTimer <= 0 &&
				dist(champ.pos, c.pos) <= range + c.radius,
		);
	const findEnemyMinion = (): MinionState | undefined => {
		let best: MinionState | undefined;
		for (const m of state.minions) {
			if (
				m.team === enemyTeam &&
				m.hp > 0 &&
				dist(champ.pos, m.pos) <= range + m.radius
			) {
				if (!best || m.hp < best.hp) {
					best = m;
				}
			}
		}
		return best;
	};
	const findEnemyTower = (): TowerState | undefined =>
		state.towers.find(
			(t) =>
				t.team === enemyTeam &&
				!t.destroyed &&
				dist(champ.pos, t.pos) <= range + t.radius,
		);

	const asBonus = champ.buffs
		.filter((b) => b.kind === "attack_speed")
		.reduce((s, b) => s + b.value, 0);
	const veyraBonus = champ.specId === "veyra" ? champ.passiveStacks * 0.06 : 0;
	const atkSpeed = champ.attackSpeed * (1 + asBonus + veyraBonus);

	const fxKind = getChampionSpec(champ.specId).isMelee ? "slash" : "bolt";
	const pushFx = (to: { readonly x: number; readonly y: number }): void => {
		state.attackFx.push({
			from: { x: champ.pos.x, y: champ.pos.y },
			to: { x: to.x, y: to.y },
			kind: fxKind,
			team: champ.team,
			remaining: 0.24,
			maxLife: 0.24,
		});
	};

	const faceToward = (targetPos: {
		readonly x: number;
		readonly y: number;
	}): void => {
		const d = normalize({
			x: targetPos.x - champ.pos.x,
			y: targetPos.y - champ.pos.y,
		});
		if (Math.abs(d.x) > 1e-4 || Math.abs(d.y) > 1e-4) {
			champ.facing = d;
		}
	};

	const hitChamp = (target: ChampionState): void => {
		faceToward(target.pos);
		pushFx(target.pos);
		const isCrit =
			champ.critPct > 0 &&
			(state.tick + champ.kills) %
				Math.max(1, Math.round(100 / champ.critPct)) ===
				0;
		const sustainedBonus =
			champ.keystone === "sustained" ? champ.keystoneStacks * 4 : 0;
		const rawDmg = (champ.ad + sustainedBonus) * (isCrit ? 1.75 : 1);
		const dealt = applyDamage(
			state,
			target,
			rawDmg,
			"physical",
			champ.id,
			Math.min(0.6, champ.armorPenPct / 100),
		);
		if (champ.vampPct > 0 && dealt > 0) {
			applyHeal(champ, dealt * (champ.vampPct / 100));
		}
		if (champ.hasAntiHeal) {
			target.buffs.push({ kind: "grievous_wounds", remaining: 3, value: 0.5 });
		}
		if (champ.keystone === "sustained") {
			champ.keystoneStacks = Math.min(6, champ.keystoneStacks + 1);
			if (champ.keystoneStacks >= 6 && dealt > 0) {
				applyHeal(champ, dealt * 0.1);
			}
		} else if (champ.keystone === "burst" && champ.keystoneCd <= 0) {
			champ.keystoneStacks += 1;
			if (champ.keystoneStacks >= 3) {
				champ.keystoneStacks = 0;
				champ.keystoneCd = 12;
				applyDamage(state, target, 45 + champ.level * 12, "magic", champ.id);
			}
		} else if (champ.keystone === "tempo") {
			champ.keystoneStacks = Math.min(6, champ.keystoneStacks + 1);
			champ.buffs.push({
				kind: "attack_speed",
				remaining: 3,
				value: 0.06 * champ.keystoneStacks,
			});
		}
		if (champ.specId === "veyra") {
			champ.passiveStacks = Math.min(4, champ.passiveStacks + 1);
			target.statuses.push({ type: "slow", remaining: 1.0, magnitude: 0.12 });
		} else if (champ.specId === "thorn" && champ.passiveStacks >= 5) {
			applyHeal(champ, champ.maxHp * 0.08);
			champ.passiveStacks = 0;
		}
		champ.attackCooldown = 1 / atkSpeed;
		champ.recallRemaining = 0;
	};

	const hitMinion = (m: MinionState): void => {
		faceToward(m.pos);
		pushFx(m.pos);
		m.hp = Math.max(0, m.hp - champ.ad);
		if (m.hp <= 0) {
			handleMinionDeath(state, m, champ.id);
		}
		champ.attackCooldown = 1 / atkSpeed;
		champ.recallRemaining = 0;
	};

	const hitTower = (t: TowerState): void => {
		faceToward(t.pos);
		pushFx(t.pos);
		damageTower(state, t, champ.ad, champ.team, champ.id);
		champ.attackCooldown = 1 / atkSpeed;
		champ.recallRemaining = 0;
	};

	if (pref === "minion") {
		const m = findEnemyMinion();
		if (m) {
			hitMinion(m);
			return;
		}
	} else if (pref === "tower") {
		const t = findEnemyTower();
		if (t) {
			hitTower(t);
			return;
		}
	}

	const ec = findEnemyChamp();
	if (ec) {
		hitChamp(ec);
		return;
	}
	const em = findEnemyMinion();
	if (em) {
		hitMinion(em);
		return;
	}
	const et = findEnemyTower();
	if (et) {
		hitTower(et);
	}
}

export function stepSimulation(
	state: GameState,
	commands: readonly PlayerCommand[],
	dt: number,
	navGrid: NavGrid,
): void {
	if (state.phase === "ended") {
		return;
	}

	state.tick += 1;
	state.time += dt;
	for (const fx of state.attackFx) {
		fx.remaining -= dt;
	}
	state.attackFx = state.attackFx.filter((fx) => fx.remaining > 0);
	for (const afx of state.abilityFx) {
		afx.remaining -= dt;
	}
	state.abilityFx = state.abilityFx.filter((afx) => afx.remaining > 0);

	if (state.time >= state.nextWaveTime) {
		spawnWave(state);
		state.nextWaveTime += WAVE_INTERVAL;
	}

	const cmdById = new Map<string, PlayerCommand>();
	for (const cmd of commands) {
		cmdById.set(cmd.championId, cmd);
	}

	for (const champ of state.champions) {
		const cmdEarly = cmdById.get(champ.id);
		if (cmdEarly?.levelUpSlot && champ.skillPoints > 0) {
			const slot = cmdEarly.levelUpSlot;
			const maxRank = slot === "r" ? 3 : 4;
			const minLevel = slot === "r" ? 5 : 1;
			if (champ.level >= minLevel && champ.abilityLevels[slot] < maxRank) {
				champ.abilityLevels[slot] += 1;
				champ.skillPoints -= 1;
			}
		}

		if (champ.deadTimer > 0) {
			champ.deadTimer = Math.max(0, champ.deadTimer - dt);
			if (champ.deadTimer === 0) {
				champ.pos = { ...FOUNTAINS[champ.team].pos };
				champ.hp = champ.maxHp;
				champ.mana = champ.maxMana;
				champ.statuses = [];
				champ.buffs = [];
			}
			continue;
		}

		champ.gold += PASSIVE_GOLD_PER_SEC * dt;
		champ.xp += PASSIVE_XP_PER_SEC * dt;
		champ.mana = Math.min(champ.maxMana, champ.mana + champ.manaRegen * dt);
		champ.attackCooldown = Math.max(0, champ.attackCooldown - dt);
		champ.keystoneCd = Math.max(0, champ.keystoneCd - dt);

		for (const slot of [
			"q",
			"w",
			"e",
			"r",
		] as const satisfies readonly AbilitySlot[]) {
			champ.abilityCooldowns[slot] = Math.max(
				0,
				champ.abilityCooldowns[slot] - dt,
			);
		}
		champ.summonerCooldowns[0] = Math.max(0, champ.summonerCooldowns[0] - dt);
		champ.summonerCooldowns[1] = Math.max(0, champ.summonerCooldowns[1] - dt);

		for (const s of champ.statuses) {
			s.remaining -= dt;
		}
		champ.statuses = champ.statuses.filter((s) => s.remaining > 0);
		for (const b of champ.buffs) {
			b.remaining -= dt;
		}
		champ.buffs = champ.buffs.filter((b) => b.remaining > 0);

		const fountain = FOUNTAINS[champ.team];
		if (dist(champ.pos, fountain.pos) <= fountain.radius) {
			const hasBoost = champ.buffs.some(
				(b) => b.kind === "fountain_recall_regen",
			);
			const mult = hasBoost ? 2 : 1;
			champ.hp = Math.min(
				champ.maxHp,
				champ.hp + champ.maxHp * 0.12 * mult * dt,
			);
			champ.mana = Math.min(
				champ.maxMana,
				champ.mana + champ.maxMana * 0.15 * mult * dt,
			);
		}

		if (champ.recallRemaining > 0) {
			champ.recallRemaining = Math.max(0, champ.recallRemaining - dt);
			if (champ.recallRemaining === 0) {
				champ.pos = { ...fountain.pos };
				champ.path = [];
				champ.buffs.push({
					kind: "fountain_recall_regen",
					remaining: 5,
					value: 2,
				});
			}
		}

		const cmd = cmdById.get(champ.id);
		if (cmd) {
			if (cmd.recall && champ.recallRemaining <= 0) {
				champ.recallRemaining = RECALL_DURATION;
				champ.path = [];
			}
			if (cmd.summonerIndex !== undefined) {
				castSummonerSpell(
					state,
					champ,
					cmd.summonerIndex,
					cmd.castDir ?? { x: 0, y: 0 },
					cmd.castTargetId,
					navGrid,
				);
			}
			if (cmd.castSlot) {
				const spec = getChampionSpec(champ.specId).abilities[cmd.castSlot];
				castAbility(
					state,
					champ,
					spec,
					cmd.castDir ?? { x: 0, y: 0 },
					cmd.castPos,
					cmd.castTargetId,
					navGrid,
				);
			}

			const immobilized = champ.statuses.some(
				(s) => s.type === "stun" || s.type === "root" || s.type === "stasis",
			);
			if (!immobilized) {
				const speed = getEffectiveMoveSpeed(champ);
				if (
					cmd.moveDir &&
					(Math.abs(cmd.moveDir.x) > 0.01 || Math.abs(cmd.moveDir.y) > 0.01)
				) {
					const d = normalize(cmd.moveDir);
					champ.facing = d;
					champ.path = [];
					champ.recallRemaining = 0;
					champ.pos = resolveWallCollision(
						{
							x: champ.pos.x + d.x * speed * dt,
							y: champ.pos.y + d.y * speed * dt,
						},
						champ.radius,
						navGrid.walls,
					);
				} else if (cmd.moveTarget) {
					champ.path = findPath(navGrid, champ.pos, cmd.moveTarget);
					champ.recallRemaining = 0;
				}
			}

			if (cmd.attackPressed || cmd.attackTargetId) {
				performAutoAttack(state, champ, cmd);
			}
		}

		const immobilized = champ.statuses.some(
			(s) => s.type === "stun" || s.type === "root" || s.type === "stasis",
		);
		if (!immobilized && champ.path.length > 0) {
			const nextWp = champ.path[0];
			if (nextWp) {
				const d = dist(champ.pos, nextWp);
				const step = getEffectiveMoveSpeed(champ) * dt;
				if (d <= step) {
					champ.pos = resolveWallCollision(nextWp, champ.radius, navGrid.walls);
					champ.path.shift();
				} else {
					const dir = normalize({
						x: nextWp.x - champ.pos.x,
						y: nextWp.y - champ.pos.y,
					});
					champ.facing = dir;
					champ.pos = resolveWallCollision(
						{ x: champ.pos.x + dir.x * step, y: champ.pos.y + dir.y * step },
						champ.radius,
						navGrid.walls,
					);
				}
			}
		}

		checkLevelUp(champ);
	}

	for (const proj of state.projectiles) {
		const step = proj.speed * dt;
		proj.pos = {
			x: proj.pos.x + proj.dir.x * step,
			y: proj.pos.y + proj.dir.y * step,
		};
		for (const champ of state.champions) {
			if (
				champ.team === proj.team ||
				champ.deadTimer > 0 ||
				proj.hitIds.includes(champ.id) ||
				proj.hitIds.length >= proj.pierceLeft
			) {
				continue;
			}
			if (dist(proj.pos, champ.pos) <= proj.width * 0.5 + champ.radius) {
				proj.hitIds.push(champ.id);
				applyDamage(state, champ, proj.damage, proj.damageType, proj.ownerId);
				if (proj.ccType && proj.ccDuration) {
					const traveled = dist(proj.origin, proj.pos);
					const dur = proj.stunScaleByDistance
						? Math.min(2.2, proj.ccDuration + traveled / 1400)
						: proj.ccDuration;
					champ.statuses.push({
						type: proj.ccType,
						remaining: dur,
						magnitude: proj.ccMagnitude ?? 0.3,
					});
				}
			}
		}
	}
	state.projectiles = state.projectiles.filter(
		(p) => p.hitIds.length < p.pierceLeft && dist(p.origin, p.pos) < p.maxRange,
	);

	for (const zone of state.zones) {
		zone.remaining -= dt;
		if (zone.remaining <= 0) {
			for (const champ of state.champions) {
				if (
					champ.team !== zone.team &&
					champ.deadTimer <= 0 &&
					dist(zone.pos, champ.pos) <= zone.radius
				) {
					applyDamage(state, champ, zone.damage, zone.damageType, zone.ownerId);
					if (zone.ccType && zone.ccDuration) {
						champ.statuses.push({
							type: zone.ccType,
							remaining: zone.ccDuration,
							magnitude: zone.ccMagnitude ?? 0.3,
						});
					}
				}
			}
		}
	}
	state.zones = state.zones.filter((z) => z.remaining > 0);

	for (const minion of state.minions) {
		if (minion.hp <= 0) {
			continue;
		}
		minion.attackCooldown = Math.max(0, minion.attackCooldown - dt);
		const enemyTeam: Team = minion.team === "blue" ? "red" : "blue";
		const enemyMinion = state.minions.find(
			(m) =>
				m.team === enemyTeam &&
				m.hp > 0 &&
				dist(minion.pos, m.pos) <= minion.attackRange + m.radius,
		);
		const enemyTower = state.towers.find(
			(t) =>
				t.team === enemyTeam &&
				!t.destroyed &&
				dist(minion.pos, t.pos) <= minion.attackRange + t.radius,
		);
		const enemyChamp = state.champions.find(
			(c) =>
				c.team === enemyTeam &&
				c.deadTimer <= 0 &&
				dist(minion.pos, c.pos) <= minion.attackRange + c.radius,
		);

		if (enemyMinion) {
			if (minion.attackCooldown <= 0) {
				state.attackFx.push({
					from: { x: minion.pos.x, y: minion.pos.y },
					to: { x: enemyMinion.pos.x, y: enemyMinion.pos.y },
					kind: minion.kind === "ranged" ? "bolt" : "slash",
					team: minion.team,
					remaining: 0.16,
					maxLife: 0.16,
				});
				enemyMinion.hp = Math.max(0, enemyMinion.hp - minion.ad);
				if (enemyMinion.hp <= 0) {
					handleMinionDeath(state, enemyMinion);
				}
				minion.attackCooldown = 1.1;
			}
		} else if (enemyTower) {
			if (minion.attackCooldown <= 0) {
				state.attackFx.push({
					from: { x: minion.pos.x, y: minion.pos.y },
					to: { x: enemyTower.pos.x, y: enemyTower.pos.y },
					kind: minion.kind === "ranged" ? "bolt" : "slash",
					team: minion.team,
					remaining: 0.16,
					maxLife: 0.16,
				});
				damageTower(state, enemyTower, minion.ad, minion.team);
				minion.attackCooldown = 1.1;
			}
		} else if (enemyChamp) {
			if (minion.attackCooldown <= 0) {
				state.attackFx.push({
					from: { x: minion.pos.x, y: minion.pos.y },
					to: { x: enemyChamp.pos.x, y: enemyChamp.pos.y },
					kind: minion.kind === "ranged" ? "bolt" : "slash",
					team: minion.team,
					remaining: 0.16,
					maxLife: 0.16,
				});
				applyDamage(state, enemyChamp, minion.ad, "physical", undefined);
				minion.attackCooldown = 1.1;
			}
		} else {
			const waypoints = LANE_WAYPOINTS[minion.team][minion.lane];
			const wp = waypoints[minion.waypointIndex];
			if (wp) {
				const d = dist(minion.pos, wp);
				const step = minion.moveSpeed * dt;
				if (d <= step + 20 && minion.waypointIndex < waypoints.length - 1) {
					minion.waypointIndex += 1;
				} else {
					const dir = normalize({
						x: wp.x - minion.pos.x,
						y: wp.y - minion.pos.y,
					});
					minion.pos = {
						x: minion.pos.x + dir.x * step,
						y: minion.pos.y + dir.y * step,
					};
				}
			}
		}
	}
	state.minions = state.minions.filter((m) => m.hp > 0);

	for (const tower of state.towers) {
		if (tower.shieldRemaining > 0) {
			tower.shieldRemaining = Math.max(0, tower.shieldRemaining - dt);
			if (tower.shieldRemaining === 0) {
				tower.shield = 0;
			}
		}
		if (tower.destroyed) {
			if (tower.tier === 3 && tower.respawnTimer > 0) {
				tower.respawnTimer = Math.max(0, tower.respawnTimer - dt);
				if (tower.respawnTimer === 0) {
					tower.destroyed = false;
					tower.hp = tower.maxHp * 0.5;
					tower.nonAttackingRespawn = true;
				}
			}
			continue;
		}
		if (state.time >= 1080 && tower.tier <= 3) {
			const floorHp = tower.tier === 3 ? tower.maxHp * 0.25 : 0;
			tower.hp = Math.max(floorHp, tower.hp - tower.maxHp * 0.01 * dt);
			if (tower.hp <= 0) {
				tower.destroyed = true;
				continue;
			}
		}
		if (tower.nonAttackingRespawn) {
			continue;
		}

		tower.attackCooldown = Math.max(0, tower.attackCooldown - dt);
		if (tower.attackCooldown > 0) {
			continue;
		}

		const enemyTeam: Team = tower.team === "blue" ? "red" : "blue";
		const minionTarget = state.minions.find(
			(m) =>
				m.team === enemyTeam &&
				m.hp > 0 &&
				dist(tower.pos, m.pos) <= tower.attackRange,
		);
		const champTarget = state.champions.find(
			(c) =>
				c.team === enemyTeam &&
				c.deadTimer <= 0 &&
				dist(tower.pos, c.pos) <= tower.attackRange,
		);

		if (minionTarget) {
			tower.targetId = minionTarget.id;
			tower.consecutiveHits = 0;
			minionTarget.hp = Math.max(0, minionTarget.hp - tower.ad * 1.15);
			if (minionTarget.hp <= 0) {
				handleMinionDeath(state, minionTarget);
			}
			tower.attackCooldown = 1.05;
		} else if (champTarget) {
			if (tower.targetId === champTarget.id) {
				tower.consecutiveHits = Math.min(5, tower.consecutiveHits + 1);
			} else {
				tower.targetId = champTarget.id;
				tower.consecutiveHits = 1;
			}
			const rampMultiplier = 1 + (tower.consecutiveHits - 1) * 0.35;
			applyDamage(
				state,
				champTarget,
				tower.ad * rampMultiplier,
				"physical",
				undefined,
				0.5,
			);
			tower.attackCooldown = 1.05;
		} else {
			tower.targetId = null;
			tower.consecutiveHits = 0;
		}
	}
}
