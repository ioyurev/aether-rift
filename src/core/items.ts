type ItemCategory = "boots" | "ad" | "crit" | "ap" | "tank" | "support";

export type ItemTag =
	| "boots"
	| "anti_heal"
	| "anti_tank"
	| "anti_ad"
	| "anti_ap"
	| "anti_cc"
	| "mana"
	| "sustain"
	| "burst"
	| "dps"
	| "shield"
	| "utility";

interface ItemStats {
	readonly ad?: number;
	readonly ap?: number;
	readonly hp?: number;
	readonly mana?: number;
	readonly armor?: number;
	readonly mr?: number;
	readonly attackSpeedPct?: number;
	readonly critPct?: number;
	readonly moveSpeed?: number;
	readonly abilityHaste?: number;
	readonly armorPen?: number;
	readonly armorPenPct?: number;
	readonly vampPct?: number;
}

export interface ItemSpec {
	readonly id: string;
	readonly name: string;
	readonly category: ItemCategory;
	readonly cost: number;
	readonly stats: ItemStats;
	readonly passiveBudget: number;
	readonly passiveText: string;
	readonly tags: readonly ItemTag[];
}

const GOLD_PER_STAT: Readonly<Record<keyof ItemStats, number>> = {
	ad: 35,
	ap: 22,
	hp: 2.7,
	mana: 1.4,
	armor: 20,
	mr: 18,
	attackSpeedPct: 25,
	critPct: 40,
	moveSpeed: 12,
	abilityHaste: 26,
	armorPen: 30,
	armorPenPct: 40,
	vampPct: 45,
};

function computeStatValue(stats: ItemStats): number {
	let total = 0;
	for (const key of Object.keys(GOLD_PER_STAT) as Array<keyof ItemStats>) {
		const amount = stats[key];
		if (amount) {
			total += amount * GOLD_PER_STAT[key];
		}
	}
	return total;
}

function makeItem(def: Omit<ItemSpec, "cost">): ItemSpec {
	const rawValue = computeStatValue(def.stats) + def.passiveBudget;
	const cost = Math.round(rawValue / 50) * 50;
	return { ...def, cost };
}

