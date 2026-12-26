import "./styles.css";
import { computeBotCommands, createBotMemory } from "./core/bots";
import {
	createWorldState,
	damageMonster,
	hitPlant,
	stepWorld,
} from "./core/jungle";
import { dist, MAP_WALLS } from "./core/map";
import { createNavGrid } from "./core/navgrid";
import {
	createSignalBus,
	getActiveTeamSignals,
	getTeamChat,
	tickSignals,
} from "./core/pings";
import {
	createMatchState,
	SIM_TICK_DT,
	stepSimulation,
} from "./core/simulation";
import type { PlayerCommand, Team } from "./core/types";
import { createVisionState, tickVision } from "./core/vision";
import { RU_STRINGS, type UiStrings } from "./i18n/ru";
import { MatchHud } from "./shell/hud";
import { DesktopInputController } from "./shell/input-desktop";
import { MobileInputController } from "./shell/input-mobile";
import { ArenaRenderer } from "./shell/renderer";

function createElement<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className?: string,
	textContent?: string,
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	if (className) {
		el.className = className;
	}
	if (textContent !== undefined) {
		el.textContent = textContent;
	}
	return el;
}

function mountShell(root: HTMLElement, strings: Readonly<UiStrings>): void {
	const shell = createElement("main", "shell");

	const header = createElement("header", "shell-header");
	header.append(
		createElement("h1", undefined, strings.appTitle),
		createElement("p", "tagline", strings.tagline),
	);

	const statusCard = createElement("section", "status-card");
	statusCard.append(
		createElement("h2", undefined, strings.statusHeading),
		createElement("p", undefined, strings.statusBody),
	);

	const actions = createElement("div", "actions");

	let selectedSpec = "thorn";
	let selectedTeam: Team = "blue";

	const specRow = createElement("div", "picker-row");
	const btnThorn = createElement("button", "btn btn-primary", "Торн (Топ)");
	const btnVeyra = createElement("button", "btn", "Вейра (Бот)");
	btnThorn.type = "button";
	btnVeyra.type = "button";
	const syncSpec = (): void => {
		btnThorn.classList.toggle("btn-primary", selectedSpec === "thorn");
		btnVeyra.classList.toggle("btn-primary", selectedSpec === "veyra");
	};
	btnThorn.addEventListener("click", () => {
		selectedSpec = "thorn";
		syncSpec();
	});
	btnVeyra.addEventListener("click", () => {
		selectedSpec = "veyra";
		syncSpec();
	});
	specRow.append(btnThorn, btnVeyra);

	const teamRow = createElement("div", "picker-row");
	const btnBlue = createElement(
		"button",
		"btn btn-primary",
		"Нижняя база (обычно)",
	);
	const btnRed = createElement("button", "btn", "Верхняя база (поворот 180°)");
	btnBlue.type = "button";
	btnRed.type = "button";
	const syncTeam = (): void => {
		btnBlue.classList.toggle("btn-primary", selectedTeam === "blue");
		btnRed.classList.toggle("btn-primary", selectedTeam === "red");
	};
	btnBlue.addEventListener("click", () => {
		selectedTeam = "blue";
		syncTeam();
	});
	btnRed.addEventListener("click", () => {
		selectedTeam = "red";
		syncTeam();
	});
	teamRow.append(btnBlue, btnRed);

	const enterBtn = createElement(
		"button",
		"btn btn-primary",
		strings.enterMatchDisabled,
	);
	enterBtn.type = "button";
	enterBtn.title = strings.enterMatchReason;
	enterBtn.addEventListener("click", () => {
		startMatch(root, strings, selectedSpec, selectedTeam);
	});

	const fullscreenBtn = createElement("button", "btn", strings.fullscreenEnter);
	fullscreenBtn.type = "button";

	const canFullscreen =
		typeof document.fullscreenEnabled === "boolean" &&
		document.fullscreenEnabled &&
		typeof document.documentElement.requestFullscreen === "function";

	if (!canFullscreen) {
		fullscreenBtn.disabled = true;
		fullscreenBtn.textContent = strings.fullscreenUnsupported;
	} else {
		const syncFullscreenLabel = (): void => {
			fullscreenBtn.textContent = document.fullscreenElement
				? strings.fullscreenExit
				: strings.fullscreenEnter;
		};

		fullscreenBtn.addEventListener("click", () => {
			if (document.fullscreenElement) {
				void document.exitFullscreen();
			} else {
				void document.documentElement.requestFullscreen();
			}
		});
		document.addEventListener("fullscreenchange", syncFullscreenLabel);
	}

	const guideSection = createElement("section", "guide");
	guideSection.hidden = true;
	guideSection.append(createElement("h2", undefined, strings.controlsHeading));

	const guideList = createElement("ul", "guide-list");
	for (const item of strings.controls) {
		const li = createElement("li");
		const strong = createElement("strong", undefined, `${item.label}: `);
		li.append(strong, document.createTextNode(item.detail));
		guideList.append(li);
	}

	guideSection.append(
		guideList,
		createElement("h2", undefined, strings.p2pHeading),
		createElement("p", undefined, strings.p2pSummary),
	);

	const guideBtn = createElement("button", "btn", strings.guideToggleShow);
	guideBtn.type = "button";
	guideBtn.setAttribute("aria-expanded", "false");
	guideBtn.addEventListener("click", () => {
		const nextHidden = !guideSection.hidden;
		guideSection.hidden = nextHidden;
		guideBtn.textContent = nextHidden
			? strings.guideToggleShow
			: strings.guideToggleHide;
		guideBtn.setAttribute("aria-expanded", String(!nextHidden));
	});

	actions.append(enterBtn, fullscreenBtn, guideBtn);

	const reasonLine = createElement("p", "hint-line", strings.enterMatchReason);

	shell.append(
		header,
		statusCard,
		specRow,
		teamRow,
		actions,
		reasonLine,
		guideSection,
	);

	const rotateOverlay = createElement("aside", "rotate-overlay");
	rotateOverlay.append(
		createElement("h2", undefined, strings.rotateTitle),
		createElement("p", undefined, strings.rotateHint),
	);

	root.replaceChildren(shell, rotateOverlay);
}

