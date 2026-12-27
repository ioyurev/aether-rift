import { getChampionSpec } from "../core/champions";
import { allPlayersReady, type RoomState } from "../core/room-protocol";
import { createChampionEmblem } from "./champion-ui";
import { createIcon } from "./icons";
import { drawLobbyMinimap } from "./lobby-minimap";

interface RoomViewCallbacks {
	readonly onPickSlot: (slotId: string) => void;
	readonly onToggleReady: () => void;
	readonly onShuffle: () => void;
	readonly onStartNow: () => void;
	readonly onSendChat: (text: string) => void;
	readonly onChangeNick: (nick: string) => void;
	readonly onPickChampion: () => void;
	readonly onPickLoadout: () => void;
	readonly onLeave: () => void;
}

const ROOM_QUICK = [
	"Готов!",
	"Меняю героя",
	"Подождите минуту",
	"Переходим в одну команду",
];

const ROLE_LABELS: Readonly<Record<string, string>> = {
	top: "Верх",
	jungle: "Лес",
	mid: "Центр",
	bot: "Стрелок",
	support: "Поддержка",
};

export class RoomWaitingPanel {
	readonly root: HTMLElement;
	private readonly titleEl: HTMLHeadingElement;
	private readonly transportEl: HTMLSpanElement;
	private readonly versionWarnEl: HTMLDivElement;
	private readonly statusEl: HTMLParagraphElement;
	private readonly teamsEl: HTMLDivElement;
	private readonly mapCanvas: HTMLCanvasElement;
	private readonly chatLog: HTMLDivElement;
	private readonly readyBtn: HTMLButtonElement;
	private readonly shuffleBtn: HTMLButtonElement;
	private readonly startBtn: HTMLButtonElement;
	private readonly nickInput: HTMLInputElement;
	private readonly onPickChampion: () => void;
	private lastSlotsSig = "";
	private lastChatSig = "";

	constructor(initialNick: string, callbacks: RoomViewCallbacks) {
		this.onPickChampion = callbacks.onPickChampion;
		this.root = document.createElement("section");
		this.root.className = "hub-modal";
		this.root.hidden = true;

		const card = document.createElement("div");
		card.className = "hub-modal-card room-modal-card";

		const head = document.createElement("div");
		head.className = "shop-header";
		this.titleEl = document.createElement("h2");
		this.titleEl.style.margin = "0";
		this.transportEl = document.createElement("span");
		this.transportEl.className = "net-pill is-good";
		this.transportEl.textContent = "WebRTC";
		const leaveBtn = document.createElement("button");
		leaveBtn.type = "button";
		leaveBtn.className = "btn btn-sm";
		leaveBtn.textContent = "Выйти";
		leaveBtn.addEventListener("click", () => callbacks.onLeave());
		head.append(this.titleEl, this.transportEl, leaveBtn);

		const topBar = document.createElement("div");
		topBar.className = "picker-row";
		this.nickInput = document.createElement("input");
		this.nickInput.id = "room-nick-input";
		this.nickInput.name = "nickname";
		this.nickInput.type = "text";
		this.nickInput.className = "room-input";
		this.nickInput.maxLength = 18;
		this.nickInput.placeholder = "Ваш никнейм";
		this.nickInput.value = initialNick;
		this.nickInput.addEventListener("change", () =>
			callbacks.onChangeNick(this.nickInput.value),
		);

		const champBtn = document.createElement("button");
		champBtn.type = "button";
		champBtn.className = "btn btn-sm";
		champBtn.textContent = "Сменить чемпиона";
		champBtn.addEventListener("click", () => callbacks.onPickChampion());

		const gearBtn = document.createElement("button");
		gearBtn.type = "button";
		gearBtn.className = "btn btn-sm";
		gearBtn.textContent = "Снаряжение";
		gearBtn.addEventListener("click", () => callbacks.onPickLoadout());

		this.readyBtn = document.createElement("button");
		this.readyBtn.type = "button";
		this.readyBtn.className = "btn btn-sm btn-primary";
		this.readyBtn.textContent = "Готов";
		this.readyBtn.addEventListener("click", () => callbacks.onToggleReady());

		this.shuffleBtn = document.createElement("button");
		this.shuffleBtn.type = "button";
		this.shuffleBtn.className = "btn btn-sm";
		this.shuffleBtn.textContent = "Перемешать";
		this.shuffleBtn.addEventListener("click", () => callbacks.onShuffle());

		this.startBtn = document.createElement("button");
		this.startBtn.type = "button";
		this.startBtn.className = "btn btn-sm btn-primary";
		this.startBtn.textContent = "Старт";
		this.startBtn.addEventListener("click", () => callbacks.onStartNow());

		topBar.append(
			this.nickInput,
			champBtn,
			gearBtn,
			this.readyBtn,
			this.shuffleBtn,
			this.startBtn,
		);

		this.versionWarnEl = document.createElement("div");
		this.versionWarnEl.className = "room-version-warn";
		this.versionWarnEl.hidden = true;

		this.statusEl = document.createElement("p");
		this.statusEl.className = "hint-line";

		const roomBody = document.createElement("div");
		roomBody.className = "solo-layout";
		this.teamsEl = document.createElement("div");
		this.teamsEl.className = "room-teams";
		this.mapCanvas = document.createElement("canvas");
		this.mapCanvas.className = "lobby-minimap-canvas";
		this.mapCanvas.width = 180;
		this.mapCanvas.height = 180;
		roomBody.append(this.teamsEl, this.mapCanvas);

		const chatBox = document.createElement("div");
		chatBox.className = "room-chat";
		this.chatLog = document.createElement("div");
		this.chatLog.className = "room-chat-log";

		const quickRow = document.createElement("div");
		quickRow.className = "picker-row";
		for (const q of ROOM_QUICK) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "phrase-btn";
			b.textContent = q;
			b.addEventListener("click", () => callbacks.onSendChat(q));
			quickRow.append(b);
		}

