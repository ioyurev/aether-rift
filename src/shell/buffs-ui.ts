import type { WorldState } from "../core/jungle";
import type { ChampionState } from "../core/types";
import { createIcon } from "./icons";
import { setTooltip } from "./tooltip";

interface StatusChip {
	readonly label: string;
	readonly icon: string;
	readonly kind: "buff" | "debuff";
	readonly title: string;
	readonly desc: string;
	readonly remaining?: number;
}

const BUFF_META: Readonly<
	Record<
		string,
		{ icon: string; title: string; desc: string; kind: "buff" | "debuff" }
	>
> = {
	shield: {
		icon: "w",
		title: "Щит",
		desc: "Поглощает входящий урон.",
		kind: "buff",
	},
	move_speed: {
		icon: "e",
		title: "Ускорение",
		desc: "Повышена скорость передвижения.",
		kind: "buff",
	},
	attack_speed: {
		icon: "attack",
		title: "Натиск",
		desc: "Повышена скорость автоатак.",
		kind: "buff",
	},
	armor_mr: {
		icon: "tower",
		title: "Укрепление",
		desc: "Повышены броня и сопротивление магии.",
		kind: "buff",
	},
	grievous_wounds: {
		icon: "ignite",
		title: "Тяжкие раны",
		desc: "Входящее лечение снижено на 50 %.",
		kind: "debuff",
	},
	fountain_recall_regen: {
		icon: "heal",
		title: "Благословение фонтана",
		desc: "Удвоенное восстановление HP и маны на базе.",
		kind: "buff",
	},
	bonus_on_hit: {
		icon: "r",
		title: "Усиление атаки",
		desc: "Следующие удары наносят бонусный урон.",
		kind: "buff",
	},
};

const CC_META: Readonly<
	Record<string, { icon: string; title: string; desc: string }>
> = {
	stun: {
		icon: "flash",
		title: "Оглушение",
		desc: "Нельзя двигаться, атаковать и применять умения.",
	},
	root: { icon: "minion", title: "Обездвиживание", desc: "Нельзя двигаться." },
	slow: {
		icon: "dragon_ocean",
		title: "Замедление",
		desc: "Снижена скорость передвижения.",
	},
	silence: { icon: "mute", title: "Немота", desc: "Нельзя применять умения." },
	knockback: {
		icon: "e",
		title: "Отбрасывание",
		desc: "Принудительное смещение.",
	},
	stasis: {
		icon: "w",
		title: "Стазис",
		desc: "Неуязвимость, действия недоступны.",
	},
};

export function renderBuffsStrip(
	container: HTMLElement,
	player: ChampionState,
	world?: WorldState,
): void {
	const chips: StatusChip[] = [];

	for (const b of player.buffs) {
		const m = BUFF_META[b.kind] ?? {
			icon: "r",
			title: b.kind,
			desc: "",
			kind: "buff" as const,
		};
		chips.push({
			label:
				b.kind === "shield"
					? String(Math.round(b.value))
					: `${Math.ceil(b.remaining)}`,
			icon: m.icon,
			kind: m.kind,
			title: m.title,
			desc:
				b.kind === "shield"
					? `${m.desc} Осталось: ${Math.round(b.value)}.`
					: m.desc,
			remaining: b.remaining,
		});
	}

	for (const s of player.statuses) {
		const m = CC_META[s.type] ?? {
			icon: "cancel",
			title: s.type,
			desc: "Эффект контроля.",
		};
		chips.push({
			label: `${Math.ceil(s.remaining)}`,
			icon: m.icon,
			kind: "debuff",
			title: m.title,
			desc: m.desc,
			remaining: s.remaining,
		});
	}

	if (world) {
		const cb = world.champBuffs[player.id];
		if (cb && cb.red > 0) {
			chips.push({
				label: `${Math.ceil(cb.red)}`,
				icon: "dragon_fire",
				kind: "buff",
				title: cb.evolvedRed ? "Эволюционировавший Красный" : "Красный бафф",
				desc: "Автоатаки обжигают и замедляют врагов.",
				remaining: cb.red,
			});
		}
		if (cb && cb.blue > 0) {
			chips.push({
				label: `${Math.ceil(cb.blue)}`,
				icon: "dragon_ocean",
				kind: "buff",
				title: cb.evolvedBlue ? "Эволюционировавший Синий" : "Синий бафф",
				desc: "Ускоренное восстановление маны и перезарядки.",
				remaining: cb.blue,
			});
		}
		const ram = world.ramCharges[player.id] ?? 0;
		if (ram > 0) {
			chips.push({
				label: `${Math.ceil(ram)}`,
				icon: "tower",
				kind: "buff",
				title: "Заряд Тарана Бездны",
				desc: "Нажмите «Призвать Таран», чтобы выпустить осадного стража.",
				remaining: ram,
			});
		}
		const tb = world.teamBuffs[player.team];
		for (const el of tb.dragonElements) {
			chips.push({
				label: "",
				icon: el,
				kind: "buff",
				title:
					el === "dragon_fire"
						? "Огненный дракон"
						: el === "dragon_earth"
							? "Горный дракон"
							: "Океанский дракон",
				desc:
					el === "dragon_fire"
						? "+6 % к силе атаки и умений (постоянно)."
						: el === "dragon_earth"
							? "+8 % к броне и сопротивлению магии (постоянно)."
							: "+2,5 регенерации маны (постоянно).",
			});
		}
		if (tb.elderRemaining > 0) {
			chips.push({
				label: `${Math.ceil(tb.elderRemaining)}`,
				icon: "elder_dragon",
				kind: "buff",
				title: "Древний дракон",
				desc: "Поджог и казнь ослабленных врагов.",
				remaining: tb.elderRemaining,
			});
		}
		if (tb.lordRemaining > 0) {
			chips.push({
				label: `${Math.ceil(tb.lordRemaining)}`,
				icon: "rift_lord",
				kind: "buff",
				title: "Владыка Разлома",
				desc: "Усиление союзных миньонов и ускоренный возврат на базу.",
				remaining: tb.lordRemaining,
			});
		}
	}

	container.hidden = chips.length === 0;
	const nodes = chips.map((ch) => {
		const el = document.createElement("span");
		el.className =
			ch.kind === "debuff" ? "buff-chip is-debuff" : "buff-chip is-buff";
		el.append(createIcon(ch.icon, 14));
		if (ch.label) {
			const t = document.createElement("span");
			t.className = "buff-timer";
			t.textContent = ch.label;
			el.append(t);
		}
		setTooltip(
			el,
			ch.title,
			ch.desc,
			ch.remaining !== undefined
				? `${ch.kind === "debuff" ? "Дебафф" : "Бафф"} · ${Math.ceil(ch.remaining)} с`
				: "Постоянный бафф",
		);
		return el;
	});
	container.replaceChildren(...nodes);
}
