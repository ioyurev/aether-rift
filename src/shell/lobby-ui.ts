import { ManualP2pConnector, type P2pLink } from "./p2p-manual";
import { type TransportMode, TrysteroRoomConnector } from "./p2p-trystero";
import {
	DEFAULT_RELAY_URL,
	fetchTurnIceServers,
	loadSavedRelayUrl,
	saveRelayUrl,
	supportsWsRelay,
} from "./relay-config";

interface LobbyCallbacks {
	readonly onConnected: (link: P2pLink) => void;
	readonly onEnterRoom?: (
		code: string,
		link: P2pLink,
		trystero: TrysteroRoomConnector,
	) => void;
	readonly onRoomMessage?: (peerId: string, json: string) => void;
	readonly onPeerJoined?: (peerId: string) => void;
	readonly onPeerLeft?: (peerId: string) => void;
	readonly onTransport?: (mode: TransportMode) => void;
	readonly onMessage: (buf: ArrayBuffer, fromPeer?: string) => void;
	readonly onClosed: (reason: string) => void;
	readonly onRtt?: (ms: number) => void;
}

function generateRoomCode(): string {
	const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // pragma: allowlist secret
	let code = "";
	for (let i = 0; i < 6; i += 1) {
		code += chars[Math.floor(Math.random() * chars.length)] ?? "A";
	}
	return code;
}

export class P2pLobbyPanel {
	readonly root: HTMLElement;
	private readonly statusEl: HTMLParagraphElement;
	private readonly outBox: HTMLTextAreaElement;
	private readonly inBox: HTMLTextAreaElement;
	private readonly connector = new ManualP2pConnector();
	private readonly trystero = new TrysteroRoomConnector();

