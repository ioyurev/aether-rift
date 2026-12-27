import { getChampionSpec } from "../core/champions";
import { EPIC_BUFF_NAMES, type WorldState } from "../core/jungle";
import {
	FOUNTAINS,
	JUNGLE_ANCHORS,
	LANE_WAYPOINTS,
	MAP_BUSHES,
	MAP_SIZE,
	MAP_WALLS,
	toClientCoords,
	toWorldCoords,
} from "../core/map";
import type { TeamSignal } from "../core/pings";
import type { ChampionState, GameState, Team, Vec2 } from "../core/types";
import {
	filterVisibleForTeam,
	isChampionVisibleToTeam,
	isInBush,
	isWardRevealedToTeam,
	type VisionState,
} from "../core/vision";
import {
	drawChampionMinimapPortrait,
	drawChampionUnit,
	drawJungleUnit,
	drawMinionUnit,
	drawTowerStructure,
} from "./draw-units";
import type { GameplaySettings } from "./settings-ui";

export interface AimPreview {
	readonly active: boolean;
	readonly dir: Vec2;
	readonly range: number;
	readonly radius: number;
	readonly cancelled: boolean;
	readonly shape?: "line" | "circle" | "cone";
	readonly distFactor?: number;
	readonly isWard?: boolean;
}

interface FloatingText {
	worldPos: Vec2;
	text: string;
	color: string;
	life: number;
	maxLife: number;
}

interface ClickMarker {
	worldPos: Vec2;
	life: number;
	maxLife: number;
}

interface Particle {
	worldPos: Vec2;
	vx: number;
	vy: number;
	color: string;
	life: number;
	maxLife: number;
}

export class ArenaRenderer {
	readonly canvas: HTMLCanvasElement;
	private readonly ctx: CanvasRenderingContext2D;
	private readonly staticMap: HTMLCanvasElement;
	private readonly fogCanvas: HTMLCanvasElement;
	private minimapSize = 124;
	private minimapCorner: "top-left" | "bottom-left" = "top-left";
	private readonly minimapPad = 10;
	private camClient: Vec2 = { x: 240, y: 3760 };
	private minimapPeek: Vec2 | null = null;
	private spectateId: string | null = null;
	private lastHp = new Map<string, number>();
	private lastGold = new Map<string, number>();
	private hitFlash = new Map<string, number>();
	private smoothPos = new Map<string, Vec2>();
	private animTime = 0;
	private shakeAmt = 0;
	private floats: FloatingText[] = [];
	private clickMarkers: ClickMarker[] = [];
	private particles: Particle[] = [];
	private width = 1280;
	private height = 720;

	constructor(canvas: HTMLCanvasElement) {
		this.canvas = canvas;
		const ctx = canvas.getContext("2d");
		if (!ctx) {
			throw new Error("Canvas 2D context unavailable");
		}
		this.ctx = ctx;
		this.staticMap = document.createElement("canvas");
		this.staticMap.width = 1024;
		this.staticMap.height = 1024;
		this.fogCanvas = document.createElement("canvas");
		this.fogCanvas.width = 512;
		this.fogCanvas.height = 512;
		this.bakeStaticMap();
		this.resize();
	}

	resize(): void {
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		this.width = Math.max(320, window.innerWidth);
		this.height = Math.max(240, window.innerHeight);
		this.canvas.width = Math.round(this.width * dpr);
		this.canvas.height = Math.round(this.height * dpr);
		this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	}

	private getZoom(): number {
		return Math.max(
			0.36,
			Math.min(0.68, Math.min(this.width / 1650, this.height / 900)),
		);
	}

	screenToWorld(clientX: number, clientY: number, viewerTeam: Team): Vec2 {
		const zoom = this.getZoom();
		const cx = this.camClient.x + (clientX - this.width * 0.5) / zoom;
		const cy = this.camClient.y + (clientY - this.height * 0.5) / zoom;
		return toWorldCoords({ x: cx, y: cy }, viewerTeam);
	}

	setMinimapPlacement(size: number, corner: "top-left" | "bottom-left"): void {
		this.minimapSize = size;
		this.minimapCorner = corner;
	}

	private getMinimapRect(): { x0: number; y0: number; s: number } {
		const s = this.minimapSize;
		const x0 = this.minimapPad;
		const y0 =
			this.minimapCorner === "bottom-left"
				? this.height - s - this.minimapPad
				: this.minimapPad;
		return { x0, y0, s };
	}

	tryMinimapPeek(clientX: number, clientY: number): boolean {
		const { x0, y0, s } = this.getMinimapRect();
		if (clientX < x0 || clientY < y0 || clientX > x0 + s || clientY > y0 + s) {
			return false;
		}
		this.minimapPeek = {
			x: ((clientX - x0) / s) * MAP_SIZE,
			y: ((clientY - y0) / s) * MAP_SIZE,
		};
		return true;
	}

	minimapToWorld(
		clientX: number,
		clientY: number,
		viewerTeam: Team,
	): Vec2 | null {
		const { x0, y0, s } = this.getMinimapRect();
		if (clientX < x0 || clientY < y0 || clientX > x0 + s || clientY > y0 + s) {
			return null;
		}
		return toWorldCoords(
			{
				x: ((clientX - x0) / s) * MAP_SIZE,
				y: ((clientY - y0) / s) * MAP_SIZE,
			},
			viewerTeam,
		);
	}

	clearMinimapPeek(): void {
		this.minimapPeek = null;
	}

	setSpectateTarget(id: string | null): void {
		this.spectateId = id;
	}

	getCameraClientPos(): Vec2 {
		return this.camClient;
	}

	renderMenuBackdrop(state: GameState, world: WorldState, dt: number): void {
		this.animTime += dt;
		const t = this.animTime * 0.14;
		this.camClient = {
			x: MAP_SIZE * 0.5 + Math.sin(t) * 620,
			y: MAP_SIZE * 0.5 + Math.cos(t * 0.8) * 520,
		};
		const ctx = this.ctx;
		const zoom = Math.max(
			0.42,
			Math.min(0.75, Math.min(this.width / 1500, this.height / 820)),
		);
		ctx.fillStyle = "#0b1018";
		ctx.fillRect(0, 0, this.width, this.height);
		ctx.save();
		ctx.translate(this.width * 0.5, this.height * 0.5);
		ctx.scale(zoom, zoom);
		ctx.translate(-this.camClient.x, -this.camClient.y);
		this.drawTerrainVectors(ctx);
		ctx.strokeStyle = `rgba(110, 232, 245, ${0.14 + 0.06 * Math.sin(this.animTime * 2.2)})`;
		ctx.lineWidth = 42;
		ctx.setLineDash([48, 86]);
		ctx.lineDashOffset = -this.animTime * 38;
		ctx.beginPath();
		ctx.moveTo(420, 420);
		ctx.lineTo(MAP_SIZE - 420, MAP_SIZE - 420);
		ctx.stroke();
		ctx.setLineDash([]);
		for (const fTeam of ["blue", "red"] as const) {
			const f = FOUNTAINS[fTeam];
			ctx.fillStyle =
				fTeam === "blue" ? "rgba(56, 152, 240, 0.2)" : "rgba(232, 86, 86, 0.2)";
			ctx.beginPath();
			ctx.arc(f.pos.x, f.pos.y, f.radius, 0, Math.PI * 2);
			ctx.fill();
		}
		for (const tw of state.towers) {
			drawTowerStructure(
				ctx,
				tw,
				tw.pos,
				tw.team === "blue",
				this.animTime,
				false,
			);
		}
		for (const jm of world.monsters) {
			drawJungleUnit(ctx, jm, jm.pos, this.animTime);
		}
		ctx.restore();
	}

