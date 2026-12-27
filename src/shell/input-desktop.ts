import { getChampionSpec } from "../core/champions";
import { normalize, toWorldDir } from "../core/map";
import type { AbilitySlot, ChampionState, Vec2 } from "../core/types";
import type { AimPreview, ArenaRenderer } from "./renderer";

export interface DesktopInputResult {
	readonly moveTarget?: Vec2;
	readonly attackPressed: boolean;
	readonly autoAcquire: boolean;
	readonly stopNow: boolean;
	readonly castSlot?: AbilitySlot;
	readonly castDir?: Vec2;
	readonly castPos?: Vec2;
	readonly summonerIndex?: 0 | 1;
	readonly recall: boolean;
	readonly summonRam: boolean;
	readonly wardPos?: Vec2;
	readonly useSweeper: boolean;
	readonly levelUpSlot?: AbilitySlot;
	readonly aimPreview: AimPreview;
}

export class DesktopInputController {
	private pendingMove: Vec2 | null = null;
	private pendingMoveWorld: Vec2 | null = null;
	private rightHeld = false;
	private attackMoveMode = false;
	private autoAttackLatched = false;
	private pendingStop = false;
	private heldCastSlot: AbilitySlot | null = null;
	private heldFlash = false;
	private heldWard = false;
	private heldSweeper = false;
	private pendingCast: AbilitySlot | null = null;
	private pendingLevelUp: AbilitySlot | null = null;
	private pendingSummoner: 0 | 1 | null = null;
	private pendingRecall = false;
	private pendingSummonRam = false;
	private pendingWard = false;
	private pendingSweeper = false;
	private cursorScreen: Vec2 = { x: 640, y: 360 };
	private minimapDragging = false;
	private lastHeldEmit = 0;
	private lastTeam: ChampionState["team"] = "blue";
	private lastDead = false;
	private readonly renderer: ArenaRenderer;
	private readonly onToggleTab: () => void;
	private readonly onToggleShop: () => void;

	constructor(
		renderer: ArenaRenderer,
		onToggleTab: () => void,
		onToggleShop: () => void,
	) {
		this.renderer = renderer;
		this.onToggleTab = onToggleTab;
		this.onToggleShop = onToggleShop;
		this.bind();
	}

