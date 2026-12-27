import "./styles.css";
import {
	applyBotJungleInteractions,
	computeBotCommands,
	createBotMemory,
} from "./core/bots";
import { getChampionSpec } from "./core/champions";
import { AdvisorSession, type EnemySummary } from "./core/item-advisor";
import {
	canBuyItem,
	computeItemBonuses,
	getItemSpec,
	type ItemSpec,
} from "./core/items";
import {
	createWorldState,
	damageMonster,
	hitPlant,
	stepWorld,
	summonVoidRam,
} from "./core/jungle";
import {
	dist,
	FOUNTAINS,
	JUNGLE_ANCHORS,
	MAP_BUSHES,
	MAP_WALLS,
	toClientCoords,
} from "./core/map";
import { canSurrender, MultiKillTracker } from "./core/match-meta";
import {
	buildMatchRecord,
	computeAggregateStats,
	loadMatchHistory,
	saveMatchRecord,
} from "./core/match-stats";
import { createNavGrid } from "./core/navgrid";
import {
	applySnapshotToState,
	type ClientInputPacket,
	decodeClientInput,
	decodeSnapshot,
	encodeClientInput,
	encodeSnapshotForTeam,
	PROTO_VERSION,
} from "./core/net-protocol";
import {
	createSignalBus,
	emitSignal,
	getActiveTeamSignals,
	getTeamChat,
	type SignalKind,
	tickSignals,
} from "./core/pings";
import {
	appendRoomChat,
	assignPeerToFreeSlot,
	buildMatchParticipantsFromRoom,
	createRoomState,
	movePeerToSlot,
	type RoomState,
	removePeerFromRoom,
	setPeerReady,
	shuffleRoomTeams,
} from "./core/room-protocol";
import { CHAMPION_DEFAULT_KEYSTONE, type KeystoneId } from "./core/runes";
import {
	createMatchState,
	SIM_TICK_DT,
	stepSimulation,
} from "./core/simulation";
import type {
	ChampionState,
	MatchParticipantConfig,
	PlayerCommand,
	SummonerSpellId,
	Team,
	TrinketId,
} from "./core/types";
import {
	activateTrinket,
	createVisionState,
	damageEnemyWard,
	filterVisibleForTeam,
	getChampionTrinket,
	setChampionTrinket,
	swapTrinketOnBase,
	tickVision,
} from "./core/vision";
import { CHAMPION_LORE, MONSTER_LORE, WORLD_MYTH } from "./i18n/lore";
import { RU_STRINGS, type UiStrings } from "./i18n/ru";
import { GameAudio } from "./shell/audio";
import { ChampionOverlay } from "./shell/champion-ui";
import { MatchHud } from "./shell/hud";
import { DesktopHudDock } from "./shell/hud-desktop";
import { createIcon } from "./shell/icons";
import { DesktopInputController } from "./shell/input-desktop";
import { MobileInputController } from "./shell/input-mobile";
import { LoadoutBar } from "./shell/loadout-ui";
import { P2pLobbyPanel } from "./shell/lobby-ui";
import type { P2pLink } from "./shell/p2p-manual";
import type {
	TransportMode,
	TrysteroRoomConnector,
} from "./shell/p2p-trystero";
import { RadialPingMenu } from "./shell/radial-menu";
import { ArenaRenderer } from "./shell/renderer";
import { RoomWaitingPanel } from "./shell/room-ui";
import {
	createSettingsPanel,
	loadGameplaySettings,
	resolveIsDesktopUi,
} from "./shell/settings-ui";
import { ShopOverlay } from "./shell/shop-ui";
import { SoloLobbyPanel } from "./shell/solo-lobby-ui";
import { installTooltipManager } from "./shell/tooltip";

