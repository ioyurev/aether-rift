import { joinRoom, type Room } from "@trystero-p2p/torrent";
import { electBestHost, type HostCandidate } from "../core/host-election";
import { type P2pLink, toArrayBuffer } from "./p2p-manual";
import { fetchTurnIceServers, supportsWsRelay } from "./relay-config";
import { WsRoomRelay } from "./ws-relay";

const FAST_TORRENT_TRACKERS = [
	"wss://tracker.openwebtorrent.com",
	"wss://tracker.webtorrent.dev",
	"wss://open.ftorrent.com",
];

export type TransportMode = "webrtc" | "webrtc-turn" | "ws-relay";

interface TrysteroHandlers {
	readonly relayUrl?: string;
	readonly onOpen: (link: P2pLink) => void;
	readonly onMessage: (buf: ArrayBuffer, fromPeer?: string) => void;
	readonly onClose: (reason: string) => void;
	readonly onRtt?: (ms: number) => void;
	readonly onTransport?: (mode: TransportMode) => void;
	readonly onRoomMessage?: (peerId: string, json: string) => void;
	readonly onPeerJoined?: (peerId: string) => void;
	readonly onPeerLeft?: (peerId: string) => void;
	readonly onError?: (msg: string) => void;
}

export class TrysteroRoomConnector {
	private room: Room | null = null;
	private wsRelay = new WsRoomRelay();
	private pingTimer: number | null = null;
	private wsOpenTimer: number | null = null;
	private sendRoomFn: ((json: string, target?: string) => void) | null = null;
	private selfId = "";
	private transportMode: TransportMode = "webrtc";

	getSelfId(): string {
		return this.selfId;
	}

	getTransportMode(): TransportMode {
		return this.transportMode;
	}

