import {
	canBuyItem,
	getItemSpec,
	ITEMS,
	type ItemSpec,
	type ItemTag,
} from "./items";
import type { ChampionState } from "./types";

export interface EnemySummary {
	readonly specId: string;
	readonly level: number;
	readonly kills: number;
	readonly physicalThreat: number;
	readonly magicThreat: number;
	readonly tankiness: number;
	readonly healThreat: number;
	readonly ccThreat: number;
	readonly lateScaling: number;
}

interface AdvisorInput {
	readonly champion: ChampionState;
	readonly ownedIds: readonly string[];
	readonly matchTime: number;
	readonly recentPhysicalDamageTaken: number;
	readonly recentMagicDamageTaken: number;
	readonly enemies: readonly EnemySummary[];
}

interface ItemRecommendation {
	readonly item: ItemSpec;
	readonly phaseTag: "now" | "next" | "late";
	readonly reason: string;
	readonly isCounter: boolean;
	readonly score: number;
}

export interface AdvisorPlan {
	readonly now: ItemRecommendation | null;
	readonly plan: readonly ItemRecommendation[];
}

const ROLE_PREFERRED_TAGS: Readonly<Record<string, readonly ItemTag[]>> = {
	top: ["sustain", "anti_tank", "anti_ad", "shield"],
	jungle: ["burst", "anti_tank", "sustain", "dps"],
	mid: ["mana", "burst", "anti_tank", "shield"],
	bot: ["dps", "burst", "anti_tank", "sustain"],
	support: ["utility", "shield", "mana", "anti_cc"],
};

function scoreItem(
	item: ItemSpec,
	input: AdvisorInput,
	isFutureSlot: boolean,
): { score: number; reason: string; isCounter: boolean } {
	const roleTags = ROLE_PREFERRED_TAGS[input.champion.role] ?? [];
	let score = 20;
	let reason = "Оптимальный слот роли";
	let isCounter = false;

	for (const tag of item.tags) {
		if (roleTags.includes(tag)) {
			score += 18;
		}
	}

	const hasBoots = input.ownedIds.some(
		(id) => getItemSpec(id).category === "boots",
	);
	if (item.category === "boots" && !hasBoots) {
		score += input.matchTime < 300 ? 45 : 30;
		reason = "Ранняя скорость на карте";
	} else if (item.category === "boots" && hasBoots) {
		return { score: -999, reason: "Сапоги уже куплены", isCounter: false };
	}

	const totalEnemyAp = input.enemies.reduce((s, e) => s + e.magicThreat, 0);
	const totalEnemyAd = input.enemies.reduce((s, e) => s + e.physicalThreat, 0);
	const totalTanks = input.enemies.filter((e) => e.tankiness >= 0.7).length;
	const totalHeal = input.enemies.reduce((s, e) => s + e.healThreat, 0);
	const totalCc = input.enemies.reduce((s, e) => s + e.ccThreat, 0);
	const lateHyper = input.enemies.reduce((s, e) => s + e.lateScaling, 0);

	const damageSum =
		input.recentPhysicalDamageTaken + input.recentMagicDamageTaken;
	const magicTakenShare =
		damageSum > 50 ? input.recentMagicDamageTaken / damageSum : 0;
	const physTakenShare =
		damageSum > 50 ? input.recentPhysicalDamageTaken / damageSum : 0;

	if (item.tags.includes("anti_heal") && totalHeal >= 1.2) {
		score += 48;
		reason = "Антихил против лечения врагов";
		isCounter = true;
	}
	if (
		item.tags.includes("anti_ap") &&
		(magicTakenShare >= 0.52 || totalEnemyAp > totalEnemyAd + 0.8)
	) {
		score += 36 + Math.round(magicTakenShare * 25);
		reason = "Против маг. урона врагов";
		isCounter = true;
	}
	if (
		item.tags.includes("anti_ad") &&
		(physTakenShare >= 0.52 || totalEnemyAd > totalEnemyAp + 0.8)
	) {
		score += 32 + Math.round(physTakenShare * 22);
		reason = "Против физ. урона врагов";
		isCounter = true;
	}
	if (item.tags.includes("anti_tank") && totalTanks >= 1) {
		const lateBonus = isFutureSlot || input.matchTime >= 360 ? 22 : 10;
		score += 24 + totalTanks * 10 + lateBonus;
		reason = "Пробитие против танков";
		isCounter = true;
	}
	if (item.tags.includes("anti_cc") && totalCc >= 1.5) {
		score += 32;
		reason = "Защита от вражеского контроля";
		isCounter = true;
	}
	if (
		item.tags.includes("mana") &&
		input.champion.mana < input.champion.maxMana * 0.45 &&
		input.matchTime < 420
	) {
		score += 26;
		reason = "Нужен запас маны";
	}
	if (
		(isFutureSlot || input.matchTime >= 420) &&
		lateHyper >= 1.5 &&
		(item.tags.includes("dps") || item.tags.includes("burst"))
	) {
		score += 18;
		if (!isCounter) {
			reason = "Подготовка к лейтгейму";
		}
	}

	if (!isFutureSlot && input.champion.gold >= item.cost) {
		score += 16;
	}

	return { score, reason, isCounter };
}

