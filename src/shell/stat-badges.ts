interface StatChipDef {
	readonly icon: string;
	readonly label: string;
	readonly value: string;
	readonly tone:
		| "hp"
		| "mana"
		| "ad"
		| "ap"
		| "armor"
		| "mr"
		| "speed"
		| "cd"
		| "gold";
}

export function createStatChips(items: readonly StatChipDef[]): HTMLDivElement {
	const wrap = document.createElement("div");
	wrap.className = "stat-chips-row";
	for (const item of items) {
		const chip = document.createElement("span");
		chip.className = `stat-chip is-${item.tone}`;
		const ic = document.createElement("span");
		ic.className = "stat-chip-ic";
		ic.textContent = item.icon;
		const txt = document.createElement("span");
		txt.textContent = item.label ? `${item.label} ${item.value}` : item.value;
		chip.append(ic, txt);
		wrap.append(chip);
	}
	return wrap;
}
