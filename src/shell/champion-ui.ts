import { CHAMPIONS } from "../core/champions";
import {
	CHAMPION_DEFAULT_KEYSTONE,
	KEYSTONES,
	type KeystoneId,
} from "../core/runes";
import type { ChampionSpec, SummonerSpellId } from "../core/types";
import { CHAMPION_LORE, RUNE_LORE } from "../i18n/lore";
import { createAbilityIcon } from "./ability-icons";

const SVG_NS = "http://www.w3.org/2000/svg";

function sidesFor(silhouette: ChampionSpec["silhouette"]): number {
	switch (silhouette) {
		case "octagon":
			return 8;
		case "flower":
			return 7;
		case "hexagon":
			return 6;
		case "star":
		case "wings":
			return 5;
		case "triangle":
			return 3;
		default:
			return 4;
	}
}

export function createChampionEmblem(
	spec: ChampionSpec,
	size = 48,
): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 64 64");
	svg.setAttribute("width", String(size));
	svg.setAttribute("height", String(size));
	svg.setAttribute("aria-hidden", "true");

	const sides = sidesFor(spec.silhouette);
	const pts: string[] = [];
	for (let i = 0; i < sides; i += 1) {
		const angle = (i * Math.PI * 2) / sides - Math.PI / 2;
		const r = spec.silhouette === "star" && i % 2 === 1 ? 15 : 25;
		pts.push(
			`${(32 + Math.cos(angle) * r).toFixed(1)},${(32 + Math.sin(angle) * r).toFixed(1)}`,
		);
	}
	const poly = document.createElementNS(SVG_NS, "polygon");
	poly.setAttribute("points", pts.join(" "));
	poly.setAttribute("fill", spec.colorPrimary);
	poly.setAttribute("stroke", spec.colorAccent);
	poly.setAttribute("stroke-width", "3");
	svg.append(poly);

	const core = document.createElementNS(SVG_NS, "circle");
	core.setAttribute("cx", "32");
	core.setAttribute("cy", "32");
	core.setAttribute("r", "6");
	core.setAttribute("fill", spec.colorAccent);
	svg.append(core);
	return svg;
}

function computeRatings(spec: ChampionSpec): {
	dmg: number;
	ehp: number;
	cc: number;
} {
	const abilities = Object.values(spec.abilities);
	const maxDmg = abilities.reduce(
		(s, a) => s + a.baseDamage + a.adRatio * 80 + a.apRatio * 100,
		0,
	);
	const ehp = spec.maxHp * (1 + (spec.armor + spec.mr) / 200);
	const ccScore = abilities.reduce(
		(s, a) =>
			s +
			(a.ccDuration ? a.ccDuration * 28 : 0) +
			(a.shield ? 22 : 0) +
			(a.heal ? 22 : 0),
		0,
	);
	return {
		dmg: Math.max(20, Math.min(100, Math.round(maxDmg / 7.2))),
		ehp: Math.max(20, Math.min(100, Math.round((ehp - 550) / 5.2))),
		cc: Math.max(15, Math.min(100, Math.round(ccScore))),
	};
}

interface ChampionOverlayOptions {
	readonly initialSpecId: string;
	readonly initialKeystone: KeystoneId;
	readonly initialSpell2: SummonerSpellId;
	readonly onApply: (
		specId: string,
		keystone: KeystoneId,
		spell2: SummonerSpellId,
	) => void;
}

export class ChampionOverlay {
	readonly root: HTMLElement;
	private selectedSpecId: string;
	private selectedKeystone: KeystoneId;
	private selectedSpell2: SummonerSpellId;
	private readonly gridEl: HTMLDivElement;
	private readonly dossierEl: HTMLDivElement;
	private readonly runeRow: HTMLDivElement;
	private readonly spellRow: HTMLDivElement;
	private readonly onApply: ChampionOverlayOptions["onApply"];

	constructor(opts: ChampionOverlayOptions) {
		this.selectedSpecId = opts.initialSpecId;
		this.selectedKeystone = opts.initialKeystone;
		this.selectedSpell2 = opts.initialSpell2;
		this.onApply = opts.onApply;

		this.root = document.createElement("section");
		this.root.className = "hub-modal";
		this.root.hidden = true;

		const card = document.createElement("div");
		card.className = "hub-modal-card champ-modal-card";

		const head = document.createElement("div");
		head.className = "shop-header";
		const title = document.createElement("strong");
		title.textContent = "Чемпионы и характеристики";
		const closeBtn = document.createElement("button");
		closeBtn.type = "button";
		closeBtn.className = "btn btn-sm btn-primary";
		closeBtn.textContent = "Готово";
		closeBtn.addEventListener("click", () => {
			this.onApply(
				this.selectedSpecId,
				this.selectedKeystone,
				this.selectedSpell2,
			);
			this.root.hidden = true;
		});
		head.append(title, closeBtn);

		const body = document.createElement("div");
		body.className = "champ-layout";

		this.gridEl = document.createElement("div");
		this.gridEl.className = "champ-grid";
		this.dossierEl = document.createElement("div");
		this.dossierEl.className = "champ-dossier";
		body.append(this.gridEl, this.dossierEl);

		const loadout = document.createElement("div");
		loadout.className = "champ-loadout";
		this.runeRow = document.createElement("div");
		this.runeRow.className = "picker-row";
		this.spellRow = document.createElement("div");
		this.spellRow.className = "picker-row";
		loadout.append(this.runeRow, this.spellRow);

		card.append(head, body, loadout);
		this.root.append(card);
		this.renderAll();
	}