	constructor(callbacks: LobbyCallbacks) {
		this.root = document.createElement("section");
		this.root.className = "lobby-card";

		const heading = document.createElement("h2");
		heading.textContent = "Сетевая игра P2P без сервера";

		const roomRow = document.createElement("div");
		roomRow.className = "picker-row";
		const roomInput = document.createElement("input");
		roomInput.id = "p2p-room-code";
		roomInput.name = "roomCode";
		roomInput.type = "text";
		roomInput.className = "room-input";
		roomInput.placeholder = "Код комнаты (напр. A7K9PQ)";
		roomInput.maxLength = 12;
		const urlRoom = new URLSearchParams(window.location.search).get("room");
		if (urlRoom) {
			roomInput.value = urlRoom.toUpperCase();
		}

		const createRoomBtn = document.createElement("button");
		createRoomBtn.type = "button";
		createRoomBtn.className = "btn btn-sm btn-primary";
		createRoomBtn.textContent = "Создать и скопировать";

		const joinRoomBtn = document.createElement("button");
		joinRoomBtn.type = "button";
		joinRoomBtn.className = "btn btn-sm";
		joinRoomBtn.textContent = "Войти по коду";

		const autoHostWrap = document.createElement("label");
		autoHostWrap.className = "audio-toggle";
		const autoHostCheck = document.createElement("input");
		autoHostCheck.id = "p2p-auto-host";
		autoHostCheck.name = "autoHost";
		autoHostCheck.type = "checkbox";
		autoHostCheck.checked = false;
		const autoHostText = document.createElement("span");
		autoHostText.textContent = "Автовыбор хоста";
		autoHostWrap.append(autoHostCheck, autoHostText);

		roomRow.append(roomInput, createRoomBtn, joinRoomBtn, autoHostWrap);

		const relayDetails = document.createElement("details");
		relayDetails.className = "manual-sdp";
		const relaySummary = document.createElement("summary");
		relaySummary.textContent =
			"Релей / TURN-эндпоинт (Yandex Cloud API Gateway / Cloud Functions)";
		const relayRow = document.createElement("div");
		relayRow.className = "picker-row";
		const relayInput = document.createElement("input");
		relayInput.id = "p2p-relay-url";
		relayInput.name = "relayUrl";
		relayInput.type = "url";
		relayInput.className = "room-input room-chat-input";
		relayInput.placeholder = "https://<id>.apigw.yandexcloud.net";
		relayInput.value = loadSavedRelayUrl();
		const relayTestBtn = document.createElement("button");
		relayTestBtn.type = "button";
		relayTestBtn.className = "btn btn-sm";
		relayTestBtn.textContent = "Проверить";
		relayTestBtn.addEventListener("click", () => {
			const clean = saveRelayUrl(relayInput.value);
			relayInput.value = clean;
			if (!clean) {
				this.statusEl.textContent = "URL релея очищен (режим только STUN).";
				return;
			}
			if (/apigw\.yandexcloud\.net/i.test(clean)) {
				this.statusEl.textContent =
					"Yandex API Gateway WS-релей сохранён (WebRTC STUN + резервный WS без зарубежного TURN).";
				return;
			}
			this.statusEl.textContent = "Проверка эндпоинта...";
			void fetchTurnIceServers(clean).then(({ servers, error }) => {
				this.statusEl.textContent =
					servers.length > 0
						? `Эндпоинт готов: получено ${servers.length} TURN/STUN-серверов.`
						: error
							? `Эндпоинт недоступен (${error}). Проверьте URL и сеть.`
							: supportsWsRelay(clean)
								? "WS-релей сохранён (TURN-серверы не возвращены)."
								: "Эндпоинт ответил, но список TURN-серверов пуст.";
			});
		});
		relayRow.append(relayInput, relayTestBtn);
		relayDetails.append(relaySummary, relayRow);

		const manualDetails = document.createElement("details");
		manualDetails.className = "manual-sdp";
		const manualSummary = document.createElement("summary");
		manualSummary.textContent =
			"Резервный ручной обмен SDP-кодом (если релеи недоступны)";
		manualDetails.append(manualSummary);

		this.statusEl = document.createElement("p");
		this.statusEl.className = "hint-line";
		this.statusEl.textContent =
			"Создайте комнату и отправьте ссылку другу, или используйте ручной SDP-резерв ниже.";

		const row = document.createElement("div");
		row.className = "picker-row";

		const hostBtn = document.createElement("button");
		hostBtn.type = "button";
		hostBtn.className = "btn btn-sm";
		hostBtn.textContent = "1. Создать offer (хост)";

		const answerBtn = document.createElement("button");
		answerBtn.type = "button";
		answerBtn.className = "btn btn-sm";
		answerBtn.textContent = "2. Создать answer (клиент)";

		const applyAnswerBtn = document.createElement("button");
		applyAnswerBtn.type = "button";
		applyAnswerBtn.className = "btn btn-sm";
		applyAnswerBtn.textContent = "3. Принять answer (хост)";

		const copyBtn = document.createElement("button");
		copyBtn.type = "button";
		copyBtn.className = "btn btn-sm";
		copyBtn.textContent = "Копировать код";

		row.append(hostBtn, answerBtn, applyAnswerBtn, copyBtn);

		this.outBox = document.createElement("textarea");
		this.outBox.id = "sdp-out-box";
		this.outBox.name = "sdpOut";
		this.outBox.className = "sdp-box";
		this.outBox.rows = 2;
		this.outBox.readOnly = true;
		this.outBox.placeholder = "Здесь появится ваш SDP-код для отправки другу";

		this.inBox = document.createElement("textarea");
		this.inBox.id = "sdp-in-box";
		this.inBox.name = "sdpIn";
		this.inBox.className = "sdp-box";
		this.inBox.rows = 2;
		this.inBox.placeholder = "Вставьте полученный offer или answer-код";

		const handlers = {
			onOpen: (link: P2pLink): void => {
				this.statusEl.textContent =
					link.role === "host"
						? "Клиент подключён! Запускается P2P-матч."
						: "Подключено к хосту! Запуск матча.";
				callbacks.onConnected(link);
			},
			onMessage: callbacks.onMessage,
			onClose: (reason: string): void => {
				this.statusEl.textContent = reason;
				callbacks.onClosed(reason);
			},
		};

		hostBtn.addEventListener("click", () => {
			this.statusEl.textContent = "Сбор ICE-кандидатов...";
			void this.connector
				.createHostOffer(handlers)
				.then((token) => {
					this.outBox.value = token;
					this.statusEl.textContent =
						"Offer готов — отправьте его другу и вставьте ответ ниже.";
				})
				.catch((err: unknown) => {
					this.statusEl.textContent = `Ошибка offer: ${err instanceof Error ? err.message : String(err)}`;
				});
		});

		answerBtn.addEventListener("click", () => {
			if (!this.inBox.value.trim()) {
				this.statusEl.textContent = "Сначала вставьте offer-код от хоста.";
				return;
			}
			this.statusEl.textContent = "Формирование answer...";
			void this.connector
				.acceptOfferCreateAnswer(this.inBox.value, handlers)
				.then((token) => {
					this.outBox.value = token;
					this.statusEl.textContent = "Answer готов — отправьте его хосту.";
				})
				.catch((err: unknown) => {
					this.statusEl.textContent = `Ошибка answer: ${err instanceof Error ? err.message : String(err)}`;
				});
		});

		applyAnswerBtn.addEventListener("click", () => {
			if (!this.inBox.value.trim()) {
				this.statusEl.textContent = "Вставьте answer-код от клиента.";
				return;
			}
			void this.connector
				.acceptHostAnswer(this.inBox.value)
				.then(() => {
					this.statusEl.textContent = "Ответ принят, установка WebRTC...";
				})
				.catch((err: unknown) => {
					this.statusEl.textContent = `Ошибка подключения: ${err instanceof Error ? err.message : String(err)}`;
				});
		});

		copyBtn.addEventListener("click", () => {
			if (!this.outBox.value) {
				return;
			}
			void navigator.clipboard
				?.writeText(this.outBox.value)
				.then(() => {
					this.statusEl.textContent = "Код скопирован в буфер обмена.";
				})
				.catch(() => {
					// ignore unfocused clipboard write rejection
				});
		});

		createRoomBtn.addEventListener("click", () => {
			const code = roomInput.value.trim().toUpperCase() || generateRoomCode();
			roomInput.value = code;
			const relayUrl = saveRelayUrl(relayInput.value);
			const relayParam =
				relayUrl && relayUrl !== DEFAULT_RELAY_URL
					? `&relay=${encodeURIComponent(relayUrl)}`
					: "";
			const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${code}${relayParam}`;
			void navigator.clipboard?.writeText(inviteUrl).catch(() => {
				// ignore unfocused clipboard write rejection
			});
			const auto = autoHostCheck.checked;
			this.statusEl.textContent = auto
				? `Комната ${code} создана (ссылка скопирована). Включён автовыбор хоста...`
				: `Комната ${code} создана (вы хост, ссылка скопирована). Ожидание участников...`;
			void this.trystero
				.connect(code, "host", auto, {
					...handlers,
					relayUrl,
					onOpen: (link) => {
						if (callbacks.onEnterRoom) {
							callbacks.onEnterRoom(code, link, this.trystero);
						} else {
							handlers.onOpen(link);
						}
					},
					onRtt: callbacks.onRtt,
					onTransport: callbacks.onTransport,
					onRoomMessage: callbacks.onRoomMessage,
					onPeerJoined: callbacks.onPeerJoined,
					onPeerLeft: callbacks.onPeerLeft,
					onError: (msg) => {
						this.statusEl.textContent =
							!relayUrl && /TURN/i.test(msg)
								? "Прямой WebRTC заблокирован мобильным/строгим NAT: укажите URL Yandex Cloud API Gateway ниже или откройте игру в одной Wi-Fi сети."
								: `Ошибка сети: ${msg}`;
					},
				})
				.catch((err: unknown) => {
					this.statusEl.textContent = `Ошибка комнаты: ${err instanceof Error ? err.message : String(err)}`;
				});
		});

		joinRoomBtn.addEventListener("click", () => {
			const code = roomInput.value.trim().toUpperCase();
			if (code.length < 3) {
				this.statusEl.textContent = "Введите код комнаты от друга.";
				return;
			}
			const relayUrl = saveRelayUrl(relayInput.value);
			const auto = autoHostCheck.checked;
			this.statusEl.textContent = auto
				? `Вход в ${code} (автовыбор хоста)...`
				: `Вход в комнату ${code}...`;
			void this.trystero
				.connect(code, "client", auto, {
					...handlers,
					relayUrl,
					onOpen: (link) => {
						if (callbacks.onEnterRoom) {
							callbacks.onEnterRoom(code, link, this.trystero);
						} else {
							handlers.onOpen(link);
						}
					},
					onRtt: callbacks.onRtt,
					onTransport: callbacks.onTransport,
					onRoomMessage: callbacks.onRoomMessage,
					onPeerJoined: callbacks.onPeerJoined,
					onPeerLeft: callbacks.onPeerLeft,
					onError: (msg) => {
						this.statusEl.textContent =
							!relayUrl && /TURN/i.test(msg)
								? "Прямой WebRTC заблокирован мобильным/строгим NAT: укажите URL Yandex Cloud API Gateway ниже или откройте игру в одной Wi-Fi сети."
								: `Ошибка сети: ${msg}`;
					},
				})
				.catch((err: unknown) => {
					this.statusEl.textContent = `Ошибка входа: ${err instanceof Error ? err.message : String(err)}`;
				});
		});

		manualDetails.append(row, this.outBox, this.inBox);
		this.root.append(
			heading,
			roomRow,
			this.statusEl,
			relayDetails,
			manualDetails,
		);
	}
}