	private bind(): void {
		const canvas = this.renderer.canvas;
		canvas.addEventListener("contextmenu", (e) => e.preventDefault());
		canvas.addEventListener("pointermove", (e) => {
			this.cursorScreen = { x: e.clientX, y: e.clientY };
			if (this.minimapDragging) {
				this.renderer.tryMinimapPeek(e.clientX, e.clientY);
			}
		});
		canvas.addEventListener("pointerdown", (e) => {
			this.cursorScreen = { x: e.clientX, y: e.clientY };
			if (
				e.button === 0 &&
				this.renderer.tryMinimapPeek(e.clientX, e.clientY)
			) {
				this.minimapDragging = true;
				return;
			}
			if (e.button === 0 && this.attackMoveMode) {
				this.attackMoveMode = false;
				this.autoAttackLatched = true;
				this.pendingMove = { ...this.cursorScreen };
				return;
			}
			if (e.button === 2) {
				if (
					this.heldCastSlot ||
					this.heldFlash ||
					this.heldWard ||
					this.heldSweeper
				) {
					this.heldCastSlot = null;
					this.heldFlash = false;
					this.heldWard = false;
					this.heldSweeper = false;
					return;
				}
				if (this.lastDead) {
					return;
				}
				const mm = this.renderer.minimapToWorld(
					e.clientX,
					e.clientY,
					this.lastTeam,
				);
				if (mm) {
					this.pendingMoveWorld = mm;
					this.renderer.spawnClickMarker(mm);
					return;
				}
				this.rightHeld = true;
				this.autoAttackLatched = true;
				this.pendingMove = { ...this.cursorScreen };
			}
		});
		const codeToSlot = (code: string): AbilitySlot | null => {
			switch (code) {
				case "KeyQ":
					return "q";
				case "KeyW":
					return "w";
				case "KeyE":
					return "e";
				case "KeyR":
					return "r";
				default:
					return null;
			}
		};

		window.addEventListener("keyup", (e) => {
			if (this.heldFlash && e.code === "KeyD") {
				this.pendingSummoner = 0;
				this.heldFlash = false;
				return;
			}
			if (this.heldWard && e.code === "Digit4") {
				this.pendingWard = true;
				this.heldWard = false;
				return;
			}
			if (this.heldSweeper && e.code === "Digit5") {
				this.pendingSweeper = true;
				this.heldSweeper = false;
				return;
			}
			const slot = codeToSlot(e.code);
			if (this.heldCastSlot && slot === this.heldCastSlot) {
				this.pendingCast = this.heldCastSlot;
				this.heldCastSlot = null;
			}
		});
		window.addEventListener("pointerup", (e) => {
			if (e.button === 2) {
				this.rightHeld = false;
			}
			if (this.minimapDragging) {
				this.minimapDragging = false;
				this.renderer.clearMinimapPeek();
			}
		});
		window.addEventListener("keydown", (e) => {
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA") {
				return;
			}
			const code = e.code;
			const slot = codeToSlot(code);
			if (code === "Tab") {
				e.preventDefault();
				this.onToggleTab();
			} else if (code === "KeyP") {
				e.preventDefault();
				this.onToggleShop();
			} else if (code === "KeyA") {
				this.attackMoveMode = true;
				this.autoAttackLatched = true;
			} else if (code === "KeyS") {
				this.pendingStop = true;
				this.autoAttackLatched = false;
				this.rightHeld = false;
				this.pendingMove = null;
			} else if (code === "Space") {
				e.preventDefault();
				this.renderer.clearMinimapPeek();
			} else if (slot) {
				if (e.ctrlKey || e.shiftKey) {
					this.pendingLevelUp = slot;
				} else {
					this.heldCastSlot = slot;
				}
			} else if (code === "KeyD") {
				this.heldFlash = true;
			} else if (code === "KeyF") {
				this.pendingSummoner = 1;
			} else if (code === "Digit4") {
				this.heldWard = true;
			} else if (code === "Digit5") {
				this.heldSweeper = true;
			} else if (code === "KeyG") {
				this.pendingSummonRam = true;
			} else if (code === "KeyB") {
				this.autoAttackLatched = false;
				this.pendingRecall = true;
			}
		});
	}

	peekAim(player: ChampionState): AimPreview {
		this.lastTeam = player.team;
		if (player.deadTimer > 0) {
			return {
				active: false,
				dir: { x: 0, y: 0 },
				range: 0,
				radius: 0,
				cancelled: false,
			};
		}
		const cursorWorld = this.renderer.screenToWorld(
			this.cursorScreen.x,
			this.cursorScreen.y,
			player.team,
		);
		const rawDir = normalize({
			x: cursorWorld.x - player.pos.x,
			y: cursorWorld.y - player.pos.y,
		});
		if (this.heldWard) {
			const dx = cursorWorld.x - player.pos.x;
			const dy = cursorWorld.y - player.pos.y;
			const distRatio = Math.min(1, Math.hypot(dx, dy) / 420);
			return {
				active: true,
				dir: toWorldDir(rawDir, player.team),
				range: 420,
				radius: 560,
				cancelled: false,
				shape: "circle",
				distFactor: distRatio,
				isWard: true,
			};
		}
		if (this.heldSweeper) {
			return {
				active: true,
				dir: { x: 0, y: 0 },
				range: 480,
				radius: 480,
				cancelled: false,
				shape: "circle",
				distFactor: 0,
			};
		}
		if (this.heldFlash && player.summonerCooldowns[0] <= 0.05) {
			return {
				active: true,
				dir: toWorldDir(rawDir, player.team),
				range: 260,
				radius: 44,
				cancelled: false,
				shape: "line",
			};
		}
		if (
			!this.heldCastSlot ||
			player.abilityLevels[this.heldCastSlot] <= 0 ||
			player.abilityCooldowns[this.heldCastSlot] > 0.05 ||
			player.mana <
				getChampionSpec(player.specId).abilities[this.heldCastSlot].manaCost
		) {
			return {
				active: false,
				dir: { x: 0, y: 0 },
				range: 0,
				radius: 0,
				cancelled: false,
			};
		}
		const ab = getChampionSpec(player.specId).abilities[this.heldCastSlot];
		const displayDir = ab.backwardDash
			? { x: -rawDir.x, y: -rawDir.y }
			: rawDir;
		return {
			active: true,
			dir: toWorldDir(displayDir, player.team),
			range: ab.range || 160,
			radius: ab.radius ?? 80,
			cancelled: false,
			shape:
				ab.kind === "aoe_zone"
					? "circle"
					: ab.kind === "cone_cleave"
						? "cone"
						: "line",
		};
	}

	consume(player: ChampionState): DesktopInputResult {
		this.lastTeam = player.team;
		this.lastDead = player.deadTimer > 0;
		const now = performance.now();
		if (this.lastDead) {
			this.rightHeld = false;
			this.pendingMove = null;
			this.pendingMoveWorld = null;
		} else if (
			this.rightHeld &&
			!this.pendingMove &&
			!this.pendingMoveWorld &&
			now - this.lastHeldEmit >= 55
		) {
			this.pendingMove = { ...this.cursorScreen };
			this.lastHeldEmit = now;
		}
		const moveTarget = this.lastDead
			? undefined
			: (this.pendingMoveWorld ??
				(this.pendingMove
					? this.renderer.screenToWorld(
							this.pendingMove.x,
							this.pendingMove.y,
							player.team,
						)
					: undefined));
		if (moveTarget && this.pendingMove && !this.lastDead) {
			this.renderer.spawnClickMarker(moveTarget);
		}
		this.pendingMoveWorld = null;
		const cursorWorld = this.renderer.screenToWorld(
			this.cursorScreen.x,
			this.cursorScreen.y,
			player.team,
		);
		const dir = normalize({
			x: cursorWorld.x - player.pos.x,
			y: cursorWorld.y - player.pos.y,
		});

		const stopNow = this.pendingStop;
		const rawCast = this.pendingCast;
		const castSlot =
			player.deadTimer <= 0 &&
			rawCast &&
			player.abilityLevels[rawCast] > 0 &&
			player.abilityCooldowns[rawCast] <= 0.05 &&
			player.mana >= getChampionSpec(player.specId).abilities[rawCast].manaCost
				? rawCast
				: undefined;
		const summonerIndex = this.pendingSummoner ?? undefined;
		const recall = this.pendingRecall;
		const summonRam = this.pendingSummonRam;
		let wardPos: Vec2 | undefined;
		if (this.pendingWard && player.deadTimer <= 0) {
			const dx = cursorWorld.x - player.pos.x;
			const dy = cursorWorld.y - player.pos.y;
			const d = Math.hypot(dx, dy);
			const clamped = Math.min(420, d);
			wardPos =
				d > 1
					? {
							x: player.pos.x + (dx / d) * clamped,
							y: player.pos.y + (dy / d) * clamped,
						}
					: { x: player.pos.x, y: player.pos.y };
		}
		const useSweeper = this.pendingSweeper && player.deadTimer <= 0;
		const levelUpSlot = this.pendingLevelUp ?? undefined;

		this.pendingStop = false;
		this.pendingMove = null;
		this.pendingCast = null;
		this.pendingSummoner = null;
		this.pendingRecall = false;
		this.pendingSummonRam = false;
		this.pendingWard = false;
		this.pendingSweeper = false;
		this.pendingLevelUp = null;

		const aimPreview = this.peekAim(player);

		return {
			moveTarget,
			attackPressed: this.autoAttackLatched,
			autoAcquire: !recall && !stopNow,
			stopNow,
			castSlot,
			castDir: castSlot || summonerIndex !== undefined ? dir : undefined,
			castPos: castSlot ? cursorWorld : undefined,
			summonerIndex,
			recall,
			summonRam,
			wardPos,
			useSweeper,
			levelUpSlot,
			aimPreview,
		};
	}
}
