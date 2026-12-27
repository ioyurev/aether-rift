import { normalizeRelayBaseUrl } from "./relay-config";

function arrayBufferToBase64(buf: ArrayBuffer): string {
	const bytes = new Uint8Array(buf);
	let binary = "";
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i] ?? 0);
	}
	return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
	const binary = atob(b64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		out[i] = binary.charCodeAt(i);
	}
	return out.buffer;
}

interface WsRelayHandlers {
	readonly onPeerJoin: (peerId: string) => void;
	readonly onPeerLeave: (peerId: string) => void;
	readonly onRoomMessage: (fromPeer: string, json: string) => void;
	readonly onBinary: (buf: ArrayBuffer, fromPeer: string) => void;
	readonly onOpenState: (connected: boolean) => void;
	readonly onRtt?: (ms: number) => void;
	readonly onError?: (reason: string) => void;
}

export class WsRoomRelay {
	private ws: WebSocket | null = null;
	private pingTimer: number | null = null;
	private lastPingAt = 0;
	private closedManually = false;
	private connected = false;
	private readonly peers = new Set<string>();

	private stopPing(): void {
		if (this.pingTimer !== null) {
			window.clearInterval(this.pingTimer);
			this.pingTimer = null;
		}
	}

	private handleTextFrame(
		raw: string,
		peerId: string,
		handlers: WsRelayHandlers,
	): void {
		if (!raw) {
			return;
		}
		try {
			const msg = JSON.parse(raw) as Record<string, unknown>;
			if (msg.kind === "sys_pong") {
				if (this.lastPingAt > 0) {
					const rtt = Math.max(
						1,
						Math.round(performance.now() - this.lastPingAt),
					);
					this.lastPingAt = 0;
					handlers.onRtt?.(rtt);
				}
				return;
			}
			if (msg.kind === "sys_welcome" && Array.isArray(msg.peers)) {
				for (const p of msg.peers) {
					if (typeof p === "string" && p !== peerId && !this.peers.has(p)) {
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
				msg.kind === "bin" &&
				typeof msg.from === "string" &&
				typeof msg.data === "string"
			) {
				handlers.onBinary(base64ToArrayBuffer(msg.data), msg.from);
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
	}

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
			sock.send(
				JSON.stringify({
					kind: "sys_hello",
					room: roomCode,
					peer: peerId,
				}),
			);
			this.stopPing();
			const sendPing = (): void => {
				if (this.isConnected() && this.ws === sock) {
					this.lastPingAt = performance.now();
					sock.send(JSON.stringify({ kind: "sys_ping" }));
				}
			};
			window.setTimeout(sendPing, 600);
			this.pingTimer = window.setInterval(sendPing, 15_000);
			handlers.onOpenState(true);
		});

		sock.addEventListener("message", (ev) => {
			if (this.ws !== sock) {
				return;
			}
			if (ev.data instanceof ArrayBuffer) {
				const bytes = new Uint8Array(ev.data);
				if (bytes[0] !== 0x7b) {
					handlers.onBinary(ev.data, "");
					return;
				}
				this.handleTextFrame(new TextDecoder().decode(bytes), peerId, handlers);
				return;
			}
			if (typeof ev.data !== "string" || !ev.data) {
				return;
			}
			this.handleTextFrame(ev.data, peerId, handlers);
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
			this.stopPing();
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

	sendBinary(buf: ArrayBuffer, targetPeerId?: string): void {
		if (!this.isConnected() || !this.ws) {
			return;
		}
		this.ws.send(
			JSON.stringify({
				kind: "bin",
				data: arrayBufferToBase64(buf),
				...(targetPeerId ? { to: targetPeerId } : {}),
			}),
		);
	}

	close(): void {
		this.closedManually = true;
		this.stopPing();
		this.connected = false;
		this.peers.clear();
		if (this.ws) {
			this.ws.close();
			this.ws = null;
		}
	}
}
