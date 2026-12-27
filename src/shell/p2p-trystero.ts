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
	readonly onRoomMessage?: (peerId: string, json: string) => void;
	readonly onPeerJoined?: (peerId: string) => void;
	readonly onPeerLeft?: (peerId: string) => void;
	readonly onError?: (msg: string) => void;
}

export class TrysteroRoomConnector {
	private room: Room | null = null;
	private pingTimer: number | null = null;
	private sendRoomFn: ((json: string, target?: string) => void) | null = null;
	private sendGameFn: ((buf: ArrayBuffer, target?: string) => void) | null =
		null;
	private selfId = "";

	getSelfId(): string {
		return this.selfId;
	}

	sendRoomJson(json: string, targetPeerId?: string): void {
		this.sendRoomFn?.(json, targetPeerId);
	}

	sendGameBinary(buf: ArrayBuffer, targetPeerId?: string): void {
		this.sendGameFn?.(buf, targetPeerId);
	}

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

	async connect(
		roomCode: string,
		requestedRole: "host" | "client",
		autoElectHost: boolean,
		handlers: TrysteroHandlers,
	): Promise<string> {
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
		room.onError((err) => {
			handlers.onError?.(err.message);
		});
		const action = room.makeAction<ArrayBuffer>("aether");
		const roomAction = room.makeAction<string>("room");
		const electAction = room.makeAction<string>("elect");
		const self = await room.getSelf();
		this.selfId = self.peerId;
		this.sendRoomFn = (json, target) => {
			void roomAction.send(json, target ? { target } : undefined);
		};
		this.sendGameFn = (buf, target) => {
			void action.send(buf, target ? { target } : undefined);
		};

		const peers = new Set<string>();
		let electedRole: "host" | "client" = requestedRole;
		let opened = false;
		let localCandidate: HostCandidate | null = null;
		let remoteCandidate: HostCandidate | null = null;
		let electRetryTimer: number | null = null;

		const stopElectRetry = (): void => {
			if (electRetryTimer !== null) {
				window.clearInterval(electRetryTimer);
				electRetryTimer = null;
			}
		};

		const openLink = (role: "host" | "client"): void => {
			if (opened) {
				return;
			}
			opened = true;
			stopElectRetry();
			electedRole = role;
			const link: P2pLink = {
				role,
				send: (buf) => {
					void action.send(buf);
				},
				close: () => {
					void this.leave();
				},
			};
			handlers.onOpen(link);
			if (handlers.onRtt) {
				const reportRtt = handlers.onRtt;
				this.pingTimer = window.setInterval(() => {
					const first = [...peers][0];
					if (!first) {
						return;
					}
					void room
						.ping(first)
						.then((ms) => reportRtt(Math.round(ms)))
						.catch(() => {
							// ignore transient ping failure
						});
				}, 2000);
			}
		};

		const tryFinalizeElection = (targetPeerId?: string): void => {
			if (opened || !localCandidate || !remoteCandidate) {
				return;
			}
			if (targetPeerId) {
				void electAction.send(JSON.stringify(localCandidate), {
					target: targetPeerId,
				});
			}
			const hostId = electBestHost([localCandidate, remoteCandidate]);
			openLink(hostId === self.peerId ? "host" : "client");
		};

		electAction.onMessage((raw, ctx) => {
			if (!autoElectHost) {
				return;
			}
			try {
				remoteCandidate = JSON.parse(raw) as HostCandidate;
				if (!localCandidate) {
					localCandidate = this.readLocalMetrics(self.peerId, 80);
				}
				tryFinalizeElection(ctx.peerId);
			} catch {
				// ignore malformed election packet
			}
		});

		roomAction.onMessage((raw, ctx) => {
			handlers.onRoomMessage?.(ctx.peerId, raw);
		});

		room.onPeerJoin((ctx) => {
			peers.add(ctx.peerId);
			handlers.onPeerJoined?.(ctx.peerId);
			if (!autoElectHost) {
				openLink(requestedRole);
				return;
			}
			void room
				.ping(ctx.peerId)
				.catch(() => 80)
				.then((rtt) => {
					const ms = Math.round(rtt);
					handlers.onRtt?.(ms);
					if (!localCandidate) {
						localCandidate = this.readLocalMetrics(self.peerId, ms);
					}
					const sendLocal = (): void => {
						if (localCandidate && !opened && peers.has(ctx.peerId)) {
							void electAction.send(JSON.stringify(localCandidate), {
								target: ctx.peerId,
							});
						}
					};
					sendLocal();
					let attempts = 0;
					stopElectRetry();
					electRetryTimer = window.setInterval(() => {
						attempts += 1;
						if (opened || attempts > 15) {
							stopElectRetry();
							if (!opened) {
								handlers.onError?.(
									"Не удалось согласовать хоста — снимите галку автовыбора",
								);
							}
							return;
						}
						sendLocal();
					}, 400);
					tryFinalizeElection(ctx.peerId);
				});
		});

		action.onMessage((data) => {
			const ab = toArrayBuffer(data);
			if (ab) {
				handlers.onMessage(ab);
			}
		});

		room.onPeerLeave((ctx) => {
			peers.delete(ctx.peerId);
			handlers.onPeerLeft?.(ctx.peerId);
			if (peers.size === 0) {
				handlers.onClose(
					electedRole === "host"
						? "Клиент вышел — его место занял бот"
						: "Хост вышел — матч завершён",
				);
			}
		});
		return self.peerId;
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