const appRoot = document.getElementById("app");
if (!appRoot) {
	throw new Error("Missing #app mount container");
}

function startMatch(
	root: HTMLElement,
	strings: Readonly<UiStrings>,
	specId: string,
	team: Team,
): void {
	const enemyTeam: Team = team === "blue" ? "red" : "blue";
	const enemySpec = specId === "thorn" ? "veyra" : "thorn";
	const navGrid = createNavGrid(MAP_WALLS);
	const vision = createVisionState();
	const world = createWorldState();
	const signals = createSignalBus();
	const botMemory = createBotMemory();
	const roster = ["thorn", "kaelin", "solaris", "veyra", "bastion"] as const;
	const roles = ["top", "jungle", "mid", "bot", "support"] as const;
	const playerRole: (typeof roles)[number] = specId === "thorn" ? "top" : "bot";
	const allySpecs = roster.filter((id) => id !== specId);
	const allyRoles = roles.filter((r) => r !== playerRole);
	const participants = [
		{ id: "player", specId, team, role: playerRole },
		...allySpecs.map((id, i) => ({
			id: `ally_${i}`,
			specId: id,
			team,
			role: allyRoles[i] ?? "mid",
		})),
		...roster.map((id, i) => ({
			id: `enemy_${i}`,
			specId: id === enemySpec ? enemySpec : id,
			team: enemyTeam,
			role: roles[i] ?? "mid",
		})),
	];
	const botIds = new Set(
		participants.filter((p) => p.id !== "player").map((p) => p.id),
	);
	const state = createMatchState(participants);
	const player = state.champions[0];
	if (!player) {
		throw new Error("Player champion missing");
	}

	const arenaRoot = createElement("div", "arena-root");
	const canvas = createElement("canvas", "arena-canvas");
	const renderer = new ArenaRenderer(canvas);
	const mobileInput = new MobileInputController();
	const toggleFullscreen = (): void => {
		if (document.fullscreenElement) {
			void document.exitFullscreen();
		} else if (document.fullscreenEnabled) {
			void document.documentElement.requestFullscreen();
		}
	};

	let rafId = 0;
	const hud = new MatchHud(
		() => mobileInput.triggerRecall(),
		toggleFullscreen,
		() => {
			cancelAnimationFrame(rafId);
			window.removeEventListener("resize", onResize);
			mountShell(root, strings);
		},
	);
	const desktopInput = new DesktopInputController(renderer, () =>
		hud.toggleScoreboard(),
	);
	const rotateOverlay = createElement("aside", "rotate-overlay");
	rotateOverlay.append(
		createElement("h2", undefined, strings.rotateTitle),
		createElement("p", undefined, strings.rotateHint),
	);

	arenaRoot.append(canvas, hud.root, mobileInput.root, rotateOverlay);
	root.replaceChildren(arenaRoot);

	const onResize = (): void => renderer.resize();
	window.addEventListener("resize", onResize);

	let lastTs = performance.now();
	let acc = 0;
	const frame = (ts: number): void => {
		const dt = Math.min(0.1, (ts - lastTs) / 1000);
		lastTs = ts;
		acc += dt;

		mobileInput.sync(player);
		const m = mobileInput.consume(player);
		const d = desktopInput.consume(player);

		const cmd: PlayerCommand = {
			championId: player.id,
			moveDir: m.moveDir,
			moveTarget: d.moveTarget,
			attackPressed: m.attackPressed || d.attackPressed,
			focusPreference: m.focusPreference,
			castSlot: m.castSlot ?? d.castSlot,
			castDir: m.castDir ?? d.castDir,
			castPos: d.castPos,
			summonerIndex: m.summonerIndex ?? d.summonerIndex,
			recall: m.recall || d.recall,
			levelUpSlot: m.levelUpSlot ?? d.levelUpSlot,
		};

		while (acc >= SIM_TICK_DT) {
			const botCmds = computeBotCommands(
				state,
				world,
				vision,
				signals,
				botMemory,
				botIds,
			);
			stepSimulation(state, [cmd, ...botCmds], SIM_TICK_DT, navGrid);
			if (
				cmd.attackPressed &&
				player.deadTimer <= 0 &&
				player.attackCooldown <= 0
			) {
				const hitMonster = world.monsters.find(
					(jm) =>
						jm.alive &&
						dist(jm.pos, player.pos) <= player.attackRange + jm.radius,
				);
				if (hitMonster) {
					state.attackFx.push({
						from: { x: player.pos.x, y: player.pos.y },
						to: { x: hitMonster.pos.x, y: hitMonster.pos.y },
						kind: player.attackRange > 140 ? "bolt" : "slash",
						team: player.team,
						remaining: 0.24,
						maxLife: 0.24,
					});
					damageMonster(state, world, vision, hitMonster, player.ad, player);
					player.attackCooldown = 1 / player.attackSpeed;
				} else {
					const plant = world.plants.find(
						(pl) =>
							pl.alive && dist(pl.pos, player.pos) <= player.attackRange + 28,
					);
					if (plant) {
						hitPlant(state, vision, plant, player, player.facing, navGrid);
						player.attackCooldown = 0.6;
					}
				}
			}
			stepWorld(state, world, SIM_TICK_DT);
			tickVision(vision, SIM_TICK_DT);
			tickSignals(signals, SIM_TICK_DT);
			acc -= SIM_TICK_DT;
		}
		const teamSignals = getActiveTeamSignals(signals, player.team);
		renderer.render(
			state,
			world,
			vision,
			teamSignals,
			player,
			m.aimPreview,
			Boolean(cmd.attackPressed),
			dt,
		);
		hud.update(state, player, getTeamChat(signals, player.team));
		rafId = requestAnimationFrame(frame);
	};
	rafId = requestAnimationFrame(frame);
}

mountShell(appRoot, RU_STRINGS);
