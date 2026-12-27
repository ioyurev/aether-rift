import { getChampionSpec } from "../core/champions";
import type { ChampionState } from "../core/types";
import { CHAMPION_LORE } from "../i18n/lore";
import { createChampionEmblem } from "./champion-ui";
import { createIcon } from "./icons";
import { drawLobbyMinimap, type LobbyMapSlot } from "./lobby-minimap";

type LaneRole = ChampionState["role"];

interface SoloLobbyCallbacks {
	readonly onStepHero: (delta: number) => void;
	readonly onOpenChampions: () => void;
	readonly onSelectRole: (role: LaneRole) => void;
	readonly onStartMatch: () => void;
	readonly onBack: () => void;
}

const ROLE_ITEMS: ReadonlyArray<{
	readonly role: LaneRole;
	readonly label: string;
}> = [
	{ role: "top", label: "Верх" },
	{ role: "jungle", label: "Лес" },
	{ role: "mid", label: "Центр" },
	{ role: "bot", label: "Стрелок" },
	{ role: "support", label: "Поддержка" },
];

export class SoloLobbyPanel {
	readonly root: HTMLElement;
	private readonly heroBox: HTMLDivElement;
	private readonly laneRow: HTMLDivElement;
	private readonly loadoutHost: HTMLDivElement;
	private readonly mapCanvas: HTMLCanvasElement;
	private readonly callbacks: SoloLobbyCallbacks;

	constructor(callbacks: SoloLobbyCallbacks, loadoutEl: HTMLElement) {
		this.callbacks = callbacks;
		this.root = document.createElement("section");
		this.root.className = "hub-modal";
		this.root.hidden = true;

		const card = document.createElement("div");
		card.className = "hub-modal-card room-modal-card";

		const head = document.createElement("div");
		head.className = "shop-header";
		const title = document.createElement("h2");
		title.style.margin = "0";
		title.textContent = "Одиночная игра 5v5";
		const backBtn = document.createElement("button");
		backBtn.type = "button";
		backBtn.className = "btn btn-sm";
		backBtn.textContent = "Назад";
		backBtn.addEventListener("click", () => callbacks.onBack());
		head.append(title, backBtn);

		const layout = document.createElement("div");
		layout.className = "solo-layout";

		const leftCol = document.createElement("div");
		leftCol.className = "solo-controls-col";
		this.heroBox = document.createElement("div");
		this.heroBox.className = "hub-showcase";
		this.loadoutHost = document.createElement("div");
		this.loadoutHost.append(loadoutEl);
		this.laneRow = document.createElement("div");
		this.laneRow.className = "picker-row";
		const startBtn = document.createElement("button");
		startBtn.type = "button";
		startBtn.className = "btn btn-primary hub-play-btn";
		startBtn.textContent = "В бой!";
		startBtn.addEventListener("click", () => callbacks.onStartMatch());
		leftCol.append(this.heroBox, this.loadoutHost, this.laneRow, startBtn);

		const mapCol = document.createElement("div");
		mapCol.className = "solo-map-col";
		const mapLabel = document.createElement("span");
		mapLabel.className = "hint-line";
		mapLabel.textContent = "Позиции и выбранные чемпионы";
		this.mapCanvas = document.createElement("canvas");
		this.mapCanvas.className = "lobby-minimap-canvas";
		this.mapCanvas.width = 210;
		this.mapCanvas.height = 210;
		mapCol.append(mapLabel, this.mapCanvas);

		layout.append(leftCol, mapCol);
		card.append(head, layout);
		this.root.append(card);
	}

	open(specId: string, selectedRole: LaneRole, loadoutEl: HTMLElement): void {
		if (!this.loadoutHost.contains(loadoutEl)) {
			this.loadoutHost.replaceChildren(loadoutEl);
		}
		this.render(specId, selectedRole);
		this.root.hidden = false;
	}

	render(specId: string, selectedRole: LaneRole): void {
		const spec = getChampionSpec(specId);
		const lore = CHAMPION_LORE[specId];
		const prevBtn = document.createElement("button");
		prevBtn.type = "button";
		prevBtn.className = "hub-nav-arrow";
		prevBtn.textContent = "‹";
		prevBtn.addEventListener("click", () => this.callbacks.onStepHero(-1));
		const nextBtn = document.createElement("button");
		nextBtn.type = "button";
		nextBtn.className = "hub-nav-arrow";
		nextBtn.textContent = "›";
		nextBtn.addEventListener("click", () => this.callbacks.onStepHero(1));
		const champBtn = document.createElement("button");
		champBtn.type = "button";
		champBtn.className = "hub-emblem-btn";
		const meta = document.createElement("div");
		meta.className = "hub-emblem-meta";
		const nm = document.createElement("strong");
		nm.textContent = spec.name;
		const sub = document.createElement("span");
		sub.textContent = lore?.epithet ?? "Сменить чемпиона ›";
		meta.append(nm, sub);
		champBtn.append(createChampionEmblem(spec, 46), meta);
		champBtn.addEventListener("click", () => this.callbacks.onOpenChampions());
		this.heroBox.replaceChildren(prevBtn, champBtn, nextBtn);

		const laneNodes = ROLE_ITEMS.map((item) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className =
				item.role === selectedRole
					? "btn btn-sm btn-primary item-head-row"
					: "btn btn-sm item-head-row";
			b.append(
				createIcon(`lane_${item.role}`, 15),
				document.createTextNode(item.label),
			);
			b.addEventListener("click", () => this.callbacks.onSelectRole(item.role));
			return b;
		});
		this.laneRow.replaceChildren(...laneNodes);

		const roster = ["thorn", "kaelin", "solaris", "veyra", "bastion"] as const;
		const roles: readonly LaneRole[] = [
			"top",
			"jungle",
			"mid",
			"bot",
			"support",
		];
		const allySpecs = roster.filter((id) => id !== specId).slice(0, 4);
		const allyRoles = roles.filter((r) => r !== selectedRole).slice(0, 4);
		const slots: LobbyMapSlot[] = [
			{ role: selectedRole, team: "blue", specId, isPlayer: true },
			...allySpecs.map((id, i) => ({
				role: allyRoles[i] ?? "mid",
				team: "blue" as const,
				specId: id,
				isPlayer: false,
			})),
			...roster.map((id, i) => ({
				role: roles[i] ?? "mid",
				team: "red" as const,
				specId: id,
				isPlayer: false,
			})),
		];
		drawLobbyMinimap(this.mapCanvas, slots, "blue");
	}
}
