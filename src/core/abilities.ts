import { getChampionSpec, SUMMONER_SPELLS } from "./champions";
import { dist, normalize } from "./map";
import { type NavGrid, resolveWallCollision } from "./navgrid";
import type {
	AbilitySpec,
	ChampionState,
	DamageType,
	GameState,
	SummonerSpellId,
	Vec2,
} from "./types";

export function mitigateDamage(
	raw: number,
	resist: number,
	damageType: DamageType,
): number {
	if (raw <= 0) {
		return 0;
	}
	if (damageType === "true") {
		return raw;
	}
	const effectiveResist = Math.max(-50, resist);
	const multiplier =
		effectiveResist >= 0
			? 100 / (100 + effectiveResist)
			: 2 - 100 / (100 - effectiveResist);
	return raw * multiplier;
}

export function applyHeal(target: ChampionState, amount: number): number {
	if (target.deadTimer > 0 || amount <= 0) {
		return 0;
	}
	const hasGrievous = target.buffs.some((b) => b.kind === "grievous_wounds");
	const effective = hasGrievous ? amount * 0.5 : amount;
	const before = target.hp;
	target.hp = Math.min(target.maxHp, target.hp + effective);
	return target.hp - before;
}

function grantKillCredit(
	state: GameState,
	victim: ChampionState,
	killerId: string | undefined,
): void {
	victim.deaths += 1;
	victim.deadTimer = Math.min(52, 6 + Math.floor(state.time / 28) * 3);
	victim.hp = 0;
	victim.recallRemaining = 0;
	victim.path = [];
	const bountyBonus = Math.max(0, Math.min(450, (victim.killStreak - 1) * 100));
	victim.killStreak = 0;

	const killer = killerId
		? state.champions.find((c) => c.id === killerId)
		: undefined;
	if (!killer || killer.team === victim.team) {
		return;
	}

	killer.kills += 1;
	killer.killStreak += 1;
	let reward = 300 + bountyBonus;
	if (!state.firstBloodTaken) {
		state.firstBloodTaken = true;
		reward += 150;
		state.events.push({
			time: state.time,
			kind: "first_blood",
			actorId: killer.id,
			targetId: victim.id,
			team: killer.team,
			value: 150,
		});
	}
	killer.gold += reward;
	killer.xp += 180;

	for (const [assisterId, hitTime] of Object.entries(victim.recentDamagers)) {
		if (assisterId === killer.id || state.time - hitTime > 10) {
			continue;
		}
		const assister = state.champions.find((c) => c.id === assisterId);
		if (assister && assister.team === killer.team) {
			assister.assists += 1;
			assister.gold += 150;
			assister.xp += 90;
		}
	}

	victim.recentDamagers = {};
	state.events.push({
		time: state.time,
		kind: "kill",
		actorId: killer.id,
		targetId: victim.id,
		team: killer.team,
		value: reward,
	});
}

export function applyDamage(
	state: GameState,
	target: ChampionState,
	rawAmount: number,
	damageType: DamageType,
	attackerId: string | undefined,
	armorPenRatio = 0,
): number {
	if (target.deadTimer > 0 || rawAmount <= 0) {
		return 0;
	}
	const resistBase =
		damageType === "physical" ? target.armor * (1 - armorPenRatio) : target.mr;
	const bonusResist = target.buffs
		.filter((b) => b.kind === "armor_mr")
		.reduce((sum, b) => sum + b.value, 0);
	const dealt = mitigateDamage(rawAmount, resistBase + bonusResist, damageType);

	let remaining = dealt;
	for (const buff of target.buffs) {
		if (buff.kind === "shield" && buff.value > 0 && remaining > 0) {
			const absorbed = Math.min(buff.value, remaining);
			buff.value -= absorbed;
			remaining -= absorbed;
		}
	}
	target.buffs = target.buffs.filter(
		(b) => b.kind !== "shield" || b.value > 0.01,
	);

	target.hp = Math.max(0, target.hp - remaining);
	if (dealt > 0) {
		target.recallRemaining = 0;
		if (attackerId) {
			target.recentDamagers[attackerId] = state.time;
		}
		if (target.specId === "thorn") {
			target.passiveStacks = Math.min(5, target.passiveStacks + 1);
		}
	}

	if (target.hp <= 0) {
		grantKillCredit(state, target, attackerId);
	}
	return dealt;
}

