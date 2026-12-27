import type { AdvisorPlan } from "../core/item-advisor";
import { canBuyItem, getItemSpec, ITEMS, type ItemSpec } from "../core/items";
import type { ChampionState, TrinketId } from "../core/types";
import { ITEM_LORE } from "../i18n/lore";
import { createIcon } from "./icons";
import { createItemIcon } from "./item-icons";
import { TRINKET_META } from "./loadout-ui";
import { createStatChips } from "./stat-badges";

interface ShopCallbacks {
	readonly onBuy: (item: ItemSpec) => void;
	readonly onSell: (itemId: string) => void;
	readonly onUndo: () => void;
	readonly onPin: (itemId: string | null) => void;
	readonly onRecallAutoBuy: (item: ItemSpec) => void;
	readonly onSwapTrinket: (trinket: TrinketId) => void;
}

const CATEGORIES: ReadonlyArray<{
	readonly id: string;
	readonly label: string;
}> = [
	{ id: "all", label: "Все" },
	{ id: "boots", label: "Сапоги" },
	{ id: "ad", label: "Физ" },
	{ id: "crit", label: "Крит" },
	{ id: "ap", label: "Магия" },
	{ id: "tank", label: "Защита" },
	{ id: "support", label: "Саппорт" },
];

export class ShopOverlay {
	readonly root: HTMLElement;
	private readonly advisorRow: HTMLDivElement;
	private readonly grid: HTMLDivElement;
	private readonly ownedRow: HTMLDivElement;
	private readonly trinketRow: HTMLDivElement;
	private readonly undoBtn: HTMLButtonElement;
	private activeCategory = "all";
	private readonly callbacks: ShopCallbacks;

	constructor(callbacks: ShopCallbacks) {
		this.callbacks = callbacks;
		this.root = document.createElement("section");
		this.root.className = "shop-overlay";
		this.root.hidden = true;

		const header = document.createElement("div");
		header.className = "shop-header";
		const title = document.createElement("strong");
		title.textContent = "Магазин (18 предметов)";
		this.undoBtn = document.createElement("button");
		this.undoBtn.type = "button";
		this.undoBtn.className = "btn btn-sm";
		this.undoBtn.textContent = "Отменить";
		this.undoBtn.addEventListener("click", () => callbacks.onUndo());
		const closeBtn = document.createElement("button");
		closeBtn.type = "button";
		closeBtn.className = "btn btn-sm";
		closeBtn.textContent = "Закрыть";
		closeBtn.addEventListener("click", () => {
			this.root.hidden = true;
		});
		header.append(title, this.undoBtn, closeBtn);

		this.advisorRow = document.createElement("div");
		this.advisorRow.className = "advisor-row";

		const tabs = document.createElement("div");
		tabs.className = "shop-tabs";
		for (const cat of CATEGORIES) {
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "shop-tab";
			btn.textContent = cat.label;
			btn.dataset.cat = cat.id;
			btn.addEventListener("click", () => {
				this.activeCategory = cat.id;
				for (const node of tabs.querySelectorAll(".shop-tab")) {
					node.classList.toggle(
						"is-active",
						(node as HTMLButtonElement).dataset.cat === cat.id,
					);
				}
			});
			if (cat.id === "all") {
				btn.classList.add("is-active");
			}
			tabs.append(btn);
		}

		this.grid = document.createElement("div");
		this.grid.className = "shop-grid";
		this.trinketRow = document.createElement("div");
		this.trinketRow.className = "shop-owned";
		this.ownedRow = document.createElement("div");
		this.ownedRow.className = "shop-owned";

		this.root.append(
			header,
			this.advisorRow,
			tabs,
			this.grid,
			this.trinketRow,
			this.ownedRow,
		);
	}

	toggle(): void {
		this.root.hidden = !this.root.hidden;
	}