declare const __BUILD_HASH__: string | undefined;
declare const __BUILD_TIME__: string | undefined;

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
	const LAST_HERO_KEY = "aether_rift_last_hero_v1";
	const allHeroIds = [
		"thorn",
		"raven",
		"kaelin",
		"gromgar",
		"solaris",
		"morvena",
		"veyra",
		"zir",
		"bastion",
		"lira",
	];
	let selectedSpec: string | null = null;
	try {
		const saved = window.localStorage.getItem(LAST_HERO_KEY);
		if (saved && allHeroIds.includes(saved)) {
			selectedSpec = saved;
		}
	} catch {
		// ignore storage errors
	}
	const saveLastHero = (id: string): void => {
		try {
			window.localStorage.setItem(LAST_HERO_KEY, id);
		} catch {
			// ignore storage errors
		}
	};
	const LAST_ROLE_KEY = "aether_rift_last_role_v1";
	const allRoles = ["top", "jungle", "mid", "bot", "support"] as const;
	type LaneRole = (typeof allRoles)[number];
	let selectedRole: LaneRole = "mid";
	try {
		const savedRole = window.localStorage.getItem(LAST_ROLE_KEY);
		if (savedRole && (allRoles as readonly string[]).includes(savedRole)) {
			selectedRole = savedRole as LaneRole;
		}
	} catch {
		// ignore storage errors
	}
	const saveLastRole = (r: LaneRole): void => {
		try {
			window.localStorage.setItem(LAST_ROLE_KEY, r);
		} catch {
			// ignore storage errors
		}
	};
	let selectedKeystone: KeystoneId = selectedSpec
		? (CHAMPION_DEFAULT_KEYSTONE[selectedSpec] ?? "sustained")
		: "sustained";
	let selectedSpell2: SummonerSpellId = "heal";
	let selectedTrinket: TrinketId = "ward";

	const hub = createElement("main", "hub-screen");
	const bgCanvas = createElement("canvas", "hub-bg");
	const vignette = createElement("div", "hub-vignette");
	const bgRenderer = new ArenaRenderer(bgCanvas);
	const bgState = createMatchState([]);
	const bgWorld = createWorldState();
	let bgLastTs = performance.now();
	let bgRaf = 0;
	const onBgResize = (): void => bgRenderer.resize();
	window.addEventListener("resize", onBgResize);
	const drawBg = (ts: number): void => {
		const dt = Math.min(0.1, (ts - bgLastTs) / 1000);
		bgLastTs = ts;
		bgRenderer.renderMenuBackdrop(bgState, bgWorld, dt);
		bgRaf = requestAnimationFrame(drawBg);
	};
	bgRaf = requestAnimationFrame(drawBg);
	const stopBg = (): void => {
		cancelAnimationFrame(bgRaf);
		window.removeEventListener("resize", onBgResize);
	};

	const wrapModal = (titleText: string, content: HTMLElement): HTMLElement => {
		const modal = createElement("section", "hub-modal");
		modal.hidden = true;
		const card = createElement("div", "hub-modal-card");
		const head = createElement("div", "shop-header");
		const title = createElement("strong", undefined, titleText);
		const close = createElement("button", "btn btn-sm", "Закрыть");
		close.type = "button";
		close.addEventListener("click", () => {
			modal.hidden = true;
		});
		head.append(title, close);
		card.append(head, content);
		modal.append(card);
		return modal;
	};

	const helpBox = createElement("div", "guide");
	helpBox.append(createElement("h2", undefined, strings.controlsHeading));
	const helpList = createElement("ul", "guide-list");
	for (const item of strings.controls) {
		const li = createElement("li");
		li.append(
			createElement("strong", undefined, `${item.label}: `),
			document.createTextNode(item.detail),
		);
		helpList.append(li);
	}
	helpBox.append(
		createElement("h2", undefined, "Лор: Эфирный Разлом"),
		...WORLD_MYTH.map((p) => createElement("p", "lore-line", p)),
		createElement("h2", undefined, "Стражи глубин и реки"),
		...Object.values(MONSTER_LORE).map((line) =>
			createElement("p", "hint-line", line),
		),
		helpList,
		createElement("h2", undefined, strings.p2pHeading),
		createElement("p", undefined, strings.p2pSummary),
	);
	const helpModal = wrapModal("Справка и лор", helpBox);
	const audioModal = wrapModal(
		"Настройки",
		createSettingsPanel(appAudio, gameplaySettings, (next) => {
			if (next.nickname) {
				playerNick = next.nickname;
				syncMyRoomProfile();
			}
		}),
	);

	const remoteInputs = new Map<string, ClientInputPacket>();
	const disconnectedPeers = new Set<string>();
	let netCloseReason: string | null = null;
	let netRttMs: number | null = null;
	let activeLink: P2pLink | null = null;
	let activeTrystero: TrysteroRoomConnector | null = null;
	const localBuildHash =
		typeof __BUILD_HASH__ !== "undefined" ? __BUILD_HASH__ : "dev";
	let roomState: RoomState | null = null;
	let roomSyncTimer: number | null = null;
	let postStartTimer: number | null = null;
	let myPeerId = "local";
	let playerNick = gameplaySettings.nickname || "Игрок";
	if (!gameplaySettings.nickname) {
		try {
			playerNick =
				window.localStorage.getItem("aether_rift_nick_v1") ||
				`Боец_${Math.floor(Math.random() * 90 + 10)}`;
			gameplaySettings.nickname = playerNick;
		} catch {
			// ignore storage errors
		}
	}
	let onClientSnapshot: ((buf: ArrayBuffer) => void) | null = null;
	let onMatchRoomMsg:
		| ((fromPeer: string, msg: Record<string, unknown>) => void)
		| null = null;

	const stopPostStartTimer = (): void => {
		if (postStartTimer !== null) {
			window.clearInterval(postStartTimer);
			postStartTimer = null;
		}
	};

	const stopRoomSyncTimer = (): void => {
		if (roomSyncTimer !== null) {
			window.clearInterval(roomSyncTimer);
			roomSyncTimer = null;
		}
	};

	const renderRoomPanel = (): void => {
		if (roomState) {
			roomPanel.render(
				roomState,
				myPeerId,
				{ onPickSlot: sendPickSlot },
				PROTO_VERSION,
				localBuildHash,
			);
		}
	};

	const broadcastRoom = (targetPeerId?: string): void => {
		if (roomState && activeLink?.role === "host" && activeTrystero) {
			roomState.hostProtoVersion = PROTO_VERSION;
			roomState.hostBuildHash = localBuildHash;
			activeTrystero.sendRoomJson(
				JSON.stringify({ kind: "state", room: roomState }),
				targetPeerId,
			);
		}
	};

	const launchRoomMatch = (): void => {
		if (!roomState || !activeLink) {
			return;
		}
		stopRoomSyncTimer();
		roomState.started = true;
		roomPanel.root.hidden = true;
		stopBg();
		const participants = buildMatchParticipantsFromRoom(roomState);
		const mySlot =
			roomState.slots.find((s) => s.peerId === myPeerId) ?? roomState.slots[0];
		const remotePeers: RemotePeerBinding[] = [];
		const slotNicknames: Record<string, string> = {};
		for (const sl of roomState.slots) {
			if (sl.peerId) {
				slotNicknames[sl.slotId] = sl.nickname;
				if (sl.peerId !== myPeerId) {
					remotePeers.push({
						peerId: sl.peerId,
						slotId: sl.slotId,
						team: sl.team,
					});
				}
			}
		}
		if (!mySlot) {
			return;
		}
		startMatch(
			root,
			strings,
			mySlot.specId,
			mySlot.team,
			mySlot.keystone,
			mySlot.spell2,
			{
				link: activeLink,
				hostPeerId:
					roomState.hostPeerId !== "pending" ? roomState.hostPeerId : undefined,
				remotePeers,
				consumeRemoteInput: (peerId) => {
					const pkt = remoteInputs.get(peerId) ?? null;
					remoteInputs.delete(peerId);
					return pkt;
				},
				isPeerDisconnected: (peerId) => disconnectedPeers.has(peerId),
				setSnapshotListener: (cb) => {
					onClientSnapshot = cb;
				},
				setMatchRoomListener: (cb) => {
					onMatchRoomMsg = cb;
				},
				sendRoomMsg: (payload, targetPeerId) => {
					activeTrystero?.sendRoomJson(JSON.stringify(payload), targetPeerId);
				},
				getCloseReason: () => netCloseReason,
				getRttMs: () => netRttMs,
				getTransportMode: () => activeTrystero?.getTransportMode() ?? "webrtc",
				canonicalParticipants: participants,
				localSlotId: mySlot.slotId,
				slotNicknames,
			},
			playerNick,
			undefined,
			mySlot.trinket ?? "ward",
		);
	};

	const sendRoomAction = (payload: Record<string, unknown>): void => {
		if (!activeTrystero || !roomState) {
			return;
		}
		if (activeLink?.role === "host") {
			handleHostRoomAction(myPeerId, payload);
		} else {
			const hostTarget =
				roomState.hostPeerId !== "pending" ? roomState.hostPeerId : undefined;
			activeTrystero.sendRoomJson(JSON.stringify(payload), hostTarget);
		}
	};

	const sendPickSlot = (slotId: string): void =>
		sendRoomAction({ kind: "move", slotId });

	const syncMyRoomProfile = (): void => {
		if (!roomState || !activeTrystero || roomState.started) {
			return;
		}
		sendRoomAction({
			kind: "join",
			nick: playerNick,
			specId: selectedSpec ?? "thorn",
			keystone: selectedKeystone,
			spell2: selectedSpell2,
			trinket: selectedTrinket,
			protoVersion: PROTO_VERSION,
			buildHash: localBuildHash,
		});
	};

	const handleHostRoomAction = (
		fromPeer: string,
		msg: Record<string, unknown>,
	): void => {
		if (!roomState) {
			return;
		}
		const kind = msg.kind;
		if (kind === "join") {
			const peerNick = String(msg.nick ?? "Игрок");
			const peerProto = Number(msg.protoVersion ?? 0);
			const peerHash = String(msg.buildHash ?? "");
			const mismatches = roomState.versionMismatchPeers ?? {};
			if (peerProto && peerProto !== PROTO_VERSION) {
				mismatches[fromPeer] =
					`У игрока ${peerNick} несовместимая версия протокола (v${peerProto} ≠ v${PROTO_VERSION}).`;
			} else if (
				peerHash &&
				peerHash !== "dev" &&
				localBuildHash !== "dev" &&
				peerHash !== localBuildHash
			) {
				mismatches[fromPeer] =
					`У игрока ${peerNick} другая сборка (${peerHash} ≠ ${localBuildHash}).`;
			} else {
				delete mismatches[fromPeer];
			}
			roomState.versionMismatchPeers = mismatches;
			assignPeerToFreeSlot(
				roomState,
				fromPeer,
				peerNick,
				String(msg.specId ?? "thorn"),
				(msg.keystone as KeystoneId) ?? "sustained",
				(msg.spell2 as SummonerSpellId) ?? "heal",
				(msg.trinket as TrinketId) ?? "ward",
			);
		} else if (kind === "move") {
			movePeerToSlot(roomState, fromPeer, String(msg.slotId ?? ""));
		} else if (kind === "ready") {
			setPeerReady(roomState, fromPeer, Boolean(msg.ready));
		} else if (kind === "shuffle" && fromPeer === roomState.hostPeerId) {
			shuffleRoomTeams(roomState);
		} else if (kind === "chat") {
			const slot = roomState.slots.find((s) => s.peerId === fromPeer);
			appendRoomChat(
				roomState,
				slot?.nickname ?? "Игрок",
				String(msg.text ?? ""),
			);
		} else if (kind === "start" && fromPeer === roomState.hostPeerId) {
			roomState.started = true;
			broadcastRoom();
			stopPostStartTimer();
			let repeats = 0;
			postStartTimer = window.setInterval(() => {
				repeats += 1;
				if (!roomState?.started || repeats > 8) {
					stopPostStartTimer();
					return;
				}
				broadcastRoom();
			}, 900);
			launchRoomMatch();
			return;
		}
		broadcastRoom();
		renderRoomPanel();
	};

	const roomPanel = new RoomWaitingPanel(playerNick, {
		onPickSlot: sendPickSlot,
		onToggleReady: () => {
			const me = roomState?.slots.find((s) => s.peerId === myPeerId);
			sendRoomAction({ kind: "ready", ready: !me?.ready });
		},
		onShuffle: () => sendRoomAction({ kind: "shuffle" }),
		onStartNow: () => sendRoomAction({ kind: "start" }),
		onSendChat: (text) => sendRoomAction({ kind: "chat", text }),
		onChangeNick: (nick) => {
			playerNick = nick.trim().slice(0, 18) || "Игрок";
			try {
				window.localStorage.setItem("aether_rift_nick_v1", playerNick);
			} catch {
				// ignore storage errors
			}
			syncMyRoomProfile();
		},
		onPickChampion: () => champOverlay.open(selectedSpec ?? "thorn"),
		onPickLoadout: () => loadoutBar.openModal("keystone"),
		onLeave: () => {
			stopRoomSyncTimer();
			stopPostStartTimer();
			onMatchRoomMsg = null;
			remoteInputs.clear();
			disconnectedPeers.clear();
			void activeTrystero?.leave();
			activeTrystero = null;
			activeLink = null;
			roomState = null;
			roomPanel.reset();
			roomPanel.root.hidden = true;
			p2pModal.hidden = false;
		},
	});

	const sendClientJoin = (
		trystero: TrysteroRoomConnector,
		target?: string,
	): void => {
		trystero.sendRoomJson(
			JSON.stringify({
				kind: "join",
				nick: playerNick,
				specId: selectedSpec ?? "thorn",
				keystone: selectedKeystone,
				spell2: selectedSpell2,
				trinket: selectedTrinket,
				protoVersion: PROTO_VERSION,
				buildHash: localBuildHash,
			}),
			target,
		);
	};

	const lobby = new P2pLobbyPanel({
		onEnterRoom: (code, link, trystero) => {
			p2pModal.hidden = true;
			remoteInputs.clear();
			disconnectedPeers.clear();
			activeLink = link;
			activeTrystero = trystero;
			netCloseReason = null;
			netRttMs = null;
			myPeerId = trystero.getSelfId();
			roomPanel.setTransportLabel(trystero.getTransportMode());
			const heroForRoom = selectedSpec ?? "thorn";
			stopRoomSyncTimer();
			if (link.role === "host") {
				roomState = createRoomState(code, myPeerId, false);
				assignPeerToFreeSlot(
					roomState,
					myPeerId,
					playerNick,
					heroForRoom,
					selectedKeystone,
					selectedSpell2,
					selectedTrinket,
				);
				broadcastRoom();
				renderRoomPanel();
				roomSyncTimer = window.setInterval(() => {
					if (roomState && !roomState.started && activeLink?.role === "host") {
						broadcastRoom();
					}
				}, 1200);
			} else {
				roomState = createRoomState(code, "pending", false);
				sendClientJoin(trystero);
				renderRoomPanel();
				roomSyncTimer = window.setInterval(() => {
					if (
						!roomState ||
						roomState.started ||
						activeLink?.role !== "client"
					) {
						return;
					}
					const mySlot = roomState.slots.find((s) => s.peerId === myPeerId);
					const wantedSpec = selectedSpec ?? "thorn";
					const needsSync =
						!mySlot ||
						mySlot.specId !== wantedSpec ||
						mySlot.nickname !== playerNick ||
						mySlot.keystone !== selectedKeystone ||
						mySlot.spell2 !== selectedSpell2;
					if (!needsSync) {
						return;
					}
					const hostTarget =
						roomState.hostPeerId !== "pending"
							? roomState.hostPeerId
							: undefined;
					sendClientJoin(trystero, hostTarget);
				}, 1000);
			}
		},
		onRoomMessage: (fromPeer, json) => {
			try {
				const msg = JSON.parse(json) as Record<string, unknown>;
				if (msg.kind === "state" && msg.room && activeLink?.role === "client") {
					const incoming = msg.room as RoomState;
					const wasStarted = roomState?.started ?? false;
					roomState = incoming;
					if (incoming.started && !wasStarted) {
						launchRoomMatch();
					} else if (!incoming.started) {
						renderRoomPanel();
					}
				} else if (
					typeof msg.kind === "string" &&
					msg.kind.startsWith("match_")
				) {
					onMatchRoomMsg?.(fromPeer, msg);
				} else if (activeLink?.role === "host") {
					handleHostRoomAction(fromPeer, msg);
				}
			} catch {
				// ignore malformed room json
			}
		},
		onPeerJoined: (peerId) => {
			if (!roomState || roomState.started || !activeTrystero) {
				return;
			}
			if (activeLink?.role === "host") {
				broadcastRoom(peerId);
			} else if (activeLink?.role === "client") {
				sendClientJoin(activeTrystero, peerId);
			}
		},
		onPeerLeft: (peerId) => {
			if (!roomState) {
				return;
			}
			if (roomState.started) {
				disconnectedPeers.add(peerId);
				remoteInputs.delete(peerId);
				if (activeLink?.role === "client" && peerId === roomState.hostPeerId) {
					netCloseReason = "Хост вышел — матч завершён";
				}
				return;
			}
			if (activeLink?.role === "host") {
				if (roomState.versionMismatchPeers) {
					delete roomState.versionMismatchPeers[peerId];
				}
				removePeerFromRoom(roomState, peerId);
				broadcastRoom();
				renderRoomPanel();
			}
		},
		onConnected: (link) => {
			stopBg();
			activeLink = link;
			remoteInputs.clear();
			disconnectedPeers.clear();
			netCloseReason = null;
			netRttMs = 0;
			const assignedTeam: Team = link.role === "host" ? "blue" : "red";
			const manualRemote: RemotePeerBinding[] =
				link.role === "host"
					? [{ peerId: "manual", slotId: "enemy_0", team: "red" }]
					: [];
			startMatch(
				root,
				strings,
				selectedSpec ?? "thorn",
				assignedTeam,
				selectedKeystone,
				selectedSpell2,
				{
					link,
					remotePeers: manualRemote,
					consumeRemoteInput: (peerId) => {
						const pkt = remoteInputs.get(peerId) ?? null;
						remoteInputs.delete(peerId);
						return pkt;
					},
					isPeerDisconnected: (peerId) => disconnectedPeers.has(peerId),
					setSnapshotListener: (cb) => {
						onClientSnapshot = cb;
					},
					getCloseReason: () => netCloseReason,
					getRttMs: () => netRttMs,
				},
				undefined,
				undefined,
				selectedTrinket,
			);
		},
		onMessage: (buf, fromPeer) => {
			if (activeLink?.role === "host") {
				try {
					const pkt = decodeClientInput(buf);
					remoteInputs.set(fromPeer || "manual", pkt);
				} catch {
					// ignore malformed peer frame
				}
			} else if (onClientSnapshot) {
				onClientSnapshot(buf);
			}
		},
		onClosed: (reason) => {
			netCloseReason = reason;
			remoteInputs.clear();
		},
		onTransport: (mode) => {
			roomPanel.setTransportLabel(mode);
		},
		onRtt: (ms) => {
			netRttMs = ms;
		},
	});
	const p2pModal = wrapModal("P2P-комната", lobby.root);
	if (new URLSearchParams(window.location.search).get("room")) {
		p2pModal.hidden = false;
	}

	const playBtn = createElement(
		"button",
		"btn btn-primary hub-play-btn",
		"Одиночная игра",
	);
	playBtn.type = "button";

	const stepHero = (delta: number): void => {
		const idx = selectedSpec ? allHeroIds.indexOf(selectedSpec) : -1;
		const nextIdx = (idx + delta + allHeroIds.length) % allHeroIds.length;
		const nextId = allHeroIds[nextIdx];
		if (!nextId) {
			return;
		}
		selectedSpec = nextId;
		selectedKeystone = CHAMPION_DEFAULT_KEYSTONE[nextId] ?? "sustained";
		saveLastHero(nextId);
		if (!soloLobby.root.hidden) {
			soloLobby.render(nextId, selectedRole);
		}
	};

	const champOverlay = new ChampionOverlay({
		initialSpecId: selectedSpec ?? "thorn",
		initialKeystone: selectedKeystone,
		initialSpell2: selectedSpell2,
		onApply: (specId, keystone, spell2) => {
			selectedSpec = specId;
			selectedKeystone = keystone;
			selectedSpell2 = spell2;
			saveLastHero(specId);
			if (!soloLobby.root.hidden) {
				soloLobby.render(specId, selectedRole);
			}
			syncMyRoomProfile();
		},
	});

	const topIcons = createElement("nav", "hub-top-bar");
	const makeHubIcon = (
		icon: string,
		label: string,
		onClick: () => void,
	): HTMLButtonElement => {
		const b = createElement("button", "hud-icon-btn hub-icon-btn");
		b.type = "button";
		b.setAttribute("aria-label", label);
		b.title = label;
		b.append(createIcon(icon, 18));
		b.addEventListener("click", onClick);
		return b;
	};
	const topBrand = createElement("span", "hub-top-brand", strings.appTitle);
	const topTools = createElement("div", "hub-top-tools");
	topTools.append(
		makeHubIcon("settings", "Настройки", () => {
			audioModal.hidden = false;
		}),
		makeHubIcon("tab", "Справка", () => {
			helpModal.hidden = false;
		}),
		makeHubIcon("fullscreen", "На весь экран", () => {
			if (document.fullscreenElement) {
				void document.exitFullscreen();
			} else if (document.fullscreenEnabled) {
				void document.documentElement.requestFullscreen();
			}
		}),
	);
	topIcons.append(topBrand, topTools);

	const loadoutBar = new LoadoutBar(
		() => ({
			keystone: selectedKeystone,
			spell2: selectedSpell2,
			trinket: selectedTrinket,
		}),
		(patch) => {
			if (patch.keystone) {
				selectedKeystone = patch.keystone;
			}
			if (patch.spell2) {
				selectedSpell2 = patch.spell2;
			}
			if (patch.trinket) {
				selectedTrinket = patch.trinket;
			}
			syncMyRoomProfile();
		},
	);

	const soloLobby = new SoloLobbyPanel(
		{
			onStepHero: stepHero,
			onOpenChampions: () => champOverlay.open(selectedSpec ?? "thorn"),
			onSelectRole: (role) => {
				selectedRole = role;
				saveLastRole(role);
				soloLobby.render(selectedSpec ?? "thorn", selectedRole);
			},
			onStartMatch: () => {
				const chosen = selectedSpec ?? "thorn";
				soloLobby.root.hidden = true;
				stopBg();
				const assignedTeam: Team = Math.random() < 0.5 ? "blue" : "red";
				startMatch(
					root,
					strings,
					chosen,
					assignedTeam,
					selectedKeystone,
					selectedSpell2,
					undefined,
					playerNick,
					selectedRole,
					selectedTrinket,
				);
			},
			onBack: () => {
				soloLobby.root.hidden = true;
			},
		},
		loadoutBar.root,
	);

	const hero = createElement("div", "hub-hero");
	hero.append(
		createElement("h1", undefined, strings.appTitle),
		createElement(
			"p",
			"hub-tagline",
			"Мобильная и ПК веб-MOBA 5v5 без собственного сервера",
		),
	);

	const actions = createElement("div", "hub-actions");
	playBtn.addEventListener("click", () => {
		if (!selectedSpec) {
			selectedSpec = "thorn";
			saveLastHero("thorn");
		}
		soloLobby.open(selectedSpec, selectedRole, loadoutBar.root);
	});
	const statsBody = createElement("div", "ab-list");
	const renderStatsBody = (): void => {
		const history = loadMatchHistory();
		const agg = computeAggregateStats(history);
		const summary = createElement("p", "hint-line");
		const favName = agg.favoriteSpecId
			? getChampionSpec(agg.favoriteSpecId).name
			: "—";
		summary.textContent = `Матчей: ${agg.totalMatches} · Побед: ${agg.wins} (${agg.winRatePct} %) · Ср. K/D/A: ${agg.avgKills}/${agg.avgDeaths}/${agg.avgAssists} · Ср. CS: ${agg.avgCs} · Любимый герой: ${favName}`;
		const rows = history.slice(0, 12).map((r) => {
			const row = createElement(
				"div",
				r.won ? "stats-card-row is-win" : "stats-card-row is-loss",
			);
			const mins = Math.floor(r.durationSec / 60);
			const secs = String(r.durationSec % 60).padStart(2, "0");
			row.textContent = `${r.won ? "Победа" : "Поражение"} · ${getChampionSpec(r.playerSpecId).name} · ${r.kills}/${r.deaths}/${r.assists} · ${r.cs} CS · ${r.gold}g · ${mins}:${secs} · ${r.mode === "p2p" ? "P2P" : "Соло"} · MVP: ${getChampionSpec(r.mvpSpecId).name}`;
			return row;
		});
		statsBody.replaceChildren(summary, ...rows);
	};
	const statsModal = wrapModal("Статистика матчей", statsBody);

	const p2pBtn = createElement("button", "btn", "P2P-комната");
	p2pBtn.type = "button";
	p2pBtn.addEventListener("click", () => {
		p2pModal.hidden = false;
	});
	const champBtn = createElement("button", "btn", "Чемпионы");
	champBtn.type = "button";
	champBtn.addEventListener("click", () =>
		champOverlay.open(selectedSpec ?? "thorn"),
	);
	const statsBtn = createElement("button", "btn", "Статистика");
	statsBtn.type = "button";
	statsBtn.addEventListener("click", () => {
		renderStatsBody();
		statsModal.hidden = false;
	});
	actions.append(playBtn, p2pBtn, champBtn, statsBtn);

	appAudio.setMusicMood("lobby");
	const rotateOverlay = createElement("aside", "rotate-overlay");
	rotateOverlay.append(
		createElement("h2", undefined, strings.rotateTitle),
		createElement("p", undefined, strings.rotateHint),
	);
	const rawBuildTime =
		typeof __BUILD_TIME__ !== "undefined" ? __BUILD_TIME__ : "";
	const localBuildTime = (() => {
		if (!rawBuildTime) {
			return "";
		}
		const d = new Date(rawBuildTime);
		if (Number.isNaN(d.getTime())) {
			return rawBuildTime;
		}
		return d.toLocaleString("ru-RU", {
			dateStyle: "short",
			timeStyle: "short",
		});
	})();
	const buildMeta = createElement(
		"div",
		"hub-build-meta",
		localBuildTime
			? `Сборка ${localBuildHash} · ${localBuildTime}`
			: `Сборка ${localBuildHash}`,
	);
	hub.append(bgCanvas, vignette, topIcons, hero, actions, buildMeta);
	root.replaceChildren(
		hub,
		soloLobby.root,
		roomPanel.root,
		champOverlay.root,
		loadoutBar.modal,
		statsModal,
		p2pModal,
		audioModal,
		helpModal,
		rotateOverlay,
	);
}

