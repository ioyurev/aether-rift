import type { SignalKind } from "../core/pings";

const SVG_NS = "http://www.w3.org/2000/svg";

interface RadialOption {
	readonly kind: SignalKind;
	readonly label: string;
	readonly text: string;
	readonly color: string;
}

const OPTIONS: readonly RadialOption[] = [
	{ kind: "engage", label: "Атака", text: "В атаку!", color: "#ff7b54" },
	{
		kind: "objective",
		label: "Дракон",
		text: "Собираемся на Дракона!",
		color: "#f2c96b",
	},
	{ kind: "push", label: "Пушим", text: "Пушим линию!", color: "#5ce8a6" },
	{
		kind: "on_my_way",
		label: "В пути",
		text: "Иду на помощь!",
		color: "#6bc4ff",
	},
	{ kind: "help", label: "Помощь", text: "Нужна помощь!", color: "#cfa8ff" },
	{
		kind: "danger",
		label: "Опасно",
		text: "Опасность, отходим!",
		color: "#ff6b74",
	},
];

function wedgePath(
	cx: number,
	cy: number,
	rIn: number,
	rOut: number,
	a0: number,
	a1: number,
): string {
	const x1 = cx + Math.cos(a0) * rOut;
	const y1 = cy + Math.sin(a0) * rOut;
	const x2 = cx + Math.cos(a1) * rOut;
	const y2 = cy + Math.sin(a1) * rOut;
	const x3 = cx + Math.cos(a1) * rIn;
	const y3 = cy + Math.sin(a1) * rIn;
	const x4 = cx + Math.cos(a0) * rIn;
	const y4 = cy + Math.sin(a0) * rIn;
	return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${rOut} ${rOut} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${rIn} ${rIn} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;
}

export class RadialPingMenu {
	readonly root: HTMLDivElement;
	private active = false;
	private selectedIdx: number | null = null;
	private readonly wedges: SVGPathElement[] = [];
	private readonly onSelect: (kind: SignalKind, text: string) => void;

	constructor(onSelect: (kind: SignalKind, text: string) => void) {
		this.onSelect = onSelect;
		this.root = document.createElement("div");
		this.root.className = "radial-wheel";
		this.root.hidden = true;

		const size = 236;
		const cx = size / 2;
		const cy = size / 2;
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
		svg.setAttribute("width", String(size));
		svg.setAttribute("height", String(size));

		const step = (Math.PI * 2) / OPTIONS.length;
		for (let i = 0; i < OPTIONS.length; i += 1) {
			const opt = OPTIONS[i];
			if (!opt) {
				continue;
			}
			const a0 = i * step - Math.PI / 2 - step / 2;
			const a1 = a0 + step;
			const mid = (a0 + a1) / 2;

			const p = document.createElementNS(SVG_NS, "path");
			p.setAttribute("d", wedgePath(cx, cy, 32, 112, a0, a1));
			p.setAttribute("fill", "rgba(14, 22, 34, 0.92)");
			p.setAttribute("stroke", "#425975");
			p.setAttribute("stroke-width", "2");
			this.wedges.push(p);
			svg.append(p);

			const txt = document.createElementNS(SVG_NS, "text");
			txt.setAttribute("x", String(Math.round(cx + Math.cos(mid) * 74)));
			txt.setAttribute("y", String(Math.round(cy + Math.sin(mid) * 74 + 4)));
			txt.setAttribute("text-anchor", "middle");
			txt.setAttribute("fill", opt.color);
			txt.setAttribute("font-size", "12");
			txt.setAttribute("font-weight", "700");
			txt.textContent = opt.label;
			svg.append(txt);
		}

		const center = document.createElementNS(SVG_NS, "circle");
		center.setAttribute("cx", String(cx));
		center.setAttribute("cy", String(cy));
		center.setAttribute("r", "28");
		center.setAttribute("fill", "rgba(10, 15, 24, 0.95)");
		center.setAttribute("stroke", "#8fa3bd");
		center.setAttribute("stroke-width", "2");
		const xMark = document.createElementNS(SVG_NS, "text");
		xMark.setAttribute("x", String(cx));
		xMark.setAttribute("y", String(cy + 6));
		xMark.setAttribute("text-anchor", "middle");
		xMark.setAttribute("fill", "#eef6ff");
		xMark.setAttribute("font-size", "18");
		xMark.textContent = "×";
		svg.append(center, xMark);

		this.root.append(svg);
	}

	open(): void {
		this.active = true;
		this.selectedIdx = null;
		this.root.hidden = false;
		this.syncHighlight();
	}

	updatePointer(clientX: number, clientY: number): void {
		if (!this.active) {
			return;
		}
		const cx = window.innerWidth * 0.5;
		const cy = window.innerHeight * 0.5;
		const dx = clientX - cx;
		const dy = clientY - cy;
		if (Math.hypot(dx, dy) < 28) {
			this.selectedIdx = null;
			this.syncHighlight();
			return;
		}
		let angle = Math.atan2(dy, dx) + Math.PI / 2;
		if (angle < 0) {
			angle += Math.PI * 2;
		}
		const step = (Math.PI * 2) / OPTIONS.length;
		this.selectedIdx = Math.floor((angle + step * 0.5) / step) % OPTIONS.length;
		this.syncHighlight();
	}

	commit(): void {
		if (!this.active) {
			return;
		}
		const pick =
			this.selectedIdx !== null ? OPTIONS[this.selectedIdx] : undefined;
		this.active = false;
		this.selectedIdx = null;
		this.root.hidden = true;
		if (pick) {
			this.onSelect(pick.kind, pick.text);
		}
	}

	isOpen(): boolean {
		return this.active;
	}

	private syncHighlight(): void {
		for (let i = 0; i < this.wedges.length; i += 1) {
			const w = this.wedges[i];
			const opt = OPTIONS[i];
			if (!w || !opt) {
				continue;
			}
			const sel = this.selectedIdx === i;
			w.setAttribute(
				"fill",
				sel ? "rgba(38, 68, 102, 0.96)" : "rgba(14, 22, 34, 0.92)",
			);
			w.setAttribute("stroke", sel ? opt.color : "#425975");
		}
	}
}
