import { getChampionSpec, SUMMONER_SPELLS } from "../core/champions";
import type { AdvisorPlan } from "../core/item-advisor";
import { canBuyItem, type ItemSpec } from "../core/items";
import type { WorldState } from "../core/jungle";
import { toWorldDir } from "../core/map";
import { canSurrender, computeMvp } from "../core/match-meta";
import { QUICK_PHRASES, type SignalKind, type TeamSignal } from "../core/pings";
import type { ChampionState, GameState, Vec2 } from "../core/types";
import type { VisionState } from "../core/vision";
import {
	ABILITY_DESCRIPTIONS,
	FACTIONS_LORE,
	PASSIVE_DESCRIPTIONS,
} from "../i18n/lore";
import { createAbilityIcon } from "./ability-icons";
import { renderBuffsStrip } from "./buffs-ui";
import { createChampionEmblem } from "./champion-ui";
import { createIcon } from "./icons";
import { createItemIcon } from "./item-icons";
import type { AimPreview } from "./renderer";
import { setTooltip } from "./tooltip";

interface HudCallbacks {
	readonly onRecall: () => void;
	readonly onFullscreen: () => void;
	readonly onToggleMute: () => boolean;
	readonly onOpenSettings: () => void;
	readonly onRestart: () => void;
	readonly onToggleShop: () => void;
	readonly onQuickBuy: (item: ItemSpec) => void;
	readonly onPlaceWardAt: (offsetWorld: Vec2) => void;
	readonly onUseSweeper: () => void;
	readonly onSummonRam: () => void;
	readonly onSpectateStep: (delta: number) => void;
	readonly onSpectateSelect: (champId: string) => void;
	readonly onEmitPing: (kind: SignalKind, text: string) => void;
	readonly onSurrender: () => void;
}

export class MatchHud {
	readonly root: HTMLDivElement;
	private readonly chatFeed: HTMLDivElement;
	private readonly bannerEl: HTMLDivElement;
	private readonly buffsEl: HTMLDivElement;
	private readonly spectateBar: HTMLDivElement;
	private readonly spectateLabel: HTMLSpanElement;
	private readonly rosterStrip: HTMLDivElement;
	private readonly onSpectateSelect: (champId: string) => void;
	private bannerUntilMs = 0;
	private readonly wardBtn: HTMLButtonElement;
	private readonly sweepBtn: HTMLButtonElement;
	private wardDrag: {
		pointerId: number;
		origin: Vec2;
		dirClient: Vec2;
		distFactor: number;
		cancelled: boolean;
	} | null = null;
	private lastTeam: ChampionState["team"] = "blue";
	private readonly ramBtn: HTMLButtonElement;
	private readonly quickBuyBtn: HTMLButtonElement;
	private readonly invRow: HTMLDivElement;
	private readonly scoreEl: HTMLSpanElement;
	private readonly timeEl: HTMLSpanElement;
	private readonly kdaEl: HTMLSpanElement;
	private readonly goldEl: HTMLSpanElement;
	private readonly epicEl: HTMLSpanElement;
	private readonly netEl: HTMLSpanElement;
	private readonly hpFill: HTMLDivElement;
	private readonly manaFill: HTMLDivElement;
	private readonly vitalsLabel: HTMLSpanElement;
	private readonly levelEl: HTMLSpanElement;
	private readonly scoreboard: HTMLElement;
	private readonly skillsModal: HTMLElement;
	private readonly skillsBody: HTMLDivElement;
	private readonly surrenderBtn: HTMLButtonElement;
	private readonly endModal: HTMLElement;
	private readonly endTitle: HTMLHeadingElement;
	private currentQuickItem: ItemSpec | null = null;

