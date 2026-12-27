import { getChampionSpec, SUMMONER_SPELLS } from "../core/champions";
import type { AdvisorPlan } from "../core/item-advisor";
import { canBuyItem, getItemSpec, type ItemSpec } from "../core/items";
import type { WorldState } from "../core/jungle";
import type { AbilitySlot, ChampionState } from "../core/types";
import type { VisionState } from "../core/vision";
import {
	ABILITY_DESCRIPTIONS,
	CHAMPION_LORE,
	ITEM_LORE,
	PASSIVE_DESCRIPTIONS,
} from "../i18n/lore";
import { createAbilityIcon } from "./ability-icons";
import { renderBuffsStrip } from "./buffs-ui";
import { createChampionEmblem } from "./champion-ui";
import { createIcon } from "./icons";
import { createItemIcon } from "./item-icons";
import { setTooltip } from "./tooltip";

interface DesktopDockCallbacks {
	readonly onCast: (slot: AbilitySlot) => void;
	readonly onLevelUp: (slot: AbilitySlot) => void;
	readonly onSummoner: (idx: 0 | 1) => void;
	readonly onRecall: () => void;
	readonly onPlaceWard: () => void;
	readonly onUseSweeper: () => void;
	readonly onSummonRam: () => void;
	readonly onToggleShop: () => void;
	readonly onQuickBuy: (item: ItemSpec) => void;
	readonly onSendChat: (text: string) => void;
}

export class DesktopHudDock {
	readonly root: HTMLDivElement;
	private readonly portraitEl: HTMLDivElement;
	private readonly statsEl: HTMLDivElement;
	private readonly hpFill: HTMLDivElement;
	private readonly hpText: HTMLSpanElement;
	private readonly manaFill: HTMLDivElement;
	private readonly manaText: HTMLSpanElement;
	private readonly goldText: HTMLSpanElement;
	private readonly quickBtn: HTMLButtonElement;
	private readonly invGrid: HTMLDivElement;
	private readonly wardBtn: HTMLButtonElement;
	private readonly wardCd: HTMLSpanElement;
	private readonly sweepBtn: HTMLButtonElement;
	private readonly sweepCd: HTMLSpanElement;
	private readonly ramBtn: HTMLButtonElement;
	private readonly buffsEl: HTMLDivElement;
	private readonly abilityBtns = new Map<AbilitySlot, HTMLButtonElement>();
	private readonly abilityCds = new Map<AbilitySlot, HTMLSpanElement>();
	private readonly abilityLvls = new Map<AbilitySlot, HTMLButtonElement>();
	private readonly summBtns: [HTMLButtonElement, HTMLButtonElement];
	private readonly summCds: [HTMLSpanElement, HTMLSpanElement];
	private readonly renderedSpells: [string, string] = ["", ""];
	private renderedSpec = "";
	private currentQuickItem: ItemSpec | null = null;

