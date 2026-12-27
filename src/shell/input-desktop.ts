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
	readonly levelUpSlot?: AbilitySlot;
	readonly aimPreview: AimPreview;
}

export class DesktopInputController {
	private pendingMove: Vec2 | null = null;
	private rightHeld = false;
	private attackMoveMode = false;
	private autoAttackLatched = false;
	private pendingStop = false;
	private heldCastSlot: AbilitySlot | null = null;
	private pendingCast: AbilitySlot | null = null;
	private pendingLevelUp: AbilitySlot | null = null;
	private pendingSummoner: 0 | 1 | null = null;
	private pendingRecall = false;
	private cursorScreen: Vec2 = { x: 640, y: 360 };
	private minimapDragging = false;
	private lastHeldEmit = 0;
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
				if (this.heldCastSlot) {
					this.heldCastSlot = null;
					return;
				}
				this.rightHeld = true;
				this.autoAttackLatched = true;
				this.pendingMove = { ...this.cursorScreen };
			}
		});
		window.addEventListener("keyup", (e) => {
			const k = e.key.toLowerCase();
			if (this.heldCastSlot && k === this.heldCastSlot) {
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
			const k = e.key.toLowerCase();
			if (k === "tab") {
				e.preventDefault();
				this.onToggleTab();
			} else if (k === "p") {
				e.preventDefault();
				this.onToggleShop();
			} else if (k === "a") {
				this.attackMoveMode = true;
				this.autoAttackLatched = true;
			} else if (k === "s") {
				this.pendingStop = true;
				this.autoAttackLatched = false;
				this.rightHeld = false;
				this.pendingMove = null;
			} else if (k === " ") {
				e.preventDefault();
				this.renderer.clearMinimapPeek();
			} else if (k === "q" || k === "w" || k === "e" || k === "r") {
				if (e.ctrlKey || e.shiftKey) {
					this.pendingLevelUp = k;
				} else {
					this.heldCastSlot = k;
				}
			} else if (k === "d") {
				this.pendingSummoner = 0;
			} else if (k === "f") {
				this.pendingSummoner = 1;
			} else if (k === "b") {
				this.autoAttackLatched = false;
				this.pendingRecall = true;
			}
		});
	}

	consume(player: ChampionState): DesktopInputResult {
		const now = performance.now();
		if (this.rightHeld && !this.pendingMove && now - this.lastHeldEmit >= 90) {
			this.pendingMove = { ...this.cursorScreen };
			this.lastHeldEmit = now;
		}
		const moveTarget = this.pendingMove
			? this.renderer.screenToWorld(
					this.pendingMove.x,
					this.pendingMove.y,
					player.team,
				)
			: undefined;
		if (moveTarget) {
			this.renderer.spawnClickMarker(moveTarget);
		}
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
		const castSlot = this.pendingCast ?? undefined;
		const summonerIndex = this.pendingSummoner ?? undefined;
		const recall = this.pendingRecall;
		const levelUpSlot = this.pendingLevelUp ?? undefined;

		this.pendingStop = false;
		this.pendingMove = null;
		this.pendingCast = null;
		this.pendingSummoner = null;
		this.pendingRecall = false;
		this.pendingLevelUp = null;

		let aimPreview: AimPreview = {
			active: false,
			dir: { x: 0, y: 0 },
			range: 0,
			radius: 0,
			cancelled: false,
		};
		if (this.heldCastSlot && player.abilityLevels[this.heldCastSlot] > 0) {
			const ab = getChampionSpec(player.specId).abilities[this.heldCastSlot];
			aimPreview = {
				active: true,
				dir: toWorldDir(dir, player.team),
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
			levelUpSlot,
			aimPreview,
		};
	}
}
