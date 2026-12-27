export type MusicMood = "off" | "lobby" | "lane" | "combat";

type JingleKind =
	| "match_start"
	| "first_blood"
	| "double_kill"
	| "triple_kill"
	| "quadra_kill"
	| "penta_kill"
	| "tower_destroyed"
	| "epic_taken"
	| "victory"
	| "defeat";

export interface AudioSettings {
	muted: boolean;
	musicEnabled: boolean;
	sfxEnabled: boolean;
	announcerEnabled: boolean;
	volume: number;
}

const STORAGE_KEY = "aether_rift_audio_v2";

const DEFAULT_SETTINGS: AudioSettings = {
	muted: false,
	musicEnabled: true,
	sfxEnabled: true,
	announcerEnabled: true,
	volume: 0.7,
};

const JINGLE_PRIORITY: Readonly<Record<JingleKind, number>> = {
	match_start: 3,
	tower_destroyed: 4,
	first_blood: 6,
	epic_taken: 6,
	double_kill: 7,
	triple_kill: 8,
	quadra_kill: 9,
	penta_kill: 10,
	victory: 10,
	defeat: 10,
};

const JINGLE_SPEECH: Readonly<Partial<Record<JingleKind, string>>> = {
	first_blood: "Первая кровь",
	double_kill: "Двойное убийство",
	triple_kill: "Тройное убийство",
	quadra_kill: "Четверное убийство",
	penta_kill: "Пента убийство",
	tower_destroyed: "Башня разрушена",
	epic_taken: "Эпический объект повержен",
	victory: "Победа",
	defeat: "Поражение",
};

const JINGLE_NOTES: Readonly<Record<JingleKind, readonly number[]>> = {
	match_start: [293.66, 369.99, 440.0, 587.33],
	first_blood: [220.0, 261.63, 329.63, 440.0],
	double_kill: [329.63, 392.0, 493.88],
	triple_kill: [349.23, 440.0, 523.25, 659.25],
	quadra_kill: [392.0, 493.88, 587.33, 783.99],
	penta_kill: [440.0, 554.37, 659.25, 880.0, 1108.73],
	tower_destroyed: [196.0, 146.83, 110.0],
	epic_taken: [220.0, 293.66, 392.0, 587.33],
	victory: [293.66, 369.99, 440.0, 587.33, 739.99],
	defeat: [293.66, 261.63, 220.0, 174.61],
};

// D minor pentatonic / Dorian ethereal palette
const LOBBY_PAD = [146.83, 220.0, 261.63];
const LANE_ARP = [
	293.66, 329.63, 349.23, 440.0, 349.23, 329.63, 261.63, 293.66,
];
const COMBAT_BASS = [73.42, 73.42, 87.31, 98.0];

function loadSettings(): AudioSettings {
	if (typeof window === "undefined") {
		return { ...DEFAULT_SETTINGS };
	}
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) {
			return { ...DEFAULT_SETTINGS };
		}
		const parsed = JSON.parse(raw) as Partial<AudioSettings>;
		return {
			muted:
				typeof parsed.muted === "boolean"
					? parsed.muted
					: DEFAULT_SETTINGS.muted,
			musicEnabled:
				typeof parsed.musicEnabled === "boolean"
					? parsed.musicEnabled
					: DEFAULT_SETTINGS.musicEnabled,
			sfxEnabled:
				typeof parsed.sfxEnabled === "boolean"
					? parsed.sfxEnabled
					: DEFAULT_SETTINGS.sfxEnabled,
			announcerEnabled:
				typeof parsed.announcerEnabled === "boolean"
					? parsed.announcerEnabled
					: DEFAULT_SETTINGS.announcerEnabled,
			volume:
				typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
					? Math.max(0, Math.min(1, parsed.volume))
					: DEFAULT_SETTINGS.volume,
		};
	} catch {
		return { ...DEFAULT_SETTINGS };
	}
}

export class GameAudio {
	private ctx: AudioContext | null = null;
	private masterGain: GainNode | null = null;
	private musicGain: GainNode | null = null;
	private sfxGain: GainNode | null = null;
	private settings: AudioSettings = loadSettings();
	private mood: MusicMood = "off";
	private musicTimer: number | null = null;
	private step = 0;
	private activeJinglePriority = 0;
	private jingleUntilMs = 0;
	private hidden = false;
	private visibilityBound = false;

	getSettings(): AudioSettings {
		return { ...this.settings };
	}