	spawnClickMarker(worldPos: Vec2): void {
		this.clickMarkers.push({
			worldPos: { x: worldPos.x, y: worldPos.y },
			life: 0.45,
			maxLife: 0.45,
		});
	}

	private bakeStaticMap(): void {
		const mctx = this.staticMap.getContext("2d");
		if (!mctx) {
			return;
		}
		const scale = this.staticMap.width / MAP_SIZE;
		mctx.save();
		mctx.scale(scale, scale);
		this.drawTerrainVectors(mctx);
		mctx.restore();
	}

	private drawTerrainVectors(mctx: CanvasRenderingContext2D): void {
		mctx.fillStyle = "#101722";
		mctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

		// Deterministic slate terrain tiles across full MAP_SIZE
		const span = MAP_SIZE - 200;
		mctx.fillStyle = "#151f2d";
		for (let i = 0; i < 84; i += 1) {
			const px = ((i * 571) % span) + 100;
			const py = ((i * 937) % span) + 100;
			mctx.beginPath();
			mctx.arc(px, py, 90 + (i % 4) * 38, 0, Math.PI * 2);
			mctx.fill();
		}

		// Full river diagonal across MAP_SIZE
		mctx.strokeStyle = "rgba(38, 128, 160, 0.42)";
		mctx.lineWidth = 340;
		mctx.lineCap = "round";
		mctx.beginPath();
		mctx.moveTo(420, 420);
		mctx.lineTo(MAP_SIZE - 420, MAP_SIZE - 420);
		mctx.stroke();
		mctx.strokeStyle = "rgba(70, 186, 214, 0.2)";
		mctx.lineWidth = 140;
		mctx.stroke();

		// Stone lanes
		mctx.lineCap = "round";
		mctx.lineJoin = "round";
		for (const lane of ["top", "mid", "bot"] as const) {
			const pts = LANE_WAYPOINTS.blue[lane];
			mctx.strokeStyle = "#263142";
			mctx.lineWidth = 230;
			mctx.beginPath();
			pts.forEach((p, idx) => {
				if (idx === 0) {
					mctx.moveTo(p.x, p.y);
				} else {
					mctx.lineTo(p.x, p.y);
				}
			});
			mctx.stroke();
			mctx.strokeStyle = "#334257";
			mctx.lineWidth = 160;
			mctx.stroke();
		}

		// Walls with drop shadows
		for (const w of MAP_WALLS) {
			mctx.fillStyle = "rgba(4, 8, 14, 0.65)";
			mctx.fillRect(w.x + 18, w.y + 24, w.w, w.h);
			mctx.fillStyle = "#1c2635";
			mctx.fillRect(w.x, w.y, w.w, w.h);
			mctx.strokeStyle = "#354760";
			mctx.lineWidth = 10;
			mctx.strokeRect(w.x + 5, w.y + 5, w.w - 10, w.h - 10);
		}

		// Unique Dragon Pit & Void Lord Pit lairs
		for (const anchor of JUNGLE_ANCHORS) {
			if (anchor.kind === "dragon_pit") {
				mctx.save();
				mctx.translate(anchor.pos.x, anchor.pos.y);
				mctx.fillStyle = "rgba(86, 36, 24, 0.72)";
				mctx.beginPath();
				mctx.arc(0, 0, 260, 0, Math.PI * 2);
				mctx.fill();
				mctx.strokeStyle = "#f4a261";
				mctx.lineWidth = 14;
				mctx.beginPath();
				mctx.arc(0, 0, 235, 0.4, Math.PI * 1.9);
				mctx.stroke();
				mctx.strokeStyle = "rgba(255, 190, 92, 0.45)";
				mctx.lineWidth = 6;
				mctx.beginPath();
				mctx.arc(0, 0, 145, 0, Math.PI * 2);
				mctx.stroke();
				mctx.restore();
			} else if (anchor.kind === "void_pit") {
				mctx.save();
				mctx.translate(anchor.pos.x, anchor.pos.y);
				mctx.fillStyle = "rgba(52, 24, 82, 0.75)";
				mctx.beginPath();
				mctx.arc(0, 0, 260, 0, Math.PI * 2);
				mctx.fill();
				mctx.strokeStyle = "#b06bf5";
				mctx.lineWidth = 14;
				mctx.beginPath();
				mctx.arc(0, 0, 235, -Math.PI * 0.4, Math.PI * 1.1);
				mctx.stroke();
				mctx.strokeStyle = "rgba(202, 160, 255, 0.45)";
				mctx.lineWidth = 6;
				mctx.setLineDash([24, 18]);
				mctx.beginPath();
				mctx.arc(0, 0, 145, 0, Math.PI * 2);
				mctx.stroke();
				mctx.setLineDash([]);
				mctx.restore();
			}
		}

		// Bushes
		for (const b of MAP_BUSHES) {
			mctx.fillStyle = "rgba(32, 92, 76, 0.72)";
			mctx.beginPath();
			mctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
			mctx.fill();
			mctx.strokeStyle = "rgba(74, 178, 138, 0.45)";
			mctx.lineWidth = 6;
			mctx.stroke();
		}
	}

	private trackFeedback(
		state: GameState,
		vision: VisionState,
		viewerTeam: Team,
		dt: number,
	): void {
		for (const c of state.champions) {
			const visible = isChampionVisibleToTeam(
				state,
				vision,
				c,
				viewerTeam,
				MAP_BUSHES,
			);
			const prevHp = this.lastHp.get(c.id);
			if (visible && prevHp !== undefined && prevHp - c.hp >= 12) {
				const dmg = prevHp - c.hp;
				this.hitFlash.set(c.id, 0.14);
				if (dmg >= 140) {
					this.shakeAmt = Math.min(7, this.shakeAmt + 3.5);
				}
				this.floats.push({
					worldPos: {
						x: c.pos.x + (Math.random() - 0.5) * 18,
						y: c.pos.y - 36,
					},
					text: `-${Math.round(dmg)}`,
					color: dmg >= 140 ? "#ffe082" : "#ff8c7a",
					life: 0.75,
					maxLife: 0.75,
				});
				for (let i = 0; i < 4; i += 1) {
					const a = Math.random() * Math.PI * 2;
					const sp = 55 + Math.random() * 85;
					this.particles.push({
						worldPos: { x: c.pos.x, y: c.pos.y },
						vx: Math.cos(a) * sp,
						vy: Math.sin(a) * sp,
						color: dmg >= 140 ? "#ffe082" : "#ff9aa2",
						life: 0.32,
						maxLife: 0.32,
					});
				}
			}
			this.lastHp.set(c.id, c.hp);

			const prevGold = this.lastGold.get(c.id);
			if (
				c.team === viewerTeam &&
				prevGold !== undefined &&
				c.gold - prevGold >= 25
			) {
				this.floats.push({
					worldPos: { x: c.pos.x, y: c.pos.y - 48 },
					text: `+${Math.round(c.gold - prevGold)}g`,
					color: "#f2c96b",
					life: 0.9,
					maxLife: 0.9,
				});
			}
			this.lastGold.set(c.id, c.gold);
		}
		for (const f of this.floats) {
			f.life -= dt;
			f.worldPos = { x: f.worldPos.x, y: f.worldPos.y - 28 * dt };
		}
		this.floats = this.floats.filter((f) => f.life > 0);
	}

