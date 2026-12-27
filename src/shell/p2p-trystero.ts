import { joinRoom, type Room } from "trystero";
import { electBestHost, type HostCandidate } from "../core/host-election";
import { type P2pLink, toArrayBuffer } from "./p2p-manual";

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

	private readLocalMetrics(peerId: string, avgRttMs: number): HostCandidate {
		const nav = navigator as Navigator & {
			connection?: { effectiveType?: string; downlink?: number };
		};
		const eff = nav.connection?.effectiveType;
		const effectiveType: HostCandidate["effectiveType"] =
			eff === "4g" || eff === "3g" || eff === "2g" || eff === "slow-2g"
				? eff
				: "unknown";
		return {
			peerId,
			isDesktop: window.matchMedia?.("(pointer: fine)").matches ?? false,
			effectiveType,
			downlinkMbps:
				typeof nav.connection?.downlink === "number"
					? nav.connection.downlink
					: 10,
			avgRttMs,
		};
	}

	async connect(roomCode: string, handlers: TrysteroHandlers): Promise<void> {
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
		const electAction = room.makeAction<string>("elect");
		const self = await room.getSelf();
		let peerId: string | null = null;
		let electedRole: "host" | "client" = "client";
		let opened = false;
		let localCandidate: HostCandidate | null = null;
		let remoteCandidate: HostCandidate | null = null;

		const tryFinalizeElection = (): void => {
			if (opened || !peerId || !localCandidate || !remoteCandidate) {
				return;
			}
			const hostId = electBestHost([localCandidate, remoteCandidate]);
			electedRole = hostId === self.peerId ? "host" : "client";
			opened = true;
			const link: P2pLink = {
				role: electedRole,
				send: (buf) => {
					if (peerId) {
						void action.send(buf, { target: peerId });
					}
				},
				close: () => {
					void this.leave();
				},
			};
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
				}, 2000);
			}
		};

		electAction.onMessage((raw) => {
			try {
				remoteCandidate = JSON.parse(raw) as HostCandidate;
				tryFinalizeElection();
			} catch {
				// ignore malformed election packet
			}
		});

		room.onPeerJoin((ctx) => {
			if (peerId !== null) {
				return;
			}
			peerId = ctx.peerId;
			void room
				.ping(ctx.peerId)
				.catch(() => 80)
				.then((rtt) => {
					const ms = Math.round(rtt);
					handlers.onRtt?.(ms);
					localCandidate = this.readLocalMetrics(self.peerId, ms);
					void electAction.send(JSON.stringify(localCandidate), {
						target: ctx.peerId,
					});
					tryFinalizeElection();
				});
		});

		action.onMessage((data) => {
			const ab = toArrayBuffer(data);
			if (ab) {
				handlers.onMessage(ab);
			}
		});

		room.onPeerLeave((ctx) => {
			if (ctx.peerId === peerId) {
				peerId = null;
				handlers.onClose(
					electedRole === "host"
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
