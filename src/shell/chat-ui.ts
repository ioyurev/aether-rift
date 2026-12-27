import { CHAMPIONS, getChampionSpec } from "../core/champions";
import { QUICK_PHRASES, type SignalKind, type TeamSignal } from "../core/pings";
import type { ChampionState } from "../core/types";
import { createChampionEmblem } from "./champion-ui";

interface MatchChatCallbacks {
	readonly onSendText: (text: string) => void;
	readonly onQuickPhrase: (kind: SignalKind, text: string) => void;
}

function fmtClock(sec: number | undefined): string {
	const s = Math.max(0, Math.floor(sec ?? 0));
	const m = Math.floor(s / 60);
	const r = s % 60;
	return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export class MatchChatPanel {
	readonly previewFeed: HTMLDivElement;
	readonly drawer: HTMLElement;
	private readonly historyLog: HTMLDivElement;
	private readonly inputEl: HTMLInputElement;
	private expanded = false;
	private lastCount = 0;

	constructor(callbacks: MatchChatCallbacks) {
		this.previewFeed = document.createElement("div");
		this.previewFeed.className = "chat-feed";
		this.previewFeed.title = "Нажмите, чтобы открыть историю чата";
		this.previewFeed.addEventListener("click", () => this.setExpanded(true));

		this.drawer = document.createElement("section");
		this.drawer.className = "match-chat-drawer";
		this.drawer.hidden = true;

		const head = document.createElement("div");
		head.className = "shop-header";
		const title = document.createElement("strong");
		title.textContent = "Чат команды";
		const closeBtn = document.createElement("button");
		closeBtn.type = "button";
		closeBtn.className = "btn btn-sm";
		closeBtn.textContent = "Свернуть";
		closeBtn.addEventListener("click", () => this.setExpanded(false));
		head.append(title, closeBtn);

		this.historyLog = document.createElement("div");
		this.historyLog.className = "match-chat-log";

		const quickRow = document.createElement("div");
		quickRow.className = "picker-row";
		for (const p of QUICK_PHRASES) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "phrase-btn";
			b.textContent = p.label;
			b.addEventListener("click", () =>
				callbacks.onQuickPhrase(p.kind, p.text),
			);
			quickRow.append(b);
		}

		const formRow = document.createElement("div");
		formRow.className = "room-chat-form";
		this.inputEl = document.createElement("input");
		this.inputEl.id = "match-chat-input";
		this.inputEl.name = "matchChat";
		this.inputEl.type = "text";
		this.inputEl.className = "room-input room-chat-input";
		this.inputEl.maxLength = 140;
		this.inputEl.placeholder = "Сообщение команде (Enter)...";
		const sendBtn = document.createElement("button");
		sendBtn.type = "button";
		sendBtn.className = "btn btn-sm btn-primary";
		sendBtn.textContent = "Отправить";

		const send = (): void => {
			if (this.inputEl.value.trim()) {
				callbacks.onSendText(this.inputEl.value);
				this.inputEl.value = "";
			}
			this.inputEl.blur();
			this.setExpanded(false);
		};
		sendBtn.addEventListener("click", send);
		this.inputEl.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				send();
			} else if (e.key === "Escape") {
				this.inputEl.blur();
				this.setExpanded(false);
			}
		});
		formRow.append(this.inputEl, sendBtn);
		this.drawer.append(head, this.historyLog, quickRow, formRow);

		window.addEventListener("keydown", (e) => {
			if (e.key === "Enter" && document.activeElement !== this.inputEl) {
				const tag = (e.target as HTMLElement | null)?.tagName;
				if (tag === "INPUT" || tag === "TEXTAREA") {
					return;
				}
				e.preventDefault();
				this.setExpanded(true);
				this.inputEl.focus();
			}
		});
	}

	setExpanded(next: boolean): void {
		this.expanded = next;
		this.drawer.hidden = !next;
		if (next) {
			this.historyLog.scrollTop = this.historyLog.scrollHeight;
		}
	}

	toggle(): void {
		this.setExpanded(!this.expanded);
		if (this.expanded) {
			this.inputEl.focus();
		}
	}

	update(
		chat: readonly TeamSignal[],
		matchTime: number,
		champions: readonly ChampionState[] = [],
		nicknames: Readonly<Record<string, string>> = {},
	): void {
		const recentPreview = chat
			.filter((m) => matchTime - (m.sentAt ?? matchTime) <= 16)
			.slice(-3);
		const previewNodes = recentPreview.map((msg) =>
			this.makeLine(msg, false, champions, nicknames),
		);
		this.previewFeed.replaceChildren(...previewNodes);

		if (this.expanded) {
			const nearBottom =
				this.historyLog.scrollTop + this.historyLog.clientHeight >=
				this.historyLog.scrollHeight - 24;
			const allNodes = chat.map((msg) =>
				this.makeLine(msg, true, champions, nicknames),
			);
			this.historyLog.replaceChildren(...allNodes);
			if (nearBottom || chat.length !== this.lastCount) {
				this.historyLog.scrollTop = this.historyLog.scrollHeight;
			}
		}
		this.lastCount = chat.length;
	}

	private resolveSpecId(
		msg: TeamSignal,
		champions: readonly ChampionState[],
	): string | null {
		const byActor = champions.find((c) => c.id === msg.actorId);
		if (byActor) {
			return byActor.specId;
		}
		if (msg.actorId.startsWith("lore_kill_")) {
			return msg.actorId.slice("lore_kill_".length);
		}
		if (msg.actorId.startsWith("lore_")) {
			return msg.actorId.slice("lore_".length);
		}
		const byName = Object.values(CHAMPIONS).find(
			(s) => s.name === msg.actorName,
		);
		return byName?.id ?? null;
	}

	private makeLine(
		msg: TeamSignal,
		withClock: boolean,
		champions: readonly ChampionState[],
		nicknames: Readonly<Record<string, string>>,
	): HTMLDivElement {
		const line = document.createElement("div");
		line.className = msg.actorId.startsWith("lore_")
			? "chat-line chat-lore item-head-row"
			: msg.isBot
				? "chat-line chat-bot item-head-row"
				: "chat-line chat-player item-head-row";
		const specId = this.resolveSpecId(msg, champions);
		if (specId && CHAMPIONS[specId]) {
			line.append(createChampionEmblem(getChampionSpec(specId), 16));
		}
		const nick = nicknames[msg.actorId];
		const heroName =
			specId && CHAMPIONS[specId]
				? getChampionSpec(specId).name
				: msg.actorName;
		const displaySender =
			nick && nick !== heroName ? `${nick} (${heroName})` : heroName;
		const prefix = withClock ? `[${fmtClock(msg.sentAt)}] ` : "";
		line.append(
			document.createTextNode(`${prefix}${displaySender}: ${msg.text}`),
		);
		return line;
	}
}
