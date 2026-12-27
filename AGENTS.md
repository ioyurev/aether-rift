# Agent Guidelines

## Purpose and Stack

Aether Rift is a static-hosted 2D mobile-first web MOBA (5v5, 3 lanes, AI bots, host-authoritative WebRTC P2P) built with TypeScript, Vite, HTML5 Canvas 2D, and Web Audio API.

## Commands

Run from repository root:

- Install dependencies: `npm install`
- Development server: `npm run dev`
- Lint and format check: `npm run lint`
- Type check: `npm run typecheck`
- Dead-code check: `npm run deadcode`
- Unit tests: `npm run test`
- Full verification gate: `npm run check`
- Production build: `npm run build`

## Architectural Boundaries

- `src/core/`: pure deterministic Functional Core (simulation tick, 3-lane map and NavGrid, abilities, champions, items, vision, jungle, bots, binary net protocol). Do not import DOM, Canvas, Web Audio, or WebRTC APIs inside `src/core/`.
- `src/shell/`: browser Mutable Shell (Canvas 2D renderer, mobile and desktop input controllers, HUD, Web Audio synth, WebRTC P2P adapter).
- `src/main.ts`: Composition Root wiring core state with shell adapters.
- `tests/`: Classical (output/state-based) Vitest suites verifying pure core behavior and protocol round-trips.

## Gotchas and Safety

- Keep `base: "./"` in `vite.config.ts` so static assets resolve identically on GitHub Pages subpath deployments and local preview.
- Keep `touch-action: none` on the arena surface and maintain `>= 44x44 px` hit targets on mobile controls.
- Never commit secrets, personal tokens, or external backend credentials; the project ships as 100% static client code.
- Authorized autonomous deploy: after all verification checks pass and a local commit is created on `main`, pushing to `origin main` (`GCM_INTERACTIVE=never`, `GIT_TERMINAL_PROMPT=0`) is permitted for this repository.
- Live networking verification: unit tests of binary codecs do not substitute for end-to-end WebRTC checks. Every P2P room or sync fix must be verified across two live browser tabs or real devices before declaring networking complete.
- Run `npm` and `biome` strictly with `cwd = projects/aether-rift` (never via `--prefix` from a parent multi-repo workspace containing another `biome.json`).
- Simulation/render boundary: call input `consume()` strictly inside the fixed-step `SIM_TICK_DT` loop and persist render preview state (`lastTickCmd` / `peekAim`) outside `frame()` to avoid dropped clicks or 60 Hz flicker.
- Map coordinates SSOT: never hardcode map coordinates outside `src/core/map.ts`; derive center, river bounds, and pit positions from `MAP_SIZE` and `JUNGLE_ANCHORS`.
- Keep `README.md` controls section synchronized whenever hotkeys or mobile gestures change.
- Yandex Cloud Functions `nodejs22` runtime: entry point `index.handler` resolves `/function/code/index.js` rather than `index.mjs`; keep the 4-line CommonJS `index.js` shim alongside `index.mjs`.
- Live multi-device tests: use random unique room codes (never human-guessable words that collide with manual tests), pass `--no-proxy-server` to test headless Chrome, and keep CDP-driven browsers inside a single SSH session on Windows (OpenSSH Job Object kills detached child processes on session exit); reuse a single CDP runner instead of regenerating one per session.
- Rejected default routes for direct RF channels (without VPN):
  - **Do not** use `cloudflare/` (`*.workers.dev`) as the default RF relay: DNS `HTTPS` records expose `alpn=h3,h2` + `ech=`, Chromium hits `AbortError` (`~7.5 s`) and WebSocket drops (`code: 1006` every `19–36 s`, `2–3 KB` state frames stall). _Replacement:_ `yandex/ws-relay/` (`API Gateway WebSocket` + `Cloud Function` + `YDB Serverless`). _Verified:_ direct vs proxy Node/Chromium probes (`2026-12-27`). Keep `cloudflare/` strictly as an optional non-RF template.
  - **Do not** rely on public Nostr relays for signaling in RF: frequent `code: 1006` disconnects (`19–36 s`). _Replacement:_ `@trystero-p2p/torrent` (`tracker.openwebtorrent.com`, `tracker.webtorrent.dev`, `open.ftorrent.com`, `20 s+` hold). _Verified:_ `2026-12-27`.
  - **Do not** assume foreign TURN (`global.relay.metered.ca`) relays DTLS on direct RF channels: `ice: connected` succeeds, then DTLS payload drops to `0 B` received (whereas proxied test passes with `273 ms` RTT). _Replacement:_ direct WebRTC STUN + Russian `Yandex API Gateway WebSocket` fallback. _Verified:_ counterfactual direct vs proxy probes (`2026-12-27`).
  - **Do not** select foreign free serverless PaaS (`vercel.app`, `netlify.app`, `supabase.co`, `web.val.run`, `onrender.com`, `koyeb.app`, `fly.dev`, `up.railway.app`, `zeabur.app`, `hf.space`, `deno.dev`) as default RF endpoints: all failed direct Chromium `fetch` (`4 s` `AbortError`/`TypeError`, `2026-12-27`).
