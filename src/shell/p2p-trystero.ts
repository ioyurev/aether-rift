import { joinRoom, type Room } from "trystero";
import type { P2pLink } from "./p2p-manual";

const FAST_NOSTR_RELAYS = [
	"wss://relay.ditto.pub",
	"wss://relay.nostr.net",
	"wss://nostr.overmind.lol",
	"wss://relay.primal.net",
	"wss://relay.snort.social",
	"wss://nostr.sathoarder.com",
	"wss://soloco.nl",
];

interface TrysteroHandlers {
	readonly onOpen: (link: P2pLink) => void;
	readonly onMessage: (buf: ArrayBuffer) => void;
	readonly onClose: (reason: string) => void;
	readonly onRtt?: (ms: number) => void;
}

export class TrysteroRoomConnector {
	private room: Room | null = null;
	private pingTimer: number | null = null;

	async connect(
		roomCode: string,
		role: "host" | "client",
		handlers: TrysteroHandlers,
	): Promise<void> {
		await this.leave();
		const normalized = roomCode.trim().toUpperCase();
		if (normalized.length < 3) {
			throw new Error("Код комнаты должен содержать минимум 3 символа");
		}
		const room = joinRoom(
			{
				appId: "aether-rift-p2p-v1",
				relayConfig: { urls: FAST_NOSTR_RELAYS, redundancy: 4 },
			},
			normalized,
		);
		this.room = room;
		const action = room.makeAction<ArrayBuffer>("aether");
		let peerId: string | null = null;

		const link: P2pLink = {
			role,
			send: (buf) => {
				if (peerId) {
					void action.send(buf, { target: peerId });
				}
			},
			close: () => {
				void this.leave();
			},
		};

		room.onPeerJoin((ctx) => {
			if (peerId !== null) {
				return;
			}
			peerId = ctx.peerId;
			handlers.onOpen(link);
			if (handlers.onRtt) {
				const reportRtt = handlers.onRtt;
				this.pingTimer = window.setInterval(() => {
					if (!peerId) {
						return;
					}
					void room
						.ping(peerId)
						.then((ms) => reportRtt(Math.round(ms)))
						.catch(() => {
							// ignore transient ping failure
						});
				}, 3000);
			}
		});

		action.onMessage((data) => {
			if (data instanceof ArrayBuffer) {
				handlers.onMessage(data);
			}
		});

		room.onPeerLeave((ctx) => {
			if (ctx.peerId === peerId) {
				peerId = null;
				handlers.onClose(
					role === "host"
						? "Клиент вышел — его место занял бот"
						: "Хост вышел — матч завершён",
				);
			}
		});
	}

	async leave(): Promise<void> {
		if (this.pingTimer !== null) {
			window.clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
		if (this.room) {
			const current = this.room;
			this.room = null;
			await current.leave();
		}
	}
}
