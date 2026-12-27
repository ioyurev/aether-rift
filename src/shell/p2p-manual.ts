const STUN_CONFIG: RTCConfiguration = {
	iceServers: [
		{ urls: "stun:stun.cloudflare.com:3478" },
		{ urls: "stun:stun.nextcloud.com:443" },
		{ urls: "stun:stun.stunprotocol.org:3478" },
		{ urls: "stun:stun.l.google.com:19302" },
		{ urls: "stun:stun1.l.google.com:19302" },
	],
};

function encodeSdp(desc: RTCSessionDescriptionInit): string {
	const json = JSON.stringify({ type: desc.type, sdp: desc.sdp });
	return btoa(json);
}

function decodeSdp(token: string): RTCSessionDescriptionInit {
	const raw = atob(token.trim());
	const parsed = JSON.parse(raw) as Partial<RTCSessionDescriptionInit>;
	if (
		(parsed.type !== "offer" && parsed.type !== "answer") ||
		typeof parsed.sdp !== "string"
	) {
		throw new Error("Неверный формат SDP-кода");
	}
	return { type: parsed.type, sdp: parsed.sdp };
}

function waitForIceComplete(
	pc: RTCPeerConnection,
	timeoutMs = 4500,
): Promise<void> {
	if (pc.iceGatheringState === "complete") {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const timer = window.setTimeout(() => {
			pc.removeEventListener("icegatheringstatechange", onChange);
			resolve();
		}, timeoutMs);
		const onChange = (): void => {
			if (pc.iceGatheringState === "complete") {
				window.clearTimeout(timer);
				pc.removeEventListener("icegatheringstatechange", onChange);
				resolve();
			}
		};
		pc.addEventListener("icegatheringstatechange", onChange);
	});
}

export function toArrayBuffer(data: unknown): ArrayBuffer | null {
	if (data instanceof ArrayBuffer) {
		return data;
	}
	if (ArrayBuffer.isView(data)) {
		const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
		const copy = new Uint8Array(view.byteLength);
		copy.set(view);
		return copy.buffer;
	}
	return null;
}

export interface P2pLink {
	readonly role: "host" | "client";
	send(buf: ArrayBuffer, targetPeerId?: string): void;
	close(): void;
}

interface LinkHandlers {
	readonly onOpen: (link: P2pLink) => void;
	readonly onMessage: (buf: ArrayBuffer, fromPeer?: string) => void;
	readonly onClose: (reason: string) => void;
}

export class ManualP2pConnector {
	private pc: RTCPeerConnection | null = null;
	private channel: RTCDataChannel | null = null;

	private attachChannel(
		ch: RTCDataChannel,
		role: "host" | "client",
		handlers: LinkHandlers,
	): void {
		ch.binaryType = "arraybuffer";
		this.channel = ch;
		const link: P2pLink = {
			role,
			send: (buf) => {
				if (ch.readyState === "open") {
					ch.send(buf);
				}
			},
			close: () => this.close(),
		};
		ch.addEventListener("open", () => handlers.onOpen(link));
		ch.addEventListener("message", (ev) => {
			const ab = toArrayBuffer(ev.data);
			if (ab) {
				handlers.onMessage(ab, "manual");
			}
		});
		ch.addEventListener("close", () => handlers.onClose("Канал P2P закрыт"));
		ch.addEventListener("error", () => handlers.onClose("Ошибка канала P2P"));
	}

	async createHostOffer(handlers: LinkHandlers): Promise<string> {
		this.close();
		const pc = new RTCPeerConnection(STUN_CONFIG);
		this.pc = pc;
		pc.addEventListener("connectionstatechange", () => {
			if (
				pc.connectionState === "failed" ||
				pc.connectionState === "disconnected"
			) {
				handlers.onClose("Связь с клиентом потеряна");
			}
		});
		const ch = pc.createDataChannel("aether", { ordered: true });
		this.attachChannel(ch, "host", handlers);

		const offer = await pc.createOffer();
		await pc.setLocalDescription(offer);
		await waitForIceComplete(pc);
		if (!pc.localDescription) {
			throw new Error("Не удалось сформировать SDP offer");
		}
		return encodeSdp(pc.localDescription);
	}

	async acceptHostAnswer(answerToken: string): Promise<void> {
		if (!this.pc) {
			throw new Error("Сначала создайте код комнаты");
		}
		const desc = decodeSdp(answerToken);
		if (desc.type !== "answer") {
			throw new Error("Ожидался answer-код от клиента");
		}
		await this.pc.setRemoteDescription(desc);
	}

	async acceptOfferCreateAnswer(
		offerToken: string,
		handlers: LinkHandlers,
	): Promise<string> {
		this.close();
		const offer = decodeSdp(offerToken);
		if (offer.type !== "offer") {
			throw new Error("Ожидался offer-код от хоста");
		}
		const pc = new RTCPeerConnection(STUN_CONFIG);
		this.pc = pc;
		pc.addEventListener("datachannel", (ev) => {
			this.attachChannel(ev.channel, "client", handlers);
		});
		pc.addEventListener("connectionstatechange", () => {
			if (
				pc.connectionState === "failed" ||
				pc.connectionState === "disconnected"
			) {
				handlers.onClose("Связь с хостом потеряна");
			}
		});
		await pc.setRemoteDescription(offer);
		const answer = await pc.createAnswer();
		await pc.setLocalDescription(answer);
		await waitForIceComplete(pc);
		if (!pc.localDescription) {
			throw new Error("Не удалось сформировать SDP answer");
		}
		return encodeSdp(pc.localDescription);
	}

	close(): void {
		if (this.channel) {
			this.channel.close();
			this.channel = null;
		}
		if (this.pc) {
			this.pc.close();
			this.pc = null;
		}
	}
}
