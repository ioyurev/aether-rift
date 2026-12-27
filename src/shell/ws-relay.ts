const LEGACY_RELAY_URL_KEY = "aether_rift_relay_url_v1";
const RELAY_URL_KEY = "aether_rift_relay_url_v2";
export const DEFAULT_RELAY_URL =
	"https://functions.yandexcloud.net/d4e181s6o1g8vrfivq6k";

export function supportsWsRelay(relayBaseUrl: string): boolean {
	const clean = normalizeRelayBaseUrl(relayBaseUrl);
	return Boolean(clean) && !/functions\.yandexcloud\.net/i.test(clean);
}

export function normalizeRelayBaseUrl(raw: string): string {
	const trimmed = raw.trim().replace(/\/+$/, "");
	if (!trimmed) {
		return "";
	}
	if (/^https?:\/\//i.test(trimmed)) {
		return trimmed;
	}
	return `https://${trimmed}`;
}

export function loadSavedRelayUrl(): string {
	if (typeof window === "undefined") {
		return "";
	}
	try {
		const fromQuery = new URLSearchParams(window.location.search).get("relay");
		if (fromQuery) {
			const clean = normalizeRelayBaseUrl(fromQuery);
			if (clean) {
				window.localStorage.setItem(RELAY_URL_KEY, clean);
				return clean;
			}
		}
		if (window.localStorage.getItem(LEGACY_RELAY_URL_KEY) !== null) {
			window.localStorage.removeItem(LEGACY_RELAY_URL_KEY);
		}
		const stored = window.localStorage.getItem(RELAY_URL_KEY);
		if (stored === "off") {
			return "";
		}
		if (stored?.trim()) {
			return normalizeRelayBaseUrl(stored);
		}
		return DEFAULT_RELAY_URL;
	} catch {
		return DEFAULT_RELAY_URL;
	}
}

export function saveRelayUrl(url: string): string {
	const clean = normalizeRelayBaseUrl(url);
	if (typeof window !== "undefined") {
		try {
			if (clean) {
				window.localStorage.setItem(RELAY_URL_KEY, clean);
			} else {
				window.localStorage.removeItem(RELAY_URL_KEY);
			}
		} catch {
			// ignore storage errors
		}
	}
	return clean;
}

export async function fetchTurnIceServers(
	relayBaseUrl: string,
): Promise<{ readonly servers: RTCIceServer[]; readonly error?: string }> {
	const clean = normalizeRelayBaseUrl(relayBaseUrl);
	if (!clean) {
		return { servers: [] };
	}
	const endpoint =
		/functions\.yandexcloud\.net/i.test(clean) ||
		/\/turn-credentials$/i.test(clean)
			? clean
			: `${clean}/turn-credentials`;
	const ctrl = new AbortController();
	const timer = window.setTimeout(() => ctrl.abort(), 5000);
	try {
		const resp = await fetch(endpoint, {
			signal: ctrl.signal,
		});
		if (!resp.ok) {
			return { servers: [], error: `HTTP ${resp.status}` };
		}
		const data = (await resp.json()) as { iceServers?: RTCIceServer[] };
		return {
			servers: Array.isArray(data.iceServers) ? data.iceServers : [],
		};
	} catch (err) {
		return {
			servers: [],
			error: err instanceof Error ? err.message : String(err),
		};
	} finally {
		window.clearTimeout(timer);
	}
}

interface WsRelayHandlers {
	readonly onPeerJoin: (peerId: string) => void;
	readonly onPeerLeave: (peerId: string) => void;
	readonly onRoomMessage: (fromPeer: string, json: string) => void;
	readonly onBinary: (buf: ArrayBuffer) => void;
	readonly onOpenState: (connected: boolean) => void;
	readonly onError?: (reason: string) => void;
}

export class WsRoomRelay {
	private ws: WebSocket | null = null;
	private closedManually = false;
	private connected = false;
	private readonly peers = new Set<string>();

	isConnected(): boolean {
		return this.connected && this.ws?.readyState === WebSocket.OPEN;
	}

	getPeers(): ReadonlySet<string> {
		return this.peers;
	}

	connect(
		relayBaseUrl: string,
		roomCode: string,
		peerId: string,
		handlers: WsRelayHandlers,
	): void {
		this.close();
		this.closedManually = false;
		const clean = normalizeRelayBaseUrl(relayBaseUrl);
		if (!clean) {
			return;
		}
		const wsUrl = `${clean.replace(/^http/i, "ws")}/ws?room=${encodeURIComponent(roomCode)}&peer=${encodeURIComponent(peerId)}`;
		const sock = new WebSocket(wsUrl);
		sock.binaryType = "arraybuffer";
		this.ws = sock;

		sock.addEventListener("open", () => {
			if (this.ws !== sock) {
				return;
			}
			this.connected = true;
			handlers.onOpenState(true);
		});

		sock.addEventListener("message", (ev) => {
			if (this.ws !== sock) {
				return;
			}
			if (ev.data instanceof ArrayBuffer) {
				handlers.onBinary(ev.data);
				return;
			}
			if (typeof ev.data !== "string") {
				return;
			}
			try {
				const msg = JSON.parse(ev.data) as Record<string, unknown>;
				if (msg.kind === "sys_welcome" && Array.isArray(msg.peers)) {
					for (const p of msg.peers) {
						if (typeof p === "string" && p !== peerId) {
							this.peers.add(p);
							handlers.onPeerJoin(p);
						}
					}
				} else if (msg.kind === "sys_join" && typeof msg.peerId === "string") {
					if (msg.peerId !== peerId) {
						this.peers.add(msg.peerId);
						handlers.onPeerJoin(msg.peerId);
					}
				} else if (msg.kind === "sys_leave" && typeof msg.peerId === "string") {
					this.peers.delete(msg.peerId);
					handlers.onPeerLeave(msg.peerId);
				} else if (
					msg.kind === "room" &&
					typeof msg.from === "string" &&
					typeof msg.payload === "string"
				) {
					handlers.onRoomMessage(msg.from, msg.payload);
				}
			} catch {
				// ignore malformed relay packet
			}
		});

		sock.addEventListener("error", () => {
			if (this.ws !== sock) {
				return;
			}
			if (!this.connected) {
				handlers.onError?.("Не удалось подключиться к WebSocket-релею");
			}
		});

		sock.addEventListener("close", () => {
			if (this.ws !== sock) {
				return;
			}
			this.connected = false;
			handlers.onOpenState(false);
			if (!this.closedManually) {
				window.setTimeout(() => {
					if (!this.closedManually && this.ws === sock) {
						this.connect(relayBaseUrl, roomCode, peerId, handlers);
					}
				}, 2500);
			}
		});
	}

	sendRoomJson(json: string, targetPeerId?: string): void {
		if (!this.isConnected() || !this.ws) {
			return;
		}
		this.ws.send(
			JSON.stringify({
				kind: "room",
				payload: json,
				...(targetPeerId ? { to: targetPeerId } : {}),
			}),
		);
	}

	sendBinary(buf: ArrayBuffer): void {
		if (!this.isConnected() || !this.ws) {
			return;
		}
		this.ws.send(buf);
	}

	close(): void {
		this.closedManually = true;
		this.connected = false;
		this.peers.clear();
		if (this.ws) {
			this.ws.close();
			this.ws = null;
		}
	}
}
