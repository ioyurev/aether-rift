import type { GameAudio } from "./audio";

export interface GameplaySettings {
	showDamageNumbers: boolean;
	aimCameraShift: boolean;
	simpleEffects: boolean;
	autoBuyRecall: boolean;
}

const GAMEPLAY_KEY = "aether_rift_gameplay_v1";

const DEFAULT_GAMEPLAY: GameplaySettings = {
	showDamageNumbers: true,
	aimCameraShift: true,
	simpleEffects: false,
	autoBuyRecall: true,
};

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

	root.append(audioBox, gpBox);
	return root;
}