	updateSettings(patch: Partial<AudioSettings>): AudioSettings {
		const nextVolume =
			patch.volume !== undefined && Number.isFinite(patch.volume)
				? Math.max(0, Math.min(1, patch.volume))
				: this.settings.volume;
		this.settings = {
			...this.settings,
			...patch,
			volume: nextVolume,
		};
		this.persistSettings();
		this.syncGains();
		return this.getSettings();
	}

	private persistSettings(): void {
		if (typeof window === "undefined") {
			return;
		}
		try {
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
		} catch {
			// ignore storage quota or privacy mode errors
		}
	}

	unlock(): void {
		if (typeof window === "undefined") {
			return;
		}
		if (!this.visibilityBound && typeof document !== "undefined") {
			this.visibilityBound = true;
			document.addEventListener("visibilitychange", () => {
				this.hidden = document.hidden;
				this.syncGains();
			});
		}
		if (!this.ctx) {
			const Ctor = window.AudioContext;
			if (!Ctor) {
				return;
			}
			this.ctx = new Ctor();
			this.masterGain = this.ctx.createGain();
			this.musicGain = this.ctx.createGain();
			this.sfxGain = this.ctx.createGain();
			this.musicGain.connect(this.masterGain);
			this.sfxGain.connect(this.masterGain);
			this.masterGain.connect(this.ctx.destination);
			this.syncGains();
			this.startMusicLoop();
		}
		if (this.ctx.state === "suspended" && !this.hidden) {
			void this.ctx.resume();
		}
	}

	isMuted(): boolean {
		return this.settings.muted;
	}

	toggleMute(): boolean {
		this.updateSettings({ muted: !this.settings.muted });
		return this.settings.muted;
	}

	setMusicMood(next: MusicMood): void {
		this.mood = next;
		this.syncGains();
	}