	private buildFogMask(
		state: GameState,
		vision: VisionState,
		viewerTeam: Team,
	): void {
		const fctx = this.fogCanvas.getContext("2d");
		if (!fctx) {
			return;
		}
		const size = this.fogCanvas.width;
		const k = size / MAP_SIZE;
		fctx.globalCompositeOperation = "source-over";
		fctx.clearRect(0, 0, size, size);
		fctx.fillStyle = "rgba(5, 9, 16, 0.62)";
		fctx.fillRect(0, 0, size, size);
		fctx.globalCompositeOperation = "destination-out";

		const punch = (worldPos: Vec2, radius: number): void => {
			const p = toClientCoords(worldPos, viewerTeam);
			const x = p.x * k;
			const y = p.y * k;
			const r = radius * k;
			const grad = fctx.createRadialGradient(x, y, r * 0.65, x, y, r);
			grad.addColorStop(0, "rgba(0,0,0,1)");
			grad.addColorStop(1, "rgba(0,0,0,0)");
			fctx.fillStyle = grad;
			fctx.beginPath();
			fctx.arc(x, y, r, 0, Math.PI * 2);
			fctx.fill();
		};

		for (const c of state.champions) {
			if (c.team === viewerTeam && c.deadTimer <= 0) {
				punch(c.pos, 680);
			}
		}
		for (const m of state.minions) {
			if (m.team === viewerTeam && m.hp > 0) {
				punch(m.pos, 380);
			}
		}
		for (const t of state.towers) {
			if (t.team === viewerTeam && !t.destroyed) {
				punch(t.pos, 520);
			}
		}
		for (const src of vision.extraSources) {
			if (src.team === viewerTeam && src.remaining > 0) {
				punch(src.pos, src.radius);
			}
		}
		for (const p of vision.pulses) {
			if (p.team === viewerTeam && p.remaining > 0) {
				punch(p.pos, p.radius);
			}
		}
		for (const w of vision.wards) {
			if (w.team === viewerTeam && w.remaining > 0) {
				punch(w.pos, w.radius);
			}
		}
		fctx.globalCompositeOperation = "source-over";
	}

	private getSmoothPos(id: string, target: Vec2, dt: number): Vec2 {
		const prev = this.smoothPos.get(id);
		if (!prev || Math.hypot(target.x - prev.x, target.y - prev.y) > 220) {
			const snap = { x: target.x, y: target.y };
			this.smoothPos.set(id, snap);
			return snap;
		}
		const alpha = Math.min(1, dt * 18);
		const next = {
			x: prev.x + (target.x - prev.x) * alpha,
			y: prev.y + (target.y - prev.y) * alpha,
		};
		this.smoothPos.set(id, next);
		return next;
	}

