import { ManualP2pConnector, type P2pLink } from "./p2p-manual";

interface LobbyCallbacks {
	readonly onConnected: (link: P2pLink) => void;
	readonly onMessage: (buf: ArrayBuffer) => void;
	readonly onClosed: (reason: string) => void;
}

export class P2pLobbyPanel {
	readonly root: HTMLElement;
	private readonly statusEl: HTMLParagraphElement;
	private readonly outBox: HTMLTextAreaElement;
	private readonly inBox: HTMLTextAreaElement;
	private readonly connector = new ManualP2pConnector();

	constructor(callbacks: LobbyCallbacks) {
		this.root = document.createElement("section");
		this.root.className = "lobby-card";

		const heading = document.createElement("h2");
		heading.textContent = "P2P-подключение (ручной SDP-резерв)";

		this.statusEl = document.createElement("p");
		this.statusEl.className = "hint-line";
		this.statusEl.textContent =
			"Для игры вдвоём без сервера: создайте offer-код и обменяйтесь answer-кодом.";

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
		this.outBox.className = "sdp-box";
		this.outBox.rows = 2;
		this.outBox.readOnly = true;
		this.outBox.placeholder = "Здесь появится ваш SDP-код для отправки другу";

		this.inBox = document.createElement("textarea");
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
			void navigator.clipboard?.writeText(this.outBox.value).then(() => {
				this.statusEl.textContent = "Код скопирован в буфер обмена.";
			});
		});

		this.root.append(heading, row, this.outBox, this.inBox, this.statusEl);
	}
}