	open(): void {
		this.renderAll();
		this.root.hidden = false;
	}

	private renderAll(): void {
		const list = Object.values(CHAMPIONS);
		const cards = list.map((spec) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className =
				spec.id === this.selectedSpecId ? "champ-tile is-active" : "champ-tile";
			const label = document.createElement("span");
			label.textContent = spec.name;
			b.append(createChampionEmblem(spec, 38), label);
			b.addEventListener("click", () => {
				this.selectedSpecId = spec.id;
				this.selectedKeystone =
					CHAMPION_DEFAULT_KEYSTONE[spec.id] ?? "sustained";
				this.renderAll();
			});
			return b;
		});
		this.gridEl.replaceChildren(...cards);

		const active = CHAMPIONS[this.selectedSpecId] ?? list[0];
		if (!active) {
			return;
		}
		const ratings = computeRatings(active);
		const dHead = document.createElement("div");
		dHead.className = "dossier-head";
		const dTitle = document.createElement("div");
		const lore = CHAMPION_LORE[active.id];
		const h3 = document.createElement("h3");
		h3.textContent = lore ? `${active.name} — ${lore.epithet}` : active.name;
		const bio = document.createElement("p");
		bio.className = "lore-line";
		bio.textContent = lore?.bio ?? "";
		const sub = document.createElement("p");
		sub.className = "hint-line";
		sub.textContent = `${active.isMelee ? "Ближний бой" : "Дальний бой"} · HP ${active.maxHp} · Мана ${active.maxMana} · AD ${active.ad} · AP ${active.ap} · Броня ${active.armor} · МР ${active.mr} · Скор. ${active.moveSpeed} · Дальн. ${active.attackRange}`;
		dTitle.append(h3, bio, sub);
		dHead.append(createChampionEmblem(active, 52), dTitle);

		const bars = document.createElement("div");
		bars.className = "rating-bars";
		for (const [label, val, color] of [
			["Урон", ratings.dmg, "#f4a261"],
			["Живучесть", ratings.ehp, "#4fd18b"],
			["Контроль / поддержка", ratings.cc, "#6bc4ff"],
		] as const) {
			const row = document.createElement("div");
			row.className = "rating-row";
			const lbl = document.createElement("span");
			lbl.textContent = label;
			const tr = document.createElement("div");
			tr.className = "rating-track";
			const fl = document.createElement("div");
			fl.className = "rating-fill";
			fl.style.width = `${val}%`;
			fl.style.background = color;
			tr.append(fl);
			row.append(lbl, tr);
			bars.append(row);
		}

		const abList = document.createElement("div");
		abList.className = "ab-list";
		const pLine = document.createElement("div");
		pLine.className = "ab-item";
		pLine.textContent = `P · ${active.passiveName}`;
		abList.append(pLine);
		for (const slot of ["q", "w", "e", "r"] as const) {
			const ab = active.abilities[slot];
			const row = document.createElement("div");
			row.className = "ab-item";
			const extras: string[] = [];
			if (ab.shield) {
				extras.push("щит");
			}
			if (ab.heal) {
				extras.push("лечение");
			}
			if (ab.ccType) {
				extras.push(`контроль (${ab.ccType})`);
			}
			if (ab.baseDamage > 0) {
				extras.push(`урон ${ab.baseDamage}`);
			}
			const tail = extras.length > 0 ? ` — ${extras.join(", ")}` : "";
			row.className = "ab-item item-head-row";
			row.replaceChildren(
				createAbilityIcon(active.id, slot, 22),
				document.createTextNode(
					`${slot.toUpperCase()} · ${ab.name} (КД ${ab.cooldown} с, мана ${ab.manaCost})${tail}`,
				),
			);
			abList.append(row);
		}
		this.dossierEl.replaceChildren(dHead, bars, abList);

		const runeNodes = Object.values(KEYSTONES).map((ks) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className =
				ks.id === this.selectedKeystone
					? "btn btn-sm btn-primary"
					: "btn btn-sm";
			b.textContent = ks.name;
			b.title = `${ks.triggerEffect} ${RUNE_LORE[ks.id] ?? ""}`.trim();
			b.addEventListener("click", () => {
				this.selectedKeystone = ks.id;
				this.renderAll();
			});
			return b;
		});
		this.runeRow.replaceChildren(...runeNodes);

		const spellNodes = (
			[
				{ id: "heal", label: "Лечение" },
				{ id: "smite", label: "Кара" },
				{ id: "ignite", label: "Поджог" },
			] as const
		).map((sp) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className =
				sp.id === this.selectedSpell2 ? "btn btn-sm btn-primary" : "btn btn-sm";
			b.textContent = sp.label;
			b.addEventListener("click", () => {
				this.selectedSpell2 = sp.id;
				this.renderAll();
			});
			return b;
		});
		this.spellRow.replaceChildren(...spellNodes);
	}
}
