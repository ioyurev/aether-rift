import { SUMMONER_SPELLS } from "../core/champions";
import { KEYSTONES, type KeystoneId } from "../core/runes";
import type { SummonerSpellId, TrinketId } from "../core/types";
import { RUNE_LORE } from "../i18n/lore";
import { createIcon } from "./icons";
import { setTooltip } from "./tooltip";

export interface LoadoutState {
	keystone: KeystoneId;
	spell2: SummonerSpellId;
	trinket: TrinketId;
}

export const TRINKET_META: Readonly<
	Record<
		TrinketId,
		{ readonly name: string; readonly icon: string; readonly desc: string }
	>
> = {
	ward: {
		name: "Скрытый вард",
		icon: "ward",
		desc: "Невидимый тотем на 90 с (2 заряда, 120 с КД). 3 HP, лимит 2 на карте.",
	},
	control_ward: {
		name: "Контрольный тотем",
		icon: "control_ward",
		desc: "Видимый бессрочный тотем (3 HP, лимит 1, КД 100 с). Раскрывает вражеские варды и кусты.",
	},
	sweeper: {
		name: "Сканер-линза",
		icon: "sweeper",
		desc: "Аура 600 вокруг героя на 10 с (КД 75 с). Раскрывает и отключает вражеские варды.",
	},
};

const SPELL2_DESC: Readonly<Record<SummonerSpellId, string>> = {
	flash: "Мгновенный телепорт на короткую дистанцию.",
	heal: "Лечит себя и раненого союзника, ускоряет бег (КД 120 с).",
	smite: "Чистый урон по лесным и эпическим монстрам (КД 45 с).",
	ignite: "Чистый урон и Тяжкие раны −50 % лечения на 5 с (КД 110 с).",
};

export class LoadoutBar {
	readonly root: HTMLDivElement;
	readonly modal: HTMLElement;
	private readonly modalBody: HTMLDivElement;
	private readonly modalTitle: HTMLSpanElement;
	private readonly getState: () => LoadoutState;
	private readonly onChange: (patch: Partial<LoadoutState>) => void;
	private activeTab: "keystone" | "spell2" | "trinket" = "keystone";

	constructor(
		getState: () => LoadoutState,
		onChange: (patch: Partial<LoadoutState>) => void,
	) {
		this.getState = getState;
		this.onChange = onChange;

		this.root = document.createElement("div");
		this.root.className = "loadout-strip";

		this.modal = document.createElement("section");
		this.modal.className = "hub-modal";
		this.modal.hidden = true;
		this.modal.addEventListener("click", (e) => {
			if (e.target === this.modal) {
				this.modal.hidden = true;
			}
		});
		const card = document.createElement("div");
		card.className = "hub-modal-card";
		const head = document.createElement("div");
		head.className = "shop-header";
		this.modalTitle = document.createElement("strong");
		const closeBtn = document.createElement("button");
		closeBtn.type = "button";
		closeBtn.className = "btn btn-sm";
		closeBtn.textContent = "Готово";
		closeBtn.addEventListener("click", () => {
			this.modal.hidden = true;
		});
		head.append(this.modalTitle, closeBtn);
		this.modalBody = document.createElement("div");
		this.modalBody.className = "loadout-grid";
		card.append(head, this.modalBody);
		this.modal.append(card);

		this.renderBar();
	}

	renderBar(): void {
		const st = this.getState();
		const ks = KEYSTONES[st.keystone];
		const sp = SUMMONER_SPELLS[st.spell2];
		const tr = TRINKET_META[st.trinket];

		const makeSlot = (
			tab: "keystone" | "spell2" | "trinket",
			iconName: string,
			kicker: string,
			title: string,
			tip: string,
		): HTMLButtonElement => {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "loadout-slot";
			const txt = document.createElement("span");
			txt.className = "loadout-slot-txt";
			const k = document.createElement("small");
			k.textContent = kicker;
			const v = document.createElement("strong");
			v.textContent = title;
			txt.append(k, v);
			b.append(createIcon(iconName, 20), txt);
			setTooltip(b, `${kicker}: ${title}`, tip);
			b.addEventListener("click", () => this.openModal(tab));
			return b;
		};

		this.root.replaceChildren(
			makeSlot(
				"keystone",
				`rune_${st.keystone}`,
				"Руна",
				ks.name,
				ks.triggerEffect,
			),
			makeSlot(
				"spell2",
				st.spell2,
				"Заклинание",
				sp.name,
				SPELL2_DESC[st.spell2],
			),
			makeSlot("trinket", tr.icon, "Тринкет", tr.name, tr.desc),
		);
	}

	openModal(tab: "keystone" | "spell2" | "trinket"): void {
		this.activeTab = tab;
		this.renderModal();
		this.modal.hidden = false;
	}

	private renderModal(): void {
		const st = this.getState();
		this.modalTitle.textContent =
			this.activeTab === "keystone"
				? "Выбор ключевой руны"
				: this.activeTab === "spell2"
					? "Выбор второго заклинания (F)"
					: "Выбор тринкета (можно взять только 1)";

		const cards: HTMLElement[] = [];
		if (this.activeTab === "keystone") {
			for (const ks of Object.values(KEYSTONES)) {
				const btn = this.makeChoiceCard(
					`rune_${ks.id}`,
					ks.name,
					`${ks.triggerEffect}. ${RUNE_LORE[ks.id] ?? ""}`.trim(),
					st.keystone === ks.id,
					() => {
						this.onChange({ keystone: ks.id });
						this.renderBar();
						this.renderModal();
					},
				);
				cards.push(btn);
			}
		} else if (this.activeTab === "spell2") {
			for (const id of ["heal", "smite", "ignite"] as const) {
				const sp = SUMMONER_SPELLS[id];
				cards.push(
					this.makeChoiceCard(
						id,
						sp.name,
						SPELL2_DESC[id],
						st.spell2 === id,
						() => {
							this.onChange({ spell2: id });
							this.renderBar();
							this.renderModal();
						},
					),
				);
			}
		} else {
			for (const id of ["ward", "control_ward", "sweeper"] as const) {
				const tr = TRINKET_META[id];
				cards.push(
					this.makeChoiceCard(
						tr.icon,
						tr.name,
						tr.desc,
						st.trinket === id,
						() => {
							this.onChange({ trinket: id });
							this.renderBar();
							this.renderModal();
						},
					),
				);
			}
		}
		this.modalBody.replaceChildren(...cards);
	}

	private makeChoiceCard(
		icon: string,
		title: string,
		desc: string,
		active: boolean,
		onClick: () => void,
	): HTMLButtonElement {
		const b = document.createElement("button");
		b.type = "button";
		b.className = active ? "loadout-card is-active" : "loadout-card";
		const body = document.createElement("div");
		body.className = "loadout-card-body";
		const h = document.createElement("strong");
		h.textContent = title;
		const p = document.createElement("span");
		p.textContent = desc;
		body.append(h, p);
		b.append(createIcon(icon, 26), body);
		b.addEventListener("click", onClick);
		return b;
	}
}
