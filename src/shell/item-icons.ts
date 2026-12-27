const SVG_NS = "http://www.w3.org/2000/svg";

interface ItemGlyph {
	readonly bg: string;
	readonly fg: string;
	readonly d: string;
}

const ITEM_GLYPHS: Readonly<Record<string, ItemGlyph>> = {
	plated_boots: { bg: "#263648", fg: "#d8dee9", d: "M7 6h5v7l5 2v3H7V6z" },
	rune_boots: { bg: "#1f324d", fg: "#7cc7ff", d: "M7 6h5v7l5 2v3H7V6zm3 3h2" },
	lucidity_boots: {
		bg: "#2b2f4d",
		fg: "#c7a4ff",
		d: "M7 6h5v7l5 2v3H7V6zm8 1l2 2-2 2",
	},
	rift_cleaver: {
		bg: "#4a2424",
		fg: "#ff9e7d",
		d: "M6 18L16 6l3 3-9 10-4-1zM13 6l5 5",
	},
	shadow_dagger: {
		bg: "#2c1e3e",
		fg: "#cfa8ff",
		d: "M17 5l2 2-9 9-3 3-1-4 11-10zM9 13l2 2",
	},
	crimson_reaper: {
		bg: "#4f1d28",
		fg: "#ff758f",
		d: "M5 17C8 7 15 5 19 6c-3 4-4 10-9 13l-5-2z",
	},
	vortex_crossbow: {
		bg: "#223c42",
		fg: "#74e8d4",
		d: "M5 9h14M12 5v14M7 14l5-5 5 5",
	},
	infinity_edge: {
		bg: "#4b3818",
		fg: "#ffe082",
		d: "M12 4l2.5 11L12 20l-2.5-5L12 4zM8 14h8",
	},
	giant_slayer: {
		bg: "#43281d",
		fg: "#ffb76b",
		d: "M6 19L17 5M12 5h6v6M7 11l6 6",
	},
	tide_sphere: {
		bg: "#1a3852",
		fg: "#70d6ff",
		d: "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm-3 8c1.5-2 4.5-2 6 0",
	},
	aether_rod: {
		bg: "#3b234d",
		fg: "#e0aaff",
		d: "M6 19l9-9M14 6l4 4-2 2-4-4 2-2zM17 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2z",
	},
	archmage_crown: {
		bg: "#473517",
		fg: "#ffd166",
		d: "M4 17l2-9 6 4 6-4 2 9H4zM6 19h12",
	},
	sun_carapace: {
		bg: "#473018",
		fg: "#ffb703",
		d: "M12 4l7 4v5c0 4-3 6.5-7 8-4-1.5-7-4-7-8V8l7-4zM12 8v8",
	},
	spirit_shroud: {
		bg: "#183e36",
		fg: "#64dfdf",
		d: "M12 4l6 4v6c0 3-2.5 5.5-6 7-3.5-1.5-6-4-6-7V8l6-4zm-3 8h6",
	},
	thorn_aegis: {
		bg: "#3f242c",
		fg: "#f28482",
		d: "M12 4l7 4v5c0 4-3 6.5-7 8-4-1.5-7-4-7-8V8l7-4zM9 9l6 6M15 9l-6 6",
	},
	harmony_censer: {
		bg: "#1c3d32",
		fg: "#80ed99",
		d: "M8 10h8l-1 8H9l-1-8zm4-6v4M9 5l6 2",
	},
	vow_shield: {
		bg: "#223447",
		fg: "#90e0ef",
		d: "M12 4l7 4v5c0 4-3 6.5-7 8-4-1.5-7-4-7-8V8l7-4zM12 9v6M9 12h6",
	},
	stasis_shard: {
		bg: "#2e2b54",
		fg: "#a8dadc",
		d: "M12 3l6 9-6 9-6-9 6-9zm0 5v8",
	},
};

export function createItemIcon(itemId: string, size = 24): SVGSVGElement {
	const glyph = ITEM_GLYPHS[itemId] ?? {
		bg: "#223042",
		fg: "#b6c2d2",
		d: "M6 6h12v12H6z",
	};
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("width", String(size));
	svg.setAttribute("height", String(size));
	svg.setAttribute("aria-hidden", "true");
	svg.classList.add("item-svg-icon");

	const rect = document.createElementNS(SVG_NS, "rect");
	rect.setAttribute("x", "1");
	rect.setAttribute("y", "1");
	rect.setAttribute("width", "22");
	rect.setAttribute("height", "22");
	rect.setAttribute("rx", "5");
	rect.setAttribute("fill", glyph.bg);
	rect.setAttribute("stroke", glyph.fg);
	rect.setAttribute("stroke-width", "1.4");
	svg.append(rect);

	const path = document.createElementNS(SVG_NS, "path");
	path.setAttribute("d", glyph.d);
	path.setAttribute("fill", "none");
	path.setAttribute("stroke", glyph.fg);
	path.setAttribute("stroke-width", "1.9");
	path.setAttribute("stroke-linecap", "round");
	path.setAttribute("stroke-linejoin", "round");
	svg.append(path);
	return svg;
}