	render(
		state: GameState,
		world: WorldState,
		vision: VisionState,
		signals: readonly TeamSignal[],
		player: ChampionState,
		aim: AimPreview,
		showAttackRange: boolean,
		dt: number,
		settings: GameplaySettings,
		nicknames: Readonly<Record<string, string>> = {},
		lockedTargetId: string | null = null,
	): void {
		const viewerTeam = player.team;
		this.animTime += dt;
		if (settings.showDamageNumbers) {
			this.trackFeedback(state, vision, viewerTeam, dt);
		} else {
			this.floats = [];
		}
		const visible = filterVisibleForTeam(state, vision, viewerTeam, MAP_BUSHES);
		const visibleChampIds = new Set(visible.champions.map((c) => c.id));
		this.buildFogMask(state, vision, viewerTeam);

		const playerSmoothWorld = this.getSmoothPos(player.id, player.pos, dt);
		const spectateChamp =
			player.deadTimer > 0 && this.spectateId
				? state.champions.find(
						(c) =>
							c.id === this.spectateId &&
							c.team === player.team &&
							c.deadTimer <= 0,
					)
				: undefined;
		const camFocusWorld = spectateChamp
			? (this.smoothPos.get(spectateChamp.id) ?? spectateChamp.pos)
			: playerSmoothWorld;
		const targetCam = this.minimapPeek
			? this.minimapPeek
			: (() => {
					const base = toClientCoords(camFocusWorld, viewerTeam);
					if (
						!spectateChamp &&
						settings.aimCameraShift &&
						aim.active &&
						!aim.cancelled
					) {
						return { x: base.x + aim.dir.x * 110, y: base.y + aim.dir.y * 110 };
					}
					return base;
				})();

		const smooth = this.minimapPeek ? 0.35 : Math.min(1, dt * 14);
		this.camClient = {
			x: this.camClient.x + (targetCam.x - this.camClient.x) * smooth,
			y: this.camClient.y + (targetCam.y - this.camClient.y) * smooth,
		};

		for (const [id, rem] of this.hitFlash) {
			if (rem - dt <= 0) {
				this.hitFlash.delete(id);
			} else {
				this.hitFlash.set(id, rem - dt);
			}
		}
		for (const cm of this.clickMarkers) {
			cm.life -= dt;
		}
		this.clickMarkers = this.clickMarkers.filter((cm) => cm.life > 0);
		for (const pt of this.particles) {
			pt.life -= dt;
			pt.worldPos = {
				x: pt.worldPos.x + pt.vx * dt,
				y: pt.worldPos.y + pt.vy * dt,
			};
		}
		this.particles = this.particles.filter((pt) => pt.life > 0);
		this.shakeAmt = Math.max(0, this.shakeAmt - dt * 16);

		const ctx = this.ctx;
		const zoom = this.getZoom();
		ctx.fillStyle = "#0b1018";
		ctx.fillRect(0, 0, this.width, this.height);

		const sx = settings.simpleEffects
			? 0
			: (Math.random() - 0.5) * this.shakeAmt;
		const sy = settings.simpleEffects
			? 0
			: (Math.random() - 0.5) * this.shakeAmt;

		ctx.save();
		ctx.translate(this.width * 0.5 + sx, this.height * 0.5 + sy);
		ctx.scale(zoom, zoom);
		ctx.translate(-this.camClient.x, -this.camClient.y);

		// Render crisp native-DPR vector terrain (eliminates upscaled bitmap stair-stepping)
		ctx.save();
		if (viewerTeam === "red") {
			ctx.translate(MAP_SIZE, MAP_SIZE);
			ctx.rotate(Math.PI);
		}
		this.drawTerrainVectors(ctx);
		ctx.restore();

		// Decorated sanctuary fountains and base plazas (relative blue/red)
		for (const team of ["blue", "red"] as const) {
			const f = FOUNTAINS[team];
			const fp = toClientCoords(f.pos, viewerTeam);
			const isAlly = team === viewerTeam;
			const accent = isAlly ? "#5cc4ff" : "#ff7e88";
			ctx.save();
			ctx.translate(fp.x, fp.y);

			// Stepped octagonal stone courtyard
			ctx.fillStyle = "#192332";
			ctx.strokeStyle = isAlly
				? "rgba(92, 196, 255, 0.5)"
				: "rgba(255, 126, 136, 0.5)";
			ctx.lineWidth = 8;
			ctx.beginPath();
			for (let i = 0; i < 8; i += 1) {
				const a = (i * Math.PI * 2) / 8 + Math.PI / 8;
				const r = f.radius * 1.38;
				if (i === 0) {
					ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
				} else {
					ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
				}
			}
			ctx.closePath();
			ctx.fill();
			ctx.stroke();

			// Inner radiant ether basin
			const grad = ctx.createRadialGradient(0, 0, 18, 0, 0, f.radius);
			grad.addColorStop(
				0,
				isAlly ? "rgba(120, 224, 255, 0.55)" : "rgba(255, 120, 136, 0.5)",
			);
			grad.addColorStop(
				0.65,
				isAlly ? "rgba(42, 124, 200, 0.25)" : "rgba(196, 62, 74, 0.22)",
			);
			grad.addColorStop(1, "rgba(16, 24, 36, 0.05)");
			ctx.fillStyle = grad;
			ctx.beginPath();
			ctx.arc(0, 0, f.radius, 0, Math.PI * 2);
			ctx.fill();
			ctx.strokeStyle = accent;
			ctx.lineWidth = 7;
			ctx.stroke();

			// Rotating rune circle
			ctx.strokeStyle = isAlly
				? "rgba(166, 232, 255, 0.45)"
				: "rgba(255, 174, 182, 0.4)";
			ctx.lineWidth = 3;
			ctx.setLineDash([22, 18]);
			ctx.beginPath();
			ctx.arc(
				0,
				0,
				f.radius * 0.66,
				this.animTime * 0.25,
				this.animTime * 0.25 + Math.PI * 2,
			);
			ctx.stroke();
			ctx.setLineDash([]);

			// 4 crystal obelisks around sanctuary rim
			for (let i = 0; i < 4; i += 1) {
				const a = (i * Math.PI) / 2 + Math.PI / 4;
				const ox = Math.cos(a) * (f.radius * 1.12);
				const oy = Math.sin(a) * (f.radius * 1.12);
				ctx.fillStyle = "#223044";
				ctx.strokeStyle = accent;
				ctx.lineWidth = 3;
				ctx.beginPath();
				ctx.arc(ox, oy, 22, 0, Math.PI * 2);
				ctx.fill();
				ctx.stroke();
				ctx.fillStyle = "#f2f8ff";
				ctx.beginPath();
				ctx.arc(ox, oy, 7, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.restore();
		}

		// Subtle animated river shimmer across full MAP_SIZE
		if (!settings.simpleEffects) {
			ctx.strokeStyle = `rgba(110, 232, 245, ${0.12 + 0.06 * Math.sin(this.animTime * 2.4)})`;
			ctx.lineWidth = 42;
			ctx.setLineDash([48, 86]);
			ctx.lineDashOffset = -this.animTime * 40;
			ctx.beginPath();
			ctx.moveTo(420, 420);
			ctx.lineTo(MAP_SIZE - 420, MAP_SIZE - 420);
			ctx.stroke();
			ctx.setLineDash([]);
		}

		// Subtle planned route line and click-ripple markers
		if (player.path.length > 0 && player.deadTimer <= 0) {
			const pc = toClientCoords(playerSmoothWorld, viewerTeam);
			ctx.save();
			ctx.strokeStyle = "rgba(92, 232, 166, 0.42)";
			ctx.lineWidth = 2.5;
			ctx.setLineDash([8, 8]);
			ctx.beginPath();
			ctx.moveTo(pc.x, pc.y);
			for (const wp of player.path) {
				const cp = toClientCoords(wp, viewerTeam);
				ctx.lineTo(cp.x, cp.y);
			}
			ctx.stroke();
			ctx.restore();
		}
		for (const cm of this.clickMarkers) {
			const pr = 1 - cm.life / cm.maxLife;
			const cp = toClientCoords(cm.worldPos, viewerTeam);
			ctx.save();
			ctx.globalAlpha = Math.max(0, 1 - pr);
			ctx.strokeStyle = "#5ce8a6";
			ctx.lineWidth = 3;
			ctx.beginPath();
			ctx.arc(cp.x, cp.y, 10 + pr * 28, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();
		}

		// Player attack range cue while attacking (smoothed world position)
		if (showAttackRange && player.deadTimer <= 0) {
			const pc = toClientCoords(playerSmoothWorld, viewerTeam);
			ctx.save();
			ctx.strokeStyle = "rgba(180, 224, 255, 0.35)";
			ctx.lineWidth = 2.5;
			ctx.setLineDash([12, 10]);
			ctx.beginPath();
			ctx.arc(pc.x, pc.y, player.attackRange, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();
		}

		// Shape-aware aim indicator (line / circle / cone)
		if (aim.active) {
			const pc = toClientCoords(playerSmoothWorld, viewerTeam);
			const effRange = Math.max(90, aim.range);
			ctx.save();
			ctx.strokeStyle = aim.cancelled
				? "rgba(235, 92, 92, 0.75)"
				: "rgba(102, 217, 239, 0.85)";
			ctx.fillStyle = aim.cancelled
				? "rgba(235, 92, 92, 0.18)"
				: "rgba(102, 217, 239, 0.14)";
			ctx.lineWidth = 3;
			ctx.beginPath();
			ctx.arc(pc.x, pc.y, effRange, 0, Math.PI * 2);
			ctx.stroke();
			if (aim.shape === "circle") {
				const factor = aim.distFactor ?? 0.65;
				const cx =
					pc.x + aim.dir.x * (effRange * Math.max(0, Math.min(1, factor)));
				const cy =
					pc.y + aim.dir.y * (effRange * Math.max(0, Math.min(1, factor)));
				ctx.beginPath();
				ctx.arc(cx, cy, Math.max(55, aim.radius), 0, Math.PI * 2);
				ctx.fill();
				ctx.stroke();
				if (aim.isWard) {
					ctx.fillStyle = aim.cancelled ? "#ff6b74" : "#52d1dc";
					ctx.beginPath();
					ctx.arc(cx, cy, 12, 0, Math.PI * 2);
					ctx.fill();
					ctx.strokeStyle = "#ffffff";
					ctx.lineWidth = 2;
					ctx.stroke();
				}
			} else if (aim.shape === "cone") {
				const angle = Math.atan2(aim.dir.y, aim.dir.x);
				ctx.beginPath();
				ctx.moveTo(pc.x, pc.y);
				ctx.arc(pc.x, pc.y, effRange, angle - 0.62, angle + 0.62);
				ctx.closePath();
				ctx.fill();
				ctx.stroke();
			} else {
				const ex = pc.x + aim.dir.x * effRange;
				const ey = pc.y + aim.dir.y * effRange;
				ctx.beginPath();
				ctx.moveTo(pc.x, pc.y);
				ctx.lineTo(ex, ey);
				ctx.lineWidth = Math.max(12, aim.radius * 0.45);
				ctx.stroke();
			}
			ctx.restore();
		}

		// Towers, range rings & plating
		for (const t of state.towers) {
			if (t.destroyed) {
				continue;
			}
			const p = toClientCoords(t.pos, viewerTeam);
			const isAllyTower = t.team === viewerTeam;
			const playerInside =
				!isAllyTower &&
				Math.hypot(
					playerSmoothWorld.x - t.pos.x,
					playerSmoothWorld.y - t.pos.y,
				) <= t.attackRange;
			const targetingPlayer = !isAllyTower && t.targetId === player.id;

			// Visible tower attack range ring for all live towers
			ctx.save();
			ctx.beginPath();
			ctx.arc(p.x, p.y, t.attackRange, 0, Math.PI * 2);
			if (targetingPlayer) {
				const pulse = 0.55 + 0.35 * Math.sin(this.animTime * 12);
				ctx.fillStyle = `rgba(255, 68, 76, ${0.14 + 0.08 * pulse})`;
				ctx.fill();
				ctx.strokeStyle = `rgba(255, 92, 92, ${0.85})`;
				ctx.lineWidth = 4;
			} else if (playerInside) {
				ctx.fillStyle = "rgba(255, 118, 74, 0.11)";
				ctx.fill();
				ctx.strokeStyle = "rgba(255, 130, 82, 0.78)";
				ctx.lineWidth = 3;
			} else {
				ctx.strokeStyle = isAllyTower
					? "rgba(84, 184, 255, 0.28)"
					: "rgba(240, 104, 112, 0.36)";
				ctx.lineWidth = 2;
				ctx.setLineDash([14, 10]);
			}
			ctx.stroke();
			ctx.restore();

			drawTowerStructure(
				ctx,
				t,
				p,
				isAllyTower,
				this.animTime,
				state.time < 360,
			);
			if (t.targetId) {
				const target =
					state.champions.find(
						(c) => c.id === t.targetId && c.deadTimer <= 0,
					) ?? state.minions.find((m) => m.id === t.targetId);
				if (target) {
					const smoothT = this.smoothPos.get(target.id) ?? target.pos;
					const tp = toClientCoords(smoothT, viewerTeam);
					ctx.strokeStyle = targetingPlayer
						? "rgba(255, 68, 76, 0.95)"
						: "rgba(255, 110, 110, 0.72)";
					ctx.lineWidth = targetingPlayer ? 4.5 : 3;
					ctx.beginPath();
					ctx.moveTo(p.x, p.y);
					ctx.lineTo(tp.x, tp.y);
					ctx.stroke();
				}
			}
			this.drawBar(
				p.x,
				p.y - t.radius - 16,
				74,
				8,
				t.hp / t.maxHp,
				t.team === viewerTeam ? "#54b8ff" : "#f06870",
				"#090e14",
			);
		}

		// Minions with Wild Rift last-hit highlight (only visible enemies)
		for (const m of visible.minions) {
			const p = toClientCoords(this.getSmoothPos(m.id, m.pos, dt), viewerTeam);
			const isEnemy = m.team !== viewerTeam;
			const executable = isEnemy && m.hp <= player.ad;
			drawMinionUnit(ctx, m, p, isEnemy, executable);
			this.drawBar(
				p.x,
				p.y - m.radius - 10,
				34,
				5,
				m.hp / m.maxHp,
				executable ? "#ffe082" : isEnemy ? "#f06870" : "#54b8ff",
				"#090e14",
			);
		}

		// Jungle plants & monsters
		for (const pl of world.plants) {
			if (!pl.alive) {
				continue;
			}
			const p = toClientCoords(pl.pos, viewerTeam);
			ctx.fillStyle =
				pl.kind === "healing_fruit"
					? "#52d681"
					: pl.kind === "blast_cone"
						? "#f4a261"
						: "#62c6f2";
			ctx.beginPath();
			ctx.arc(p.x, p.y, 18, 0, Math.PI * 2);
			ctx.fill();
			ctx.strokeStyle = "#eef6ff";
			ctx.lineWidth = 2;
			ctx.stroke();
		}
		for (const jm of world.monsters) {
			if (!jm.alive) {
				continue;
			}
			const p = toClientCoords(
				this.getSmoothPos(jm.id, jm.pos, dt),
				viewerTeam,
			);
			drawJungleUnit(ctx, jm, p, this.animTime);
			this.drawBar(
				p.x,
				p.y - jm.radius - 12,
				58,
				6,
				jm.hp / jm.maxHp,
				"#d6a4ff",
				"#090e14",
			);
			ctx.font = "bold 12px sans-serif";
			ctx.textAlign = "center";
			ctx.fillStyle = "#e7efff";
			ctx.fillText(EPIC_BUFF_NAMES[jm.kind], p.x, p.y - jm.radius - 18);
		}

		// Attack FX (melee slash arc, ranged bolts, hit sparks)
		for (const fx of state.attackFx) {
			const progress = 1 - Math.max(0, fx.remaining / fx.maxLife);
			const alpha = Math.max(0, 1 - progress);
			const fp = toClientCoords(fx.from, viewerTeam);
			const tp = toClientCoords(fx.to, viewerTeam);
			const isAlly = fx.team === viewerTeam;
			ctx.save();
			ctx.globalAlpha = alpha;
			if (fx.kind === "slash") {
				const angle = Math.atan2(tp.y - fp.y, tp.x - fp.x);
				ctx.strokeStyle = isAlly ? "#9be7ff" : "#ff9aa2";
				ctx.lineWidth = 7 * (1 - progress * 0.5);
				ctx.beginPath();
				ctx.arc(tp.x, tp.y, 26 + progress * 14, angle - 0.9, angle + 0.9);
				ctx.stroke();
			} else {
				const bx = fp.x + (tp.x - fp.x) * progress;
				const by = fp.y + (tp.y - fp.y) * progress;
				ctx.strokeStyle = isAlly ? "#fff3b0" : "#ff8e96";
				ctx.lineWidth = 4;
				ctx.beginPath();
				ctx.moveTo(bx - (tp.x - fp.x) * 0.14, by - (tp.y - fp.y) * 0.14);
				ctx.lineTo(bx, by);
				ctx.stroke();
				ctx.fillStyle = isAlly ? "#ffe89a" : "#ff7b85";
				ctx.beginPath();
				ctx.arc(bx, by, 6, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.strokeStyle = isAlly ? "#ffffff" : "#ffc2c7";
			ctx.lineWidth = 2.5;
			ctx.beginPath();
			ctx.arc(tp.x, tp.y, 8 + progress * 16, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();
		}

		// Ability visual FX (arrow volleys, cleaves, dash trails, beams, spins, auras)
		for (const afx of state.abilityFx) {
			const progress = 1 - Math.max(0, afx.remaining / afx.maxLife);
			const alpha = Math.max(0, 1 - progress);
			const fp = toClientCoords(afx.from, viewerTeam);
			const tp = toClientCoords(afx.to, viewerTeam);
			const baseAngle = Math.atan2(tp.y - fp.y, tp.x - fp.x);
			ctx.save();
			ctx.globalAlpha = alpha;
			if (afx.kind === "volley") {
				const count = 7;
				const spread = 1.05;
				for (let i = 0; i < count; i += 1) {
					const a = baseAngle - spread * 0.5 + (spread * i) / (count - 1);
					const fly = afx.radius * (0.2 + 0.8 * progress);
					const tipX = fp.x + Math.cos(a) * fly;
					const tipY = fp.y + Math.sin(a) * fly;
					const tailX = fp.x + Math.cos(a) * Math.max(0, fly - 52);
					const tailY = fp.y + Math.sin(a) * Math.max(0, fly - 52);
					ctx.strokeStyle = afx.accent;
					ctx.lineWidth = 4;
					ctx.beginPath();
					ctx.moveTo(tailX, tailY);
					ctx.lineTo(tipX, tipY);
					ctx.stroke();
					ctx.fillStyle = "#ffffff";
					ctx.beginPath();
					ctx.arc(tipX, tipY, 4.5, 0, Math.PI * 2);
					ctx.fill();
				}
			} else if (afx.kind === "cleave") {
				ctx.fillStyle = afx.color;
				ctx.globalAlpha = alpha * 0.25;
				ctx.beginPath();
				ctx.arc(
					fp.x,
					fp.y,
					afx.radius * (0.5 + 0.5 * progress),
					0,
					Math.PI * 2,
				);
				ctx.fill();
				ctx.globalAlpha = alpha;
				ctx.strokeStyle = afx.accent;
				ctx.lineWidth = 7 * (1 - progress * 0.4);
				ctx.beginPath();
				ctx.arc(
					fp.x,
					fp.y,
					afx.radius * (0.45 + 0.55 * progress),
					baseAngle - 1.15,
					baseAngle + 1.15,
				);
				ctx.stroke();
			} else if (afx.kind === "dash_trail") {
				ctx.strokeStyle = afx.accent;
				ctx.lineWidth = afx.radius * 0.9 * (1 - progress * 0.6);
				ctx.lineCap = "round";
				ctx.beginPath();
				ctx.moveTo(fp.x, fp.y);
				ctx.lineTo(tp.x, tp.y);
				ctx.stroke();
			} else if (afx.kind === "bolt_beam") {
				ctx.strokeStyle = afx.accent;
				ctx.lineWidth = 9 * (1 - progress * 0.5);
				ctx.beginPath();
				ctx.moveTo(fp.x, fp.y);
				ctx.lineTo(tp.x, tp.y);
				ctx.stroke();
				ctx.strokeStyle = afx.color;
				ctx.lineWidth = 3;
				ctx.beginPath();
				ctx.arc(tp.x, tp.y, 16 + progress * 32, 0, Math.PI * 2);
				ctx.stroke();
			} else if (afx.kind === "spin_vortex") {
				ctx.strokeStyle = afx.accent;
				ctx.lineWidth = 5;
				ctx.beginPath();
				ctx.arc(
					fp.x,
					fp.y,
					afx.radius * (0.7 + 0.3 * progress),
					progress * Math.PI * 3,
					progress * Math.PI * 3 + Math.PI * 1.4,
				);
				ctx.stroke();
				ctx.strokeStyle = afx.color;
				ctx.lineWidth = 3;
				ctx.beginPath();
				ctx.arc(fp.x, fp.y, afx.radius * 0.65, 0, Math.PI * 2);
				ctx.stroke();
			} else {
				ctx.strokeStyle = afx.accent;
				ctx.lineWidth = 4;
				ctx.beginPath();
				ctx.arc(
					tp.x,
					tp.y,
					afx.radius * (0.45 + 0.55 * progress),
					0,
					Math.PI * 2,
				);
				ctx.stroke();
			}
			ctx.restore();
		}

		// Zones & projectiles
		for (const z of state.zones) {
			const p = toClientCoords(z.pos, viewerTeam);
			ctx.save();
			ctx.fillStyle = z.color ?? "rgba(242, 180, 90, 0.2)";
			ctx.globalAlpha = 0.22;
			ctx.beginPath();
			ctx.arc(p.x, p.y, z.radius, 0, Math.PI * 2);
			ctx.fill();
			ctx.globalAlpha = 0.9;
			ctx.strokeStyle = z.color ?? "#f2b45a";
			ctx.lineWidth = 3.5;
			ctx.stroke();
			ctx.restore();
		}
		for (const pr of state.projectiles) {
			const p = toClientCoords(
				this.getSmoothPos(pr.id, pr.pos, dt),
				viewerTeam,
			);
			const dirClient =
				viewerTeam === "red" ? { x: -pr.dir.x, y: -pr.dir.y } : pr.dir;
			const tailLen = Math.max(26, pr.width * 0.9);
			const col = pr.color ?? (pr.team === viewerTeam ? "#7be0ff" : "#ff8a92");
			ctx.save();
			ctx.strokeStyle = col;
			ctx.lineWidth = Math.max(6, pr.width * 0.32);
			ctx.lineCap = "round";
			ctx.beginPath();
			ctx.moveTo(p.x - dirClient.x * tailLen, p.y - dirClient.y * tailLen);
			ctx.lineTo(p.x, p.y);
			ctx.stroke();
			ctx.fillStyle = "#ffffff";
			ctx.beginPath();
			ctx.arc(p.x, p.y, Math.max(6, pr.width * 0.24), 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
		}

		// Team tactical pings on arena
		for (const sig of signals) {
			const p = toClientCoords(sig.pos, viewerTeam);
			const pulse = 18 + ((state.time * 42) % 44);
			ctx.save();
			ctx.strokeStyle =
				sig.kind === "danger" || sig.kind === "retreat" ? "#ff7b85" : "#ffe082";
			ctx.lineWidth = 4;
			ctx.beginPath();
			ctx.arc(p.x, p.y, pulse, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();
		}

		// Allied & exposed/visible enemy wards on arena
		for (const w of vision.wards) {
			if (w.remaining <= 0 || w.hp <= 0) {
				continue;
			}
			if (!isWardRevealedToTeam(state, vision, w, viewerTeam)) {
				continue;
			}
			const wp = toClientCoords(w.pos, viewerTeam);
			const isAlly = w.team === viewerTeam;
			const isControl = w.kind === "control_ward";
			ctx.save();
			ctx.fillStyle = isControl
				? isAlly
					? "#cfa8ff"
					: "#ff6b9d"
				: isAlly
					? "#52d1dc"
					: "#ff7b85";
			ctx.strokeStyle = w.disabledUntil > state.time ? "#7c8da3" : "#ffffff";
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(wp.x, wp.y, isControl ? 14 : 11, 0, Math.PI * 2);
			ctx.fill();
			ctx.stroke();
			this.drawBar(
				wp.x,
				wp.y - 19,
				26,
				4,
				w.hp / w.maxHp,
				isAlly ? "#7be0ff" : "#ff6b74",
				"#090e14",
			);
			ctx.restore();
		}
		for (const pu of vision.pulses) {
			if (pu.team === viewerTeam && pu.remaining > 0) {
				const pp = toClientCoords(pu.pos, viewerTeam);
				ctx.save();
				ctx.strokeStyle = "rgba(98, 224, 245, 0.55)";
				ctx.lineWidth = 3;
				ctx.setLineDash([16, 12]);
				ctx.beginPath();
				ctx.arc(
					pp.x,
					pp.y,
					pu.radius * (0.65 + 0.35 * Math.sin(this.animTime * 4)),
					0,
					Math.PI * 2,
				);
				ctx.stroke();
				ctx.restore();
			}
		}

		// Fog of war overlay (client-space aligned)
		ctx.drawImage(this.fogCanvas, 0, 0, MAP_SIZE, MAP_SIZE);

		// Champions (only visible enemies)
		for (const c of visible.champions) {
			if (c.deadTimer > 0) {
				continue;
			}
			const spec = getChampionSpec(c.specId);
			const smoothW =
				c.id === player.id
					? playerSmoothWorld
					: this.getSmoothPos(c.id, c.pos, dt);
			const p = toClientCoords(smoothW, viewerTeam);
			const isPlayer = c.id === player.id;
			const isAlly = c.team === viewerTeam;
			const inBush = Boolean(isInBush(c.pos, MAP_BUSHES));
			const f =
				viewerTeam === "red" ? { x: -c.facing.x, y: -c.facing.y } : c.facing;
			ctx.save();
			if (inBush) {
				ctx.globalAlpha = 0.56;
				ctx.strokeStyle = "rgba(86, 214, 152, 0.72)";
				ctx.lineWidth = 3;
				ctx.setLineDash([7, 5]);
				ctx.beginPath();
				ctx.arc(p.x, p.y, c.radius + 11, 0, Math.PI * 2);
				ctx.stroke();
				ctx.setLineDash([]);
			}
			drawChampionUnit(
				ctx,
				c,
				spec,
				p,
				f,
				isPlayer,
				isAlly,
				this.animTime,
				this.hitFlash.get(c.id) ?? 0,
			);
			ctx.restore();

			if (lockedTargetId === c.id) {
				ctx.save();
				ctx.strokeStyle = "#ff5c66";
				ctx.lineWidth = 3;
				ctx.beginPath();
				ctx.arc(p.x, p.y, c.radius + 11, 0, Math.PI * 2);
				ctx.stroke();
				ctx.restore();
			}
			this.drawBar(
				p.x,
				p.y - 44,
				60,
				7,
				c.hp / c.maxHp,
				c.team === viewerTeam ? "#4fd18b" : "#f06870",
				"#090e14",
			);
			this.drawBar(
				p.x,
				p.y - 36,
				60,
				4,
				c.mana / c.maxMana,
				"#4ea8de",
				"#090e14",
			);
			const nick = nicknames[c.id];
			const tagText = nick ? `${nick} · ${spec.name}` : spec.name;
			ctx.font = "bold 11px sans-serif";
			ctx.textAlign = "center";
			ctx.fillStyle = isPlayer
				? "#fff3b0"
				: c.team === viewerTeam
					? "#bfe3ff"
					: "#ffc2c7";
			ctx.fillText(tagText, p.x, p.y - 49);
		}

		if (!settings.simpleEffects) {
			for (const pt of this.particles) {
				const pp = toClientCoords(pt.worldPos, viewerTeam);
				ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
				ctx.fillStyle = pt.color;
				ctx.beginPath();
				ctx.arc(pp.x, pp.y, 3.5, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;
		}

		// Floating combat numbers
		ctx.font = "bold 16px sans-serif";
		ctx.textAlign = "center";
		for (const f of this.floats) {
			const p = toClientCoords(f.worldPos, viewerTeam);
			ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
			ctx.fillStyle = f.color;
			ctx.fillText(f.text, p.x, p.y);
		}
		ctx.globalAlpha = 1;
		ctx.restore();

		this.drawMinimap(
			state,
			world,
			vision,
			signals,
			visible.minions,
			visibleChampIds,
			player,
			viewerTeam,
			aim,
		);
	}

	private drawBar(
		x: number,
		y: number,
		w: number,
		h: number,
		ratio: number,
		fg: string,
		bg: string,
	): void {
		const ctx = this.ctx;
		ctx.fillStyle = bg;
		ctx.fillRect(x - w * 0.5, y, w, h);
		ctx.fillStyle = fg;
		ctx.fillRect(x - w * 0.5, y, w * Math.max(0, Math.min(1, ratio)), h);
	}

	private drawMinimap(
		state: GameState,
		world: WorldState,
		vision: VisionState,
		signals: readonly TeamSignal[],
		visibleMinions: GameState["minions"],
		visibleChampIds: ReadonlySet<string>,
		player: ChampionState,
		viewerTeam: Team,
		aim: AimPreview,
	): void {
		const ctx = this.ctx;
		const { x0, y0, s } = this.getMinimapRect();
		const k = s / MAP_SIZE;

		ctx.save();
		ctx.fillStyle = "#0e1520";
		ctx.fillRect(x0, y0, s, s);
		// Draw exact full baked terrain landscape onto minimap (rotated 180° for Red team)
		ctx.save();
		ctx.translate(x0, y0);
		if (viewerTeam === "red") {
			ctx.translate(s, s);
			ctx.rotate(Math.PI);
		}
		ctx.drawImage(this.staticMap, 0, 0, s, s);
		ctx.restore();
		// Relative blue/red fountains on minimap
		for (const fTeam of ["blue", "red"] as const) {
			const fp = toClientCoords(FOUNTAINS[fTeam].pos, viewerTeam);
			ctx.fillStyle =
				fTeam === viewerTeam
					? "rgba(78, 168, 222, 0.65)"
					: "rgba(224, 108, 117, 0.65)";
			ctx.beginPath();
			ctx.arc(x0 + fp.x * k, y0 + fp.y * k, 4.5, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.drawImage(this.fogCanvas, x0, y0, s, s);
		ctx.strokeStyle = "#3a4c64";
		ctx.lineWidth = 1.5;
		ctx.strokeRect(x0, y0, s, s);

		for (const m of visibleMinions) {
			const p = toClientCoords(this.smoothPos.get(m.id) ?? m.pos, viewerTeam);
			ctx.fillStyle = m.team === viewerTeam ? "#54b8ff" : "#f06870";
			ctx.fillRect(x0 + p.x * k - 1.25, y0 + p.y * k - 1.25, 2.5, 2.5);
		}
		for (const t of state.towers) {
			if (t.destroyed) {
				continue;
			}
			const p = toClientCoords(t.pos, viewerTeam);
			ctx.fillStyle = t.team === viewerTeam ? "#54b8ff" : "#f06870";
			ctx.fillRect(x0 + p.x * k - 2.5, y0 + p.y * k - 2.5, 5, 5);
		}
		// Jungle camps, buffs, epic pits, and respawn timers on minimap
		for (const jm of world.monsters) {
			const p = toClientCoords(jm.pos, viewerTeam);
			const mx = x0 + p.x * k;
			const my = y0 + p.y * k;
			const isEpic =
				jm.kind === "dragon_fire" ||
				jm.kind === "dragon_earth" ||
				jm.kind === "dragon_ocean" ||
				jm.kind === "elder_dragon" ||
				jm.kind === "void_ram" ||
				jm.kind === "rift_lord";
			if (!jm.alive) {
				if (isEpic && jm.respawnTimer > 0) {
					ctx.font = "bold 8px sans-serif";
					ctx.textAlign = "center";
					ctx.fillStyle = "#ffe082";
					ctx.fillText(String(Math.ceil(jm.respawnTimer)), mx, my + 3);
				}
				continue;
			}
			ctx.fillStyle =
				jm.kind === "blue_buff"
					? "#4ea8de"
					: jm.kind === "red_buff"
						? "#e76f51"
						: jm.kind === "scuttler"
							? "#52d1dc"
							: jm.kind === "camp"
								? "#7ac296"
								: jm.kind === "dragon_fire"
									? "#ff7b54"
									: jm.kind === "dragon_earth"
										? "#f2c96b"
										: jm.kind === "dragon_ocean"
											? "#4dd6e6"
											: "#c77dff";
			ctx.beginPath();
			ctx.arc(mx, my, isEpic ? 4 : 2.3, 0, Math.PI * 2);
			ctx.fill();
		}
		// Current camera viewport frame on minimap
		const zoom = this.getZoom();
		const vw = (this.width / zoom) * k;
		const vh = (this.height / zoom) * k;
		const vx = x0 + this.camClient.x * k - vw * 0.5;
		const vy = y0 + this.camClient.y * k - vh * 0.5;
		ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
		ctx.lineWidth = 1.2;
		ctx.strokeRect(
			Math.max(x0, vx),
			Math.max(y0, vy),
			Math.min(vw, x0 + s - Math.max(x0, vx)),
			Math.min(vh, y0 + s - Math.max(y0, vy)),
		);
		for (const w of vision.wards) {
			if (w.team === viewerTeam && w.remaining > 0) {
				const wp = toClientCoords(w.pos, viewerTeam);
				ctx.fillStyle = "#52d1dc";
				ctx.beginPath();
				ctx.arc(x0 + wp.x * k, y0 + wp.y * k, 3, 0, Math.PI * 2);
				ctx.fill();
			}
		}
		// Global / long-range projectiles and long-range aim indicators on minimap
		ctx.save();
		ctx.beginPath();
		ctx.rect(x0, y0, s, s);
		ctx.clip();
		for (const pr of state.projectiles) {
			if (pr.maxRange < 650 && pr.team !== viewerTeam) {
				continue;
			}
			const pp = toClientCoords(
				this.smoothPos.get(pr.id) ?? pr.pos,
				viewerTeam,
			);
			ctx.fillStyle = pr.team === viewerTeam ? "#7be0ff" : "#ff6b74";
			ctx.strokeStyle = "#ffffff";
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.arc(
				x0 + pp.x * k,
				y0 + pp.y * k,
				pr.maxRange >= 900 ? 4.2 : 2.4,
				0,
				Math.PI * 2,
			);
			ctx.fill();
			if (pr.maxRange >= 900) {
				ctx.stroke();
			}
		}
		if (
			aim.active &&
			!aim.cancelled &&
			aim.range >= 650 &&
			player.deadTimer <= 0
		) {
			const pc = toClientCoords(
				this.smoothPos.get(player.id) ?? player.pos,
				viewerTeam,
			);
			const sx = x0 + pc.x * k;
			const sy = y0 + pc.y * k;
			const ex = sx + aim.dir.x * aim.range * k;
			const ey = sy + aim.dir.y * aim.range * k;
			ctx.strokeStyle = "rgba(102, 217, 239, 0.42)";
			ctx.lineWidth = 1.2;
			ctx.beginPath();
			ctx.arc(sx, sy, aim.range * k, 0, Math.PI * 2);
			ctx.stroke();
			ctx.strokeStyle = "rgba(102, 217, 239, 0.95)";
			ctx.lineWidth = 2.4;
			ctx.beginPath();
			ctx.moveTo(sx, sy);
			ctx.lineTo(ex, ey);
			ctx.stroke();
		}
		ctx.restore();
		for (const sig of signals) {
			const p = toClientCoords(sig.pos, viewerTeam);
			ctx.strokeStyle =
				sig.kind === "danger" || sig.kind === "retreat" ? "#ff7b85" : "#ffe082";
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(x0 + p.x * k, y0 + p.y * k, 5, 0, Math.PI * 2);
			ctx.stroke();
		}
		if (player.path.length > 0 && player.deadTimer <= 0) {
			const startP = toClientCoords(
				this.smoothPos.get(player.id) ?? player.pos,
				viewerTeam,
			);
			ctx.save();
			ctx.strokeStyle = "rgba(92, 232, 166, 0.9)";
			ctx.lineWidth = 1.6;
			ctx.setLineDash([3, 3]);
			ctx.beginPath();
			ctx.moveTo(x0 + startP.x * k, y0 + startP.y * k);
			let endP = startP;
			for (const wp of player.path) {
				const cp = toClientCoords(wp, viewerTeam);
				ctx.lineTo(x0 + cp.x * k, y0 + cp.y * k);
				endP = cp;
			}
			ctx.stroke();
			ctx.setLineDash([]);
			ctx.fillStyle = "#5ce8a6";
			ctx.beginPath();
			ctx.arc(x0 + endP.x * k, y0 + endP.y * k, 2.8, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
		}
		for (const c of state.champions) {
			if (c.deadTimer > 0 || !visibleChampIds.has(c.id)) {
				continue;
			}
			const p = toClientCoords(this.smoothPos.get(c.id) ?? c.pos, viewerTeam);
			const spec = getChampionSpec(c.specId);
			const isPlayer = c.id === player.id;
			const portraitRadius =
				s <= 100 ? (isPlayer ? 5.5 : 4.5) : isPlayer ? 7.5 : 6.2;
			drawChampionMinimapPortrait(
				ctx,
				spec,
				x0 + p.x * k,
				y0 + p.y * k,
				portraitRadius,
				isPlayer,
				c.team === viewerTeam,
			);
		}
		ctx.restore();
	}
}
