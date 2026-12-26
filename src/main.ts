import "./styles.css";
import { RU_STRINGS, type UiStrings } from "./i18n/ru";

function createElement<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className?: string,
	textContent?: string,
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	if (className) {
		el.className = className;
	}
	if (textContent !== undefined) {
		el.textContent = textContent;
	}
	return el;
}

function mountShell(root: HTMLElement, strings: Readonly<UiStrings>): void {
	const shell = createElement("main", "shell");

	const header = createElement("header", "shell-header");
	header.append(
		createElement("h1", undefined, strings.appTitle),
		createElement("p", "tagline", strings.tagline),
	);

	const statusCard = createElement("section", "status-card");
	statusCard.append(
		createElement("h2", undefined, strings.statusHeading),
		createElement("p", undefined, strings.statusBody),
	);

	const actions = createElement("div", "actions");

	const enterBtn = createElement(
		"button",
		"btn btn-primary",
		strings.enterMatchDisabled,
	);
	enterBtn.type = "button";
	enterBtn.disabled = true;
	enterBtn.title = strings.enterMatchReason;

	const fullscreenBtn = createElement("button", "btn", strings.fullscreenEnter);
	fullscreenBtn.type = "button";

	const canFullscreen =
		typeof document.fullscreenEnabled === "boolean" &&
		document.fullscreenEnabled &&
		typeof document.documentElement.requestFullscreen === "function";

	if (!canFullscreen) {
		fullscreenBtn.disabled = true;
		fullscreenBtn.textContent = strings.fullscreenUnsupported;
	} else {
		const syncFullscreenLabel = (): void => {
			fullscreenBtn.textContent = document.fullscreenElement
				? strings.fullscreenExit
				: strings.fullscreenEnter;
		};

		fullscreenBtn.addEventListener("click", () => {
			if (document.fullscreenElement) {
				void document.exitFullscreen();
			} else {
				void document.documentElement.requestFullscreen();
			}
		});
		document.addEventListener("fullscreenchange", syncFullscreenLabel);
	}

	const guideSection = createElement("section", "guide");
	guideSection.hidden = true;
	guideSection.append(createElement("h2", undefined, strings.controlsHeading));

	const guideList = createElement("ul", "guide-list");
	for (const item of strings.controls) {
		const li = createElement("li");
		const strong = createElement("strong", undefined, `${item.label}: `);
		li.append(strong, document.createTextNode(item.detail));
		guideList.append(li);
	}

	guideSection.append(
		guideList,
		createElement("h2", undefined, strings.p2pHeading),
		createElement("p", undefined, strings.p2pSummary),
	);

	const guideBtn = createElement("button", "btn", strings.guideToggleShow);
	guideBtn.type = "button";
	guideBtn.setAttribute("aria-expanded", "false");
	guideBtn.addEventListener("click", () => {
		const nextHidden = !guideSection.hidden;
		guideSection.hidden = nextHidden;
		guideBtn.textContent = nextHidden
			? strings.guideToggleShow
			: strings.guideToggleHide;
		guideBtn.setAttribute("aria-expanded", String(!nextHidden));
	});

	actions.append(enterBtn, fullscreenBtn, guideBtn);

	const reasonLine = createElement("p", "hint-line", strings.enterMatchReason);

	shell.append(header, statusCard, actions, reasonLine, guideSection);

	const rotateOverlay = createElement("aside", "rotate-overlay");
	rotateOverlay.append(
		createElement("h2", undefined, strings.rotateTitle),
		createElement("p", undefined, strings.rotateHint),
	);

	root.replaceChildren(shell, rotateOverlay);
}

const appRoot = document.getElementById("app");
if (!appRoot) {
	throw new Error("Missing #app mount container");
}

mountShell(appRoot, RU_STRINGS);
