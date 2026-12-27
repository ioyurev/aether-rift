import type { SignalKind } from "../core/pings";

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

export class RadialPingMenu {
	readonly root: HTMLDivElement;
	private active = false;
	private selectedIdx: number | null = null;
	private readonly nodes: HTMLDivElement[] = [];
	private readonly onSelect: (kind: SignalKind, text: string) => void;

	constructor(onSelect: (kind: SignalKind, text: string) => void) {
		this.onSelect = onSelect;
		this.root = document.createElement("div");
		this.root.className = "radial-wheel";
		this.root.hidden = true;

		const center = document.createElement("div");
		center.className = "radial-center";
		center.textContent = "×";
		this.root.append(center);

		const radius = 92;
		for (let i = 0; i < OPTIONS.length; i += 1) {
			const opt = OPTIONS[i];
			if (!opt) {
				continue;
			}
			const angle = (i * Math.PI * 2) / OPTIONS.length - Math.PI / 2;
			const node = document.createElement("div");
			node.className = "radial-item";
			node.textContent = opt.label;
			node.style.borderColor = opt.color;
			node.style.transform = `translate(${Math.round(Math.cos(angle) * radius)}px, ${Math.round(Math.sin(angle) * radius)}px)`;
			this.nodes.push(node);
			this.root.append(node);
		}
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
		for (let i = 0; i < this.nodes.length; i += 1) {
			this.nodes[i]?.classList.toggle("is-selected", this.selectedIdx === i);
		}
	}
}
