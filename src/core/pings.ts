import type { Team, Vec2 } from "./types";

export type SignalKind =
	"engage" | "danger" | "on_my_way" | "objective" | "retreat" | "push" | "help";

export interface TeamSignal {
	readonly id: number;
	readonly team: Team;
	readonly actorId: string;
	readonly actorName: string;
	readonly kind: SignalKind;
	readonly pos: Vec2;
	readonly text: string;
	readonly isBot: boolean;
	remaining: number;
}

export interface TeamSignalBus {
	nextId: number;
	signals: TeamSignal[];
	chat: TeamSignal[];
	lastEmitAt: Record<string, number>;
}

const SIGNAL_TTL = 7.0;
const CHAT_TTL = 14.0;
const MAX_CHAT_PER_TEAM = 6;

export const QUICK_PHRASES: ReadonlyArray<{
	readonly kind: SignalKind;
	readonly label: string;
	readonly text: string;
}> = [
	{ kind: "objective", label: "На Дракона", text: "Собираемся на Дракона!" },
	{ kind: "push", label: "Пушим", text: "Пушим линию!" },
	{ kind: "retreat", label: "Отходим", text: "Осторожно, отступаем!" },
	{ kind: "help", label: "Помощь", text: "Нужна помощь на позиции!" },
	{ kind: "on_my_way", label: "В пути", text: "Иду на помощь!" },
];

export function createSignalBus(): TeamSignalBus {
	return { nextId: 1, signals: [], chat: [], lastEmitAt: {} };
}

export function emitSignal(
	bus: TeamSignalBus,
	team: Team,
	actorId: string,
	actorName: string,
	kind: SignalKind,
	pos: Vec2,
	text: string,
	matchTime: number,
	isBot: boolean,
): boolean {
	const cooldown = isBot ? 18 : 3;
	const prev = bus.lastEmitAt[actorId] ?? Number.NEGATIVE_INFINITY;
	if (matchTime - prev < cooldown) {
		return false;
	}
	bus.lastEmitAt[actorId] = matchTime;
	const entry: TeamSignal = {
		id: bus.nextId,
		team,
		actorId,
		actorName,
		kind,
		pos: { x: pos.x, y: pos.y },
		text,
		isBot,
		remaining: SIGNAL_TTL,
	};
	bus.nextId += 1;
	bus.signals.push(entry);
	bus.chat.push({ ...entry, remaining: CHAT_TTL });

	const teamChatCount = bus.chat.filter((m) => m.team === team).length;
	if (teamChatCount > MAX_CHAT_PER_TEAM) {
		const removeIdx = bus.chat.findIndex((m) => m.team === team);
		if (removeIdx >= 0) {
			bus.chat.splice(removeIdx, 1);
		}
	}
	return true;
}

export function tickSignals(bus: TeamSignalBus, dt: number): void {
	for (const s of bus.signals) {
		s.remaining -= dt;
	}
	bus.signals = bus.signals.filter((s) => s.remaining > 0);
	for (const c of bus.chat) {
		c.remaining -= dt;
	}
	bus.chat = bus.chat.filter((c) => c.remaining > 0);
}

export function getActiveTeamSignals(
	bus: TeamSignalBus,
	team: Team,
): TeamSignal[] {
	return bus.signals.filter((s) => s.team === team && s.remaining > 0);
}

export function getTeamChat(bus: TeamSignalBus, team: Team): TeamSignal[] {
	return bus.chat.filter((c) => c.team === team && c.remaining > 0);
}
