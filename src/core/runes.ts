export type KeystoneId = "sustained" | "burst" | "tempo" | "bulwark" | "aegis";

export interface KeystoneSpec {
	readonly id: KeystoneId;
	readonly name: string;
	readonly summary: string;
	readonly triggerEffect: string;
}

export const KEYSTONES: Readonly<Record<KeystoneId, KeystoneSpec>> = {
	sustained: {
		id: "sustained",
		name: "Затяжной бой",
		summary: "Стаки урона в длительных дуэлях",
		triggerEffect: "Попадания дают бонус к атаке; на макс. стаках — лечение",
	},
	burst: {
		id: "burst",
		name: "Взрывной бурст",
		summary: "Дополнительный урон за короткое комбо",
		triggerEffect: "3 удара/умения по цели вызывают вспышку урона",
	},
	tempo: {
		id: "tempo",
		name: "Темп атаки",
		summary: "Ускорение серий автоатак",
		triggerEffect: "Последовательные атаки повышают скорость атаки",
	},
	bulwark: {
		id: "bulwark",
		name: "Несокрушимый оплот",
		summary: "Броня и ударная волна после контроля",
		triggerEffect: "Контроль по врагу даёт временную защиту",
	},
	aegis: {
		id: "aegis",
		name: "Эфирный щит",
		summary: "Усиление щитов и лечения союзников",
		triggerEffect: "Умение на союзника добавляет защитный щит",
	},
};

export const CHAMPION_DEFAULT_KEYSTONE: Readonly<Record<string, KeystoneId>> = {
	thorn: "sustained",
	raven: "sustained",
	kaelin: "burst",
	gromgar: "bulwark",
	solaris: "burst",
	morvena: "sustained",
	veyra: "tempo",
	zir: "tempo",
	bastion: "bulwark",
	lira: "aegis",
};

export function getKeystoneSpec(id: KeystoneId): KeystoneSpec {
	return KEYSTONES[id];
}
