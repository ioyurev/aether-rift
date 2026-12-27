import type { GameAudio } from "./audio";

type UiMode = "auto" | "desktop" | "mobile";

export interface GameplaySettings {
	showDamageNumbers: boolean;
	aimCameraShift: boolean;
	simpleEffects: boolean;
	autoBuyRecall: boolean;
	uiMode: UiMode;
	nickname: string;
}

const GAMEPLAY_KEY = "aether_rift_gameplay_v1";

const DEFAULT_GAMEPLAY: GameplaySettings = {
	showDamageNumbers: true,
	aimCameraShift: true,
	simpleEffects: false,
	autoBuyRecall: true,
	uiMode: "auto",
	nickname: "",
};

export function resolveIsDesktopUi(mode: UiMode): boolean {
	if (mode === "desktop") {
		return true;
	}
	if (mode === "mobile") {
		return false;
	}
	if (typeof window === "undefined") {
		return false;
	}
	const fine = window.matchMedia?.("(pointer: fine)").matches ?? false;
	return fine && window.innerWidth >= 900;
}

export function loadGameplaySettings(): GameplaySettings {
	if (typeof window === "undefined") {
		return { ...DEFAULT_GAMEPLAY };
	}
	try {
		const raw = window.localStorage.getItem(GAMEPLAY_KEY);
		if (!raw) {
			return { ...DEFAULT_GAMEPLAY };
		}
		const parsed = JSON.parse(raw) as Partial<GameplaySettings>;
		return {
			showDamageNumbers:
				typeof parsed.showDamageNumbers === "boolean"
					? parsed.showDamageNumbers
					: DEFAULT_GAMEPLAY.showDamageNumbers,
			aimCameraShift:
				typeof parsed.aimCameraShift === "boolean"
					? parsed.aimCameraShift
					: DEFAULT_GAMEPLAY.aimCameraShift,
			simpleEffects:
				typeof parsed.simpleEffects === "boolean"
					? parsed.simpleEffects
					: DEFAULT_GAMEPLAY.simpleEffects,
			autoBuyRecall:
				typeof parsed.autoBuyRecall === "boolean"
					? parsed.autoBuyRecall
					: DEFAULT_GAMEPLAY.autoBuyRecall,
			uiMode:
				parsed.uiMode === "desktop" ||
				parsed.uiMode === "mobile" ||
				parsed.uiMode === "auto"
					? parsed.uiMode
					: DEFAULT_GAMEPLAY.uiMode,
			nickname:
				typeof parsed.nickname === "string"
					? parsed.nickname.trim().slice(0, 18)
					: "",
		};
	} catch {
		return { ...DEFAULT_GAMEPLAY };
	}
}

function saveGameplaySettings(s: GameplaySettings): void {
	if (typeof window === "undefined") {
		return;
	}
	try {
		window.localStorage.setItem(GAMEPLAY_KEY, JSON.stringify(s));
	} catch {
		// ignore quota or privacy mode errors
	}
}