const appAudio = new GameAudio();
const gameplaySettings = loadGameplaySettings();

const appRoot = document.getElementById("app");
if (!appRoot) {
	throw new Error("Missing #app mount container");
}

document.addEventListener(
	"pointerdown",
	() => {
		appAudio.unlock();
	},
	{ once: true },
);

function syncOwnedItemEffects(
	player: ChampionState,
	ownedIds: readonly string[],
	item: ItemSpec,
	sign: 1 | -1,
): void {
	player.ad += (item.stats.ad ?? 0) * sign;
	player.ap += (item.stats.ap ?? 0) * sign;
	player.maxHp += (item.stats.hp ?? 0) * sign;
	player.hp = Math.max(
		1,
		Math.min(player.maxHp, player.hp + (item.stats.hp ?? 0) * sign),
	);
	player.maxMana += (item.stats.mana ?? 0) * sign;
	player.mana = Math.max(
		0,
		Math.min(player.maxMana, player.mana + (item.stats.mana ?? 0) * sign),
	);
	player.armor += (item.stats.armor ?? 0) * sign;
	player.mr += (item.stats.mr ?? 0) * sign;
	player.moveSpeed += (item.stats.moveSpeed ?? 0) * sign;
	const bonuses = computeItemBonuses(ownedIds);
	player.critPct = bonuses.critPct;
	player.vampPct = bonuses.vampPct;
	player.abilityHaste = bonuses.abilityHaste;
	player.armorPenPct = bonuses.armorPenPct;
	player.hasAntiHeal = bonuses.hasAntiHeal;
}

