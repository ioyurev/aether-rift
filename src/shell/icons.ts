const SVG_NS = "http://www.w3.org/2000/svg";

const ICON_PATHS: Readonly<Record<string, string>> = {
	attack: "M19 5l-9 9M14 5h5v5M5 19l5-5M7 15l2 2",
	minion: "M12 4l4 8-4 8-4-8 4-8z",
	tower: "M7 20h10M8 20V9l4-4 4 4v11M10 13h4",
	q: "M12 4a8 8 0 1 0 5.6 13.7M12 12l6-6",
	w: "M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4z",
	e: "M4 12h12M12 6l6 6-6 6",
	r: "M12 2l2.6 6.4L21 11l-5 4.4 1.5 6.6L12 18.6 6.5 22 8 15.4 3 11l6.4-2.6L12 2z",
	flash: "M13 2L4 14h7l-1 8 9-12h-7l1-8z",
	heal: "M12 5v14M5 12h14",
	smite: "M12 2l3 8-3 12-3-12 3-8zM6 12h12",
	ignite:
		"M12 3c2 3 5 5.5 5 9a5 5 0 0 1-10 0c0-2 1-4 2.5-5.5C9.5 9 11 9.5 12 3z",
	recall: "M12 4a8 8 0 1 0 7.5 5.5M12 8v5l3 2",
	fullscreen: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
	cancel: "M6 6l12 12M18 6L6 18",
	tab: "M4 6h16M4 12h16M4 18h10",
	plus: "M12 5v14M5 12h14",
	shop: "M4 7h16l-1.5 11h-13L4 7zM9 7V5a3 3 0 0 1 6 0v2",
	pin: "M12 3l3 6 4 1-3 3 1 5-5-3-5 3 1-5-3-3 4-1 3-6z",
	ping: "M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12l6-6",
	chat: "M4 5h16v11H8l-4 3V5z",
	sound: "M4 9h4l5-4v14l-5-4H4V9zM16 9a4 4 0 0 1 0 6",
	mute: "M4 9h4l5-4v14l-5-4H4V9zM17 9l4 6M21 9l-4 6",
	settings:
		"M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
	dragon_fire:
		"M12 3c2 3.5 5.5 6 5.5 10a5.5 5.5 0 0 1-11 0c0-2.2 1.2-4.2 3-5.8-.2 2 .8 2.8 1.5 3-.1-2.5.4-4.8 1-7.2z",
	dragon_earth: "M12 3l8 5v6l-8 7-8-7V8l8-5zm0 4v10",
	dragon_ocean: "M12 3c4 5 6.5 8 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 11 8 8 12 3z",
	elder_dragon: "M12 2l3 6 6 2-4.5 4.5L18 21l-6-3-6 3 1.5-6.5L3 10l6-2 3-6z",
	rift_lord: "M4 17l3-10 5 4 5-4 3 10H4zm3 3h10",
	ward: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
	control_ward: "M12 2l5 7-5 12-5-12 5-7zm0 5l-2 2 2 3 2-3-2-2z",
	sweeper:
		"M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 12l6-4M12 7a5 5 0 0 1 5 5",
	rune_sustained: "M6 18L18 6M8 6h10v10M4 14l6 6",
	rune_burst: "M13 2L4 14h7l-1 8 10-12h-7l0-8z",
	rune_tempo: "M5 12h14M13 6l6 6-6 6M4 7l4 5-4 5",
	rune_bulwark: "M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4z",
	rune_aegis: "M12 4a8 8 0 1 0 8 8c-2.5 2-5.5 2-8-2-2.5 4-5.5 4-8 2",
	lane_top: "M4 18V4h14M10 10l8 8",
	lane_jungle:
		"M12 3c-3 4-4 7-4 11a4 4 0 0 0 8 0c0-4-1-7-4-11zM6 19c1.5-2 3-3 6-3s4.5 1 6 3",
	lane_mid: "M5 19L19 5M9 9h6v6H9z",
	lane_bot: "M20 6v14H6M6 6l8 8",
	lane_support:
		"M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3zm0 5v6M9 11h6",
};

export function createIcon(name: string, size = 22): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("width", String(size));
	svg.setAttribute("height", String(size));
	svg.setAttribute("fill", "none");
	svg.setAttribute("stroke", "currentColor");
	svg.setAttribute("stroke-width", "2");
	svg.setAttribute("stroke-linecap", "round");
	svg.setAttribute("stroke-linejoin", "round");
	svg.setAttribute("aria-hidden", "true");
	const path = document.createElementNS(SVG_NS, "path");
	path.setAttribute("d", ICON_PATHS[name] ?? ICON_PATHS.q ?? "M12 6v12");
	svg.append(path);
	return svg;
}