		const inputRow = document.createElement("div");
		inputRow.className = "room-chat-form";
		const chatInput = document.createElement("input");
		chatInput.id = "room-chat-input";
		chatInput.name = "roomChat";
		chatInput.type = "text";
		chatInput.className = "room-input room-chat-input";
		chatInput.maxLength = 160;
		chatInput.placeholder = "Сообщение в чат комнаты...";
		const sendBtn = document.createElement("button");
		sendBtn.type = "button";
		sendBtn.className = "btn btn-sm";
		sendBtn.textContent = "Отправить";
		const send = (): void => {
			if (chatInput.value.trim()) {
				callbacks.onSendChat(chatInput.value);
				chatInput.value = "";
			}
		};
		sendBtn.addEventListener("click", send);
		chatInput.addEventListener("keydown", (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				send();
			}
		});
		inputRow.append(chatInput, sendBtn);
		chatBox.append(this.chatLog, quickRow, inputRow);

		card.append(
			head,
			topBar,
			this.versionWarnEl,
			this.statusEl,
			roomBody,
			chatBox,
		);
		this.root.append(card);
	}

	reset(): void {
		this.lastSlotsSig = "";
		this.lastChatSig = "";
		this.titleEl.textContent = "";
		this.statusEl.textContent = "";
		this.transportEl.textContent = "WebRTC";
		this.readyBtn.disabled = true;
		this.readyBtn.textContent = "Готов";
		this.versionWarnEl.hidden = true;
		this.versionWarnEl.replaceChildren();
		this.teamsEl.replaceChildren();
		this.chatLog.replaceChildren();
	}

	setTransportLabel(mode: "webrtc" | "webrtc-turn" | "ws-relay"): void {
		this.transportEl.textContent =
			mode === "ws-relay"
				? "WS-релей"
				: mode === "webrtc-turn"
					? "WebRTC + TURN"
					: "WebRTC P2P";
	}

	render(
		room: RoomState,
		myPeerId: string,
		callbacks: { readonly onPickSlot: (slotId: string) => void },
		localProtoVersion = 0,
		localBuildHash = "dev",
	): void {
		this.root.hidden = false;
		const isHost = room.hostPeerId === myPeerId;
		this.titleEl.textContent = `Комната ${room.code}`;
		this.shuffleBtn.hidden = !isHost;
		this.startBtn.hidden = !isHost;
		const mySlot = room.slots.find((s) => s.peerId === myPeerId);
		this.readyBtn.disabled = !mySlot || room.hostPeerId === "pending";
		this.readyBtn.textContent = mySlot?.ready ? "Не готов" : "Готов";
		const warnMsgs: string[] = [];
		let hardMismatch = false;
		if (
			room.hostProtoVersion &&
			localProtoVersion &&
			room.hostProtoVersion !== localProtoVersion
		) {
			hardMismatch = true;
			warnMsgs.push(
				`Несовместимая версия протокола (у хоста v${room.hostProtoVersion}, у вас v${localProtoVersion}).`,
			);
		} else if (
			room.hostBuildHash &&
			room.hostBuildHash !== "dev" &&
			localBuildHash !== "dev" &&
			room.hostBuildHash !== localBuildHash
		) {
			warnMsgs.push(
				`Разные сборки: у хоста ${room.hostBuildHash}, у вас ${localBuildHash}.`,
			);
		}
		if (room.versionMismatchPeers) {
			const peerIssues = Object.values(room.versionMismatchPeers);
			if (peerIssues.length > 0) {
				warnMsgs.push(...peerIssues);
			}
		}
		this.versionWarnEl.hidden = warnMsgs.length === 0;
		this.versionWarnEl.classList.toggle("is-hard", hardMismatch);
		if (warnMsgs.length > 0) {
			const txt = document.createElement("span");
			txt.textContent = `${warnMsgs.join(" ")} Рекомендуется обновить страницу.`;
			const reloadBtn = document.createElement("button");
			reloadBtn.type = "button";
			reloadBtn.className = "btn btn-sm";
			reloadBtn.textContent = "Обновить игру";
			reloadBtn.addEventListener("click", () => window.location.reload());
			this.versionWarnEl.replaceChildren(txt, reloadBtn);
		}

		const everyoneReady = allPlayersReady(room);
		this.statusEl.textContent =
			room.hostPeerId === "pending"
				? `Подключено к релею, ожидание ответа от хоста комнаты ${room.code}... Проверьте код комнаты и обновите страницу у хоста.`
				: everyoneReady
					? isHost
						? "Все игроки готовы! Нажмите «Старт», чтобы начать матч."
						: "Все игроки готовы! Ожидание запуска от хоста..."
					: isHost
						? "Вы хост. Распределитесь по командам, затем нажмите «Старт»."
						: "Нажмите «Готов» и ожидайте запуска матча от хоста...";

		const buildCol = (
			team: "blue" | "red",
			heading: string,
		): HTMLDivElement => {
			const col = document.createElement("div");
			col.className = `room-col room-col-${team}`;
			const h = document.createElement("strong");
			h.textContent = heading;
			col.append(h);
			for (const slot of room.slots.filter((s) => s.team === team)) {
				const btn = document.createElement("button");
				btn.type = "button";
				const isMe = slot.peerId === myPeerId;
				btn.className = isMe ? "room-slot is-me" : "room-slot";
				const spec = getChampionSpec(slot.specId);
				const label = document.createElement("span");
				const isHuman = slot.peerId !== null;
				const pingText = isHuman ? `${slot.pingMs} мс` : "Бот";
				const readyTag = isHuman ? (slot.ready ? " · Готов" : " · Ждёт") : "";
				const laneTag = ROLE_LABELS[slot.role] ?? slot.role;
				label.textContent = isMe
					? `${laneTag} · ${slot.nickname} · ${spec.name} (нажмите, чтобы сменить) · ${pingText}${readyTag}`
					: `${laneTag} · ${slot.nickname} · ${spec.name} · ${pingText}${readyTag}`;
				btn.append(
					createIcon(`lane_${slot.role}`, 16),
					createChampionEmblem(spec, 22),
					label,
				);
				btn.disabled = slot.peerId !== null && !isMe;
				if (!slot.peerId) {
					btn.addEventListener("click", () =>
						callbacks.onPickSlot(slot.slotId),
					);
				} else if (isMe) {
					btn.addEventListener("click", () => this.onPickChampion());
				}
				col.append(btn);
			}
			return col;
		};

		const slotsSig = `${myPeerId}|${room.slots.map((s) => `${s.slotId}:${s.peerId ?? ""}:${s.nickname}:${s.specId}:${s.ready ? 1 : 0}:${s.pingMs}`).join(";")}`;
		if (slotsSig !== this.lastSlotsSig) {
			this.lastSlotsSig = slotsSig;
			this.teamsEl.replaceChildren(
				buildCol("blue", "Команда 1 (свободные слоты — боты)"),
				buildCol("red", "Команда 2 (свободные слоты — боты)"),
			);
			const myTeam = mySlot?.team ?? "blue";
			drawLobbyMinimap(
				this.mapCanvas,
				room.slots.map((s) => ({
					role: s.role,
					team: s.team,
					specId: s.specId,
					isPlayer: s.peerId === myPeerId,
				})),
				myTeam,
			);
		}

		const chatSlice = room.chat.slice(-12);
		const chatSig = chatSlice.map((m) => `${m.id}:${m.text}`).join("|");
		if (chatSig !== this.lastChatSig) {
			this.lastChatSig = chatSig;
			const chatNodes = chatSlice.map((m) => {
				const row = document.createElement("div");
				row.className = "room-chat-line";
				row.textContent = `${m.sender}: ${m.text}`;
				return row;
			});
			this.chatLog.replaceChildren(...chatNodes);
			this.chatLog.scrollTop = this.chatLog.scrollHeight;
		}
	}
}
