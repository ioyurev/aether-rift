const RICH_TOKEN_RE =
	/((?:маг\.\s*урон|физ\.\s*урон|чист\w*\s+урон|урон\s+\d+|щит\w*(?:\s+\d+)?|лечен\w*(?:\s+\d+)?|лечит|исцеля\w*|макс\.\s*HP|HP|мана\s*\d*|КД\s*\d+(?:[,.]\d+)?\s*с?|оглуш\w*|замедл\w*|немот\w*|обездвиж\w*|корень|отбрасыв\w*|притягив\w*|Ctrl\+[QWER]|ПКМ|\b[QWERDFB]\b))/giu;

interface StyledMatch {
	readonly cls: string;
	readonly icon: string;
}

function classifyToken(tok: string): StyledMatch {
	const low = tok.toLowerCase();
	if (low.startsWith("маг")) {
		return { cls: "rt-ap", icon: "✦ " };
	}
	if (low.startsWith("чист")) {
		return { cls: "rt-true", icon: "◈ " };
	}
	if (low.startsWith("физ") || low.startsWith("урон")) {
		return { cls: "rt-ad", icon: "⚔ " };
	}
	if (
		low.startsWith("щит") ||
		low.startsWith("леч") ||
		low.startsWith("исцел") ||
		low.includes("hp")
	) {
		return { cls: "rt-hp", icon: "♥ " };
	}
	if (low.startsWith("кд")) {
		return { cls: "rt-cd", icon: "⏱ " };
	}
	if (low.startsWith("мана")) {
		return { cls: "rt-mana", icon: "◆ " };
	}
	if (
		low.startsWith("оглуш") ||
		low.startsWith("замедл") ||
		low.startsWith("немот") ||
		low.startsWith("обездвиж") ||
		low.startsWith("корен") ||
		low.startsWith("отбрас") ||
		low.startsWith("притяг")
	) {
		return { cls: "rt-cc", icon: "⚡ " };
	}
	return { cls: "rt-key", icon: "" };
}

export function renderRichText(target: HTMLElement, text: string): void {
	const nodes: Node[] = [];
	let lastIdx = 0;
	RICH_TOKEN_RE.lastIndex = 0;
	for (const match of text.matchAll(RICH_TOKEN_RE)) {
		const idx = match.index ?? 0;
		if (idx > lastIdx) {
			nodes.push(document.createTextNode(text.slice(lastIdx, idx)));
		}
		const token = match[0];
		const style = classifyToken(token);
		const span = document.createElement("span");
		span.className = `rt-tok ${style.cls}`;
		span.textContent = `${style.icon}${token}`;
		nodes.push(span);
		lastIdx = idx + token.length;
	}
	if (lastIdx < text.length) {
		nodes.push(document.createTextNode(text.slice(lastIdx)));
	}
	target.replaceChildren(...nodes);
}
