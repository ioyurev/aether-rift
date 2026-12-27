const CACHE = "aether-rift-v3";

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) =>
				cache.addAll([
					"./",
					"./index.html",
					"./manifest.webmanifest",
					"./icon.svg",
				]),
			),
	);
	self.skipWaiting();
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
				),
			),
	);
	self.clients.claim();
});

self.addEventListener("fetch", (event) => {
	if (
		event.request.method !== "GET" ||
		!event.request.url.startsWith(self.location.origin)
	) {
		return;
	}
	const req =
		event.request.mode === "navigate"
			? new Request(event.request, { cache: "no-store" })
			: event.request;
	event.respondWith(
		fetch(req)
			.then((res) => {
				if (res.ok && event.request.mode !== "navigate") {
					const copy = res.clone();
					caches.open(CACHE).then((c) => c.put(event.request, copy));
				}
				return res;
			})
			.catch(() => caches.match(event.request)),
	);
});