export function computeItemAdvice(input: AdvisorInput): AdvisorPlan {
	const available = ITEMS.filter((item) => {
		if (input.ownedIds.includes(item.id)) {
			return false;
		}
		return canBuyItem(input.ownedIds, Number.POSITIVE_INFINITY, item);
	});
	if (available.length === 0) {
		return { now: null, plan: [] };
	}

	const scoredNow = available
		.map((item) => ({ item, ...scoreItem(item, input, false) }))
		.filter((entry) => entry.score > 0)
		.sort((a, b) => b.score - a.score);

	const first = scoredNow[0];
	if (!first) {
		return { now: null, plan: [] };
	}
	const nowRec: ItemRecommendation = {
		item: first.item,
		phaseTag: "now",
		reason: first.reason,
		isCounter: first.isCounter,
		score: first.score,
	};

	const simulatedOwned = [...input.ownedIds, first.item.id];
	const plan: ItemRecommendation[] = [nowRec];

	for (let slotIdx = 0; slotIdx < 2; slotIdx += 1) {
		const futureCandidates = ITEMS.filter((item) => {
			if (simulatedOwned.includes(item.id)) {
				return false;
			}
			return canBuyItem(simulatedOwned, Number.POSITIVE_INFINITY, item);
		});
		const nextBest = futureCandidates
			.map((item) => ({
				item,
				...scoreItem(item, { ...input, ownedIds: simulatedOwned }, true),
			}))
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score)[0];
		if (!nextBest) {
			break;
		}
		simulatedOwned.push(nextBest.item.id);
		plan.push({
			item: nextBest.item,
			phaseTag: slotIdx === 0 ? "next" : "late",
			reason: nextBest.reason,
			isCounter: nextBest.isCounter,
			score: nextBest.score,
		});
	}

	return { now: nowRec, plan };
}

export class AdvisorSession {
	private pinnedItemId: string | null = null;
	private cachedNowId: string | null = null;
	private cachedScore = 0;
	private lastSwitchTime = Number.NEGATIVE_INFINITY;
	private readonly hysteresisSeconds: number;

	constructor(hysteresisSeconds = 8) {
		this.hysteresisSeconds = hysteresisSeconds;
	}

	pinItem(itemId: string): void {
		this.pinnedItemId = itemId;
	}

	clearPin(): void {
		this.pinnedItemId = null;
	}

	resolve(input: AdvisorInput): AdvisorPlan {
		const base = computeItemAdvice(input);
		if (this.pinnedItemId && input.ownedIds.includes(this.pinnedItemId)) {
			this.pinnedItemId = null;
		}
		if (this.pinnedItemId) {
			const pinned = getItemSpec(this.pinnedItemId);
			if (canBuyItem(input.ownedIds, Number.POSITIVE_INFINITY, pinned)) {
				const pinnedRec: ItemRecommendation = {
					item: pinned,
					phaseTag: "now",
					reason: "Закреплено игроком",
					isCounter: false,
					score: 999,
				};
				return {
					now: pinnedRec,
					plan: [
						pinnedRec,
						...base.plan.filter((r) => r.item.id !== pinned.id).slice(0, 2),
					],
				};
			}
		}

		if (!base.now) {
			this.cachedNowId = null;
			return base;
		}

		const canHoldCached =
			this.cachedNowId !== null &&
			!input.ownedIds.includes(this.cachedNowId) &&
			input.matchTime - this.lastSwitchTime < this.hysteresisSeconds &&
			base.now.score < this.cachedScore + 35;

		if (canHoldCached && this.cachedNowId) {
			const held = getItemSpec(this.cachedNowId);
			if (canBuyItem(input.ownedIds, Number.POSITIVE_INFINITY, held)) {
				const heldRec = base.plan.find((p) => p.item.id === held.id) ?? {
					item: held,
					phaseTag: "now" as const,
					reason: "Удержание рекомендации",
					isCounter: false,
					score: this.cachedScore,
				};
				return { now: { ...heldRec, phaseTag: "now" }, plan: base.plan };
			}
		}

		this.cachedNowId = base.now.item.id;
		this.cachedScore = base.now.score;
		this.lastSwitchTime = input.matchTime;
		return base;
	}
}