export function createSettingsPanel(
	audio: GameAudio,
	gameplay: GameplaySettings,
	onGameplayChange: (next: GameplaySettings) => void,
): HTMLDivElement {
	const root = document.createElement("div");
	root.className = "settings-grid";
	const a = audio.getSettings();

	const makeCheck = (
		label: string,
		checked: boolean,
		onChange: (next: boolean) => void,
	): HTMLLabelElement => {
		const wrap = document.createElement("label");
		wrap.className = "audio-toggle";
		const input = document.createElement("input");
		input.type = "checkbox";
		input.name = label;
		input.checked = checked;
		input.addEventListener("change", () => {
			audio.unlock();
			onChange(input.checked);
		});
		const text = document.createElement("span");
		text.textContent = label;
		wrap.append(input, text);
		return wrap;
	};

	const audioBox = document.createElement("div");
	audioBox.className = "settings-group";
	const audioTitle = document.createElement("strong");
	audioTitle.textContent = "Звук";
	const volWrap = document.createElement("label");
	volWrap.className = "audio-volume";
	const volLabel = document.createElement("span");
	volLabel.textContent = `Громкость ${Math.round(a.volume * 100)} %`;
	const slider = document.createElement("input");
	slider.id = "audio-master-volume";
	slider.name = "masterVolume";
	slider.type = "range";
	slider.min = "0";
	slider.max = "100";
	slider.step = "5";
	slider.value = String(Math.round(a.volume * 100));
	slider.addEventListener("input", () => {
		audio.unlock();
		const pct = Number(slider.value);
		volLabel.textContent = `Громкость ${pct} %`;
		audio.updateSettings({ volume: pct / 100 });
	});
	volWrap.append(volLabel, slider);
	audioBox.append(
		audioTitle,
		makeCheck("Музыка", a.musicEnabled, (v) =>
			audio.updateSettings({ musicEnabled: v }),
		),
		makeCheck("Эффекты и джинглы", a.sfxEnabled, (v) =>
			audio.updateSettings({ sfxEnabled: v }),
		),
		makeCheck("Диктор (голос)", a.announcerEnabled, (v) =>
			audio.updateSettings({ announcerEnabled: v }),
		),
		volWrap,
	);

	const gpBox = document.createElement("div");
	gpBox.className = "settings-group";
	const gpTitle = document.createElement("strong");
	gpTitle.textContent = "Игра и графика";
	const patchGp = (patch: Partial<GameplaySettings>): void => {
		const next = { ...gameplay, ...patch };
		Object.assign(gameplay, next);
		saveGameplaySettings(next);
		onGameplayChange(next);
	};
	gpBox.append(
		gpTitle,
		makeCheck("Цифры урона и золота", gameplay.showDamageNumbers, (v) =>
			patchGp({ showDamageNumbers: v }),
		),
		makeCheck("Сдвиг камеры при прицеле", gameplay.aimCameraShift, (v) =>
			patchGp({ aimCameraShift: v }),
		),
		makeCheck("Упрощённые эффекты", gameplay.simpleEffects, (v) =>
			patchGp({ simpleEffects: v }),
		),
		makeCheck("Авто-покупка через Recall", gameplay.autoBuyRecall, (v) =>
			patchGp({ autoBuyRecall: v }),
		),
	);

	const modeRow = document.createElement("div");
	modeRow.className = "picker-row";
	const modeLbl = document.createElement("span");
	modeLbl.textContent = "Интерфейс:";
	modeRow.append(modeLbl);
	const modeBtns: Array<{ id: UiMode; el: HTMLButtonElement }> = [];
	const syncModeBtns = (): void => {
		for (const item of modeBtns) {
			item.el.classList.toggle("btn-primary", gameplay.uiMode === item.id);
		}
	};
	for (const opt of [
		{ id: "auto", label: "Авто" },
		{ id: "desktop", label: "ПК" },
		{ id: "mobile", label: "Смартфон" },
	] as const) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "btn btn-sm";
		b.textContent = opt.label;
		b.addEventListener("click", () => {
			patchGp({ uiMode: opt.id });
			syncModeBtns();
		});
		modeBtns.push({ id: opt.id, el: b });
		modeRow.append(b);
	}
	syncModeBtns();
	const nickRow = document.createElement("div");
	nickRow.className = "picker-row";
	const nickLbl = document.createElement("span");
	nickLbl.textContent = "Никнейм:";
	const nickInput = document.createElement("input");
	nickInput.type = "text";
	nickInput.name = "playerNickname";
	nickInput.className = "room-input room-chat-input";
	nickInput.maxLength = 18;
	nickInput.placeholder = "Ваш ник в бою";
	nickInput.value = gameplay.nickname;
	nickInput.addEventListener("input", () => {
		patchGp({ nickname: nickInput.value.trim().slice(0, 18) });
	});
	nickRow.append(nickLbl, nickInput);

	gpBox.append(nickRow, modeRow);

	root.append(audioBox, gpBox);
	return root;
}
