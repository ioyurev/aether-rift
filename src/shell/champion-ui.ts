import { CHAMPIONS } from "../core/champions";
import { CHAMPION_DEFAULT_KEYSTONE, type KeystoneId } from "../core/runes";
import type { ChampionSpec, SummonerSpellId } from "../core/types";
import {
	ABILITY_DESCRIPTIONS,
	CHAMPION_LORE,
	PASSIVE_DESCRIPTIONS,
} from "../i18n/lore";
import { createAbilityIcon } from "./ability-icons";
import { createIcon } from "./icons";
import { renderRichText } from "./rich-text";
import { createStatChips } from "./stat-badges";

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

		card.append(head, body);
		this.root.append(card);
		this.renderAll();
	}

	open(activeSpecId?: string): void {
		if (activeSpecId && CHAMPIONS[activeSpecId]) {
			this.selectedSpecId = activeSpecId;
		}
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
			const ROLE_SHORT: Readonly<Record<string, string>> = {
				top: "Верх",
				jungle: "Лес",
				mid: "Центр",
				bot: "Стрелок",
				support: "Поддержка",
			};
			const label = document.createElement("span");
			label.className = "item-head-row";
			label.append(
				createIcon(`lane_${spec.role}`, 13),
				document.createTextNode(spec.name),
			);
			const roleLbl = document.createElement("small");
			roleLbl.className = "champ-tile-role";
			roleLbl.textContent = ROLE_SHORT[spec.role] ?? spec.role;
			b.append(createChampionEmblem(spec, 38), label, roleLbl);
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
		const ROLE_NAMES: Readonly<Record<string, string>> = {
			top: "Верх",
			jungle: "Лес",
			mid: "Центр",
			bot: "Стрелок",
			support: "Поддержка",
		};
		const h3 = document.createElement("h3");
		h3.className = "item-head-row";
		h3.append(
			createIcon(`lane_${active.role}`, 18),
			document.createTextNode(
				lore
					? `${active.name} (${ROLE_NAMES[active.role] ?? active.role}) — ${lore.epithet}`
					: `${active.name} (${ROLE_NAMES[active.role] ?? active.role})`,
			),
		);
		const bio = document.createElement("p");
		bio.className = "lore-line";
		bio.textContent = lore?.bio ?? "";
		const statRow = createStatChips([
			{ icon: "♥", label: "HP", value: String(active.maxHp), tone: "hp" },
			{ icon: "◆", label: "Мана", value: String(active.maxMana), tone: "mana" },
			{ icon: "⚔", label: "AD", value: String(active.ad), tone: "ad" },
			{ icon: "✦", label: "AP", value: String(active.ap), tone: "ap" },
			{ icon: "🛡", label: "Броня", value: String(active.armor), tone: "armor" },
			{ icon: "◈", label: "МР", value: String(active.mr), tone: "mr" },
			{
				icon: "»",
				label: "Скор.",
				value: String(active.moveSpeed),
				tone: "speed",
			},
			{
				icon: "◎",
				label: active.isMelee ? "Ближ." : "Дальн.",
				value: String(active.attackRange),
				tone: "cd",
			},
		]);
		dTitle.append(h3, bio, statRow);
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
		renderRichText(
			pLine,
			`P · ${active.passiveName}: ${PASSIVE_DESCRIPTIONS[active.id] ?? ""}`,
		);
		abList.append(pLine);
		for (const slot of ["q", "w", "e", "r"] as const) {
			const ab = active.abilities[slot];
			const row = document.createElement("div");
			row.className = "ab-item";
			const headRow = document.createElement("div");
			headRow.className = "item-head-row";
			const chips: Parameters<typeof createStatChips>[0][number][] = [
				{
					icon: "⏱",
					label: "КД",
					value: `${ab.cooldown}с`,
					tone: "cd" as const,
				},
				{
					icon: "◆",
					label: "",
					value: `${ab.manaCost}`,
					tone: "mana" as const,
				},
			];
			if (ab.baseDamage > 0) {
				chips.push({
					icon: ab.damageType === "magic" ? "✦" : "⚔",
					label: "Урон",
					value: String(ab.baseDamage),
					tone: ab.damageType === "magic" ? ("ap" as const) : ("ad" as const),
				});
			}
			headRow.append(
				createAbilityIcon(active.id, slot, 24),
				document.createTextNode(`${slot.toUpperCase()} · ${ab.name}`),
				createStatChips(chips),
			);
			const descEl = document.createElement("div");
			descEl.className = "hint-line";
			renderRichText(descEl, ABILITY_DESCRIPTIONS[ab.id] ?? "");
			row.replaceChildren(headRow, descEl);
			abList.append(row);
		}
		this.dossierEl.replaceChildren(dHead, bars, abList);
	}
}