export const ITEMS: ReadonlyArray<ItemSpec> = [
	// Unique boots (3)
	makeItem({
		id: "plated_boots",
		name: "Латные сапоги",
		category: "boots",
		stats: { moveSpeed: 40, armor: 25 },
		passiveBudget: 160,
		passiveText: "Снижает урон от автоатак",
		tags: ["boots", "anti_ad"],
	}),
	makeItem({
		id: "rune_boots",
		name: "Сапоги рунной защиты",
		category: "boots",
		stats: { moveSpeed: 40, mr: 25 },
		passiveBudget: 180,
		passiveText: "Сокращает длительность контроля",
		tags: ["boots", "anti_ap", "anti_cc"],
	}),
	makeItem({
		id: "lucidity_boots",
		name: "Сапоги прозрения",
		category: "boots",
		stats: { moveSpeed: 40, abilityHaste: 15, mana: 120 },
		passiveBudget: 140,
		passiveText: "Ускоряет перезарядку заклинаний",
		tags: ["boots", "mana", "utility"],
	}),
	// Physical damage (3)
	makeItem({
		id: "rift_cleaver",
		name: "Клинок разлома",
		category: "ad",
		stats: { ad: 40, hp: 320, abilityHaste: 18 },
		passiveBudget: 240,
		passiveText: "Стакает снижение брони цели",
		tags: ["anti_tank", "sustain"],
	}),
	makeItem({
		id: "shadow_dagger",
		name: "Кинжал тени",
		category: "ad",
		stats: { ad: 52, armorPen: 16, moveSpeed: 15 },
		passiveBudget: 220,
		passiveText: "Бонус урона из засады",
		tags: ["burst", "anti_ad"],
	}),
	makeItem({
		id: "crimson_reaper",
		name: "Кровавый жнец",
		category: "ad",
		stats: { ad: 58, vampPct: 12 },
		passiveBudget: 260,
		passiveText: "Избыточный вампиризм даёт щит",
		tags: ["sustain", "dps", "shield"],
	}),
	// Crit / Attack speed (3)
	makeItem({
		id: "vortex_crossbow",
		name: "Вихревой арбалет",
		category: "crit",
		stats: { attackSpeedPct: 35, critPct: 25, moveSpeed: 20 },
		passiveBudget: 240,
		passiveText: "4-я атака бьёт цепной молнией",
		tags: ["dps"],
	}),
	makeItem({
		id: "infinity_edge",
		name: "Грань бесконечности",
		category: "crit",
		stats: { ad: 62, critPct: 25 },
		passiveBudget: 280,
		passiveText: "Усиливает критический урон",
		tags: ["dps", "burst"],
	}),
	makeItem({
		id: "giant_slayer",
		name: "Охотник на гигантов",
		category: "crit",
		stats: { ad: 42, attackSpeedPct: 25, armorPenPct: 22 },
		passiveBudget: 220,
		passiveText: "Доп. урон по высоким HP",
		tags: ["anti_tank", "dps"],
	}),
	// Magic / Mana (3)
	makeItem({
		id: "tide_sphere",
		name: "Сфера прилива",
		category: "ap",
		stats: { ap: 68, mana: 300, abilityHaste: 18 },
		passiveBudget: 220,
		passiveText: "Участие в убийстве возвращает ману",
		tags: ["mana", "burst"],
	}),
	makeItem({
		id: "aether_rod",
		name: "Жезл эфирного пламени",
		category: "ap",
		stats: { ap: 72, hp: 260, mana: 250 },
		passiveBudget: 260,
		passiveText: "Умения поджигают от макс. HP",
		tags: ["anti_tank", "mana", "dps"],
	}),
	makeItem({
		id: "archmage_crown",
		name: "Корона архимага",
		category: "ap",
		stats: { ap: 105 },
		passiveBudget: 340,
		passiveText: "Процентно усиливает силу умений",
		tags: ["burst"],
	}),
	// Tank / HP (3)
	makeItem({
		id: "sun_carapace",
		name: "Панцирь солнца",
		category: "tank",
		stats: { hp: 460, armor: 40, abilityHaste: 12 },
		passiveBudget: 220,
		passiveText: "Аура урона вокруг в бою",
		tags: ["anti_ad", "dps"],
	}),
	makeItem({
		id: "spirit_shroud",
		name: "Покров духов",
		category: "tank",
		stats: { hp: 420, mr: 52, abilityHaste: 15 },
		passiveBudget: 240,
		passiveText: "Усиливает входящие щиты и лечение",
		tags: ["anti_ap", "sustain"],
	}),
	makeItem({
		id: "thorn_aegis",
		name: "Шипастая эгида",
		category: "tank",
		stats: { hp: 360, armor: 60 },
		passiveBudget: 240,
		passiveText: "Отражает урон и режет лечение",
		tags: ["anti_ad", "anti_heal"],
	}),
	// Support (3)
	makeItem({
		id: "harmony_censer",
		name: "Кадило гармонии",
		category: "support",
		stats: { ap: 52, mana: 240, abilityHaste: 18 },
		passiveBudget: 220,
		passiveText: "Щит и хил ускоряют атаки союзника",
		tags: ["mana", "utility"],
	}),
	makeItem({
		id: "vow_shield",
		name: "Щит клятвы",
		category: "support",
		stats: { hp: 350, armor: 38, abilityHaste: 16 },
		passiveBudget: 240,
		passiveText: "Защищает раненого союзника рядом",
		tags: ["shield", "anti_ad", "utility"],
	}),
	makeItem({
		id: "stasis_shard",
		name: "Осколок стазиса",
		category: "support",
		stats: { ap: 55, armor: 35, abilityHaste: 16 },
		passiveBudget: 240,
		passiveText: "Автощит и ускорение при низких HP",
		tags: ["shield", "anti_ad", "anti_cc"],
	}),
];

