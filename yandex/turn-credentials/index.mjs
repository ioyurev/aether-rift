// Yandex Cloud Function (Node.js 22+, HTTP trigger, public access)
// Env vars (set in Yandex Cloud Console / yc CLI, never commit):
//   METERED_DOMAIN  - e.g. myapp.metered.live
//   METERED_API_KEY - Metered REST API key

const CORS_HEADERS = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type",
	"Content-Type": "application/json; charset=utf-8",
	"Cache-Control": "no-store",
};

export async function handler(event) {
	const method = (event?.httpMethod ?? "GET").toUpperCase();
	if (method === "OPTIONS") {
		return { statusCode: 204, headers: CORS_HEADERS, body: "" };
	}

	const domain = process.env.METERED_DOMAIN?.trim() ?? "";
	const apiKey = process.env.METERED_API_KEY?.trim() ?? "";
	if (!domain || !apiKey) {
		return {
			statusCode: 200,
			headers: CORS_HEADERS,
			body: JSON.stringify({ iceServers: [], turnConfigured: false }),
		};
	}

	const host = domain.includes(".") ? domain : `${domain}.metered.live`;
	const targetUrl = `https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`;

	try {
		const resp = await fetch(targetUrl);
		if (resp.ok) {
			const data = await resp.json();
			const servers = Array.isArray(data) ? data : (data?.iceServers ?? []);
			return {
				statusCode: 200,
				headers: CORS_HEADERS,
				body: JSON.stringify({
					iceServers: servers,
					turnConfigured: servers.length > 0,
					provider: "metered",
				}),
			};
		}
	} catch {
		// fall through to soft empty response
	}

	return {
		statusCode: 200,
		headers: CORS_HEADERS,
		body: JSON.stringify({ iceServers: [], turnConfigured: false }),
	};
}
