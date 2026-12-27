import { getChampionSpec } from "../core/champions";
import { toWorldDir } from "../core/map";
import type {
	AbilitySlot,
	ChampionState,
	PlayerCommand,
	Vec2,
} from "../core/types";
import { createAbilityIcon } from "./ability-icons";
import { createIcon } from "./icons";
import type { AimPreview } from "./renderer";

type FocusMode = NonNullable<PlayerCommand["focusPreference"]>;

export interface MobileInputResult {
	readonly moveDir?: Vec2;
	readonly attackPressed: boolean;
	readonly focusPreference: FocusMode;
	readonly castSlot?: AbilitySlot;
	readonly castDir?: Vec2;
	readonly summonerIndex?: 0 | 1;
	readonly recall: boolean;
	readonly levelUpSlot?: AbilitySlot;
	readonly aimPreview: AimPreview;
}

export class MobileInputController {
	readonly root: HTMLDivElement;
	private readonly joystickRing: HTMLDivElement;
	private readonly joystickKnob: HTMLDivElement;
	private readonly cancelZone: HTMLDivElement;
	private readonly abilityButtons = new Map<AbilitySlot, HTMLButtonElement>();
	private readonly levelButtons = new Map<AbilitySlot, HTMLButtonElement>();
	private readonly summonerButtons: [HTMLButtonElement, HTMLButtonElement];
	private readonly spellCdLabels = new Map<string, HTMLSpanElement>();
	private readonly atkBtn: HTMLButtonElement;
	private readonly minionBtn: HTMLButtonElement;
	private readonly towerBtn: HTMLButtonElement;
	private renderedIconSpec = "";
	private joyPointerId: number | null = null;
	private joyOrigin: Vec2 = { x: 0, y: 0 };
	private moveClient: Vec2 = { x: 0, y: 0 };
	private attackHeld = false;
	private autoAttackActive = false;
	private pendingAttackTap = false;
	private focusMode: FocusMode = "auto";
	private pendingCast: { slot: AbilitySlot; dir?: Vec2 } | null = null;
	private lastFlashDir?: Vec2;
	private pendingSummoner: 0 | 1 | null = null;
	private pendingRecall = false;
	private pendingLevelUp: AbilitySlot | null = null;
	private activeAim: {
		slot: AbilitySlot | "flash";
		pointerId: number;
		origin: Vec2;
		dir: Vec2;
		dragged: boolean;
		range: number;
		radius: number;
		cancelled: boolean;
		shape: "line" | "circle" | "cone";
		invertPreview?: boolean;
	} | null = null;

