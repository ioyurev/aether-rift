import { renderRichText } from "./rich-text";

export function setTooltip(
	el: HTMLElement,
	title: string,
	body: string,
	meta = "",
): void {
	el.dataset.tipTitle = title;
	el.dataset.tipBody = body;
	el.dataset.tipMeta = meta;
}

export function installTooltipManager(): void {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return;
	}
	const supportsHover = window.matchMedia?.("(hover: hover)").matches ?? false;
	const tip = document.createElement("div");
	tip.className = "ui-tooltip";
	tip.hidden = true;
	const titleEl = document.createElement("div");
	titleEl.className = "ui-tooltip-title";
	const metaEl = document.createElement("div");
	metaEl.className = "ui-tooltip-meta";
	const bodyEl = document.createElement("div");
	bodyEl.className = "ui-tooltip-body";
	tip.append(titleEl, metaEl, bodyEl);
	document.body.append(tip);

	let activeTarget: HTMLElement | null = null;

	const position = (rect: DOMRect): void => {
		tip.hidden = false;
		const tw = tip.offsetWidth || 220;
		const th = tip.offsetHeight || 72;
		const margin = 8;
		let left = rect.left + rect.width * 0.5 - tw * 0.5;
		left = Math.max(margin, Math.min(window.innerWidth - tw - margin, left));
		let top = rect.top - th - margin;
		if (top < margin) {
			top = Math.min(window.innerHeight - th - margin, rect.bottom + margin);
		}
		tip.style.left = `${Math.round(left)}px`;
		tip.style.top = `${Math.round(top)}px`;
	};

	const showFor = (target: HTMLElement): void => {
		const t = target.dataset.tipTitle;
		if (!t) {
			return;
		}
		activeTarget = target;
		titleEl.textContent = t;
		const meta = target.dataset.tipMeta ?? "";
		renderRichText(metaEl, meta);
		metaEl.hidden = meta.length === 0;
		renderRichText(bodyEl, target.dataset.tipBody ?? "");
		position(target.getBoundingClientRect());
	};

	let touchHideTimer: number | null = null;

	if (supportsHover) {
		document.addEventListener("pointerover", (e) => {
			if (e.pointerType === "touch") {
				return;
			}
			const el = (e.target as HTMLElement | null)?.closest(
				"[data-tip-title]",
			) as HTMLElement | null;
			if (el) {
				showFor(el);
			}
		});

		document.addEventListener("pointerout", (e) => {
			if (!activeTarget) {
				return;
			}
			const rel = e.relatedTarget as HTMLElement | null;
			if (rel && activeTarget.contains(rel)) {
				return;
			}
			if (
				(e.target as HTMLElement | null)?.closest("[data-tip-title]") ===
				activeTarget
			) {
				activeTarget = null;
				tip.hidden = true;
			}
		});
	}

	window.addEventListener("pointerdown", (e) => {
		if (touchHideTimer !== null) {
			window.clearTimeout(touchHideTimer);
			touchHideTimer = null;
		}
		if (e.pointerType === "touch") {
			const el = (e.target as HTMLElement | null)?.closest(
				"[data-tip-title]",
			) as HTMLElement | null;
			if (el) {
				showFor(el);
				touchHideTimer = window.setTimeout(() => {
					activeTarget = null;
					tip.hidden = true;
				}, 3500);
				return;
			}
		}
		activeTarget = null;
		tip.hidden = true;
	});
}