function buildEnemyList(enemies: readonly ChampionState[]): EnemySummary[] {
	return enemies.map((e) => {
		const isTank = e.specId === "thorn" || e.specId === "bastion";
		const isAp = e.specId === "solaris";
		return {
			specId: e.specId,
			level: e.level,
			kills: e.kills,
			physicalThreat: isAp ? 0.2 : 0.85,
			magicThreat: isAp ? 0.95 : 0.2,
			tankiness: isTank ? 0.85 : 0.25,
			healThreat: e.specId === "thorn" ? 0.7 : 0.2,
			ccThreat: e.specId === "bastion" ? 0.9 : 0.4,
			lateScaling: e.specId === "veyra" || e.specId === "solaris" ? 0.9 : 0.45,
		};
	});
}

interface RemotePeerBinding {
	readonly peerId: string;
	readonly slotId: string;
	readonly team: Team;
}

interface P2pRuntime {
	readonly link: P2pLink;
	readonly hostPeerId?: string;
	readonly remotePeers: readonly RemotePeerBinding[];
	readonly consumeRemoteInput: (peerId: string) => ClientInputPacket | null;
	readonly isPeerDisconnected: (peerId: string) => boolean;
	readonly setSnapshotListener: (
		cb: ((buf: ArrayBuffer) => void) | null,
	) => void;
	readonly setMatchRoomListener?: (
		cb: ((fromPeer: string, msg: Record<string, unknown>) => void) | null,
	) => void;
	readonly sendRoomMsg?: (
		payload: Record<string, unknown>,
		targetPeerId?: string,
	) => void;
	readonly getCloseReason: () => string | null;
	readonly getRttMs: () => number | null;
	readonly getTransportMode?: () => TransportMode;
	readonly canonicalParticipants?: ReturnType<
		typeof buildMatchParticipantsFromRoom
	>;
	readonly localSlotId?: string;
	readonly slotNicknames?: Readonly<Record<string, string>>;
}