function isSilencedOrStunned(c: ChampionState): boolean {
	return c.statuses.some(
		(s) => s.type === "stun" || s.type === "silence" || s.type === "stasis",
	);
}

function computeAbilityDamage(
	caster: ChampionState,
	spec: AbilitySpec,
): number {
	const rank = Math.max(1, caster.abilityLevels[spec.slot]);
	const rankScale = 1 + (rank - 1) * 0.22;
	return (
		spec.baseDamage * rankScale +
		caster.ad * spec.adRatio +
		caster.ap * spec.apRatio
	);
}

export function castAbility(
	state: GameState,
	caster: ChampionState,
	spec: AbilitySpec,
	dir: Vec2,
	targetPos: Vec2 | undefined,
	targetId: string | undefined,
	navGrid: NavGrid,
): boolean {
	if (caster.deadTimer > 0 || isSilencedOrStunned(caster)) {
		return false;
	}
	if (
		caster.abilityLevels[spec.slot] <= 0 ||
		caster.abilityCooldowns[spec.slot] > 0
	) {
		return false;
	}
	if (caster.mana < spec.manaCost) {
		return false;
	}

	const isQuickTap = Math.abs(dir.x) < 1e-4 && Math.abs(dir.y) < 1e-4;
	let autoTargetPos: Vec2 | undefined = targetPos;
	let resolvedDir = dir;
	if (isQuickTap) {
		resolvedDir = caster.facing;
		const isOffensive =
			spec.baseDamage > 0 &&
			(spec.kind === "skillshot" ||
				spec.kind === "aoe_zone" ||
				spec.kind === "cone_cleave" ||
				spec.kind === "targeted_bolt" ||
				(spec.kind === "dash" && Boolean(spec.backwardDash)));
		if (isOffensive) {
			const searchRange = Math.max(spec.range, spec.radius ?? 0);
			const locked = targetId
				? state.champions.find(
						(e) =>
							e.id === targetId &&
							e.team !== caster.team &&
							e.deadTimer <= 0 &&
							dist(caster.pos, e.pos) <= searchRange + e.radius,
					)
				: undefined;
			let bestPos: Vec2 | null = locked ? locked.pos : null;
			let bestDist = Number.POSITIVE_INFINITY;
			if (!bestPos) {
				for (const enemy of state.champions) {
					if (enemy.team === caster.team || enemy.deadTimer > 0) {
						continue;
					}
					const d = dist(caster.pos, enemy.pos);
					if (d <= searchRange + enemy.radius && d < bestDist) {
						bestDist = d;
						bestPos = enemy.pos;
					}
				}
			}
			if (!bestPos) {
				for (const minion of state.minions) {
					if (minion.team === caster.team || minion.hp <= 0) {
						continue;
					}
					const d = dist(caster.pos, minion.pos);
					if (d <= searchRange + minion.radius && d < bestDist) {
						bestDist = d;
						bestPos = minion.pos;
					}
				}
			}
			if (bestPos) {
				resolvedDir = {
					x: bestPos.x - caster.pos.x,
					y: bestPos.y - caster.pos.y,
				};
				if (spec.kind === "aoe_zone" && !autoTargetPos) {
					autoTargetPos = bestPos;
				}
			}
		}
	}
	const normDir = normalize(
		resolvedDir.x === 0 && resolvedDir.y === 0 ? caster.facing : resolvedDir,
	);
	const rawDamage = computeAbilityDamage(caster, spec);
	const heroSpec = getChampionSpec(caster.specId);
	const fxFrom = { x: caster.pos.x, y: caster.pos.y };

	switch (spec.kind) {
		case "self_buff": {
			const dur = spec.buffDuration ?? 3;
			if (spec.shield) {
				caster.buffs.push({
					kind: "shield",
					remaining: dur,
					value: spec.shield + caster.maxHp * 0.08,
				});
			}
			if (spec.moveSpeedBonus) {
				caster.buffs.push({
					kind: "move_speed",
					remaining: dur,
					value: spec.moveSpeedBonus,
				});
			}
			if (spec.attackSpeedBonus) {
				caster.buffs.push({
					kind: "attack_speed",
					remaining: dur,
					value: spec.attackSpeedBonus,
				});
			}
			state.abilityFx.push({
				kind: "aura_ring",
				from: fxFrom,
				to: fxFrom,
				dir: normDir,
				radius: 78,
				color: heroSpec.colorPrimary,
				accent: heroSpec.colorAccent,
				remaining: 0.42,
				maxLife: 0.42,
			});
			break;
		}
		case "ally_cast": {
			const ally =
				state.champions.find(
					(c) =>
						c.id === targetId && c.team === caster.team && c.deadTimer <= 0,
				) ?? caster;
			if (spec.heal) {
				applyHeal(ally, spec.heal + caster.ap * 0.35);
			}
			if (spec.shield) {
				const aegisBonus =
					caster.keystone === "aegis" ? 35 + caster.level * 5 : 0;
				ally.buffs.push({
					kind: "shield",
					remaining: spec.buffDuration ?? 3,
					value: spec.shield + aegisBonus,
				});
			} else if (caster.keystone === "aegis" && spec.heal) {
				ally.buffs.push({
					kind: "shield",
					remaining: 2.5,
					value: 35 + caster.level * 5,
				});
			}
			state.abilityFx.push({
				kind: "aura_ring",
				from: fxFrom,
				to: { x: ally.pos.x, y: ally.pos.y },
				dir: normDir,
				radius: 84,
				color: "#70e0a8",
				accent: "#e9fff4",
				remaining: 0.45,
				maxLife: 0.45,
			});
			break;
		}
		case "skillshot": {
			state.nextEntityId += 1;
			state.projectiles.push({
				id: `proj_${state.nextEntityId}`,
				ownerId: caster.id,
				team: caster.team,
				pos: { ...caster.pos },
				origin: { ...caster.pos },
				dir: normDir,
				speed: spec.speed ?? 800,
				maxRange: spec.range,
				width: spec.width ?? 32,
				color: heroSpec.colorAccent,
				damage: rawDamage,
				damageType: spec.damageType,
				pierceLeft: spec.pierceCount ?? 1,
				hitIds: [],
				ccType: spec.ccType,
				ccDuration: spec.ccDuration,
				ccMagnitude: spec.ccMagnitude,
				stunScaleByDistance: spec.stunScaleByDistance,
			});
			break;
		}
		case "aoe_zone": {
			const center = autoTargetPos ?? {
				x: caster.pos.x + normDir.x * Math.min(spec.range, 200),
				y: caster.pos.y + normDir.y * Math.min(spec.range, 200),
			};
			state.nextEntityId += 1;
			state.zones.push({
				id: `zone_${state.nextEntityId}`,
				ownerId: caster.id,
				team: caster.team,
				pos: center,
				radius: spec.radius ?? 140,
				color: heroSpec.colorPrimary,
				remaining: 0.4,
				damage: rawDamage,
				damageType: spec.damageType,
				ccType: spec.ccType,
				ccDuration: spec.ccDuration,
				ccMagnitude: spec.ccMagnitude,
			});
			break;
		}
		case "dash": {
			const dashDir = spec.backwardDash
				? { x: -normDir.x, y: -normDir.y }
				: normDir;
			const dest = {
				x: caster.pos.x + dashDir.x * spec.range,
				y: caster.pos.y + dashDir.y * spec.range,
			};
			caster.pos = resolveWallCollision(dest, caster.radius, navGrid.walls);
			caster.path = [];
			state.abilityFx.push({
				kind: "dash_trail",
				from: fxFrom,
				to: { x: caster.pos.x, y: caster.pos.y },
				dir: dashDir,
				radius: caster.radius,
				color: heroSpec.colorPrimary,
				accent: heroSpec.colorAccent,
				remaining: 0.34,
				maxLife: 0.34,
			});
			if (rawDamage > 0) {
				const enemy = state.champions.find(
					(c) =>
						c.team !== caster.team &&
						c.deadTimer <= 0 &&
						dist(c.pos, caster.pos) <= caster.attackRange + 80,
				);
				if (enemy) {
					applyDamage(state, enemy, rawDamage, spec.damageType, caster.id);
				}
			}
			break;
		}
		case "cone_cleave": {
			const radius = spec.radius ?? spec.range;
			let hitChampion = false;
			for (const enemy of state.champions) {
				if (enemy.team === caster.team || enemy.deadTimer > 0) {
					continue;
				}
				const d = dist(caster.pos, enemy.pos);
				if (d > radius + enemy.radius) {
					continue;
				}
				hitChampion = true;
				applyDamage(state, enemy, rawDamage, spec.damageType, caster.id);
				if (spec.ccType && spec.ccDuration) {
					enemy.statuses.push({
						type: spec.ccType,
						remaining: spec.ccDuration,
						magnitude: spec.ccMagnitude ?? 0.3,
					});
					if (caster.keystone === "bulwark" && caster.keystoneCd <= 0) {
						caster.buffs.push({
							kind: "armor_mr",
							remaining: 2.5,
							value: 30 + caster.level * 2,
						});
						caster.keystoneCd = 15;
					}
				}
				if (spec.pullDistance && d > 1) {
					const pullDir = normalize({
						x: caster.pos.x - enemy.pos.x,
						y: caster.pos.y - enemy.pos.y,
					});
					enemy.pos = resolveWallCollision(
						{
							x:
								enemy.pos.x +
								pullDir.x *
									Math.min(spec.pullDistance, d - caster.radius - enemy.radius),
							y:
								enemy.pos.y +
								pullDir.y *
									Math.min(spec.pullDistance, d - caster.radius - enemy.radius),
						},
						enemy.radius,
						navGrid.walls,
					);
				}
			}
			for (const minion of state.minions) {
				if (
					minion.team !== caster.team &&
					dist(caster.pos, minion.pos) <= radius + minion.radius
				) {
					minion.hp = Math.max(0, minion.hp - rawDamage);
				}
			}
			if (hitChampion && spec.outerEdgeHealRatio) {
				applyHeal(caster, (caster.maxHp - caster.hp) * spec.outerEdgeHealRatio);
			}
			state.abilityFx.push({
				kind: radius > 260 ? "volley" : "cleave",
				from: fxFrom,
				to: {
					x: fxFrom.x + normDir.x * radius,
					y: fxFrom.y + normDir.y * radius,
				},
				dir: normDir,
				radius,
				color: heroSpec.colorPrimary,
				accent: heroSpec.colorAccent,
				remaining: 0.36,
				maxLife: 0.36,
			});
			break;
		}
		case "targeted_bolt": {
			const enemy =
				state.champions.find(
					(c) =>
						c.id === targetId &&
						c.team !== caster.team &&
						c.deadTimer <= 0 &&
						dist(caster.pos, c.pos) <= spec.range + c.radius,
				) ??
				state.champions.find(
					(c) =>
						c.team !== caster.team &&
						c.deadTimer <= 0 &&
						dist(caster.pos, c.pos) <= spec.range + c.radius,
				);
			if (!enemy) {
				return false;
			}
			const missingBonus = spec.executeMissingHpRatio
				? (enemy.maxHp - enemy.hp) * spec.executeMissingHpRatio
				: 0;
			applyDamage(
				state,
				enemy,
				rawDamage + missingBonus,
				spec.damageType,
				caster.id,
			);
			state.abilityFx.push({
				kind: "bolt_beam",
				from: fxFrom,
				to: { x: enemy.pos.x, y: enemy.pos.y },
				dir: normDir,
				radius: 26,
				color: heroSpec.colorPrimary,
				accent: heroSpec.colorAccent,
				remaining: 0.35,
				maxLife: 0.35,
			});
			break;
		}
		case "channel_spin": {
			const spinR = spec.radius ?? 160;
			for (const enemy of state.champions) {
				if (
					enemy.team !== caster.team &&
					enemy.deadTimer <= 0 &&
					dist(caster.pos, enemy.pos) <= spinR
				) {
					applyDamage(state, enemy, rawDamage, spec.damageType, caster.id);
				}
			}
			state.abilityFx.push({
				kind: "spin_vortex",
				from: fxFrom,
				to: fxFrom,
				dir: normDir,
				radius: spinR,
				color: heroSpec.colorPrimary,
				accent: heroSpec.colorAccent,
				remaining: 0.45,
				maxLife: 0.45,
			});
			break;
		}
	}

	caster.mana -= spec.manaCost;
	const hasteMult = 100 / (100 + Math.max(0, caster.abilityHaste));
	caster.abilityCooldowns[spec.slot] = Math.max(1.2, spec.cooldown * hasteMult);
	caster.recallRemaining = 0;
	return true;
}

