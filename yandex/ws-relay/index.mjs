// Zero-dependency Yandex Cloud Function (Node.js 22+) for API Gateway WebSocket relay.
// Required env vars:
//   YDB_DOC_ENDPOINT - YDB Serverless Document API endpoint (from database overview)
// Optional env vars:
//   API_GW_SEND_BASE - default: https://apigateway-connections.api.cloud.yandex.net/apigateways/websocket/v1/connections
//   TABLE_ROOMS      - default: rift_rooms
//   TABLE_CONNS      - default: rift_conns

const DEFAULT_SEND_BASE =
	"https://apigateway-connections.api.cloud.yandex.net/apigateways/websocket/v1/connections";
const TABLE_ROOMS = process.env.TABLE_ROOMS?.trim() || "rift_rooms";
const TABLE_CONNS = process.env.TABLE_CONNS?.trim() || "rift_conns";
const CONN_TTL_SEC = 3900;
const CACHE_TTL_MS = 2_000;

let tablesReady = false;
const connCache = new Map();
const roomCache = new Map();

function jsonReply(payload) {
	return {
		statusCode: 200,
		headers: { "Content-Type": "application/json; charset=utf-8" },
		body: JSON.stringify(payload),
	};
}

function emptyOk() {
	return { statusCode: 200, body: "" };
}

function sanitizeRoom(raw) {
	return String(raw ?? "DEFAULT")
		.trim()
		.toUpperCase()
		.slice(0, 24);
}

function sanitizePeer(raw) {
	return String(raw ?? "")
		.trim()
		.slice(0, 40);
}