	private syncGains(): void {
		if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) {
			return;
		}
		const now = this.ctx.currentTime;
		const masterTarget =
			this.settings.muted || this.hidden ? 0 : this.settings.volume;
		this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.04);
		const ducked = Date.now() < this.jingleUntilMs ? 0.35 : 1.0;
		const musicTarget =
			this.settings.musicEnabled && this.mood !== "off" ? 0.22 * ducked : 0;
		this.musicGain.gain.setTargetAtTime(musicTarget, now, 0.12);
		this.sfxGain.gain.setTargetAtTime(
			this.settings.sfxEnabled ? 1.0 : 0,
			now,
			0.03,
		);
	}

	private startMusicLoop(): void {
		if (typeof window === "undefined" || this.musicTimer !== null) {
			return;
		}
		this.musicTimer = window.setInterval(() => {
			if (
				!this.ctx ||
				!this.musicGain ||
				this.ctx.state !== "running" ||
				this.hidden ||
				this.settings.muted ||
				!this.settings.musicEnabled ||
				this.mood === "off"
			) {
				return;
			}
			const s = this.step;
			this.step += 1;

			if (s % 16 === 0) {
				for (const f of LOBBY_PAD) {
					this.noteOnNode(this.musicGain, f, f, 3.6, 0.09, "sine");
				}
			}
			if (this.mood === "lobby") {
				if (s % 8 === 4) {
					const note = LANE_ARP[(s / 8) % LANE_ARP.length] ?? 293.66;
					this.noteOnNode(
						this.musicGain,
						note * 2,
						note * 2,
						0.85,
						0.05,
						"sine",
					);
				}
				return;
			}
			const arp = LANE_ARP[s % LANE_ARP.length] ?? 293.66;
			this.noteOnNode(
				this.musicGain,
				arp,
				arp,
				this.mood === "combat" ? 0.22 : 0.3,
				this.mood === "combat" ? 0.08 : 0.055,
				this.mood === "combat" ? "triangle" : "sine",
			);
			if (this.mood === "combat" && s % 2 === 0) {
				const bass = COMBAT_BASS[(s / 2) % COMBAT_BASS.length] ?? 73.42;
				this.noteOnNode(
					this.musicGain,
					bass,
					bass * 0.96,
					0.28,
					0.16,
					"sawtooth",
				);
				this.noteOnNode(this.musicGain, 110, 42, 0.11, 0.14, "sine");
			}
		}, 260);
	}

	private noteOnNode(
		target: AudioNode,
		freq: number,
		endFreq: number,
		dur: number,
		gainPeak: number,
		type: OscillatorType,
		delay = 0,
	): void {
		const ctx = this.ctx;
		if (ctx?.state !== "running") {
			return;
		}
		const start = ctx.currentTime + delay;
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = type;
		osc.frequency.setValueAtTime(freq, start);
		if (endFreq !== freq) {
			osc.frequency.exponentialRampToValueAtTime(
				Math.max(40, endFreq),
				start + dur,
			);
		}
		gain.gain.setValueAtTime(0.0008, start);
		gain.gain.linearRampToValueAtTime(gainPeak, start + 0.015);
		gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
		osc.connect(gain);
		gain.connect(target);
		osc.start(start);
		osc.stop(start + dur + 0.03);
	}

	private spatialGainAndPan(
		dx: number,
		dy: number,
	): { vol: number; pan: number } {
		const d = Math.hypot(dx, dy);
		const maxDist = 1400;
		if (d >= maxDist) {
			return { vol: 0, pan: 0 };
		}
		const vol = Math.max(0, 1 - d / maxDist);
		const pan = Math.max(-1, Math.min(1, dx / 750));
		return { vol: vol * vol, pan };
	}

	private toneAt(
		freq: number,
		endFreq: number,
		dur: number,
		gainPeak: number,
		type: OscillatorType,
		dx: number,
		dy: number,
	): void {
		const ctx = this.ctx;
		if (
			!ctx ||
			!this.sfxGain ||
			!this.settings.sfxEnabled ||
			this.settings.muted ||
			this.hidden
		) {
			return;
		}
		const { vol, pan } = this.spatialGainAndPan(dx, dy);
		if (vol <= 0.02) {
			return;
		}
		if (typeof ctx.createStereoPanner === "function") {
			const panner = ctx.createStereoPanner();
			panner.pan.setValueAtTime(pan, ctx.currentTime);
			panner.connect(this.sfxGain);
			this.noteOnNode(panner, freq, endFreq, dur, gainPeak * vol, type);
			window.setTimeout(
				() => panner.disconnect(),
				Math.ceil((dur + 0.1) * 1000),
			);
		} else {
			this.noteOnNode(this.sfxGain, freq, endFreq, dur, gainPeak * vol, type);
		}
	}

	playAttack(isMelee: boolean, dx = 0, dy = 0): void {
		this.toneAt(
			isMelee ? 190 : 520,
			isMelee ? 85 : 260,
			0.08,
			0.045,
			isMelee ? "triangle" : "sine",
			dx,
			dy,
		);
	}

	playCast(dx = 0, dy = 0): void {
		this.toneAt(360, 680, 0.14, 0.055, "sine", dx, dy);
	}

	playPing(dx = 0, dy = 0): void {
		this.toneAt(760, 980, 0.11, 0.05, "sine", dx, dy);
	}

	playJingle(kind: JingleKind): void {
		const priority = JINGLE_PRIORITY[kind];
		const nowMs = Date.now();
		if (nowMs < this.jingleUntilMs && priority < this.activeJinglePriority) {
			return;
		}
		this.activeJinglePriority = priority;
		this.jingleUntilMs = nowMs + 1400;
		this.syncGains();

		if (
			this.sfxGain &&
			this.settings.sfxEnabled &&
			!this.settings.muted &&
			!this.hidden
		) {
			const notes = JINGLE_NOTES[kind];
			for (let i = 0; i < notes.length; i += 1) {
				const f = notes[i] ?? 440;
				const isLast = i === notes.length - 1;
				this.noteOnNode(
					this.sfxGain,
					f,
					f,
					isLast ? 0.55 : 0.22,
					kind === "victory" || kind === "defeat" ? 0.09 : 0.07,
					kind === "defeat" || kind === "tower_destroyed"
						? "sawtooth"
						: "triangle",
					i * 0.13,
				);
			}
		}

		if (
			this.settings.announcerEnabled &&
			!this.settings.muted &&
			!this.hidden &&
			typeof window !== "undefined" &&
			"speechSynthesis" in window
		) {
			const phrase = JINGLE_SPEECH[kind];
			if (phrase) {
				try {
					window.speechSynthesis.cancel();
					const u = new SpeechSynthesisUtterance(phrase);
					u.lang = "ru-RU";
					u.volume = this.settings.volume;
					u.rate = 1.05;
					window.speechSynthesis.speak(u);
				} catch {
					// ignore unavailable speech synthesis voice
				}
			}
		}

		if (typeof window !== "undefined") {
			window.setTimeout(() => {
				if (Date.now() >= this.jingleUntilMs) {
					this.activeJinglePriority = 0;
					this.syncGains();
				}
			}, 1450);
		}
	}
}
