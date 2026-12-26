import type { TeamSignal } from "../core/pings";
import type { ChampionState, GameState } from "../core/types";
import { createIcon } from "./icons";

export class MatchHud {
	readonly root: HTMLDivElement;
	private readonly chatFeed: HTMLDivElement;
	private readonly scoreEl: HTMLSpanElement;
	private readonly timeEl: HTMLSpanElement;
	private readonly kdaEl: HTMLSpanElement;
	private readonly goldEl: HTMLSpanElement;
	private readonly hpFill: HTMLDivElement;
	private readonly manaFill: HTMLDivElement;
	private readonly vitalsLabel: HTMLSpanElement;
	private readonly levelEl: HTMLSpanElement;
	private readonly scoreboard: HTMLElement;
	private readonly endModal: HTMLElement;
	private readonly endTitle: HTMLHeadingElement;

	constructor(
		onRecall: () => void,
		onFullscreen: () => void,
		onRestart: () => void,
	) {
		this.root = document.createElement("div");
		this.root.className = "match-hud";

		const top = document.createElement("header");
		top.className = "hud-top";
		this.scoreEl = document.createElement("span");
		this.timeEl = document.createElement("span");
		this.kdaEl = document.createElement("span");
		this.goldEl = document.createElement("span");
		this.goldEl.className = "gold-pill";

		const tabBtn = this.makeTopBtn("tab", "Сводка", () =>
			this.toggleScoreboard(),
		);
		const fsBtn = this.makeTopBtn("fullscreen", "На весь экран", onFullscreen);
		top.append(
			this.scoreEl,
			this.timeEl,
			this.kdaEl,
			this.goldEl,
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
			onRecall();
		});
		bottom.append(this.levelEl, bars, recallBtn);

		this.scoreboard = document.createElement("section");
		this.scoreboard.className = "scoreboard-overlay";
		this.scoreboard.hidden = true;

		this.endModal = document.createElement("section");
		this.endModal.className = "end-overlay";
		this.endModal.hidden = true;
		this.endTitle = document.createElement("h2");
		const restartBtn = document.createElement("button");
		restartBtn.type = "button";
		restartBtn.className = "btn btn-primary";
		restartBtn.textContent = "Сыграть снова";
		restartBtn.addEventListener("click", onRestart);
		this.endModal.append(this.endTitle, restartBtn);

		this.chatFeed = document.createElement("div");
		this.chatFeed.className = "chat-feed";
		this.root.append(
			top,
			bottom,
			this.chatFeed,
			this.scoreboard,
			this.endModal,
		);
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

	update(
		state: GameState,
		player: ChampionState,
		chat: readonly TeamSignal[],
	): void {
		const chatNodes = chat.slice(-4).map((msg) => {
			const line = document.createElement("div");
			line.className = msg.isBot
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

		if (!this.scoreboard.hidden) {
			const rows = state.champions.map((c) => {
				const isAlly = c.team === player.team;
				const row = document.createElement("div");
				row.className = isAlly ? "sb-row sb-ally" : "sb-row sb-enemy";
				row.textContent = `${isAlly ? "Союзники" : "Враги"} · ${c.specId} · Ур.${c.level} · ${c.kills}/${c.deaths}/${c.assists} · ${c.cs} CS · ${Math.floor(c.gold)} g`;
				return row;
			});
			this.scoreboard.replaceChildren(...rows);
		}

		if (state.phase === "ended") {
			this.endModal.hidden = false;
			this.endTitle.textContent =
				state.winner === player.team ? "Победа" : "Поражение";
		}
	}
}