function startMatch(
	root: HTMLElement,
	strings: Readonly<UiStrings>,
	specId: string,
	team: Team,
	keystone: KeystoneId,
	spell2: SummonerSpellId,
	p2p?: P2pRuntime,
	localNickname = "Игрок",
	preferredRole?: ChampionState["role"],
	trinket: TrinketId = "ward",
): void {
	const enemyTeam: Team = team === "blue" ? "red" : "blue";
	const enemySpec = specId === "thorn" ? "veyra" : "thorn";
	const navGrid = createNavGrid(MAP_WALLS);
	const vision = createVisionState();
	const world = createWorldState();
	const signals = createSignalBus();
	const botMemory = createBotMemory();
	const advisor = new AdvisorSession(8);
	const ownedIds: string[] = [];
	let lastBoughtId: string | null = null;
	let pinnedId: string | null = null;
	let autoBuyItem: ItemSpec | null = null;

	const roster = ["thorn", "kaelin", "solaris", "veyra", "bastion"] as const;
	const roles = ["top", "jungle", "mid", "bot", "support"] as const;
	const playerRole: (typeof roles)[number] =
		preferredRole ?? getChampionSpec(specId).role;
	const allySpecs = roster.filter((id) => id !== specId).slice(0, 4);
	const allyRoles = roles.filter((r) => r !== playerRole).slice(0, 4);
	const localId = p2p?.localSlotId ?? "player";
	const participants: readonly MatchParticipantConfig[] =
		p2p?.canonicalParticipants ?? [
			{
				id: "player",
				specId,
				team,
				role: playerRole,
				keystone,
				trinket,
				summonerSpells: ["flash", spell2] as [SummonerSpellId, SummonerSpellId],
			},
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
		participants.filter((p) => p.id !== localId).map((p) => p.id),
	);
	const state = createMatchState(participants);
	for (const part of participants) {
		if (part.trinket) {
			setChampionTrinket(vision, part.id, part.trinket);
		}
	}
	const player =
		state.champions.find((c) => c.id === localId) ?? state.champions[0];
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

	const isChampOnFountain = (c: ChampionState): boolean =>
		c.deadTimer > 0 ||
		dist(c.pos, FOUNTAINS[c.team].pos) <= FOUNTAINS[c.team].radius + 60;
	const isOnFountain = (): boolean => isChampOnFountain(player);
	const isNetClient = p2p?.link.role === "client";
	const sendToHost = (payload: Record<string, unknown>): void => {
		if (isNetClient) {
			p2p?.sendRoomMsg?.(payload, p2p.hostPeerId);
		}
	};

	const buyItem = (item: ItemSpec): void => {
		if (!isOnFountain() || !canBuyItem(ownedIds, player.gold, item)) {
			return;
		}
		if (isNetClient) {
			lastBoughtId = item.id;
			sendToHost({ kind: "match_buy", itemId: item.id });
			return;
		}
		player.gold -= item.cost;
		ownedIds.push(item.id);
		lastBoughtId = item.id;
		syncOwnedItemEffects(player, ownedIds, item, 1);
	};

	const sellItem = (itemId: string): void => {
		if (!isOnFountain()) {
			return;
		}
		if (isNetClient) {
			if (ownedIds.includes(itemId)) {
				lastBoughtId = null;
				sendToHost({ kind: "match_sell", itemId });
			}
			return;
		}
		const idx = ownedIds.indexOf(itemId);
		if (idx < 0) {
			return;
		}
		const item = getItemSpec(itemId);
		ownedIds.splice(idx, 1);
		player.gold += Math.round(item.cost * 0.7);
		syncOwnedItemEffects(player, ownedIds, item, -1);
		if (lastBoughtId === itemId) {
			lastBoughtId = null;
		}
	};

	const undoBuy = (): void => {
		if (!isOnFountain() || !lastBoughtId) {
			return;
		}
		if (isNetClient) {
			lastBoughtId = null;
			sendToHost({ kind: "match_undo" });
			return;
		}
		const idx = ownedIds.indexOf(lastBoughtId);
		if (idx < 0) {
			return;
		}
		const item = getItemSpec(lastBoughtId);
		ownedIds.splice(idx, 1);
		player.gold += item.cost;
		syncOwnedItemEffects(player, ownedIds, item, -1);
		lastBoughtId = null;
	};

	const startRecallAutoBuy = (item: ItemSpec): void => {
		autoBuyItem = item;
		mobileInput.triggerRecall();
	};

	const shop = new ShopOverlay({
		onBuy: buyItem,
		onSell: sellItem,
		onUndo: undoBuy,
		onPin: (id) => {
			pinnedId = id;
			if (id) {
				advisor.pinItem(id);
			} else {
				advisor.clearPin();
			}
		},
		onRecallAutoBuy: startRecallAutoBuy,
		onSwapTrinket: (tr) => {
			if (!isOnFountain()) {
				return;
			}
			if (isNetClient) {
				sendToHost({ kind: "match_trinket_swap", trinket: tr });
				return;
			}
			swapTrinketOnBase(vision, player.id, tr, state.time);
		},
	});

	appAudio.unlock();
	appAudio.setMusicMood("lane");
	appAudio.playJingle("match_start");
	const playerLore = CHAMPION_LORE[specId];
	if (playerLore) {
		emitSignal(
			signals,
			team,
			`lore_${specId}`,
			getChampionSpec(specId).name,
			"on_my_way",
			player.pos,
			playerLore.greeting,
			0,
			true,
		);
	}
	const matchSettingsModal = createElement("section", "hub-modal");
	matchSettingsModal.hidden = true;
	const msCard = createElement("div", "hub-modal-card");
	const msHead = createElement("div", "shop-header");
	msHead.append(createElement("strong", undefined, "Настройки"));
	const msClose = createElement("button", "btn btn-sm", "Закрыть");
	msClose.type = "button";
	msClose.addEventListener("click", () => {
		matchSettingsModal.hidden = true;
	});
	msHead.append(msClose);
	msCard.append(
		msHead,
		createSettingsPanel(appAudio, gameplaySettings, () => {
			// live state updated in place
		}),
	);
	matchSettingsModal.append(msCard);
	let spectateIdx = 0;
	let prevFxCount = 0;
	let prevEventCount = 0;
	let prevAliveEpics = world.monsters.filter(
		(m) =>
			m.alive &&
			m.kind !== "blue_buff" &&
			m.kind !== "red_buff" &&
			m.kind !== "scuttler",
	).length;
	let prevBlueDragons = 0;
	let prevRedDragons = 0;
	let prevBlueLord = 0;
	let prevRedLord = 0;
	let lastCombatTime = Number.NEGATIVE_INFINITY;
	const multiKillTracker = new MultiKillTracker();
	let endJinglePlayed = false;

	let rafId = 0;
	const hud = new MatchHud({
		onRecall: () => mobileInput.triggerRecall(),
		onFullscreen: toggleFullscreen,
		onToggleMute: () => {
			appAudio.unlock();
			return appAudio.toggleMute();
		},
		onOpenSettings: () => {
			matchSettingsModal.hidden = false;
		},
		onRestart: () => {
			p2p?.setMatchRoomListener?.(null);
			cancelAnimationFrame(rafId);
			window.removeEventListener("resize", onResize);
			mountShell(root, strings);
		},
		onToggleShop: () => shop.toggle(),
		onQuickBuy: (item) => {
			if (isOnFountain()) {
				buyItem(item);
			} else if (gameplaySettings.autoBuyRecall) {
				startRecallAutoBuy(item);
			}
		},

		onSummonRam: () => {
			if (isNetClient) {
				sendToHost({ kind: "match_ram" });
				return;
			}
			if (summonVoidRam(world, player, "mid")) {
				hud.showBanner("Таран Бездны призван на центр!");
			}
		},
		onSpectateStep: (delta) => {
			const aliveAllies = state.champions.filter(
				(c) => c.team === player.team && c.id !== player.id && c.deadTimer <= 0,
			);
			if (aliveAllies.length > 0) {
				spectateIdx =
					(spectateIdx + delta + aliveAllies.length) % aliveAllies.length;
			}
		},
		onSpectateSelect: (champId) => {
			const aliveAllies = state.champions.filter(
				(c) => c.team === player.team && c.id !== player.id && c.deadTimer <= 0,
			);
			const foundIdx = aliveAllies.findIndex((c) => c.id === champId);
			if (foundIdx >= 0) {
				spectateIdx = foundIdx;
			}
		},
		onEmitPing: (kind, text) => {
			appAudio.unlock();
			appAudio.playPing();
			const dragonPit = JUNGLE_ANCHORS.find((a) => a.kind === "dragon_pit");
			const targetPos =
				kind === "objective" && dragonPit
					? dragonPit.pos
					: { x: player.pos.x, y: player.pos.y };
			const actorName = getChampionSpec(player.specId).name;
			emitSignal(
				signals,
				player.team,
				player.id,
				actorName,
				kind,
				targetPos,
				text,
				state.time,
				false,
			);
			if (isNetClient) {
				sendToHost({
					kind: "match_chat",
					sigKind: kind,
					x: Math.round(targetPos.x),
					y: Math.round(targetPos.y),
					text,
				});
			} else {
				relayMatchChat(
					player.id,
					actorName,
					player.team,
					kind,
					targetPos,
					text,
				);
			}
		},
		onSendChat: (text) => {
			const clean = text.trim().slice(0, 140);
			if (!clean) {
				return;
			}
			const actorName = getChampionSpec(player.specId).name;
			emitSignal(
				signals,
				player.team,
				player.id,
				actorName,
				"on_my_way",
				player.pos,
				clean,
				state.time,
				false,
			);
			if (isNetClient) {
				sendToHost({
					kind: "match_chat",
					sigKind: "on_my_way",
					x: Math.round(player.pos.x),
					y: Math.round(player.pos.y),
					text: clean,
				});
			} else {
				relayMatchChat(
					player.id,
					actorName,
					player.team,
					"on_my_way",
					player.pos,
					clean,
				);
			}
		},
		onOpenRadial: () => radial.open(),
		onSurrender: () => {
			if (!canSurrender(state.time)) {
				return;
			}
			if (isNetClient) {
				sendToHost({ kind: "match_surrender" });
				return;
			}
			state.phase = "ended";
			state.winner = enemyTeam;
		},
	});
	const desktopInput = new DesktopInputController(
		renderer,
		() => hud.toggleScoreboard(),
		() => shop.toggle(),
	);

	let pcCastSlot: PlayerCommand["castSlot"];
	let pcLevelSlot: PlayerCommand["levelUpSlot"];
	let pcSummoner: PlayerCommand["summonerIndex"];
	let pcRecall = false;

	const pcDock = new DesktopHudDock({
		onCast: (slot) => {
			pcCastSlot = slot;
		},
		onLevelUp: (slot) => {
			pcLevelSlot = slot;
		},
		onSummoner: (idx) => {
			pcSummoner = idx;
		},
		onRecall: () => {
			pcRecall = true;
		},
		onPlaceWard: () => {
			if (isNetClient) {
				sendToHost({
					kind: "match_trinket_use",
					x: Math.round(player.pos.x),
					y: Math.round(player.pos.y),
				});
				return;
			}
			if (activateTrinket(vision, player, player.pos, state.time)) {
				hud.showBanner("Тринкет активирован");
			}
		},
		onUseSweeper: () => {
			if (isNetClient) {
				sendToHost({
					kind: "match_trinket_use",
					x: Math.round(player.pos.x),
					y: Math.round(player.pos.y),
				});
				return;
			}
			if (activateTrinket(vision, player, player.pos, state.time)) {
				hud.showBanner("Тринкет активирован");
			}
		},
		onSummonRam: () => {
			if (isNetClient) {
				sendToHost({ kind: "match_ram" });
				return;
			}
			if (summonVoidRam(world, player, "mid")) {
				hud.showBanner("Таран Бездны призван на центр!");
			}
		},
		onToggleShop: () => shop.toggle(),
		onQuickBuy: (item) => {
			if (isOnFountain()) {
				buyItem(item);
			} else if (gameplaySettings.autoBuyRecall) {
				startRecallAutoBuy(item);
			}
		},
		onToggleChat: () => hud.chatPanel.toggle(),
	});

	const applyUiMode = (): void => {
		const isDesktop = resolveIsDesktopUi(gameplaySettings.uiMode);
		mobileInput.root.hidden = isDesktop;
		pcDock.root.hidden = !isDesktop;
		const mobBottom = hud.root.querySelector(
			".hud-bottom",
		) as HTMLElement | null;
		const mobShopBar = hud.root.querySelector(
			".shop-bar",
		) as HTMLElement | null;
		if (mobBottom) {
			mobBottom.hidden = isDesktop;
		}
		if (mobShopBar) {
			mobShopBar.hidden = isDesktop;
		}
		const compactMobile = !isDesktop && window.innerHeight <= 540;
		arenaRoot.classList.toggle("is-desktop-ui", isDesktop);
		renderer.setMinimapPlacement(
			isDesktop ? 188 : compactMobile ? 92 : 124,
			isDesktop ? "bottom-left" : "top-left",
		);
	};
	applyUiMode();

	const rotateOverlay = createElement("aside", "rotate-overlay");
	rotateOverlay.append(
		createElement("h2", undefined, strings.rotateTitle),
		createElement("p", undefined, strings.rotateHint),
	);

	const radial = new RadialPingMenu((kind, text) => {
		appAudio.unlock();
		appAudio.playPing();
		const dragonPit = JUNGLE_ANCHORS.find((a) => a.kind === "dragon_pit");
		const targetPos =
			kind === "objective" && dragonPit
				? dragonPit.pos
				: { x: player.pos.x, y: player.pos.y };
		emitSignal(
			signals,
			player.team,
			player.id,
			getChampionSpec(player.specId).name,
			kind,
			targetPos,
			text,
			state.time,
			false,
		);
	});
	const onRadialKeyDown = (e: KeyboardEvent): void => {
		const tag = (e.target as HTMLElement | null)?.tagName;
		if (tag === "INPUT" || tag === "TEXTAREA") {
			return;
		}
		if (e.code === "KeyC" && !radial.isOpen()) {
			radial.open();
		}
	};
	const onRadialKeyUp = (e: KeyboardEvent): void => {
		if (e.code === "KeyC" && radial.isOpen()) {
			radial.commit();
		}
	};
	const onRadialMove = (e: PointerEvent): void => {
		radial.updatePointer(e.clientX, e.clientY);
	};
	let touchHoldTimer: number | null = null;
	canvas.addEventListener("pointerdown", (e) => {
		if (e.pointerType !== "touch") {
			return;
		}
		const cx = window.innerWidth * 0.5;
		const cy = window.innerHeight * 0.5;
		if (Math.hypot(e.clientX - cx, e.clientY - cy) <= 120) {
			touchHoldTimer = window.setTimeout(() => radial.open(), 360);
		}
	});
	const cancelHold = (): void => {
		if (touchHoldTimer !== null) {
			window.clearTimeout(touchHoldTimer);
			touchHoldTimer = null;
		}
		if (radial.isOpen()) {
			radial.commit();
		}
	};
	window.addEventListener("keydown", onRadialKeyDown);
	window.addEventListener("keyup", onRadialKeyUp);
	window.addEventListener("pointermove", onRadialMove);
	window.addEventListener("pointerup", cancelHold);

	arenaRoot.append(
		canvas,
		hud.root,
		mobileInput.root,
		pcDock.root,
		shop.root,
		radial.root,
		matchSettingsModal,
		rotateOverlay,
	);
	root.replaceChildren(arenaRoot);

	const onResize = (): void => renderer.resize();
	window.addEventListener("resize", onResize);

	const remotePeers: readonly RemotePeerBinding[] =
		p2p?.link.role === "host" ? p2p.remotePeers : [];
	const syncedOwnedItems: Record<string, string[]> = {};
	const lastBoughtByChamp = new Map<string, string>();
	const relayMatchChat = (
		actorId: string,
		actorName: string,
		msgTeam: Team,
		sigKind: SignalKind,
		pos: { readonly x: number; readonly y: number },
		text: string,
	): void => {
		if (p2p?.link.role !== "host" || !p2p.sendRoomMsg) {
			return;
		}
		for (const rp of remotePeers) {
			if (rp.team === msgTeam && !p2p.isPeerDisconnected(rp.peerId)) {
				p2p.sendRoomMsg(
					{
						kind: "match_chat_relay",
						actorId,
						actorName,
						team: msgTeam,
						sigKind,
						x: Math.round(pos.x),
						y: Math.round(pos.y),
						text,
					},
					rp.peerId,
				);
			}
		}
	};
	let netSeq = 0;
	let netSendAcc = 0;
	const lastRemoteInputs = new Map<string, ClientInputPacket>();
	let lastSentInputSig = "";
	let lastInputSendMs = 0;
	if (p2p?.link.role === "client") {
		p2p.setSnapshotListener((buf) => {
			try {
				const snap = decodeSnapshot(buf);
				applySnapshotToState(state, world, snap, vision, syncedOwnedItems);
				const mySynced = syncedOwnedItems[player.id];
				if (mySynced) {
					ownedIds.splice(0, ownedIds.length, ...mySynced);
				}
			} catch {
				// ignore malformed snapshot
			}
		});
		p2p.setMatchRoomListener?.((_fromPeer, msg) => {
			if (msg.kind !== "match_chat_relay") {
				return;
			}
			const msgTeam: Team = msg.team === "red" ? "red" : "blue";
			if (msgTeam !== player.team) {
				return;
			}
			emitSignal(
				signals,
				msgTeam,
				String(msg.actorId ?? ""),
				String(msg.actorName ?? "Союзник"),
				(msg.sigKind as SignalKind) ?? "on_my_way",
				{ x: Number(msg.x ?? 0), y: Number(msg.y ?? 0) },
				String(msg.text ?? "").slice(0, 140),
				state.time,
				false,
			);
		});
	} else if (p2p?.link.role === "host") {
		p2p.setMatchRoomListener?.((fromPeer, msg) => {
			const binding = remotePeers.find((rp) => rp.peerId === fromPeer);
			if (!binding) {
				return;
			}
			const champ = state.champions.find((c) => c.id === binding.slotId);
			if (!champ) {
				return;
			}
			const owned = syncedOwnedItems[champ.id] ?? [];
			syncedOwnedItems[champ.id] = owned;
			if (msg.kind === "match_buy" && typeof msg.itemId === "string") {
				try {
					const item = getItemSpec(msg.itemId);
					if (isChampOnFountain(champ) && canBuyItem(owned, champ.gold, item)) {
						champ.gold -= item.cost;
						owned.push(item.id);
						lastBoughtByChamp.set(champ.id, item.id);
						syncOwnedItemEffects(champ, owned, item, 1);
					}
				} catch {
					// ignore invalid item id
				}
			} else if (msg.kind === "match_sell" && typeof msg.itemId === "string") {
				if (isChampOnFountain(champ)) {
					const idx = owned.indexOf(msg.itemId);
					if (idx >= 0) {
						const item = getItemSpec(msg.itemId);
						owned.splice(idx, 1);
						champ.gold += Math.round(item.cost * 0.7);
						syncOwnedItemEffects(champ, owned, item, -1);
						if (lastBoughtByChamp.get(champ.id) === item.id) {
							lastBoughtByChamp.delete(champ.id);
						}
					}
				}
			} else if (msg.kind === "match_undo") {
				const lastId = lastBoughtByChamp.get(champ.id);
				if (isChampOnFountain(champ) && lastId) {
					const idx = owned.indexOf(lastId);
					if (idx >= 0) {
						const item = getItemSpec(lastId);
						owned.splice(idx, 1);
						champ.gold += item.cost;
						syncOwnedItemEffects(champ, owned, item, -1);
						lastBoughtByChamp.delete(champ.id);
					}
				}
			} else if (
				msg.kind === "match_trinket_swap" &&
				(msg.trinket === "ward" ||
					msg.trinket === "control_ward" ||
					msg.trinket === "sweeper")
			) {
				if (isChampOnFountain(champ)) {
					swapTrinketOnBase(vision, champ.id, msg.trinket, state.time);
				}
			} else if (msg.kind === "match_trinket_use") {
				activateTrinket(
					vision,
					champ,
					{ x: Number(msg.x ?? champ.pos.x), y: Number(msg.y ?? champ.pos.y) },
					state.time,
				);
			} else if (msg.kind === "match_ram") {
				summonVoidRam(world, champ, "mid");
			} else if (msg.kind === "match_chat") {
				const clean = String(msg.text ?? "")
					.trim()
					.slice(0, 140);
				if (!clean) {
					return;
				}
				const actorName = getChampionSpec(champ.specId).name;
				const sigKind = (msg.sigKind as SignalKind) ?? "on_my_way";
				const pos = {
					x: Number(msg.x ?? champ.pos.x),
					y: Number(msg.y ?? champ.pos.y),
				};
				emitSignal(
					signals,
					champ.team,
					champ.id,
					actorName,
					sigKind,
					pos,
					clean,
					state.time,
					false,
				);
				relayMatchChat(champ.id, actorName, champ.team, sigKind, pos, clean);
			} else if (msg.kind === "match_surrender" && canSurrender(state.time)) {
				state.phase = "ended";
				state.winner = champ.team === "blue" ? "red" : "blue";
			}
		});
	}

	let lastTickCmd: PlayerCommand = { championId: player.id };
	let lastTs = performance.now();
	let acc = 0;
	const frame = (ts: number): void => {
		const dt = Math.min(0.1, (ts - lastTs) / 1000);
		lastTs = ts;
		acc += dt;

		const visEnemiesNow = filterVisibleForTeam(
			state,
			vision,
			player.team,
			MAP_BUSHES,
		).champions.filter((c) => c.team !== player.team);
		mobileInput.sync(player, vision, visEnemiesNow);
		const mobAim = mobileInput.peekAim();
		const pcAim = desktopInput.peekAim(player);
		let latestAim = mobAim.active ? mobAim : pcAim;

		while (acc >= SIM_TICK_DT) {
			const m = mobileInput.consume(player);
			const d = desktopInput.consume(player);
			latestAim = m.aimPreview.active ? m.aimPreview : d.aimPreview;
			if (d.stopNow) {
				player.path = [];
			}
			const tPos = m.trinketPos ?? d.wardPos;
			if (tPos) {
				if (isNetClient) {
					sendToHost({
						kind: "match_trinket_use",
						x: Math.round(tPos.x),
						y: Math.round(tPos.y),
					});
				} else if (activateTrinket(vision, player, tPos, state.time)) {
					hud.showBanner("Тринкет активирован");
				}
			}
			if (d.summonRam) {
				if (isNetClient) {
					sendToHost({ kind: "match_ram" });
				} else if (summonVoidRam(world, player, "mid")) {
					hud.showBanner("Таран Бездны призван на центр!");
				}
			}
			const cmd: PlayerCommand = {
				championId: player.id,
				moveDir: m.moveDir,
				moveTarget: d.moveTarget,
				attackPressed:
					m.attackPressed ||
					d.attackPressed ||
					(resolveIsDesktopUi(gameplaySettings.uiMode) && d.autoAcquire),
				attackTargetId: m.attackTargetId,
				focusPreference: m.focusPreference,
				castSlot: m.castSlot ?? d.castSlot ?? pcCastSlot,
				castDir: m.castDir ?? d.castDir,
				castPos: d.castPos,
				castTargetId: m.attackTargetId,
				summonerIndex: m.summonerIndex ?? d.summonerIndex ?? pcSummoner,
				recall: m.recall || d.recall || pcRecall,
				levelUpSlot: m.levelUpSlot ?? d.levelUpSlot ?? pcLevelSlot,
			};
			lastTickCmd = cmd;
			pcCastSlot = undefined;
			pcLevelSlot = undefined;
			pcSummoner = undefined;
			pcRecall = false;

			if (p2p?.link.role === "client") {
				const isWs = p2p.getTransportMode?.() === "ws-relay";
				const hasOneShot = Boolean(
					cmd.castSlot ||
						cmd.summonerIndex !== undefined ||
						cmd.recall ||
						cmd.levelUpSlot,
				);
				const mx = cmd.moveDir ? Math.round(cmd.moveDir.x * 10) : 0;
				const my = cmd.moveDir ? Math.round(cmd.moveDir.y * 10) : 0;
				const tx = cmd.moveTarget ? Math.round(cmd.moveTarget.x / 20) : -1;
				const ty = cmd.moveTarget ? Math.round(cmd.moveTarget.y / 20) : -1;
				const sig = `${mx},${my}|${tx},${ty}|${cmd.attackPressed ? 1 : 0}|${cmd.focusPreference ?? "auto"}`;
				const nowMs = performance.now();
				const shouldSend =
					!isWs ||
					hasOneShot ||
					(sig !== lastSentInputSig && nowMs - lastInputSendMs >= 90) ||
					nowMs - lastInputSendMs >= 450;
				if (shouldSend) {
					lastSentInputSig = sig;
					lastInputSendMs = nowMs;
					netSeq = (netSeq + 1) & 0xffff;
					p2p.link.send(
						encodeClientInput({
							seq: netSeq,
							moveDir: cmd.moveDir,
							moveTarget: cmd.moveTarget,
							attackPressed: Boolean(cmd.attackPressed),
							focusPreference: cmd.focusPreference ?? "auto",
							castSlot: cmd.castSlot,
							castDir: cmd.castDir,
							summonerIndex: cmd.summonerIndex,
							recall: Boolean(cmd.recall),
							levelUpSlot: cmd.levelUpSlot,
						}),
						p2p.hostPeerId,
					);
				}
				for (const fx of state.attackFx) {
					fx.remaining -= SIM_TICK_DT;
				}
				state.attackFx = state.attackFx.filter((fx) => fx.remaining > 0);
				for (const afx of state.abilityFx) {
					afx.remaining -= SIM_TICK_DT;
				}
				state.abilityFx = state.abilityFx.filter((afx) => afx.remaining > 0);
				if (p2p.getCloseReason()) {
					state.phase = "ended";
				}
				acc -= SIM_TICK_DT;
				continue;
			}
			const allDisconnected = Boolean(p2p?.getCloseReason());
			const activeBotIds = new Set(botIds);
			const humanPeerCmds: PlayerCommand[] = [];
			if (p2p?.link.role === "host") {
				for (const rp of remotePeers) {
					const gone = allDisconnected || p2p.isPeerDisconnected(rp.peerId);
					if (gone) {
						continue;
					}
					activeBotIds.delete(rp.slotId);
					const fresh = p2p.consumeRemoteInput(rp.peerId);
					if (fresh) {
						lastRemoteInputs.set(rp.peerId, fresh);
					}
					const saved = lastRemoteInputs.get(rp.peerId);
					if (saved) {
						const peerCmd = fresh ?? {
							...saved,
							moveTarget: undefined,
							castSlot: undefined,
							summonerIndex: undefined,
							recall: false,
							levelUpSlot: undefined,
						};
						humanPeerCmds.push({ championId: rp.slotId, ...peerCmd });
					}
				}
			}
			const botCmds = computeBotCommands(
				state,
				world,
				vision,
				signals,
				botMemory,
				activeBotIds,
			);
			const allCmds: PlayerCommand[] = [cmd, ...botCmds, ...humanPeerCmds];
			stepSimulation(state, allCmds, SIM_TICK_DT, navGrid);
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
					const enemyWard = vision.wards.find(
						(w) =>
							w.team !== player.team &&
							w.hp > 0 &&
							dist(w.pos, player.pos) <= player.attackRange + 32,
					);
					if (enemyWard) {
						state.attackFx.push({
							from: { x: player.pos.x, y: player.pos.y },
							to: { x: enemyWard.pos.x, y: enemyWard.pos.y },
							kind: player.attackRange > 140 ? "bolt" : "slash",
							team: player.team,
							remaining: 0.2,
							maxLife: 0.2,
						});
						damageEnemyWard(vision, enemyWard, player);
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
			}
			applyBotJungleInteractions(state, world, vision, navGrid, activeBotIds);
			stepWorld(state, world, SIM_TICK_DT);
			tickVision(vision, SIM_TICK_DT, state.time);
			tickSignals(signals, SIM_TICK_DT);
			acc -= SIM_TICK_DT;
		}
		const onFountainNow = isOnFountain();
		if (
			onFountainNow &&
			autoBuyItem &&
			canBuyItem(ownedIds, player.gold, autoBuyItem)
		) {
			buyItem(autoBuyItem);
			autoBuyItem = null;
		}
		const enemyChamps = state.champions.filter((c) => c.team !== player.team);
		const advice = advisor.resolve({
			champion: player,
			ownedIds,
			matchTime: state.time,
			recentPhysicalDamageTaken: 240,
			recentMagicDamageTaken: 160,
			enemies: buildEnemyList(enemyChamps),
		});
		if (p2p?.link.role === "host" && !p2p.getCloseReason()) {
			netSendAcc += dt;
			const sendInterval =
				p2p.getTransportMode?.() === "ws-relay" ? 0.22 : 0.05;
			if (netSendAcc >= sendInterval) {
				netSendAcc = 0;
				let blueSnap: ArrayBuffer | null = null;
				let redSnap: ArrayBuffer | null = null;
				const ownedSnapshotMap: Record<string, readonly string[]> = {
					...botMemory.ownedItems,
					...syncedOwnedItems,
					[player.id]: ownedIds,
				};
				for (const rp of remotePeers) {
					if (p2p.isPeerDisconnected(rp.peerId)) {
						continue;
					}
					if (rp.team === "blue") {
						if (!blueSnap) {
							blueSnap = encodeSnapshotForTeam(
								state,
								world,
								vision,
								"blue",
								ownedSnapshotMap,
							);
						}
						p2p.link.send(
							blueSnap,
							rp.peerId === "manual" ? undefined : rp.peerId,
						);
					} else {
						if (!redSnap) {
							redSnap = encodeSnapshotForTeam(
								state,
								world,
								vision,
								"red",
								ownedSnapshotMap,
							);
						}
						p2p.link.send(
							redSnap,
							rp.peerId === "manual" ? undefined : rp.peerId,
						);
					}
				}
			}
		}
		const rawRtt = p2p?.getRttMs() ?? null;
		const rttText = rawRtt !== null ? `${rawRtt} мс` : "— мс";
		const myPingMs = p2p && p2p.link.role === "client" ? (rawRtt ?? 0) : 0;
		const netLabel = p2p
			? p2p.getCloseReason()
				? "Офлайн"
				: p2p.link.role === "host"
					? `Хост · ${rttText}`
					: rttText
			: "0 мс";
		const peerPings: Record<string, number> = { [player.id]: myPingMs };
		if (p2p?.link.role === "host" && !p2p.getCloseReason() && rawRtt !== null) {
			for (const rp of remotePeers) {
				if (!p2p.isPeerDisconnected(rp.peerId)) {
					peerPings[rp.slotId] = rawRtt;
				}
			}
		}
		const camPos = renderer.getCameraClientPos();
		if (lastTickCmd.castSlot) {
			const ab = getChampionSpec(player.specId).abilities[lastTickCmd.castSlot];
			if (
				player.abilityLevels[lastTickCmd.castSlot] > 0 &&
				player.abilityCooldowns[lastTickCmd.castSlot] <= 0.05 &&
				player.mana >= ab.manaCost
			) {
				appAudio.unlock();
				const cp = toClientCoords(player.pos, player.team);
				appAudio.playCast(cp.x - camPos.x, cp.y - camPos.y);
				lastCombatTime = state.time;
			}
		} else if (
			lastTickCmd.summonerIndex !== undefined &&
			player.summonerCooldowns[lastTickCmd.summonerIndex] <= 0.05
		) {
			appAudio.unlock();
			const cp = toClientCoords(player.pos, player.team);
			appAudio.playCast(cp.x - camPos.x, cp.y - camPos.y);
			lastCombatTime = state.time;
		}
		if (state.attackFx.length > prevFxCount) {
			const latest = state.attackFx[state.attackFx.length - 1];
			if (latest) {
				const fp = toClientCoords(latest.to, player.team);
				appAudio.playAttack(
					latest.kind === "slash",
					fp.x - camPos.x,
					fp.y - camPos.y,
				);
			}
			if (lastTickCmd.attackPressed) {
				lastCombatTime = state.time;
			}
		}
		prevFxCount = state.attackFx.length;

		while (prevEventCount < state.events.length) {
			const ev = state.events[prevEventCount];
			prevEventCount += 1;
			if (!ev) {
				continue;
			}
			if (ev.kind === "first_blood") {
				appAudio.playJingle("first_blood");
				hud.showBanner("Первая кровь!");
				lastCombatTime = state.time;
				if (ev.actorId === player.id && playerLore) {
					emitSignal(
						signals,
						team,
						`lore_kill_${specId}`,
						getChampionSpec(specId).name,
						"engage",
						player.pos,
						playerLore.killLine,
						state.time,
						true,
					);
				}
			} else if (ev.kind === "kill") {
				if (ev.targetId) {
					multiKillTracker.reset(ev.targetId);
				}
				const actor = ev.actorId
					? state.champions.find((c) => c.id === ev.actorId)
					: undefined;
				const actorName = actor
					? getChampionSpec(actor.specId).name
					: "Чемпион";
				const streak = ev.actorId
					? multiKillTracker.recordKill(ev.actorId, ev.time)
					: 1;
				lastCombatTime = state.time;
				const killJingle =
					streak >= 5
						? "penta_kill"
						: streak === 4
							? "quadra_kill"
							: streak === 3
								? "triple_kill"
								: streak === 2
									? "double_kill"
									: null;
				if (killJingle) {
					appAudio.playJingle(killJingle);
					const label =
						streak >= 5
							? "пента-убийство"
							: streak === 4
								? "четверное убийство"
								: streak === 3
									? "тройное убийство"
									: "двойное убийство";
					hud.showBanner(`${actorName}: ${label}!`);
				}
			} else if (ev.kind === "tower_destroyed") {
				appAudio.playJingle("tower_destroyed");
				hud.showBanner("Башня разрушена!");
				lastCombatTime = state.time;
			}
		}

		const aliveEpics = world.monsters.filter(
			(m) =>
				m.alive &&
				m.kind !== "blue_buff" &&
				m.kind !== "red_buff" &&
				m.kind !== "scuttler",
		).length;
		if (aliveEpics < prevAliveEpics) {
			appAudio.playJingle("epic_taken");
			const bt = world.teamBuffs.blue;
			const rt = world.teamBuffs.red;
			const blueTook =
				bt.dragonsKilled > prevBlueDragons || bt.lordRemaining > prevBlueLord;
			const redTook =
				rt.dragonsKilled > prevRedDragons || rt.lordRemaining > prevRedLord;
			const ownerTeam: Team | null = blueTook ? "blue" : redTook ? "red" : null;
			const ownerLabel =
				ownerTeam === player.team ? "Хранители Эфира" : "Отражение Разлома";
			const objLabel =
				bt.lordRemaining > prevBlueLord || rt.lordRemaining > prevRedLord
					? "Владыку Разлома"
					: "Дракона";
			hud.showBanner(
				ownerTeam
					? `${ownerLabel} забрали ${objLabel}!`
					: "Эпический объект повержен!",
			);
			lastCombatTime = state.time;
		}
		prevAliveEpics = aliveEpics;
		prevBlueDragons = world.teamBuffs.blue.dragonsKilled;
		prevRedDragons = world.teamBuffs.red.dragonsKilled;
		prevBlueLord = world.teamBuffs.blue.lordRemaining;
		prevRedLord = world.teamBuffs.red.lordRemaining;

		if (state.phase === "ended" && !endJinglePlayed) {
			endJinglePlayed = true;
			const rec = buildMatchRecord(state, player.id, p2p ? "p2p" : "solo");
			if (rec) {
				saveMatchRecord(rec);
			}
			appAudio.setMusicMood("off");
			appAudio.playJingle(state.winner === player.team ? "victory" : "defeat");
		} else if (state.phase === "playing") {
			const tense = state.time >= 600 || state.time - lastCombatTime < 6;
			appAudio.setMusicMood(tense ? "combat" : "lane");
		}
		const teamSignals = getActiveTeamSignals(signals, player.team);
		const aliveAllies = state.champions.filter(
			(c) => c.team === player.team && c.id !== player.id && c.deadTimer <= 0,
		);
		let spectateName: string | null = null;
		if (player.deadTimer > 0 && aliveAllies.length > 0) {
			const pick = aliveAllies[spectateIdx % aliveAllies.length];
			if (pick) {
				renderer.setSpectateTarget(pick.id);
				spectateName = getChampionSpec(pick.specId).name;
			}
		} else {
			renderer.setSpectateTarget(null);
		}
		const liveNick = gameplaySettings.nickname || localNickname;
		const nickMap: Record<string, string> = p2p?.slotNicknames
			? { ...p2p.slotNicknames, [player.id]: liveNick }
			: { [player.id]: liveNick };
		arenaRoot.classList.toggle("is-dead", player.deadTimer > 0);
		renderer.render(
			state,
			world,
			vision,
			teamSignals,
			player,
			latestAim,
			Boolean(lastTickCmd.attackPressed),
			dt,
			gameplaySettings,
			nickMap,
			lastTickCmd.attackTargetId ?? null,
		);
		const allOwnedItems: Record<string, readonly string[]> =
			p2p?.link.role === "client"
				? { ...syncedOwnedItems }
				: {
						...botMemory.ownedItems,
						...syncedOwnedItems,
						[player.id]: ownedIds,
					};
		applyUiMode();
		const hasRamCharge = (world.ramCharges[player.id] ?? 0) > 0;
		hud.update(
			state,
			player,
			getTeamChat(signals, player.team),
			ownedIds,
			advice,
			onFountainNow,
			netLabel,
			myPingMs,
			peerPings,
			allOwnedItems,
			hasRamCharge,
			world,
			spectateName,
			new Set(
				filterVisibleForTeam(
					state,
					vision,
					player.team,
					MAP_BUSHES,
				).champions.map((c) => c.id),
			),
			vision,
			nickMap,
		);
		pcDock.update(player, ownedIds, advice, onFountainNow, world, vision);
		shop.update(
			player,
			ownedIds,
			advice,
			onFountainNow,
			lastBoughtId !== null,
			pinnedId,
			getChampionTrinket(vision, player.id),
		);
		rafId = requestAnimationFrame(frame);
	};
	rafId = requestAnimationFrame(frame);
}

if ("serviceWorker" in navigator && window.location.protocol === "https:") {
	window.addEventListener("load", () => {
		void navigator.serviceWorker.register("./sw.js").catch(() => {
			// ignore offline or restricted registration error
		});
	});
}

installTooltipManager();
mountShell(appRoot, RU_STRINGS);
