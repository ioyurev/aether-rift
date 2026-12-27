import { getChampionSpec } from "../core/champions";
import type { AbilitySlot } from "../core/types";

const SVG_NS = "http://www.w3.org/2000/svg";

const ABILITY_PATHS: Readonly<Record<string, string>> = {
	thorn_q: "M12 4a8 8 0 1 1-6.9 4M7 7l5 5",
	thorn_w: "M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4z",
	thorn_e: "M4 12h12M11 7l5 5-5 5M19 6v12",
	thorn_r: "M12 3v12M8 9h8M6 19h12l-6-4-6 4z",
	raven_q: "M5 19L19 5M13 5h6v6",
	raven_w: "M6 18L18 6M6 6l12 12",
	raven_e: "M4 14l6-6 4 4 6-6",
	raven_r: "M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7l3-7z",
	kaelin_q: "M18 4L6 16l2 2 12-12-2-2zM5 19l3-1-2-2-1 3z",
	kaelin_w: "M4 17c4-8 12-8 16 0M16 13l4 4-5 1",
	kaelin_e: "M12 4a8 8 0 1 0 8 8c-4 1-7-2-8-8z",
	kaelin_r: "M12 3l8 9-8 9-8-9 8-9zm0 5v8",
	gromgar_q: "M7 5h10v6H7V5zm5 6v9",
	gromgar_w: "M12 4a8 8 0 1 1-5.6 13.7M12 8a4 4 0 1 1-2.8 6.8",
	gromgar_e: "M3 12h14M13 6l6 6-6 6M3 8v8",
	gromgar_r: "M13 2L4 14h7l-2 8 11-12h-7l0-8z",
	solaris_q: "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 4v6M9 12h6",
	solaris_w: "M4 16c4-6 12-6 16 0M12 4l2 4-2 2-2-2 2-4z",
	solaris_e:
		"M12 4l2.5 5 5.5.8-4 3.9.9 5.5L12 16.5 7.1 19.2 8 13.7 4 9.8l5.5-.8L12 4z",
	solaris_r: "M3 12h18M6 8h12M6 16h12",
	morvena_q: "M12 5a7 7 0 1 0 0 14M12 9a3 3 0 1 0 0 6",
	morvena_w: "M12 3c4 4 7 7 7 11a7 7 0 0 1-14 0c0-4 3-7 7-11z",
	morvena_e: "M5 12h14M12 5l7 7-7 7M5 5v14",
	morvena_r: "M12 3a9 9 0 1 1-6.4 15.4M12 7a5 5 0 1 1-3.5 8.5",
	veyra_q: "M5 19L19 5M10 19l9-9M5 14l9-9",
	veyra_w: "M12 3v18M3 12h18M7 7l10 10",
	veyra_e: "M19 12H5M10 7l-5 5 5 5M19 8v8",
	veyra_r: "M3 12h15M13 6l8 6-8 6M7 9l-3 3 3 3",
	zir_q: "M4 15l14-7-2 5 4 2-16 0z",
	zir_w: "M12 4l3 8-3 8-3-8 3-8zm-6 8h12",
	zir_e: "M4 16l6-6-3-3h9v9l-3-3-6 6",
	zir_r: "M4 7h16M4 12h16M4 17h12",
	bastion_q: "M12 4v14M7 13a5 5 0 0 0 10 0M9 4h6",
	bastion_w: "M12 3l8 4v6c0 4-3.5 7-8 8-4.5-1-8-4-8-8V7l8-4zm-4 9h8",
	bastion_e: "M4 6h8l8 6-8 6H4V6z",
	bastion_r: "M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5",
	lira_q: "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0-2v4",
	lira_w: "M12 6v12M6 12h12M8 8l8 8",
	lira_e: "M6 6l12 12M18 6L6 18M12 4v16",
	lira_r: "M4 14c3-6 5-6 8 0s5 6 8 0M4 8c3-4 5-4 8 0s5 4 8 0",
};

export function createAbilityIcon(
	specId: string,
	slot: AbilitySlot,
	size = 24,
): SVGSVGElement {
	const spec = getChampionSpec(specId);
	const key = `${specId}_${slot}`;
	const pathD = ABILITY_PATHS[key] ?? "M12 5v14M5 12h14";

	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("width", String(size));
	svg.setAttribute("height", String(size));
	svg.setAttribute("fill", "none");
	svg.setAttribute("aria-hidden", "true");

	const bg = document.createElementNS(SVG_NS, "rect");
	bg.setAttribute("x", "1");
	bg.setAttribute("y", "1");
	bg.setAttribute("width", "22");
	bg.setAttribute("height", "22");
	bg.setAttribute("rx", "6");
	bg.setAttribute("fill", spec.colorPrimary);
	bg.setAttribute("fill-opacity", "0.26");
	bg.setAttribute("stroke", spec.colorAccent);
	bg.setAttribute("stroke-width", "1.2");
	svg.append(bg);

	const p = document.createElementNS(SVG_NS, "path");
	p.setAttribute("d", pathD);
	p.setAttribute("stroke", spec.colorAccent);
	p.setAttribute("stroke-width", "2");
	p.setAttribute("stroke-linecap", "round");
	p.setAttribute("stroke-linejoin", "round");
	svg.append(p);
	return svg;
}