export function castSummonerSpell(
	state: GameState,
	caster: ChampionState,
	index: 0 | 1,
	dir: Vec2,
	targetId: string | undefined,
	navGrid: NavGrid,
): boolean {
	if (caster.deadTimer > 0 || caster.summonerCooldowns[index] > 0) {
		return false;
	}
	const spellId: SummonerSpellId = caster.summonerSpells[index];
	const meta = SUMMONER_SPELLS[spellId];
	const normDir = normalize(dir.x === 0 && dir.y === 0 ? caster.facing : dir);

	const fxFrom = { x: caster.pos.x, y: caster.pos.y };

	switch (spellId) {
		case "flash": {
			const target = {
				x: caster.pos.x + normDir.x * meta.range,
				y: caster.pos.y + normDir.y * meta.range,
			};
			caster.pos = resolveWallCollision(target, caster.radius, navGrid.walls);
			caster.path = [];
			state.abilityFx.push({
				kind: "dash_trail",
				from: fxFrom,
				to: { x: caster.pos.x, y: caster.pos.y },
				dir: normDir,
				radius: caster.radius,
				color: "#ffe082",
				accent: "#fff8dc",
				remaining: 0.38,
				maxLife: 0.38,
			});
			state.abilityFx.push({
				kind: "aura_ring",
				from: fxFrom,
				to: { x: caster.pos.x, y: caster.pos.y },
				dir: normDir,
				radius: 68,
				color: "#ffe082",
				accent: "#ffffff",
				remaining: 0.38,
				maxLife: 0.38,
			});
			break;
		}
		case "heal": {
			const healAmount = 95 + caster.level * 18;
			applyHeal(caster, healAmount);
			caster.buffs.push({ kind: "move_speed", remaining: 1.5, value: 90 });
			state.abilityFx.push({
				kind: "aura_ring",
				from: fxFrom,
				to: fxFrom,
				dir: normDir,
				radius: 88,
				color: "#4fd18b",
				accent: "#b5ffda",
				remaining: 0.5,
				maxLife: 0.5,
			});
			let lowestAlly: ChampionState | undefined;
			for (const ally of state.champions) {
				if (
					ally.id === caster.id ||
					ally.team !== caster.team ||
					ally.deadTimer > 0
				) {
					continue;
				}
				if (
					dist(caster.pos, ally.pos) <= meta.range &&
					(!lowestAlly || ally.hp < lowestAlly.hp)
				) {
					lowestAlly = ally;
				}
			}
			if (lowestAlly) {
				applyHeal(lowestAlly, healAmount);
				lowestAlly.buffs.push({
					kind: "move_speed",
					remaining: 1.5,
					value: 90,
				});
				state.abilityFx.push({
					kind: "bolt_beam",
					from: fxFrom,
					to: { x: lowestAlly.pos.x, y: lowestAlly.pos.y },
					dir: normDir,
					radius: 40,
					color: "#4fd18b",
					accent: "#b5ffda",
					remaining: 0.4,
					maxLife: 0.4,
				});
			}
			break;
		}
		case "ignite": {
			const enemy =
				state.champions.find(
					(c) =>
						c.id === targetId &&
						c.team !== caster.team &&
						c.deadTimer <= 0 &&
						dist(caster.pos, c.pos) <= meta.range,
				) ??
				state.champions.find(
					(c) =>
						c.team !== caster.team &&
						c.deadTimer <= 0 &&
						dist(caster.pos, c.pos) <= meta.range,
				);
			if (!enemy) {
				return false;
			}
			enemy.buffs.push({ kind: "grievous_wounds", remaining: 5, value: 0.5 });
			applyDamage(state, enemy, 70 + caster.level * 22, "true", caster.id);
			state.abilityFx.push({
				kind: "bolt_beam",
				from: fxFrom,
				to: { x: enemy.pos.x, y: enemy.pos.y },
				dir: normDir,
				radius: 32,
				color: "#ff6b35",
				accent: "#ffe082",
				remaining: 0.45,
				maxLife: 0.45,
			});
			break;
		}
		case "smite": {
			const minion = state.minions.find(
				(m) =>
					m.team !== caster.team &&
					m.hp > 0 &&
					dist(caster.pos, m.pos) <= meta.range,
			);
			if (!minion) {
				return false;
			}
			minion.hp = Math.max(0, minion.hp - (420 + caster.level * 30));
			state.abilityFx.push({
				kind: "bolt_beam",
				from: { x: minion.pos.x, y: minion.pos.y - 160 },
				to: { x: minion.pos.x, y: minion.pos.y },
				dir: { x: 0, y: 1 },
				radius: 42,
				color: "#ffe082",
				accent: "#ffffff",
				remaining: 0.38,
				maxLife: 0.38,
			});
			break;
		}
	}

	caster.summonerCooldowns[index] = meta.cooldown;
	return true;
}