	update(
		player: ChampionState,
		ownedIds: readonly string[],
		advice: AdvisorPlan,
		onFountain: boolean,
		canUndo: boolean,
		pinnedId: string | null,
		activeTrinket: TrinketId = "ward",
	): void {
		if (this.root.hidden) {
			return;
		}
		this.undoBtn.disabled = !canUndo || !onFountain;

		const phaseLabels = { now: "Сейчас", next: "Далее", late: "Лейт" } as const;
		const adviceNodes = advice.plan.map((rec) => {
			const card = document.createElement("div");
			card.className = rec.isCounter ? "adv-card is-counter" : "adv-card";
			const tag = document.createElement("span");
			tag.className = "adv-tag";
			tag.textContent = `${phaseLabels[rec.phaseTag]} · ${rec.item.cost}g`;
			const headRow = document.createElement("div");
			headRow.className = "item-head-row";
			const name = document.createElement("strong");
			name.textContent = rec.item.name;
			headRow.append(createItemIcon(rec.item.id, 24), name);
			const reason = document.createElement("span");
			reason.className = "adv-reason";
			reason.textContent = rec.reason;

			const actions = document.createElement("div");
			actions.className = "adv-actions";
			const buyable = canBuyItem(ownedIds, player.gold, rec.item);
			const buyBtn = document.createElement("button");
			buyBtn.type = "button";
			buyBtn.className = "btn btn-sm btn-primary";
			if (onFountain) {
				buyBtn.textContent = "Купить";
				buyBtn.disabled = !buyable;
				buyBtn.addEventListener("click", () => this.callbacks.onBuy(rec.item));
			} else {
				buyBtn.textContent = "B+купить";
				buyBtn.disabled = !buyable;
				buyBtn.addEventListener("click", () =>
					this.callbacks.onRecallAutoBuy(rec.item),
				);
			}

			const pinBtn = document.createElement("button");
			pinBtn.type = "button";
			pinBtn.className = "btn btn-sm";
			pinBtn.setAttribute("aria-label", "Закрепить");
			pinBtn.append(createIcon("pin", 14));
			pinBtn.classList.toggle("is-active", pinnedId === rec.item.id);
			pinBtn.addEventListener("click", () => {
				this.callbacks.onPin(pinnedId === rec.item.id ? null : rec.item.id);
			});
			actions.append(buyBtn, pinBtn);
			card.append(tag, headRow, reason, actions);
			return card;
		});
		this.advisorRow.replaceChildren(...adviceNodes);

		const list =
			this.activeCategory === "all"
				? ITEMS
				: ITEMS.filter((item) => item.category === this.activeCategory);
		const itemNodes = list.map((item) => {
			const owned = ownedIds.includes(item.id);
			const buyable = onFountain && canBuyItem(ownedIds, player.gold, item);
			const cell = document.createElement("button");
			cell.type = "button";
			cell.className = owned
				? "shop-item is-owned"
				: buyable
					? "shop-item is-ready"
					: "shop-item";
			cell.disabled = !buyable;
			const headRow = document.createElement("div");
			headRow.className = "item-head-row";
			const nm = document.createElement("strong");
			nm.textContent = item.name;
			headRow.append(createItemIcon(item.id, 26), nm);
			const statList: Array<{
				icon: string;
				label: string;
				value: string;
				tone:
					| "hp"
					| "mana"
					| "ad"
					| "ap"
					| "armor"
					| "mr"
					| "speed"
					| "cd"
					| "gold";
			}> = [{ icon: "◉", label: "", value: `${item.cost}g`, tone: "gold" }];
			if (item.stats.ad) {
				statList.push({
					icon: "⚔",
					label: "AD",
					value: `+${item.stats.ad}`,
					tone: "ad",
				});
			}
			if (item.stats.ap) {
				statList.push({
					icon: "✦",
					label: "AP",
					value: `+${item.stats.ap}`,
					tone: "ap",
				});
			}
			if (item.stats.hp) {
				statList.push({
					icon: "♥",
					label: "HP",
					value: `+${item.stats.hp}`,
					tone: "hp",
				});
			}
			if (item.stats.mana) {
				statList.push({
					icon: "◆",
					label: "Мана",
					value: `+${item.stats.mana}`,
					tone: "mana",
				});
			}
			if (item.stats.armor) {
				statList.push({
					icon: "🛡",
					label: "Бр",
					value: `+${item.stats.armor}`,
					tone: "armor",
				});
			}
			if (item.stats.mr) {
				statList.push({
					icon: "◈",
					label: "МР",
					value: `+${item.stats.mr}`,
					tone: "mr",
				});
			}
			if (item.stats.moveSpeed) {
				statList.push({
					icon: "»",
					label: "Ск",
					value: `+${item.stats.moveSpeed}`,
					tone: "speed",
				});
			}
			if (item.stats.abilityHaste) {
				statList.push({
					icon: "⏱",
					label: "Уск",
					value: `+${item.stats.abilityHaste}`,
					tone: "cd",
				});
			}
			const meta = document.createElement("span");
			meta.textContent = item.passiveText;
			const flavor = document.createElement("span");
			flavor.className = "lore-line";
			flavor.textContent = ITEM_LORE[item.id] ?? "";
			cell.append(headRow, createStatChips(statList), meta, flavor);
			cell.addEventListener("click", () => this.callbacks.onBuy(item));
			return cell;
		});
		this.grid.replaceChildren(...itemNodes);

		const ownedNodes = ownedIds.map((id) => {
			const item = getItemSpec(id);
			const b = document.createElement("button");
			b.type = "button";
			b.className = "owned-pill";
			b.disabled = !onFountain;
			b.append(
				createItemIcon(id, 18),
				document.createTextNode(
					` ${item.name} (продать ${Math.round(item.cost * 0.7)}g)`,
				),
			);
			b.addEventListener("click", () => this.callbacks.onSell(id));
			return b;
		});
		this.ownedRow.replaceChildren(...ownedNodes);

		const trNodes = (["ward", "control_ward", "sweeper"] as const).map(
			(tid) => {
				const meta = TRINKET_META[tid];
				const b = document.createElement("button");
				b.type = "button";
				b.className =
					tid === activeTrinket
						? "btn btn-sm btn-primary item-head-row"
						: "btn btn-sm item-head-row";
				b.disabled = !onFountain;
				b.append(createIcon(meta.icon, 16), document.createTextNode(meta.name));
				b.addEventListener("click", () => this.callbacks.onSwapTrinket(tid));
				return b;
			},
		);
		this.trinketRow.replaceChildren(
			document.createTextNode(
				onFountain
					? "Тринкет (бесплатно на базе): "
					: "Смена тринкета только на базе: ",
			),
			...trNodes,
		);
	}
}