async function ydbCall(token, action, body) {
	const endpoint = process.env.YDB_DOC_ENDPOINT?.trim() ?? "";
	if (!endpoint) {
		throw new Error("Missing YDB_DOC_ENDPOINT");
	}
	const resp = await fetch(endpoint, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"X-Amz-Target": `DynamoDB_20120810.${action}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(body),
	});
	const text = await resp.text();
	let data = {};
	try {
		data = text ? JSON.parse(text) : {};
	} catch {
		data = { raw: text };
	}
	if (!resp.ok) {
		const errType = String(data.__type ?? data.message ?? text);
		const err = new Error(`YDB ${action} HTTP ${resp.status}: ${errType}`);
		err.ydbType = errType;
		err.status = resp.status;
		throw err;
	}
	return data;
}

async function ensureTables(token) {
	if (tablesReady) {
		return;
	}
	const defs = [
		{
			TableName: TABLE_ROOMS,
			AttributeDefinitions: [
				{ AttributeName: "room", AttributeType: "S" },
				{ AttributeName: "connection_id", AttributeType: "S" },
			],
			KeySchema: [
				{ AttributeName: "room", KeyType: "HASH" },
				{ AttributeName: "connection_id", KeyType: "RANGE" },
			],
		},
		{
			TableName: TABLE_CONNS,
			AttributeDefinitions: [
				{ AttributeName: "connection_id", AttributeType: "S" },
			],
			KeySchema: [{ AttributeName: "connection_id", KeyType: "HASH" }],
		},
	];
	for (const def of defs) {
		try {
			await ydbCall(token, "CreateTable", def);
		} catch (err) {
			const msg = String(err?.ydbType ?? err?.message ?? "");
			if (
				!msg.includes("ResourceInUseException") &&
				!msg.toLowerCase().includes("already exists")
			) {
				throw err;
			}
		}
	}
	tablesReady = true;
}

async function registerConn(token, room, connId, peerId) {
	const now = Math.floor(Date.now() / 1000);
	await Promise.all([
		ydbCall(token, "PutItem", {
			TableName: TABLE_ROOMS,
			Item: {
				room: { S: room },
				connection_id: { S: connId },
				peer_id: { S: peerId },
				updated_at: { N: String(now) },
			},
		}),
		ydbCall(token, "PutItem", {
			TableName: TABLE_CONNS,
			Item: {
				connection_id: { S: connId },
				room: { S: room },
				peer_id: { S: peerId },
				updated_at: { N: String(now) },
			},
		}),
	]);
	connCache.set(connId, { room, peerId, ts: Date.now() });
	roomCache.delete(room);
}

async function removeConn(token, room, connId) {
	connCache.delete(connId);
	if (room) {
		roomCache.delete(room);
	}
	const tasks = [
		ydbCall(token, "DeleteItem", {
			TableName: TABLE_CONNS,
			Key: { connection_id: { S: connId } },
		}),
	];
	if (room) {
		tasks.push(
			ydbCall(token, "DeleteItem", {
				TableName: TABLE_ROOMS,
				Key: {
					room: { S: room },
					connection_id: { S: connId },
				},
			}),
		);
	}
	await Promise.allSettled(tasks);
}

async function lookupConn(token, connId) {
	const cached = connCache.get(connId);
	if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
		return { room: cached.room, peerId: cached.peerId };
	}
	const res = await ydbCall(token, "GetItem", {
		TableName: TABLE_CONNS,
		Key: { connection_id: { S: connId } },
	});
	const item = res?.Item;
	if (!item?.room?.S || !item?.peer_id?.S) {
		connCache.delete(connId);
		return null;
	}
	const entry = { room: item.room.S, peerId: item.peer_id.S };
	connCache.set(connId, { ...entry, ts: Date.now() });
	return entry;
}

async function listRoomConns(token, room, bypassCache = false) {
	if (!bypassCache) {
		const cached = roomCache.get(room);
		if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
			return cached.rows;
		}
	}
	const now = Math.floor(Date.now() / 1000);
	const res = await ydbCall(token, "Query", {
		TableName: TABLE_ROOMS,
		KeyConditionExpression: "#r = :r",
		ExpressionAttributeNames: { "#r": "room" },
		ExpressionAttributeValues: { ":r": { S: room } },
	});
	const active = [];
	const stale = [];
	for (const item of res?.Items ?? []) {
		const connId = item.connection_id?.S;
		const peerId = item.peer_id?.S;
		const updatedAt = Number(item.updated_at?.N ?? 0);
		if (!connId || !peerId) {
			continue;
		}
		if (updatedAt > 0 && now - updatedAt > CONN_TTL_SEC) {
			stale.push(connId);
		} else {
			active.push({ connId, peerId, updatedAt });
		}
	}
	if (stale.length > 0) {
		await Promise.allSettled(stale.map((id) => removeConn(token, room, id)));
	}
	roomCache.set(room, { rows: active, ts: Date.now() });
	return active;
}

function dedupePeers(rows, excludeConnId, excludePeerId) {
	const byPeer = new Map();
	for (const row of rows) {
		if (row.connId === excludeConnId || row.peerId === excludePeerId) {
			continue;
		}
		const prev = byPeer.get(row.peerId);
		if (!prev || row.updatedAt >= prev.updatedAt) {
			byPeer.set(row.peerId, row);
		}
	}
	return [...byPeer.values()];
}

async function sendToConn(token, room, connId, dataBase64, dataType) {
	const base = (
		process.env.API_GW_SEND_BASE?.trim() || DEFAULT_SEND_BASE
	).replace(/\/+$/, "");
	const url = `${base}/${encodeURIComponent(connId)}:send`;
	const resp = await fetch(url, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ data: dataBase64, type: dataType }),
	});
	if (!resp.ok && resp.status >= 400 && resp.status < 500) {
		await removeConn(token, room, connId);
	}
}

async function broadcastJson(
	token,
	room,
	rows,
	excludeConnId,
	excludePeerId,
	payload,
	targetPeerId,
) {
	const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
		"base64",
	);
	const targets = dedupePeers(rows, excludeConnId, excludePeerId).filter(
		(row) => !targetPeerId || row.peerId === targetPeerId,
	);
	await Promise.allSettled(
		targets.map((row) => sendToConn(token, room, row.connId, encoded, "TEXT")),
	);
}

export async function handler(event, context) {
	const token = context?.token?.access_token;
	const rc = event?.requestContext ?? {};
	const connId = rc.connectionId;
	const eventType = rc.eventType;
	if (!token || !connId || !eventType) {
		return { statusCode: 400, body: "Missing request context or token" };
	}

	await ensureTables(token);

	if (eventType === "CONNECT") {
		const qs = event.queryStringParameters ?? {};
		const room = qs.room ? sanitizeRoom(qs.room) : "";
		const peerId = qs.peer ? sanitizePeer(qs.peer) : "";
		if (room && peerId) {
			const existing = await listRoomConns(token, room, true);
			const oldOwn = existing.filter(
				(r) => r.peerId === peerId && r.connId !== connId,
			);
			await Promise.allSettled(
				oldOwn.map((r) => removeConn(token, room, r.connId)),
			);
			await registerConn(token, room, connId, peerId);
			await broadcastJson(token, room, existing, connId, peerId, {
				kind: "sys_join",
				peerId,
			});
		}
		return emptyOk();
	}

	if (eventType === "DISCONNECT") {
		const info = await lookupConn(token, connId);
		if (!info) {
			return emptyOk();
		}
		await removeConn(token, info.room, connId);
		const remaining = await listRoomConns(token, info.room, true);
		const stillPresent = remaining.some((r) => r.peerId === info.peerId);
		if (!stillPresent) {
			await broadcastJson(token, info.room, remaining, connId, info.peerId, {
				kind: "sys_leave",
				peerId: info.peerId,
			});
		}
		return emptyOk();
	}

	if (eventType === "MESSAGE") {
		const rawBody = event.body ?? "";
		if (event.isBase64Encoded) {
			const info = await lookupConn(token, connId);
			if (!info || !rawBody) {
				return emptyOk();
			}
			const rows = await listRoomConns(token, info.room);
			const targets = dedupePeers(rows, connId, info.peerId);
			await Promise.allSettled(
				targets.map((row) =>
					sendToConn(token, info.room, row.connId, rawBody, "BINARY"),
				),
			);
			return emptyOk();
		}

		let parsed = null;
		try {
			parsed = JSON.parse(rawBody);
		} catch {
			return emptyOk();
		}
		if (!parsed || typeof parsed !== "object") {
			return emptyOk();
		}

		if (parsed.kind === "sys_ping") {
			return jsonReply({ kind: "sys_pong" });
		}

		if (parsed.kind === "sys_hello") {
			const room = sanitizeRoom(parsed.room);
			const peerId = sanitizePeer(parsed.peer);
			if (!room || !peerId) {
				return emptyOk();
			}
			const existing = await listRoomConns(token, room, true);
			const alreadyRegistered = existing.some(
				(r) => r.connId === connId && r.peerId === peerId,
			);
			const oldOwn = existing.filter(
				(r) => r.peerId === peerId && r.connId !== connId,
			);
			if (oldOwn.length > 0) {
				await Promise.allSettled(
					oldOwn.map((r) => removeConn(token, room, r.connId)),
				);
			}
			await registerConn(token, room, connId, peerId);
			if (!alreadyRegistered) {
				await broadcastJson(token, room, existing, connId, peerId, {
					kind: "sys_join",
					peerId,
				});
			}
			const otherPeers = dedupePeers(existing, connId, peerId).map(
				(r) => r.peerId,
			);
			return jsonReply({
				kind: "sys_welcome",
				peerId,
				peers: otherPeers,
			});
		}

		const info = await lookupConn(token, connId);
		if (!info) {
			return emptyOk();
		}
		const rows = await listRoomConns(token, info.room, parsed.kind !== "bin");
		const target =
			typeof parsed.to === "string" && parsed.to ? parsed.to : undefined;
		await broadcastJson(
			token,
			info.room,
			rows,
			connId,
			info.peerId,
			{ ...parsed, from: info.peerId },
			target,
		);
		return emptyOk();
	}

	return emptyOk();
}
