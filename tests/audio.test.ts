import { describe, expect, it } from "vitest";
import { GameAudio } from "../src/shell/audio";

describe("GameAudio settings and headless safety", () => {
	it("clamps volume, toggles mute/announcer safely without AudioContext", () => {
		const audio = new GameAudio();
		expect(audio.getSettings().announcerEnabled).toBe(false);
		expect(audio.getSettings().musicEnabled).toBe(true);
		expect(audio.toggleMute()).toBe(true);
		expect(
			audio.updateSettings({ volume: 2.5, announcerEnabled: true }).volume,
		).toBe(1);
		expect(audio.updateSettings({ volume: -1 }).volume).toBe(0);
		expect(audio.getSettings().announcerEnabled).toBe(true);
		audio.setMusicMood("combat");
		audio.playJingle("first_blood");
		audio.playAttack(true);
	});
});
