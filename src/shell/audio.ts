export class GameAudio {
	private ctx: AudioContext | null = null;
	private muted = false;

	unlock(): void {
		if (typeof window === "undefined" || this.ctx) {
			return;
		}
		const Ctor = window.AudioContext;
		if (!Ctor) {
			return;
		}
		this.ctx = new Ctor();
		if (this.ctx.state === "suspended") {
			void this.ctx.resume();
		}
	}

	isMuted(): boolean {
		return this.muted;
	}

	toggleMute(): boolean {
		this.muted = !this.muted;
		return this.muted;
	}

	private tone(
		freq: number,
		endFreq: number,
		dur: number,
		gainPeak: number,
		type: OscillatorType,
	): void {
		if (this.muted || !this.ctx || this.ctx.state !== "running") {
			return;
		}
		const now = this.ctx.currentTime;
		const osc = this.ctx.createOscillator();
		const gain = this.ctx.createGain();
		osc.type = type;
		osc.frequency.setValueAtTime(freq, now);
		osc.frequency.exponentialRampToValueAtTime(
			Math.max(40, endFreq),
			now + dur,
		);
		gain.gain.setValueAtTime(0.001, now);
		gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
		gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
		osc.connect(gain);
		gain.connect(this.ctx.destination);
		osc.start(now);
		osc.stop(now + dur + 0.02);
	}

	playAttack(isMelee: boolean): void {
		this.tone(
			isMelee ? 190 : 520,
			isMelee ? 85 : 260,
			0.08,
			0.04,
			isMelee ? "triangle" : "sine",
		);
	}

	playCast(): void {
		this.tone(360, 680, 0.14, 0.05, "sine");
	}

	playKill(): void {
		this.tone(440, 880, 0.28, 0.07, "triangle");
	}

	playPing(): void {
		this.tone(760, 980, 0.11, 0.045, "sine");
	}
}
