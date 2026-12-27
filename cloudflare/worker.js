// Zero-VPS Cloudflare Worker for Aether Rift:
// 1) GET /turn-credentials -> generates ephemeral Cloudflare Realtime TURN iceServers (secrets kept in Worker env)
// 2) GET /ws?room=CODE&peer=PEER -> WebSocket room relay via SQLite-backed Durable Object (Hibernation API)

const CORS_HEADERS = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type",
};

export default {
	async fetch(request, env) {
		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: CORS_HEADERS });
		}
		const url = new URL(request.url);

		if (url.pathname === "/turn-credentials") {
			if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) {
				return Response.json(
					{ iceServers: [], turnConfigured: false },
					{ headers: CORS_HEADERS },
				);
			}
			const cfUrl = `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`;
			const resp = await fetch(cfUrl, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ ttl: 86400 }),
			});
			if (!resp.ok) {
				return Response.json(
					{ iceServers: [], turnConfigured: false, status: resp.status },
					{ status: 502, headers: CORS_HEADERS },
				);
			}
			const data = await resp.json();
			return Response.json(
				{ iceServers: data.iceServers ?? [], turnConfigured: true },
				{ headers: CORS_HEADERS },
			);
		}

		if (url.pathname === "/ws") {
			if (request.headers.get("Upgrade") !== "websocket") {
				return new Response("Expected WebSocket upgrade", { status: 426 });
			}
			const room = (url.searchParams.get("room") ?? "DEFAULT")
				.trim()
				.toUpperCase()
				.slice(0, 24);
			const id = env.RIFT_ROOMS.idFromName(room);
			return env.RIFT_ROOMS.get(id).fetch(request);
		}

		return Response.json(
			{ ok: true, service: "aether-rift-relay" },
			{ headers: CORS_HEADERS },
		);
	},
};

export class RiftRoomDO {
	constructor(ctx, env) {
		this.ctx = ctx;
		this.env = env;
	}

	async fetch(request) {
		const url = new URL(request.url);
		const peerId = (url.searchParams.get("peer") ?? crypto.randomUUID()).slice(
			0,
			40,
		);
		const pair = new WebSocketPair();
		const client = pair[0];
		const server = pair[1];
		this.ctx.acceptWebSocket(server);
		server.serializeAttachment({ peerId });

		const existingPeers = [];
		for (const ws of this.ctx.getWebSockets()) {
			if (ws === server) {
				continue;
			}
			const meta = ws.deserializeAttachment();
			if (meta?.peerId) {
				existingPeers.push(meta.peerId);
				try {
					ws.send(JSON.stringify({ kind: "sys_join", peerId }));
				} catch {
					// ignore closing socket
				}
			}
		}
		server.send(
			JSON.stringify({ kind: "sys_welcome", peerId, peers: existingPeers }),
		);
		return new Response(null, { status: 101, webSocket: client });
	}

	async webSocketMessage(ws, message) {
		const sender = ws.deserializeAttachment()?.peerId ?? "";
		if (message instanceof ArrayBuffer) {
			for (const other of this.ctx.getWebSockets()) {
				if (other !== ws) {
					try {
						other.send(message);
					} catch {
						// ignore closed peer
					}
				}
			}
			return;
		}
		if (typeof message !== "string") {
			return;
		}
		let parsed = null;
		try {
			parsed = JSON.parse(message);
		} catch {
			return;
		}
		const target = typeof parsed?.to === "string" ? parsed.to : null;
		const envelope = JSON.stringify({ ...parsed, from: sender });
		for (const other of this.ctx.getWebSockets()) {
			if (other === ws) {
				continue;
			}
			const meta = other.deserializeAttachment();
			if (target && meta?.peerId !== target) {
				continue;
			}
			try {
				other.send(envelope);
			} catch {
				// ignore closed peer
			}
		}
	}

	async webSocketClose(ws) {
		const peerId = ws.deserializeAttachment()?.peerId;
		if (!peerId) {
			return;
		}
		for (const other of this.ctx.getWebSockets()) {
			if (other === ws) {
				continue;
			}
			try {
				other.send(JSON.stringify({ kind: "sys_leave", peerId }));
			} catch {
				// ignore closed peer
			}
		}
	}
}