	constructor(callbacks: HudCallbacks) {
		this.root = document.createElement("div");
		this.root.className = "match-hud";

		const top = document.createElement("header");
		top.className = "hud-top";
		this.scoreEl = document.createElement("span");
		this.timeEl = document.createElement("span");
		this.kdaEl = document.createElement("span");
		this.goldEl = document.createElement("span");
		this.goldEl.className = "gold-pill";

		this.epicEl = document.createElement("span");
		this.epicEl.className = "hint-line";
		this.epicEl.textContent = "Др 0:0";
		this.netEl = document.createElement("span");
		this.netEl.className = "net-pill is-good";
		this.netEl.textContent = "0 мс";
		const muteBtn = this.makeTopBtn("sound", "Звук", () => {
			const muted = callbacks.onToggleMute();
			muteBtn.replaceChildren(createIcon(muted ? "mute" : "sound", 16));
		});
		setTooltip(muteBtn, "Звук", "Включить или выключить весь звук.");
		const settingsBtn = this.makeTopBtn(
			"settings",
			"Настройки",
			callbacks.onOpenSettings,
		);
		setTooltip(
			settingsBtn,
			"Настройки",
			"Звук, диктор, графика и переключение режима ПК / Смартфон.",
		);
		const skillsBtn = document.createElement("button");
		skillsBtn.type = "button";
		skillsBtn.className = "hud-icon-btn";
		skillsBtn.textContent = "?";
		skillsBtn.setAttribute("aria-label", "Описания умений");
		setTooltip(
			skillsBtn,
			"Описания умений и заклинаний",
			"Показать подробные описания всех умений текущего героя (удобно на смартфоне).",
		);
		skillsBtn.addEventListener("click", () => {
			this.skillsModal.hidden = !this.skillsModal.hidden;
		});
		const tabBtn = this.makeTopBtn("tab", "Сводка", () =>
			this.toggleScoreboard(),
		);
		setTooltip(
			tabBtn,
			"Сводка матча (Tab)",
			"Счёт, предметы, драконы, пинг игроков и кнопка сдачи.",
		);
		const fsBtn = this.makeTopBtn(
			"fullscreen",
			"На весь экран",
			callbacks.onFullscreen,
		);
		setTooltip(
			fsBtn,
			"Полный экран",
			"Развернуть или свернуть полноэкранный режим.",
		);
		setTooltip(this.netEl, "Задержка (пинг)", "Время отклика до хоста матча.");
		top.append(
			this.scoreEl,
			this.timeEl,
			this.kdaEl,
			this.goldEl,
			this.epicEl,
			this.netEl,
			muteBtn,
			settingsBtn,
			skillsBtn,
			tabBtn,
			fsBtn,
		);

		const bottom = document.createElement("div");
		bottom.className = "hud-bottom";
		this.levelEl = document.createElement("span");
		this.levelEl.className = "lvl-badge";
		const bars = document.createElement("div");
		bars.className = "vital-bars";
		const hpTrack = document.createElement("div");
		hpTrack.className = "vital-track hp";
		this.hpFill = document.createElement("div");
		this.hpFill.className = "vital-fill";
		hpTrack.append(this.hpFill);
		const manaTrack = document.createElement("div");
		manaTrack.className = "vital-track mana";
		this.manaFill = document.createElement("div");
		this.manaFill.className = "vital-fill";
		manaTrack.append(this.manaFill);
		this.vitalsLabel = document.createElement("span");
		this.vitalsLabel.className = "vital-label";
		bars.append(hpTrack, manaTrack, this.vitalsLabel);

		const recallBtn = document.createElement("button");
		recallBtn.type = "button";
		recallBtn.className = "btn-recall";
		recallBtn.setAttribute("aria-label", "Возврат на базу");
		recallBtn.append(createIcon("recall", 18));
		recallBtn.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			callbacks.onRecall();
		});
		this.invRow = document.createElement("div");
		this.invRow.className = "inv-row";
		bars.append(this.invRow);
		bottom.append(this.levelEl, bars, recallBtn);

		const shopBar = document.createElement("div");
		shopBar.className = "shop-bar";
		const shopBtn = document.createElement("button");
		shopBtn.type = "button";
		shopBtn.className = "hud-chip-btn";
		shopBtn.append(createIcon("shop", 15), document.createTextNode(" Магазин"));
		shopBtn.addEventListener("click", callbacks.onToggleShop);

		this.quickBuyBtn = document.createElement("button");
		this.quickBuyBtn.type = "button";
		this.quickBuyBtn.className = "hud-chip-btn quick-buy-btn";
		this.quickBuyBtn.disabled = true;
		this.quickBuyBtn.addEventListener("click", () => {
			if (this.currentQuickItem) {
				callbacks.onQuickBuy(this.currentQuickItem);
			}
		});
		this.ramBtn = document.createElement("button");
		this.ramBtn.type = "button";
		this.ramBtn.className = "hud-chip-btn quick-buy-btn";
		this.ramBtn.textContent = "Призвать Таран";
		setTooltip(
			this.ramBtn,
			"Призвать Таран Бездны",
			"Выпускает осадного тарана на центральную линию.",
		);
		this.ramBtn.hidden = true;
		this.ramBtn.addEventListener("click", () => callbacks.onSummonRam());
		shopBar.append(shopBtn, this.quickBuyBtn, this.ramBtn);

		const commBar = document.createElement("div");
		commBar.className = "comm-bar";
		const phraseMenu = document.createElement("div");
		phraseMenu.className = "phrase-menu";
		phraseMenu.hidden = true;
		for (const p of QUICK_PHRASES) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "phrase-btn";
			b.textContent = p.label;
			b.addEventListener("click", () => {
				callbacks.onEmitPing(p.kind, p.text);
				phraseMenu.hidden = true;
			});
			phraseMenu.append(b);
		}
		const pingSpecs: ReadonlyArray<{
			readonly kind: SignalKind;
			readonly label: string;
			readonly text: string;
		}> = [
			{ kind: "engage", label: "Атака", text: "В атаку!" },
			{ kind: "danger", label: "Опасно", text: "Опасность!" },
			{ kind: "on_my_way", label: "В пути", text: "В пути!" },
		];
		for (const ps of pingSpecs) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "hud-chip-btn";
			b.append(createIcon("ping", 14), document.createTextNode(` ${ps.label}`));
			b.addEventListener("click", () => callbacks.onEmitPing(ps.kind, ps.text));
			commBar.append(b);
		}
		this.wardBtn = document.createElement("button");
		this.wardBtn.type = "button";
		this.wardBtn.className = "hud-chip-btn";
		this.wardBtn.style.touchAction = "none";
		this.wardBtn.append(
			createIcon("ward", 14),
			document.createTextNode(" Вард (2)"),
		);
		setTooltip(
			this.wardBtn,
			"Вард (4)",
			"Удерживайте и оттяните, чтобы выбрать место установки (до 420 ед.); отпустите — поставить.",
		);
		this.wardBtn.addEventListener("pointerdown", (e) => {
			if (this.wardBtn.disabled) {
				return;
			}
			e.stopPropagation();
			this.wardBtn.setPointerCapture(e.pointerId);
			this.wardDrag = {
				pointerId: e.pointerId,
				origin: { x: e.clientX, y: e.clientY },
				dirClient: { x: 0, y: 0 },
				distFactor: 0,
				cancelled: false,
			};
		});
		this.wardBtn.addEventListener("pointermove", (e) => {
			if (!this.wardDrag || this.wardDrag.pointerId !== e.pointerId) {
				return;
			}
			const dx = e.clientX - this.wardDrag.origin.x;
			const dy = e.clientY - this.wardDrag.origin.y;
			const d = Math.hypot(dx, dy);
			if (d > 8) {
				this.wardDrag.dirClient = { x: dx / d, y: dy / d };
				this.wardDrag.distFactor = Math.min(1, d / 75);
			} else {
				this.wardDrag.distFactor = 0;
			}
			this.wardDrag.cancelled = d > 170;
		});
		const endWardDrag = (e: PointerEvent): void => {
			if (!this.wardDrag || this.wardDrag.pointerId !== e.pointerId) {
				return;
			}
			const drag = this.wardDrag;
			this.wardDrag = null;
			if (!drag.cancelled) {
				const wDir = toWorldDir(drag.dirClient, this.lastTeam);
				const dist = 420 * drag.distFactor;
				callbacks.onPlaceWardAt({ x: wDir.x * dist, y: wDir.y * dist });
			}
		};
		this.wardBtn.addEventListener("pointerup", endWardDrag);
		this.wardBtn.addEventListener("pointercancel", endWardDrag);

		this.sweepBtn = document.createElement("button");
		this.sweepBtn.type = "button";
		this.sweepBtn.className = "hud-chip-btn";
		this.sweepBtn.append(
			createIcon("sweeper", 14),
			document.createTextNode(" Сканер"),
		);
		setTooltip(
			this.sweepBtn,
			"Антивард (5)",
			"Сканирует радиус 480 и уничтожает вражеские варды (+30g).",
		);
		this.sweepBtn.addEventListener("click", () => callbacks.onUseSweeper());

		const chatBtn = document.createElement("button");
		chatBtn.type = "button";
		chatBtn.className = "hud-chip-btn";
		chatBtn.append(createIcon("chat", 14), document.createTextNode(" Фразы"));
		chatBtn.addEventListener("click", () => {
			phraseMenu.hidden = !phraseMenu.hidden;
		});
		commBar.append(this.wardBtn, this.sweepBtn, chatBtn, phraseMenu);

		this.skillsModal = document.createElement("section");
		this.skillsModal.className = "hub-modal";
		this.skillsModal.hidden = true;
		this.skillsModal.addEventListener("click", (e) => {
			if (e.target === this.skillsModal) {
				this.skillsModal.hidden = true;
			}
		});
		const skCard = document.createElement("div");
		skCard.className = "hub-modal-card";
		const skHead = document.createElement("div");
		skHead.className = "shop-header";
		const skTitle = document.createElement("strong");
		skTitle.textContent = "Умения и заклинания героя";
		const skClose = document.createElement("button");
		skClose.type = "button";
		skClose.className = "btn btn-sm";
		skClose.textContent = "Закрыть";
		skClose.addEventListener("click", () => {
			this.skillsModal.hidden = true;
		});
		skHead.append(skTitle, skClose);
		this.skillsBody = document.createElement("div");
		this.skillsBody.className = "ab-list";
		skCard.append(skHead, this.skillsBody);
		this.skillsModal.append(skCard);

		this.scoreboard = document.createElement("section");
		this.scoreboard.className = "scoreboard-overlay";
		this.scoreboard.hidden = true;
		this.surrenderBtn = document.createElement("button");
		this.surrenderBtn.type = "button";
		this.surrenderBtn.className = "btn btn-sm";
		this.surrenderBtn.textContent = "Сдаться (с 5:00)";
		this.surrenderBtn.disabled = true;
		this.surrenderBtn.addEventListener("click", () => callbacks.onSurrender());

		this.endModal = document.createElement("section");
		this.endModal.className = "end-overlay";
		this.endModal.hidden = true;
		this.endTitle = document.createElement("h2");
		const restartBtn = document.createElement("button");
		restartBtn.type = "button";
		restartBtn.className = "btn btn-primary";
		restartBtn.textContent = "Сыграть снова";
		restartBtn.addEventListener("click", callbacks.onRestart);
		this.endModal.append(this.endTitle, restartBtn);

		this.bannerEl = document.createElement("div");
		this.bannerEl.className = "event-banner";
		this.bannerEl.hidden = true;
		this.buffsEl = document.createElement("div");
		this.buffsEl.className = "buffs-strip mob-buffs-strip";
		this.buffsEl.hidden = true;
		this.spectateBar = document.createElement("div");
		this.spectateBar.className = "spectate-bar";
		this.spectateBar.hidden = true;
		const prevSpec = document.createElement("button");
		prevSpec.type = "button";
		prevSpec.className = "hud-chip-btn";
		prevSpec.textContent = "‹";
		prevSpec.addEventListener("click", () => callbacks.onSpectateStep(-1));
		this.spectateLabel = document.createElement("span");
		const nextSpec = document.createElement("button");
		nextSpec.type = "button";
		nextSpec.className = "hud-chip-btn";
		nextSpec.textContent = "›";
		nextSpec.addEventListener("click", () => callbacks.onSpectateStep(1));
		this.spectateBar.append(prevSpec, this.spectateLabel, nextSpec);
		this.onSpectateSelect = callbacks.onSpectateSelect;
		this.rosterStrip = document.createElement("div");
		this.rosterStrip.className = "roster-strip";
		this.chatFeed = document.createElement("div");
		this.chatFeed.className = "chat-feed";
		this.root.append(
			top,
			this.rosterStrip,
			this.bannerEl,
			this.spectateBar,
			this.buffsEl,
			bottom,
			shopBar,
			commBar,
			this.chatFeed,
			this.scoreboard,
			this.skillsModal,
			this.endModal,
		);
	}

	showBanner(text: string): void {
		this.bannerEl.textContent = text;
		this.bannerEl.hidden = false;
		this.bannerUntilMs = Date.now() + 2800;
	}

	private makeTopBtn(
		icon: string,
		label: string,
		onClick: () => void,
	): HTMLButtonElement {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "hud-icon-btn";
		b.setAttribute("aria-label", label);
		b.append(createIcon(icon, 16));
		b.addEventListener("click", onClick);
		return b;
	}

	toggleScoreboard(): void {
		this.scoreboard.hidden = !this.scoreboard.hidden;
	}

	peekWardAim(): AimPreview {
		if (!this.wardDrag) {
			return {
				active: false,
				dir: { x: 0, y: 0 },
				range: 0,
				radius: 0,
				cancelled: false,
			};
		}
		return {
			active: true,
			dir: this.wardDrag.dirClient,
			range: 420,
			radius: 560,
			cancelled: this.wardDrag.cancelled,
			shape: "circle",
			distFactor: this.wardDrag.distFactor,
			isWard: true,
		};
	}

	update(
		state: GameState,
		player: ChampionState,
		chat: readonly TeamSignal[],
		ownedIds: readonly string[],
		advice: AdvisorPlan,
		onFountain: boolean,
		netStatus = "0 мс",
		myPingMs = 0,
		peerPings: Readonly<Record<string, number>> = {},
		allOwnedItems: Readonly<Record<string, readonly string[]>> = {},
		hasRamCharge = false,
		world?: WorldState,
		spectateName: string | null = null,
		visibleChampIds: ReadonlySet<string> = new Set(),
		vision?: VisionState,
	): void {
		this.lastTeam = player.team;
		if (vision) {
			const wc = vision.wardCharges[player.id] ?? { charges: 2, recharge: 0 };
			const scd = vision.sweeperCd[player.id] ?? 0;
			this.wardBtn.disabled = player.deadTimer > 0 || wc.charges <= 0;
			this.wardBtn.replaceChildren(
				createIcon("ward", 14),
				document.createTextNode(
					wc.charges > 0
						? ` Вард (${wc.charges})`
						: ` Вард ${Math.ceil(wc.recharge)}с`,
				),
			);
			this.sweepBtn.disabled = player.deadTimer > 0 || scd > 0.05;
			this.sweepBtn.replaceChildren(
				createIcon("sweeper", 14),
				document.createTextNode(scd > 0.05 ? ` ${Math.ceil(scd)}с` : " Сканер"),
			);
		}
		const buildPortrait = (c: ChampionState): HTMLButtonElement => {
			const isAlly = c.team === player.team;
			const isDead = c.deadTimer > 0;
			const isVisible = isAlly || visibleChampIds.has(c.id);
			const spec = getChampionSpec(c.specId);
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = isDead
				? "roster-portrait is-dead"
				: isAlly
					? "roster-portrait is-ally"
					: isVisible
						? "roster-portrait is-enemy"
						: "roster-portrait is-enemy is-fog";
			btn.append(createChampionEmblem(spec, 22));
			if (isDead) {
				const t = document.createElement("span");
				t.className = "roster-badge";
				t.textContent = String(Math.ceil(c.deadTimer));
				btn.append(t);
			} else if (!isVisible) {
				const q = document.createElement("span");
				q.className = "roster-badge";
				q.textContent = "?";
				btn.append(q);
			}
			if (isAlly && !isDead) {
				const hp = document.createElement("span");
				hp.className = "roster-hp";
				hp.style.width = `${Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100))}%`;
				btn.append(hp);
				btn.addEventListener("click", () => {
					if (player.deadTimer > 0 && c.id !== player.id) {
						this.onSpectateSelect(c.id);
					}
				});
			}
			setTooltip(
				btn,
				spec.name,
				isDead
					? `Возрождение через ${Math.ceil(c.deadTimer)} с`
					: isVisible
						? `${Math.round(c.hp)}/${Math.round(c.maxHp)} HP`
						: "Скрыт в тумане войны",
				isAlly ? FACTIONS_LORE.ally : FACTIONS_LORE.enemy,
			);
			return btn;
		};
		const allies = state.champions
			.filter((c) => c.team === player.team)
			.map(buildPortrait);
		const enemies = state.champions
			.filter((c) => c.team !== player.team)
			.map(buildPortrait);
		const sep = document.createElement("span");
		sep.className = "roster-sep";
		sep.textContent = "VS";
		this.rosterStrip.replaceChildren(...allies, sep, ...enemies);

		this.spectateBar.hidden = player.deadTimer <= 0 || !spectateName;
		if (!this.spectateBar.hidden && spectateName) {
			this.spectateLabel.textContent = `ВЫ ПОГИБЛИ · ${Math.ceil(player.deadTimer)} с · Следить: ${spectateName} (магазин и + доступны)`;
		}
		if (world) {
			const enemyTeam = player.team === "blue" ? "red" : "blue";
			const ab = world.teamBuffs[player.team];
			const eb = world.teamBuffs[enemyTeam];
			const parts = [`Др ${ab.dragonsKilled}:${eb.dragonsKilled}`];
			if (ab.elderRemaining > 0) {
				parts.push(`Древний ${Math.ceil(ab.elderRemaining)}с`);
			} else if (eb.elderRemaining > 0) {
				parts.push(`Вр.Древн ${Math.ceil(eb.elderRemaining)}с`);
			}
			if (ab.lordRemaining > 0) {
				parts.push(`Владыка ${Math.ceil(ab.lordRemaining)}с`);
			} else if (eb.lordRemaining > 0) {
				parts.push(`Вр.Влад ${Math.ceil(eb.lordRemaining)}с`);
			}
			this.epicEl.textContent = parts.join(" · ");
		}
		if (!this.bannerEl.hidden && Date.now() >= this.bannerUntilMs) {
			this.bannerEl.hidden = true;
		}
		this.ramBtn.hidden = !hasRamCharge;
		renderBuffsStrip(this.buffsEl, player, world);
		this.netEl.textContent = netStatus;
		this.netEl.classList.toggle("is-good", myPingMs < 60);
		this.netEl.classList.toggle("is-warn", myPingMs >= 60 && myPingMs <= 120);
		this.netEl.classList.toggle("is-bad", myPingMs > 120);
		this.currentQuickItem = advice.now?.item ?? null;
		if (advice.now) {
			const canAfford = canBuyItem(ownedIds, player.gold, advice.now.item);
			this.quickBuyBtn.disabled = !canAfford;
			const mode = onFountain ? "Купить" : "B+купить";
			const tag = advice.now.isCounter ? " [Контр]" : "";
			this.quickBuyBtn.replaceChildren(
				createItemIcon(advice.now.item.id, 18),
				document.createTextNode(
					`${mode}: ${advice.now.item.name} (${advice.now.item.cost}g)${tag}`,
				),
			);
		} else {
			this.quickBuyBtn.disabled = true;
			this.quickBuyBtn.textContent = "Слоты заполнены";
		}
		const invNodes = Array.from({ length: 6 }, (_, i) => {
			const slot = document.createElement("span");
			const id = ownedIds[i];
			slot.className = id ? "inv-slot is-filled" : "inv-slot";
			if (id) {
				slot.replaceChildren(createItemIcon(id, 20));
			} else {
				slot.textContent = "·";
			}
			return slot;
		});
		this.invRow.replaceChildren(...invNodes);
		const chatNodes = chat.slice(-4).map((msg) => {
			const line = document.createElement("div");
			line.className = msg.actorId.startsWith("lore_")
				? "chat-line chat-lore"
				: msg.isBot
					? "chat-line chat-bot"
					: "chat-line chat-player";
			line.textContent = `${msg.actorName}: ${msg.text}`;
			return line;
		});
		this.chatFeed.replaceChildren(...chatNodes);
		const allyKills = state.champions
			.filter((c) => c.team === player.team)
			.reduce((s, c) => s + c.kills, 0);
		const enemyKills = state.champions
			.filter((c) => c.team !== player.team)
			.reduce((s, c) => s + c.kills, 0);
		const allySpan = document.createElement("span");
		allySpan.className = "score-ally";
		allySpan.textContent = String(allyKills);
		const enemySpan = document.createElement("span");
		enemySpan.className = "score-enemy";
		enemySpan.textContent = String(enemyKills);
		this.scoreEl.replaceChildren(
			allySpan,
			document.createTextNode(" : "),
			enemySpan,
		);
		const mins = Math.floor(state.time / 60);
		const secs = Math.floor(state.time % 60);
		this.timeEl.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
		this.kdaEl.textContent = `${player.kills}/${player.deaths}/${player.assists} · ${player.cs} CS`;
		this.goldEl.textContent = `${Math.floor(player.gold)} g`;
		this.levelEl.textContent = `Ур. ${player.level}`;
		this.hpFill.style.width = `${Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100))}%`;
		this.manaFill.style.width = `${Math.max(0, Math.min(100, (player.mana / player.maxMana) * 100))}%`;
		this.vitalsLabel.textContent =
			player.deadTimer > 0
				? `Возрождение: ${Math.ceil(player.deadTimer)} с`
				: `${Math.round(player.hp)}/${Math.round(player.maxHp)} HP`;

		if (!this.skillsModal.hidden) {
			const spec = getChampionSpec(player.specId);
			const rows: HTMLElement[] = [];
			const pRow = document.createElement("div");
			pRow.className = "ab-item";
			pRow.textContent = `P · ${spec.passiveName}: ${PASSIVE_DESCRIPTIONS[spec.id] ?? ""}`;
			rows.push(pRow);
			for (const slot of ["q", "w", "e", "r"] as const) {
				const ab = spec.abilities[slot];
				const rank = player.abilityLevels[slot];
				const r = document.createElement("div");
				r.className = "ab-item item-head-row";
				r.replaceChildren(
					createAbilityIcon(spec.id, slot, 24),
					document.createTextNode(
						`${slot.toUpperCase()} (Ур.${rank}) · ${ab.name} — КД ${ab.cooldown} с, мана ${ab.manaCost}. ${ABILITY_DESCRIPTIONS[ab.id] ?? ""}`,
					),
				);
				rows.push(r);
			}
			for (const idx of [0, 1] as const) {
				const sid = player.summonerSpells[idx];
				const sm = SUMMONER_SPELLS[sid];
				const r = document.createElement("div");
				r.className = "ab-item item-head-row";
				r.replaceChildren(
					createIcon(sid, 18),
					document.createTextNode(
						`${idx === 0 ? "D" : "F"} · ${sm.name} (КД ${sm.cooldown} с)`,
					),
				);
				rows.push(r);
			}
			const wardRow = document.createElement("div");
			wardRow.className = "ab-item item-head-row";
			wardRow.replaceChildren(
				createIcon("ward", 18),
				document.createTextNode(
					"4 · Вард — тотем обзора 90 с (раскрывает кусты, до 2 зарядов, 45 с).",
				),
			);
			const sweepRow = document.createElement("div");
			sweepRow.className = "ab-item item-head-row";
			sweepRow.replaceChildren(
				createIcon("sweeper", 18),
				document.createTextNode(
					"5 · Антивард — сканер 480 на 5 с, уничтожает вражеские варды (+30g, КД 45 с).",
				),
			);
			const hint = document.createElement("div");
			hint.className = "hint-line";
			hint.textContent =
				"На смартфоне: коснитесь любого баффа, дебаффа, портрета или предмета, чтобы увидеть подсказку.";
			rows.push(wardRow, sweepRow, hint);
			this.skillsBody.replaceChildren(...rows);
		}

		if (!this.scoreboard.hidden) {
			const timeline = document.createElement("div");
			timeline.className = "hint-line";
			timeline.textContent =
				"Пластины до 6:00 · Владыка с 8:00 · Древний с 10:00 · Смерть башен с 18:00";
			const epicStrip = document.createElement("div");
			epicStrip.className = "epic-strip";
			if (world) {
				const dragonTooltips: Readonly<Record<string, string>> = {
					dragon_fire: "Огненный дракон (+6 % AD/AP)",
					dragon_earth: "Горный дракон (+8 % брони/МР)",
					dragon_ocean: "Океанский дракон (+реген маны)",
				};
				const dragonColors: Readonly<Record<string, string>> = {
					dragon_fire: "#ff7b54",
					dragon_earth: "#f2c96b",
					dragon_ocean: "#52d1dc",
				};
				const makeTeamEpics = (
					team: "blue" | "red",
					label: string,
				): HTMLDivElement => {
					const box = document.createElement("div");
					box.className =
						team === player.team ? "epic-team is-ally" : "epic-team is-enemy";
					const head = document.createElement("span");
					head.textContent = label;
					box.append(head);
					const tb = world.teamBuffs[team];
					for (const el of tb.dragonElements) {
						const badge = document.createElement("span");
						badge.className = "epic-badge";
						badge.title = dragonTooltips[el] ?? el;
						badge.style.color = dragonColors[el] ?? "#eef2f7";
						badge.append(createIcon(el, 15));
						box.append(badge);
					}
					if (tb.elderRemaining > 0) {
						const b = document.createElement("span");
						b.className = "epic-badge";
						b.title = `Древний дракон (${Math.ceil(tb.elderRemaining)} с)`;
						b.style.color = "#ffe082";
						b.append(createIcon("elder_dragon", 15));
						box.append(b);
					}
					if (tb.lordRemaining > 0) {
						const b = document.createElement("span");
						b.className = "epic-badge";
						b.title = `Владыка Разлома (${Math.ceil(tb.lordRemaining)} с)`;
						b.style.color = "#c792ff";
						b.append(createIcon("rift_lord", 15));
						box.append(b);
					}
					return box;
				};
				const enemyTeam = player.team === "blue" ? "red" : "blue";
				epicStrip.append(
					makeTeamEpics(player.team, FACTIONS_LORE.ally),
					makeTeamEpics(enemyTeam, FACTIONS_LORE.enemy),
				);
			}
			const allowed = canSurrender(state.time);
			this.surrenderBtn.disabled = !allowed;
			this.surrenderBtn.textContent = allowed ? "Сдаться" : "Сдаться (с 5:00)";
			const buildTeamTable = (
				team: "blue" | "red",
				title: string,
			): HTMLTableElement => {
				const tbl = document.createElement("table");
				tbl.className =
					team === player.team ? "sb-table is-ally" : "sb-table is-enemy";
				const thead = document.createElement("thead");
				const hrow = document.createElement("tr");
				for (const col of [
					title,
					"Ур.",
					"K/D/A",
					"CS",
					"Золото",
					"Предметы",
					"Пинг",
				]) {
					const th = document.createElement("th");
					th.textContent = col;
					hrow.append(th);
				}
				thead.append(hrow);
				const tbody = document.createElement("tbody");
				for (const c of state.champions.filter((x) => x.team === team)) {
					const tr = document.createElement("tr");
					if (c.id === player.id) {
						tr.className = "sb-me";
					}
					const heroTd = document.createElement("td");
					heroTd.className = "item-head-row";
					heroTd.append(
						createIcon(`lane_${c.role}`, 14),
						document.createTextNode(getChampionSpec(c.specId).name),
					);
					const lvlTd = document.createElement("td");
					lvlTd.className = "num";
					lvlTd.textContent = String(c.level);
					const kdaTd = document.createElement("td");
					kdaTd.className = "num";
					kdaTd.textContent = `${c.kills}/${c.deaths}/${c.assists}`;
					const csTd = document.createElement("td");
					csTd.className = "num";
					csTd.textContent = String(c.cs);
					const goldTd = document.createElement("td");
					goldTd.className = "num gold-pill";
					goldTd.textContent = `${Math.floor(c.gold)}g`;
					const itemsTd = document.createElement("td");
					itemsTd.className = "sb-items-cell";
					const items = allOwnedItems[c.id] ?? [];
					itemsTd.append(...items.map((id) => createItemIcon(id, 18)));
					const pingTd = document.createElement("td");
					pingTd.className = "num";
					const pv = peerPings[c.id];
					pingTd.textContent = pv !== undefined ? `${pv} мс` : "Бот";
					tr.append(heroTd, lvlTd, kdaTd, csTd, goldTd, itemsTd, pingTd);
					tbody.append(tr);
				}
				tbl.append(thead, tbody);
				return tbl;
			};
			const enemyTeam = player.team === "blue" ? "red" : "blue";
			this.scoreboard.replaceChildren(
				timeline,
				epicStrip,
				buildTeamTable(player.team, FACTIONS_LORE.ally),
				buildTeamTable(enemyTeam, FACTIONS_LORE.enemy),
				this.surrenderBtn,
			);
		}

		if (state.phase === "ended") {
			this.endModal.hidden = false;
			const mvp = computeMvp(state.champions);
			const mvpText = mvp
				? ` · MVP: ${getChampionSpec(mvp.specId).name} (${mvp.medal})`
				: "";
			this.endTitle.textContent = `${state.winner === player.team ? "Победа" : "Поражение"}${mvpText}`;
		}
	}
}
