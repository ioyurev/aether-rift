import { normalize } from "../core/map";
import type { AbilitySlot, ChampionState, Vec2 } from "../core/types";
import type { ArenaRenderer } from "./renderer";

export interface DesktopInputResult {
	readonly moveTarget?: Vec2;
	readonly attackPressed: boolean;
	readonly castSlot?: AbilitySlot;
	readonly castDir?: Vec2;
	readonly castPos?: Vec2;
	readonly summonerIndex?: 0 | 1;
	readonly recall: boolean;
	readonly levelUpSlot?: AbilitySlot;
}

export class DesktopInputController {
	private pendingMove: Vec2 | null = null;
	private pendingCast: AbilitySlot | null = null;
	private pendingLevelUp: AbilitySlot | null = null;
	private pendingSummoner: 0 | 1 | null = null;
	private pendingRecall = false;
	private cursorScreen: Vec2 = { x: 640, y: 360 };
	private minimapDragging = false;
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
			if (
				e.button === 0 &&
				this.renderer.tryMinimapPeek(e.clientX, e.clientY)
			) {
				this.minimapDragging = true;
				return;
			}
			if (e.button === 2) {
				this.cursorScreen = { x: e.clientX, y: e.clientY };
				this.pendingMove = { ...this.cursorScreen };
			}
		});
		window.addEventListener("pointerup", () => {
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
			} else if (k === "q" || k === "w" || k === "e" || k === "r") {
				if (e.ctrlKey || e.shiftKey) {
					this.pendingLevelUp = k;
				} else {
					this.pendingCast = k;
				}
			} else if (k === "d") {
				this.pendingSummoner = 0;
			} else if (k === "f") {
				this.pendingSummoner = 1;
			} else if (k === "b") {
				this.pendingRecall = true;
			}
		});
	}

	consume(player: ChampionState): DesktopInputResult {
		const moveTarget = this.pendingMove
			? this.renderer.screenToWorld(
					this.pendingMove.x,
					this.pendingMove.y,
					player.team,
				)
			: undefined;
		const cursorWorld = this.renderer.screenToWorld(
			this.cursorScreen.x,
			this.cursorScreen.y,
			player.team,
		);
		const dir = normalize({
			x: cursorWorld.x - player.pos.x,
			y: cursorWorld.y - player.pos.y,
		});

		const castSlot = this.pendingCast ?? undefined;
		const summonerIndex = this.pendingSummoner ?? undefined;
		const recall = this.pendingRecall;
		const levelUpSlot = this.pendingLevelUp ?? undefined;

		this.pendingMove = null;
		this.pendingCast = null;
		this.pendingSummoner = null;
		this.pendingRecall = false;
		this.pendingLevelUp = null;

		return {
			moveTarget,
			attackPressed: Boolean(moveTarget),
			castSlot,
			castDir: castSlot || summonerIndex !== undefined ? dir : undefined,
			castPos: castSlot ? cursorWorld : undefined,
			summonerIndex,
			recall,
			levelUpSlot,
		};
	}
}
