import type { GameAudio } from "./audio";

export function createAudioSettingsPanel(audio: GameAudio): HTMLDivElement {
	const box = document.createElement("div");
	box.className = "audio-settings";
	const settings = audio.getSettings();

	const makeToggle = (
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

	const volWrap = document.createElement("label");
	volWrap.className = "audio-volume";
	const volLabel = document.createElement("span");
	volLabel.textContent = `Громкость ${Math.round(settings.volume * 100)} %`;
	const slider = document.createElement("input");
	slider.type = "range";
	slider.min = "0";
	slider.max = "100";
	slider.step = "5";
	slider.value = String(Math.round(settings.volume * 100));
	slider.addEventListener("input", () => {
		audio.unlock();
		const pct = Number(slider.value);
		volLabel.textContent = `Громкость ${pct} %`;
		audio.updateSettings({ volume: pct / 100 });
	});
	volWrap.append(volLabel, slider);

	box.append(
		makeToggle("Музыка", settings.musicEnabled, (v) =>
			audio.updateSettings({ musicEnabled: v }),
		),
		makeToggle("Эффекты и джинглы", settings.sfxEnabled, (v) =>
			audio.updateSettings({ sfxEnabled: v }),
		),
		makeToggle("Диктор (голос)", settings.announcerEnabled, (v) =>
			audio.updateSettings({ announcerEnabled: v }),
		),
		volWrap,
	);
	return box;
}
