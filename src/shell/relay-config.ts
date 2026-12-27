const LEGACY_RELAY_URL_KEYS = [
	"aether_rift_relay_url_v1",
	"aether_rift_relay_url_v2",
];
const RELAY_URL_KEY = "aether_rift_relay_url_v3";
export const DEFAULT_RELAY_URL =
	"https://d5d9koc54h1hjglkvels.pzzsjmlr.apigw.yandexcloud.net";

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
		for (const legacyKey of LEGACY_RELAY_URL_KEYS) {
			if (window.localStorage.getItem(legacyKey) !== null) {
				window.localStorage.removeItem(legacyKey);
			}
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