const ITEM_MAP = new Map<string, ItemSpec>(
	ITEMS.map((item) => [item.id, item]),
);

export function getItemSpec(id: string): ItemSpec {
	const item = ITEM_MAP.get(id);
	if (!item) {
		throw new Error(`Unknown item id: ${id}`);
	}
	return item;
}

export function getItemStatEfficiency(item: ItemSpec): number {
	return (computeStatValue(item.stats) + item.passiveBudget) / item.cost;
}

export function canBuyItem(
	ownedIds: readonly string[],
	gold: number,
	item: ItemSpec,
): boolean {
	if (gold < item.cost || ownedIds.includes(item.id)) {
		return false;
	}
	const hasBoots = ownedIds.some((id) => getItemSpec(id).category === "boots");
	if (item.category === "boots") {
		return !hasBoots;
	}
	const mainCount = ownedIds.filter(
		(id) => getItemSpec(id).category !== "boots",
	).length;
	return mainCount < 5;
}

export function getBuyableItems(
	ownedIds: readonly string[],
	gold: number,
): ItemSpec[] {
	return ITEMS.filter((item) => canBuyItem(ownedIds, gold, item));
}

export interface AggregatedItemBonuses {
	readonly ad: number;
	readonly ap: number;
	readonly hp: number;
	readonly mana: number;
	readonly armor: number;
	readonly mr: number;
	readonly moveSpeed: number;
	readonly attackSpeedPct: number;
	readonly critPct: number;
	readonly abilityHaste: number;
	readonly armorPen: number;
	readonly armorPenPct: number;
	readonly vampPct: number;
	readonly hasAntiHeal: boolean;
	readonly hasBurn: boolean;
	readonly hasSunAura: boolean;
}

export function computeItemBonuses(
	ownedIds: readonly string[],
): AggregatedItemBonuses {
	let ad = 0;
	let ap = 0;
	let hp = 0;
	let mana = 0;
	let armor = 0;
	let mr = 0;
	let moveSpeed = 0;
	let attackSpeedPct = 0;
	let critPct = 0;
	let abilityHaste = 0;
	let armorPen = 0;
	let armorPenPct = 0;
	let vampPct = 0;
	let hasAntiHeal = false;
	let hasBurn = false;
	let hasSunAura = false;

	for (const id of ownedIds) {
		const item = ITEM_MAP.get(id);
		if (!item) {
			continue;
		}
		ad += item.stats.ad ?? 0;
		ap += item.stats.ap ?? 0;
		hp += item.stats.hp ?? 0;
		mana += item.stats.mana ?? 0;
		armor += item.stats.armor ?? 0;
		mr += item.stats.mr ?? 0;
		moveSpeed += item.stats.moveSpeed ?? 0;
		attackSpeedPct += item.stats.attackSpeedPct ?? 0;
		critPct += item.stats.critPct ?? 0;
		abilityHaste += item.stats.abilityHaste ?? 0;
		armorPen += item.stats.armorPen ?? 0;
		armorPenPct += item.stats.armorPenPct ?? 0;
		vampPct += item.stats.vampPct ?? 0;
		if (item.tags.includes("anti_heal")) {
			hasAntiHeal = true;
		}
		if (item.id === "aether_rod") {
			hasBurn = true;
		}
		if (item.id === "sun_carapace") {
			hasSunAura = true;
		}
	}

	return {
		ad,
		ap,
		hp,
		mana,
		armor,
		mr,
		moveSpeed,
		attackSpeedPct,
		critPct,
		abilityHaste,
		armorPen,
		armorPenPct,
		vampPct,
		hasAntiHeal,
		hasBurn,
		hasSunAura,
	};
}