	constructor() {
		this.root = document.createElement("div");
		this.root.className = "mobile-controls";

		const joyZone = document.createElement("div");
		joyZone.className = "joy-zone";
		this.joystickRing = document.createElement("div");
		this.joystickRing.className = "joy-ring";
		this.joystickKnob = document.createElement("div");
		this.joystickKnob.className = "joy-knob";
		this.joystickRing.append(this.joystickKnob);
		joyZone.append(this.joystickRing);
		this.bindJoystick(joyZone);

		const cluster = document.createElement("div");
		cluster.className = "combat-arc";

		this.cancelZone = document.createElement("div");
		this.cancelZone.className = "cancel-zone";
		this.cancelZone.hidden = true;
		this.cancelZone.append(createIcon("cancel", 22));

		this.atkBtn = this.makeBtn("arc-btn btn-attack", "attack", 30, "Атака");
		this.atkBtn.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			this.focusMode = "auto";
			this.autoAttackActive = true;
			this.attackHeld = true;
			this.pendingAttackTap = true;
		});
		this.atkBtn.addEventListener("pointerup", () => {
			this.attackHeld = false;
		});
		this.atkBtn.addEventListener("pointercancel", () => {
			this.attackHeld = false;
		});

		this.minionBtn = this.makeBtn(
			"arc-btn btn-focus btn-minion",
			"minion",
			18,
			"Миньон",
		);
		this.minionBtn.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			this.focusMode = "minion";
			this.autoAttackActive = true;
			this.attackHeld = true;
			this.pendingAttackTap = true;
		});
		this.minionBtn.addEventListener("pointerup", () => {
			this.attackHeld = false;
		});

		this.towerBtn = this.makeBtn(
			"arc-btn btn-focus btn-tower",
			"tower",
			18,
			"Башня",
		);
		this.towerBtn.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			this.focusMode = "tower";
			this.autoAttackActive = true;
			this.attackHeld = true;
			this.pendingAttackTap = true;
		});
		this.towerBtn.addEventListener("pointerup", () => {
			this.attackHeld = false;
		});

		cluster.append(this.atkBtn, this.minionBtn, this.towerBtn);

		for (const slot of ["q", "w", "e", "r"] as const) {
			const wrap = document.createElement("div");
			wrap.className = `ability-wrap pos-${slot}`;
			const btn = this.makeBtn(
				"arc-btn btn-ability",
				slot,
				24,
				slot.toUpperCase(),
			);
			const cd = document.createElement("span");
			cd.className = "cd-badge";
			cd.hidden = true;
			btn.append(cd);
			this.spellCdLabels.set(slot, cd);
			this.abilityButtons.set(slot, btn);

			const lvl = this.makeBtn(
				"lvl-up-btn",
				"plus",
				14,
				`Улучшить ${slot.toUpperCase()}`,
			);
			lvl.hidden = true;
			lvl.addEventListener("pointerdown", (e) => {
				e.stopPropagation();
				this.pendingLevelUp = slot;
			});
			this.levelButtons.set(slot, lvl);
			wrap.append(btn, lvl);
			cluster.append(wrap);
		}

		const s0 = this.makeBtn(
			"arc-btn btn-summoner pos-s0",
			"flash",
			20,
			"Скачок",
		);
		const s0Cd = document.createElement("span");
		s0Cd.className = "cd-badge";
		s0Cd.hidden = true;
		s0.append(s0Cd);
		this.spellCdLabels.set("s0", s0Cd);
		s0.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			if (s0.disabled) {
				return;
			}
			s0.setPointerCapture(e.pointerId);
			this.activeAim = {
				slot: "flash",
				pointerId: e.pointerId,
				origin: { x: e.clientX, y: e.clientY },
				dir: { x: 0, y: 0 },
				dragged: false,
				range: 260,
				radius: 44,
				cancelled: false,
				shape: "line",
			};
			this.cancelZone.hidden = false;
		});
		s0.addEventListener("pointermove", (e) => {
			if (
				this.activeAim?.slot !== "flash" ||
				this.activeAim.pointerId !== e.pointerId
			) {
				return;
			}
			const dx = e.clientX - this.activeAim.origin.x;
			const dy = e.clientY - this.activeAim.origin.y;
			const len = Math.hypot(dx, dy);
			if (len > 10) {
				this.activeAim.dragged = true;
				this.activeAim.dir = { x: dx / len, y: dy / len };
			}
			const rect = this.cancelZone.getBoundingClientRect();
			this.activeAim.cancelled =
				e.clientX >= rect.left - 12 &&
				e.clientX <= rect.right + 12 &&
				e.clientY >= rect.top - 12 &&
				e.clientY <= rect.bottom + 12;
			this.cancelZone.classList.toggle("is-hot", this.activeAim.cancelled);
		});
		const endFlash = (e: PointerEvent): void => {
			if (
				this.activeAim?.slot !== "flash" ||
				this.activeAim.pointerId !== e.pointerId
			) {
				return;
			}
			if (!this.activeAim.cancelled) {
				this.pendingSummoner = 0;
				this.pendingCast = null;
				this.lastFlashDir = this.activeAim.dragged
					? this.activeAim.dir
					: undefined;
			}
			this.activeAim = null;
			this.cancelZone.hidden = true;
			this.cancelZone.classList.remove("is-hot");
		};
		s0.addEventListener("pointerup", endFlash);
		s0.addEventListener("pointercancel", endFlash);

		const s1 = this.makeBtn(
			"arc-btn btn-summoner pos-s1",
			"heal",
			20,
			"Заклинание 2",
		);
		const s1Cd = document.createElement("span");
		s1Cd.className = "cd-badge";
		s1Cd.hidden = true;
		s1.append(s1Cd);
		this.spellCdLabels.set("s1", s1Cd);
		s1.addEventListener("pointerdown", (e) => {
			e.stopPropagation();
			this.pendingSummoner = 1;
		});

		this.summonerButtons = [s0, s1];
		cluster.append(s0, s1, this.cancelZone);
		this.root.append(joyZone, cluster);
	}

	private makeBtn(
		cls: string,
		icon: string,
		size: number,
		aria: string,
	): HTMLButtonElement {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = cls;
		btn.setAttribute("aria-label", aria);
		btn.append(createIcon(icon, size));
		return btn;
	}

	private bindJoystick(zone: HTMLDivElement): void {
		zone.addEventListener("pointerdown", (e) => {
			if (this.joyPointerId !== null) {
				return;
			}
			this.joyPointerId = e.pointerId;
			this.joyOrigin = { x: e.clientX, y: e.clientY };
			this.joystickRing.style.left = `${e.clientX - 52}px`;
			this.joystickRing.style.top = `${e.clientY - 52}px`;
			this.joystickRing.style.opacity = "1";
			this.joystickKnob.style.transform = "translate(0px, 0px)";
			zone.setPointerCapture(e.pointerId);
		});
		zone.addEventListener("pointermove", (e) => {
			if (e.pointerId !== this.joyPointerId) {
				return;
			}
			const dx = e.clientX - this.joyOrigin.x;
			const dy = e.clientY - this.joyOrigin.y;
			const dist = Math.hypot(dx, dy);
			const clamped = Math.min(44, dist);
			const nx = dist > 6 ? dx / dist : 0;
			const ny = dist > 6 ? dy / dist : 0;
			this.moveClient = { x: nx, y: ny };
			this.joystickKnob.style.transform = `translate(${nx * clamped}px, ${ny * clamped}px)`;
		});
		const end = (e: PointerEvent): void => {
			if (e.pointerId !== this.joyPointerId) {
				return;
			}
			this.joyPointerId = null;
			this.moveClient = { x: 0, y: 0 };
			this.joystickRing.style.opacity = "0.28";
			this.joystickKnob.style.transform = "translate(0px, 0px)";
		};
		zone.addEventListener("pointerup", end);
		zone.addEventListener("pointercancel", end);
	}

	triggerRecall(): void {
		this.autoAttackActive = false;
		this.pendingRecall = true;
	}

	peekAim(): AimPreview {
		if (!this.activeAim?.dragged) {
			return {
				active: false,
				dir: { x: 0, y: 0 },
				range: 0,
				radius: 0,
				cancelled: false,
			};
		}
		const dir = this.activeAim.invertPreview
			? { x: -this.activeAim.dir.x, y: -this.activeAim.dir.y }
			: this.activeAim.dir;
		return {
			active: true,
			dir,
			range: this.activeAim.range,
			radius: this.activeAim.radius,
			cancelled: this.activeAim.cancelled,
			shape: this.activeAim.shape,
		};
	}

	sync(player: ChampionState): void {
		if (player.deadTimer > 0 || player.recallRemaining > 0) {
			this.autoAttackActive = false;
		}
		this.atkBtn.classList.toggle(
			"is-auto-active",
			this.autoAttackActive && this.focusMode === "auto",
		);
		this.minionBtn.classList.toggle(
			"is-auto-active",
			this.autoAttackActive && this.focusMode === "minion",
		);
		this.towerBtn.classList.toggle(
			"is-auto-active",
			this.autoAttackActive && this.focusMode === "tower",
		);

		const spec = getChampionSpec(player.specId);
		const isDead = player.deadTimer > 0;
		const iconNeedsRefresh = this.renderedIconSpec !== player.specId;
		if (iconNeedsRefresh) {
			this.renderedIconSpec = player.specId;
		}
		for (const slot of ["q", "w", "e", "r"] as const) {
			const btn = this.abilityButtons.get(slot);
			const lvl = this.levelButtons.get(slot);
			const cd = this.spellCdLabels.get(slot);
			const ab = spec.abilities[slot];
			if (btn && cd) {
				if (iconNeedsRefresh) {
					btn.replaceChildren(createAbilityIcon(player.specId, slot, 34), cd);
				}
				const rem = player.abilityCooldowns[slot];
				const unlocked = player.abilityLevels[slot] > 0;
				const onCd = rem > 0.05;
				const lowMana = player.mana < ab.manaCost;
				btn.disabled = isDead || !unlocked || onCd || lowMana;
				btn.classList.toggle("is-locked", !unlocked);
				btn.classList.toggle(
					"is-low-mana",
					isDead || (unlocked && (lowMana || onCd)),
				);
				cd.hidden = rem <= 0.05;
				if (!cd.hidden) {
					cd.textContent = String(Math.ceil(rem));
				}
				if (!btn.dataset.bound) {
					btn.dataset.bound = "1";
					btn.addEventListener("pointerdown", (e) => {
						e.stopPropagation();
						if (btn.disabled || btn.classList.contains("is-locked")) {
							return;
						}
						btn.setPointerCapture(e.pointerId);
						const shape: "line" | "circle" | "cone" =
							ab.kind === "aoe_zone"
								? "circle"
								: ab.kind === "cone_cleave"
									? "cone"
									: "line";
						this.activeAim = {
							slot,
							pointerId: e.pointerId,
							origin: { x: e.clientX, y: e.clientY },
							dir: { x: 0, y: 0 },
							dragged: false,
							range: ab.range || 160,
							radius: ab.radius ?? 80,
							cancelled: false,
							shape,
							invertPreview: Boolean(ab.backwardDash),
						};
						this.cancelZone.hidden = false;
					});
					btn.addEventListener("pointermove", (e) => {
						if (!this.activeAim || this.activeAim.pointerId !== e.pointerId) {
							return;
						}
						const dx = e.clientX - this.activeAim.origin.x;
						const dy = e.clientY - this.activeAim.origin.y;
						const len = Math.hypot(dx, dy);
						if (len > 10) {
							this.activeAim.dragged = true;
							this.activeAim.dir = { x: dx / len, y: dy / len };
						}
						const rect = this.cancelZone.getBoundingClientRect();
						this.activeAim.cancelled =
							e.clientX >= rect.left - 12 &&
							e.clientX <= rect.right + 12 &&
							e.clientY >= rect.top - 12 &&
							e.clientY <= rect.bottom + 12;
						this.cancelZone.classList.toggle(
							"is-hot",
							this.activeAim.cancelled,
						);
					});
					const finish = (e: PointerEvent): void => {
						if (!this.activeAim || this.activeAim.pointerId !== e.pointerId) {
							return;
						}
						if (!this.activeAim.cancelled && this.activeAim.slot !== "flash") {
							this.pendingCast = {
								slot: this.activeAim.slot,
								dir: this.activeAim.dragged ? this.activeAim.dir : undefined,
							};
						}
						this.activeAim = null;
						this.cancelZone.hidden = true;
						this.cancelZone.classList.remove("is-hot");
					};
					btn.addEventListener("pointerup", finish);
					btn.addEventListener("pointercancel", finish);
				}
			}
			if (lvl) {
				const maxRank = slot === "r" ? 3 : 4;
				const minLevel = slot === "r" ? 5 : 1;
				lvl.hidden =
					player.skillPoints <= 0 ||
					player.level < minLevel ||
					player.abilityLevels[slot] >= maxRank;
			}
		}

		for (const idx of [0, 1] as const) {
			const spellId = player.summonerSpells[idx];
			const cd = this.spellCdLabels.get(`s${idx}`);
			const btn = this.summonerButtons[idx];
			const rem = player.summonerCooldowns[idx];
			if (btn.dataset.spell !== spellId && cd) {
				btn.dataset.spell = spellId;
				btn.replaceChildren(createIcon(spellId, 20), cd);
			}
			btn.disabled = isDead || rem > 0.05;
			if (cd) {
				cd.hidden = rem <= 0.05;
				if (!cd.hidden) {
					cd.textContent = String(Math.ceil(rem));
				}
			}
			btn.classList.toggle("is-low-mana", isDead || rem > 0.05);
		}
	}

	consume(player: ChampionState): MobileInputResult {
		const aimPreview: AimPreview = this.peekAim();

		const hasMove =
			Math.abs(this.moveClient.x) > 0.05 || Math.abs(this.moveClient.y) > 0.05;
		const cast = this.pendingCast;
		const summoner = this.pendingSummoner;
		const recall = this.pendingRecall;
		const levelUpSlot = this.pendingLevelUp;
		const attackTap = this.pendingAttackTap;
		this.pendingCast = null;
		this.pendingSummoner = null;
		this.pendingRecall = false;
		this.pendingLevelUp = null;
		this.pendingAttackTap = false;

		return {
			moveDir: hasMove ? toWorldDir(this.moveClient, player.team) : undefined,
			attackPressed: this.attackHeld || this.autoAttackActive || attackTap,
			focusPreference: this.focusMode,
			castSlot: cast?.slot,
			castDir: cast?.dir
				? toWorldDir(cast.dir, player.team)
				: summoner === 0 && this.lastFlashDir
					? toWorldDir(this.lastFlashDir, player.team)
					: summoner === 0 && hasMove
						? toWorldDir(this.moveClient, player.team)
						: undefined,
			summonerIndex: summoner ?? undefined,
			recall,
			levelUpSlot: levelUpSlot ?? undefined,
			aimPreview,
		};
	}
}