	sendRoomJson(json: string, targetPeerId?: string): void {
		this.sendRoomFn?.(json, targetPeerId);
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
		const hasWsRelay = Boolean(
			handlers.relayUrl && supportsWsRelay(handlers.relayUrl),
		);
		const turnRes =
			handlers.relayUrl && !hasWsRelay
				? await fetchTurnIceServers(handlers.relayUrl)
				: { servers: [] as RTCIceServer[] };
		const turnServers = turnRes.servers;
		const relayFetchErr = turnRes.error;
		const hasTurn = turnServers.length > 0;
		this.transportMode = hasTurn ? "webrtc-turn" : "webrtc";
		handlers.onTransport?.(this.transportMode);

		const room = joinRoom(
			{
				appId: "aether-rift-p2p-v1",
				relayConfig: { urls: FAST_TORRENT_TRACKERS, redundancy: 3 },
				...(hasTurn ? { turnConfig: turnServers } : {}),
			},
			normalized,
		);
		this.room = room;

		const peers = new Set<string>();
		let useWsFallback = false;
		let electedRole: "host" | "client" = requestedRole;
		let opened = false;
		let localCandidate: HostCandidate | null = null;
		let remoteCandidate: HostCandidate | null = null;
		let electRetryTimer: number | null = null;

		const hasNonWebRtcWsPeer = (): boolean => {
			if (!this.wsRelay.isConnected()) {
				return false;
			}
			for (const id of this.wsRelay.getPeers()) {
				if (!peers.has(id)) {
					return true;
				}
			}
			return peers.size === 0;
		};

		const syncTransportMode = (): void => {
			const nextMode: TransportMode =
				peers.size > 0 && !hasNonWebRtcWsPeer()
					? hasTurn
						? "webrtc-turn"
						: "webrtc"
					: useWsFallback || (this.wsRelay.isConnected() && peers.size === 0)
						? "ws-relay"
						: hasTurn
							? "webrtc-turn"
							: "webrtc";
			if (nextMode !== "ws-relay") {
				useWsFallback = false;
			}
			if (this.transportMode !== nextMode) {
				this.transportMode = nextMode;
				handlers.onTransport?.(nextMode);
			}
		};

		const activateWsFallback = (): void => {
			if (!this.wsRelay.isConnected() || useWsFallback) {
				return;
			}
			useWsFallback = true;
			syncTransportMode();
		};

		room.onError((err) => {
			if (this.wsRelay.isConnected()) {
				activateWsFallback();
				return;
			}
			const relayNote = relayFetchErr
				? ` (релей недоступен: ${relayFetchErr})`
				: "";
			handlers.onError?.(`${err.message}${relayNote}`);
		});
		const action = room.makeAction<ArrayBuffer>("aether");
		const roomAction = room.makeAction<string>("room");
		const electAction = room.makeAction<string>("elect");
		const self = await room.getSelf();
		this.selfId = self.peerId;
		this.sendRoomFn = (json, target) => {
			if (this.wsRelay.isConnected()) {
				this.wsRelay.sendRoomJson(json, target);
			}
			if (peers.size > 0 && (!target || peers.has(target))) {
				void roomAction.send(json, target ? { target } : undefined);
			}
		};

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
				send: (buf, targetPeerId) => {
					if (targetPeerId) {
						if (peers.has(targetPeerId)) {
							void action.send(buf, { target: targetPeerId });
						} else if (this.wsRelay.isConnected()) {
							this.wsRelay.sendBinary(buf, targetPeerId);
						}
						return;
					}
					if (useWsFallback || hasNonWebRtcWsPeer()) {
						this.wsRelay.sendBinary(buf);
					}
					if (peers.size > 0) {
						void action.send(buf);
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
			syncTransportMode();
			if (!autoElectHost) {
				openLink(requestedRole);
				handlers.onPeerJoined?.(ctx.peerId);
				return;
			}
			handlers.onPeerJoined?.(ctx.peerId);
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

		action.onMessage((data, ctx) => {
			const ab = toArrayBuffer(data);
			if (ab) {
				handlers.onMessage(ab, ctx.peerId);
			}
		});

		room.onPeerLeave((ctx) => {
			peers.delete(ctx.peerId);
			syncTransportMode();
			if (!this.wsRelay.getPeers().has(ctx.peerId)) {
				handlers.onPeerLeft?.(ctx.peerId);
			}
			if (peers.size === 0 && this.wsRelay.getPeers().size === 0) {
				handlers.onClose(
					electedRole === "host"
						? "Все клиенты вышли — их места заняли боты"
						: "Хост вышел — матч завершён",
				);
			}
		});

		if (handlers.relayUrl && supportsWsRelay(handlers.relayUrl)) {
			this.wsRelay.connect(handlers.relayUrl, normalized, self.peerId, {
				onPeerJoin: (peerId) => {
					syncTransportMode();
					if (!autoElectHost) {
						openLink(requestedRole);
					}
					handlers.onPeerJoined?.(peerId);
				},
				onPeerLeave: (peerId) => {
					syncTransportMode();
					if (!peers.has(peerId)) {
						handlers.onPeerLeft?.(peerId);
					}
					if (peers.size === 0 && this.wsRelay.getPeers().size === 0) {
						handlers.onClose(
							electedRole === "host"
								? "Все клиенты вышли — их места заняли боты"
								: "Хост вышел — матч завершён",
						);
					}
				},
				onRoomMessage: (fromPeer, json) => {
					if (!opened && !autoElectHost) {
						activateWsFallback();
						openLink(requestedRole);
					}
					handlers.onRoomMessage?.(fromPeer, json);
				},
				onBinary: (buf, fromPeer) => {
					if (useWsFallback || !fromPeer || !peers.has(fromPeer)) {
						handlers.onMessage(buf, fromPeer);
					}
				},
				onRtt: (ms) => {
					if (peers.size === 0) {
						handlers.onRtt?.(ms);
					}
				},
				onOpenState: (ok) => {
					if (ok && requestedRole === "client" && !autoElectHost) {
						if (this.wsOpenTimer !== null) {
							window.clearTimeout(this.wsOpenTimer);
						}
						this.wsOpenTimer = window.setTimeout(() => {
							this.wsOpenTimer = null;
							if (!opened && peers.size === 0 && this.wsRelay.isConnected()) {
								activateWsFallback();
								openLink("client");
							}
						}, 2500);
					}
				},
				onError: (reason) => {
					if (!opened && peers.size === 0) {
						handlers.onError?.(
							relayFetchErr ? `${reason} (${relayFetchErr})` : reason,
						);
					}
				},
			});
		}

		if (requestedRole === "host" && !autoElectHost) {
			openLink("host");
		}
		return self.peerId;
	}

	async leave(): Promise<void> {
		if (this.pingTimer !== null) {
			window.clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
		if (this.wsOpenTimer !== null) {
			window.clearTimeout(this.wsOpenTimer);
			this.wsOpenTimer = null;
		}
		this.wsRelay.close();
		if (this.room) {
			const current = this.room;
			this.room = null;
			await current.leave();
		}
	}
}