	constructor(callbacks: DesktopDockCallbacks) {
		this.root = document.createElement("div");
		this.root.className = "pc-dock";

		const heroBox = document.createElement("div");
		heroBox.className = "pc-hero-box";
		this.portraitEl = document.createElement("div");
		this.portraitEl.className = "pc-portrait";
		this.statsEl = document.createElement("div");
		this.statsEl.className = "pc-stats";
		heroBox.append(this.portraitEl, this.statsEl);

		const center = document.createElement("div");
		center.className = "pc-center";
		const skillRow = document.createElement("div");
		skillRow.className = "pc-skills";

		for (const slot of ["q", "w", "e", "r"] as const) {
			const wrap = document.createElement("div");
			wrap.className = "pc-skill-wrap";
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "pc-key";
			btn.append(createIcon(slot, 22));
			const keyLbl = document.createElement("span");
			keyLbl.className = "pc-keycap";
			keyLbl.textContent = slot.toUpperCase();
			const cd = document.createElement("span");
			cd.className = "pc-cd";
			cd.hidden = true;
			btn.append(keyLbl, cd);
			btn.addEventListener("click", () => callbacks.onCast(slot));

			const plus = document.createElement("button");
			plus.type = "button";
			plus.className = "lvl-up-btn";
			plus.append(createIcon("plus", 12));
			plus.hidden = true;
			plus.addEventListener("click", () => callbacks.onLevelUp(slot));

			this.abilityBtns.set(slot, btn);
			this.abilityCds.set(slot, cd);
			this.abilityLvls.set(slot, plus);
			wrap.append(btn, plus);
			skillRow.append(wrap);
		}

		const s0 = document.createElement("button");
		s0.type = "button";
		s0.className = "pc-key pc-key-sm";
		s0.append(createIcon("flash", 18));
		const s0k = document.createElement("span");
		s0k.className = "pc-keycap";
		s0k.textContent = "D";
		const s0cd = document.createElement("span");
		s0cd.className = "pc-cd";
		s0cd.hidden = true;
		s0.append(s0k, s0cd);
		s0.addEventListener("click", () => callbacks.onSummoner(0));

		const s1 = document.createElement("button");
		s1.type = "button";
		s1.className = "pc-key pc-key-sm";
		s1.append(createIcon("heal", 18));
		const s1k = document.createElement("span");
		s1k.className = "pc-keycap";
		s1k.textContent = "F";
		const s1cd = document.createElement("span");
		s1cd.className = "pc-cd";
		s1cd.hidden = true;
		s1.append(s1k, s1cd);
		s1.addEventListener("click", () => callbacks.onSummoner(1));
		this.summBtns = [s0, s1];
		this.summCds = [s0cd, s1cd];

		const recBtn = document.createElement("button");
		recBtn.type = "button";
		recBtn.className = "pc-key pc-key-sm";
		recBtn.append(createIcon("recall", 18));
		const rk = document.createElement("span");
		rk.className = "pc-keycap";
		rk.textContent = "B";
		recBtn.append(rk);
		setTooltip(
			recBtn,
			"Возврат на базу (B)",
			"Канал 6 с (прерывается уроном). На фонтане удвоенная регенерация на 5 с.",
			"Recall",
		);
		recBtn.addEventListener("click", () => callbacks.onRecall());

		this.ramBtn = document.createElement("button");
		this.ramBtn.type = "button";
		this.ramBtn.className = "hud-chip-btn quick-buy-btn";
		this.ramBtn.textContent = "Таран (G)";
		this.ramBtn.hidden = true;
		setTooltip(
			this.ramBtn,
			"Призвать Таран Бездны (G)",
			"Выпускает осадного тарана на центральную линию.",
			"Заряд получен",
		);
		this.ramBtn.addEventListener("click", () => callbacks.onSummonRam());

		this.wardBtn = document.createElement("button");
		this.wardBtn.type = "button";
		this.wardBtn.className = "pc-key pc-key-sm";
		this.wardBtn.append(createIcon("ward", 18));
		const wk = document.createElement("span");
		wk.className = "pc-keycap";
		wk.textContent = "4";
		this.wardCd = document.createElement("span");
		this.wardCd.className = "pc-cd";
		this.wardBtn.append(wk, this.wardCd);
		setTooltip(
			this.wardBtn,
			"Вард (4)",
			"Ставит невидимый тотем обзора на 90 с (раскрывает туман и кусты). До 2 зарядов.",
			"Перезарядка 45 с",
		);
		this.wardBtn.addEventListener("click", () => callbacks.onPlaceWard());

		this.sweepBtn = document.createElement("button");
		this.sweepBtn.type = "button";
		this.sweepBtn.className = "pc-key pc-key-sm";
		this.sweepBtn.append(createIcon("sweeper", 18));
		const sk = document.createElement("span");
		sk.className = "pc-keycap";
		sk.textContent = "5";
		this.sweepCd = document.createElement("span");
		this.sweepCd.className = "pc-cd";
		this.sweepCd.hidden = true;
		this.sweepBtn.append(sk, this.sweepCd);
		setTooltip(
			this.sweepBtn,
			"Антивард / Сканер (5)",
			"Сканирует область 480 на 5 с, раскрывает и уничтожает вражеские варды (+30g за вард).",
			"КД 45 с",
		);
		this.sweepBtn.addEventListener("click", () => callbacks.onUseSweeper());

		skillRow.append(s0, s1, this.wardBtn, this.sweepBtn, recBtn, this.ramBtn);

		const hpTrack = document.createElement("div");
		hpTrack.className = "pc-bar hp";
		this.hpFill = document.createElement("div");
		this.hpFill.className = "pc-bar-fill";
		this.hpText = document.createElement("span");
		this.hpText.className = "pc-bar-text";
		hpTrack.append(this.hpFill, this.hpText);

		const manaTrack = document.createElement("div");
		manaTrack.className = "pc-bar mana";
		this.manaFill = document.createElement("div");
		this.manaFill.className = "pc-bar-fill";
		this.manaText = document.createElement("span");
		this.manaText.className = "pc-bar-text";
		manaTrack.append(this.manaFill, this.manaText);

		center.append(skillRow, hpTrack, manaTrack);

		const shopBox = document.createElement("div");
		shopBox.className = "pc-shop-box";
		this.invGrid = document.createElement("div");
		this.invGrid.className = "pc-inv-grid";
		const shopActions = document.createElement("div");
		shopActions.className = "pc-shop-actions";
		this.goldText = document.createElement("span");
		this.goldText.className = "gold-pill";
		const shopBtn = document.createElement("button");
		shopBtn.type = "button";
		shopBtn.className = "hud-chip-btn";
		shopBtn.textContent = "Магазин (P)";
		setTooltip(
			shopBtn,
			"Магазин предметов (P)",
			"Открыть каталог из 18 предметов и динамического советника. Доступен на базе и до возрождения.",
			"1 сапоги + 5 предметов",
		);
		shopBtn.addEventListener("click", () => callbacks.onToggleShop());
		this.quickBtn = document.createElement("button");
		this.quickBtn.type = "button";
		this.quickBtn.className = "hud-chip-btn quick-buy-btn";
		this.quickBtn.addEventListener("click", () => {
			if (this.currentQuickItem) {
				callbacks.onQuickBuy(this.currentQuickItem);
			}
		});
		shopActions.append(this.goldText, shopBtn, this.quickBtn);
		shopBox.append(this.invGrid, shopActions);

		const chatInput = document.createElement("input");
		chatInput.id = "pc-chat-input";
		chatInput.name = "pcChat";
		chatInput.type = "text";
		chatInput.className = "pc-chat-input";
		chatInput.maxLength = 140;
		chatInput.placeholder = "Enter — чат команды";
		chatInput.hidden = true;
		window.addEventListener("keydown", (e) => {
			if (this.root.hidden) {
				return;
			}
			if (e.key === "Enter" && document.activeElement !== chatInput) {
				e.preventDefault();
				chatInput.hidden = false;
				chatInput.focus();
			} else if (e.key === "Enter" && document.activeElement === chatInput) {
				e.preventDefault();
				if (chatInput.value.trim()) {
					callbacks.onSendChat(chatInput.value);
				}
				chatInput.value = "";
				chatInput.hidden = true;
				chatInput.blur();
			} else if (e.key === "Escape" && document.activeElement === chatInput) {
				chatInput.value = "";
				chatInput.hidden = true;
				chatInput.blur();
			}
		});

		this.buffsEl = document.createElement("div");
		this.buffsEl.className = "buffs-strip pc-buffs-strip";
		this.buffsEl.hidden = true;
		this.root.append(this.buffsEl, heroBox, center, shopBox, chatInput);
	}

	update(
		player: ChampionState,
		ownedIds: readonly string[],
		advice: AdvisorPlan,
		onFountain: boolean,
		world?: WorldState,
		vision?: VisionState,
	): void {
		if (this.root.hidden) {
			return;
		}
		renderBuffsStrip(this.buffsEl, player, world);
		const hasRam = Boolean(world && (world.ramCharges[player.id] ?? 0) > 0);
		this.ramBtn.hidden = !hasRam;
		const isDead = player.deadTimer > 0;
		if (vision) {
			const wc = vision.wardCharges[player.id] ?? { charges: 2, recharge: 0 };
			this.wardBtn.disabled = isDead || wc.charges <= 0;
			this.wardBtn.classList.toggle("is-low-mana", isDead || wc.charges <= 0);
			this.wardCd.hidden = wc.charges > 0 && wc.recharge <= 0.05;
			this.wardCd.textContent =
				wc.charges > 0 ? String(wc.charges) : String(Math.ceil(wc.recharge));
			const scd = vision.sweeperCd[player.id] ?? 0;
			this.sweepBtn.disabled = isDead || scd > 0.05;
			this.sweepBtn.classList.toggle("is-low-mana", isDead || scd > 0.05);
			this.sweepCd.hidden = scd <= 0.05;
			if (!this.sweepCd.hidden) {
				this.sweepCd.textContent = String(Math.ceil(scd));
			}
		}
		const specChanged = this.renderedSpec !== player.specId;
		if (specChanged) {
			this.renderedSpec = player.specId;
			this.portraitEl.replaceChildren(
				createChampionEmblem(getChampionSpec(player.specId), 54),
			);
		}
		const heroSpec = getChampionSpec(player.specId);
		const heroLore = CHAMPION_LORE[player.specId];
		setTooltip(
			this.portraitEl,
			heroLore ? `${heroSpec.name} — ${heroLore.epithet}` : heroSpec.name,
			`HP ${Math.round(player.maxHp)} · Мана ${Math.round(player.maxMana)} · AD ${Math.round(player.ad)} · AP ${Math.round(player.ap)} · Броня ${Math.round(player.armor)} · МР ${Math.round(player.mr)} · Скор. ${Math.round(player.moveSpeed)} · Дальн. ${player.attackRange}`,
			`Пассивка «${heroSpec.passiveName}»: ${PASSIVE_DESCRIPTIONS[player.specId] ?? ""}`,
		);
		this.statsEl.textContent = `Ур. ${player.level}\nAD ${Math.round(player.ad)}\nAP ${Math.round(player.ap)}\nБр ${Math.round(player.armor)}`;

		for (const slot of ["q", "w", "e", "r"] as const) {
			const btn = this.abilityBtns.get(slot);
			const cd = this.abilityCds.get(slot);
			const plus = this.abilityLvls.get(slot);
			const rank = player.abilityLevels[slot];
			const unlocked = rank > 0;
			const spec = heroSpec.abilities[slot];
			const rem = player.abilityCooldowns[slot];
			if (btn && cd) {
				if (specChanged) {
					const keyLbl = document.createElement("span");
					keyLbl.className = "pc-keycap";
					keyLbl.textContent = slot.toUpperCase();
					btn.replaceChildren(
						createAbilityIcon(player.specId, slot, 34),
						keyLbl,
						cd,
					);
				}
				const CC_RU: Readonly<Record<string, string>> = {
					stun: "оглушение",
					root: "корень",
					slow: "замедление",
					silence: "немота",
					knockback: "отбрасывание",
					stasis: "стазис",
				};
				const effects: string[] = [];
				if (spec.baseDamage > 0) {
					effects.push(`урон ${spec.baseDamage}`);
				}
				if (spec.shield) {
					effects.push(`щит ${spec.shield}`);
				}
				if (spec.heal) {
					effects.push(`лечение ${spec.heal}`);
				}
				if (spec.ccType) {
					effects.push(CC_RU[spec.ccType] ?? spec.ccType);
				}
				const desc = ABILITY_DESCRIPTIONS[spec.id] ?? "";
				const statsNote = effects.length > 0 ? ` (${effects.join(", ")})` : "";
				const tipBody = `${desc}${statsNote}. Удерживайте ${slot.toUpperCase()} для прицела, ПКМ — отмена. Ctrl+${slot.toUpperCase()} — прокачка.`;
				setTooltip(
					btn,
					`${spec.name} (${slot.toUpperCase()})`,
					tipBody,
					`Ранг ${rank} · КД ${spec.cooldown} с · Мана ${spec.manaCost}`,
				);
				btn.disabled =
					isDead || !unlocked || rem > 0.05 || player.mana < spec.manaCost;
				btn.classList.toggle("is-locked", !unlocked);
				btn.classList.toggle(
					"is-low-mana",
					isDead || (unlocked && (player.mana < spec.manaCost || rem > 0.05)),
				);
				cd.hidden = rem <= 0.05;
				if (!cd.hidden) {
					cd.textContent = String(Math.ceil(rem));
				}
			}
			if (plus) {
				const maxRank = slot === "r" ? 3 : 4;
				const minLvl = slot === "r" ? 5 : 1;
				plus.hidden =
					player.skillPoints <= 0 || player.level < minLvl || rank >= maxRank;
				setTooltip(
					plus,
					`Улучшить ${slot.toUpperCase()}`,
					`Повысить ранг умения (${rank} → ${rank + 1}).`,
					`Ctrl+${slot.toUpperCase()}`,
				);
			}
		}

		const spellDescriptions: Readonly<Record<string, string>> = {
			flash: "Мгновенный телепорт на короткую дистанцию в сторону курсора.",
			heal: "Лечит себя и ближайшего раненого союзника, временно ускоряет.",
			smite: "Наносит чистый урон монстрам; после 4 лагерей замедляет врагов.",
			ignite: "Наносит чистый урон и режет входящее лечение на 50 % (5 с).",
		};
		for (const i of [0, 1] as const) {
			const spellId = player.summonerSpells[i];
			const meta = SUMMONER_SPELLS[spellId];
			const key = i === 0 ? "D" : "F";
			const rem = player.summonerCooldowns[i];
			const cd = this.summCds[i];
			const btnEl = this.summBtns[i];
			if (this.renderedSpells[i] !== spellId) {
				this.renderedSpells[i] = spellId;
				const cap = document.createElement("span");
				cap.className = "pc-keycap";
				cap.textContent = key;
				btnEl.replaceChildren(createIcon(spellId, 18), cap, cd);
			}
			btnEl.disabled = isDead || rem > 0.05;
			btnEl.classList.toggle("is-low-mana", isDead || rem > 0.05);
			setTooltip(
				btnEl,
				`${meta.name} (${key})`,
				spellDescriptions[spellId] ?? "",
				`КД ${meta.cooldown} с`,
			);
			cd.hidden = rem <= 0.05;
			if (!cd.hidden) {
				cd.textContent = String(Math.ceil(rem));
			}
		}

		const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
		const mpPct = Math.max(
			0,
			Math.min(100, (player.mana / player.maxMana) * 100),
		);
		this.hpFill.style.width = `${hpPct}%`;
		this.hpText.textContent =
			player.deadTimer > 0
				? `Возрождение: ${Math.ceil(player.deadTimer)} с`
				: `${Math.round(player.hp)} / ${Math.round(player.maxHp)}`;
		this.manaFill.style.width = `${mpPct}%`;
		this.manaText.textContent = `${Math.round(player.mana)} / ${Math.round(player.maxMana)}`;

		this.goldText.textContent = `${Math.floor(player.gold)} g`;
		this.currentQuickItem = advice.now?.item ?? null;
		if (advice.now) {
			this.quickBtn.disabled = !canBuyItem(
				ownedIds,
				player.gold,
				advice.now.item,
			);
			setTooltip(
				this.quickBtn,
				`Совет: ${advice.now.item.name}`,
				`${advice.now.reason}. ${advice.now.item.passiveText}.`,
				`${advice.now.item.cost}g`,
			);
			this.quickBtn.replaceChildren(
				createItemIcon(advice.now.item.id, 16),
				document.createTextNode(
					`${onFountain ? "Купить" : "B+купить"} ${advice.now.item.cost}g`,
				),
			);
		} else {
			this.quickBtn.disabled = true;
			this.quickBtn.textContent = "Готово";
		}

		const slots = Array.from({ length: 6 }, (_, i) => {
			const cell = document.createElement("span");
			const id = ownedIds[i];
			cell.className = id ? "pc-inv-slot is-filled" : "pc-inv-slot";
			if (id) {
				const item = getItemSpec(id);
				setTooltip(
					cell,
					item.name,
					`${item.passiveText}. ${ITEM_LORE[id] ?? ""}`.trim(),
					`${item.cost}g`,
				);
				cell.replaceChildren(createItemIcon(id, 26));
			} else {
				setTooltip(cell, "Пустой слот", "Купите предмет в магазине (P).");
			}
			return cell;
		});
		this.invGrid.replaceChildren(...slots);
	}
}
