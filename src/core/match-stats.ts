import { computeMvp } from "./match-meta";
import type { GameState } from "./types";

interface MatchPlayerRow {
	readonly specId: string;
	readonly isPlayerTeam: boolean;
	readonly kills: number;
	readonly deaths: number;
	readonly assists: number;
	readonly cs: number;
	readonly gold: number;
	readonly level: number;
}

export interface MatchRecord {
	readonly playedAt: string;
	readonly mode: "solo" | "p2p";
	readonly won: boolean;
	readonly durationSec: number;
	readonly playerSpecId: string;
	readonly kills: number;
	readonly deaths: number;
	readonly assists: number;
	readonly cs: number;
	readonly gold: number;
	readonly mvpSpecId: string;
	readonly mvpMedal: string;
	readonly players: readonly MatchPlayerRow[];
}

export interface AggregateStats {
	readonly totalMatches: number;
	readonly wins: number;
	readonly winRatePct: number;
	readonly avgKills: number;
	readonly avgDeaths: number;
	readonly avgAssists: number;
	readonly avgCs: number;
	readonly favoriteSpecId: string | null;
}

const STATS_KEY = "aether_rift_match_history_v1";
const MAX_HISTORY = 30;

export function buildMatchRecord(
	state: GameState,
	playerId: string,
	mode: "solo" | "p2p",
	playedAt = new Date().toISOString(),
): MatchRecord | null {
	const player = state.champions.find((c) => c.id === playerId);
	if (!player) {
		return null;
	}
	const mvp = computeMvp(state.champions);
	return {
		playedAt,
		mode,
		won: state.winner === player.team,
		durationSec: Math.round(state.time),
		playerSpecId: player.specId,
		kills: player.kills,
		deaths: player.deaths,
		assists: player.assists,
		cs: player.cs,
		gold: Math.round(player.gold),
		mvpSpecId: mvp?.specId ?? player.specId,
		mvpMedal: mvp?.medal ?? "Гроза Разлома",
		players: state.champions.map((c) => ({
			specId: c.specId,
			isPlayerTeam: c.team === player.team,
			kills: c.kills,
			deaths: c.deaths,
			assists: c.assists,
			cs: c.cs,
			gold: Math.round(c.gold),
			level: c.level,
		})),
	};
}

export function loadMatchHistory(): MatchRecord[] {
	if (typeof window === "undefined") {
		return [];
	}
	try {
		const raw = window.localStorage.getItem(STATS_KEY);
		if (!raw) {
			return [];
		}
		const parsed = JSON.parse(raw) as unknown;
		return Array.isArray(parsed) ? (parsed as MatchRecord[]) : [];
	} catch {
		return [];
	}
}

export function saveMatchRecord(record: MatchRecord): MatchRecord[] {
	const history = [record, ...loadMatchHistory()].slice(0, MAX_HISTORY);
	if (typeof window !== "undefined") {
		try {
			window.localStorage.setItem(STATS_KEY, JSON.stringify(history));
		} catch {
			// ignore storage quota errors
		}
	}
	return history;
}

export function computeAggregateStats(
	history: readonly MatchRecord[],
): AggregateStats {
	const total = history.length;
	if (total === 0) {
		return {
			totalMatches: 0,
			wins: 0,
			winRatePct: 0,
			avgKills: 0,
			avgDeaths: 0,
			avgAssists: 0,
			avgCs: 0,
			favoriteSpecId: null,
		};
	}
	let wins = 0;
	let k = 0;
	let d = 0;
	let a = 0;
	let cs = 0;
	const counts = new Map<string, number>();
	for (const r of history) {
		if (r.won) {
			wins += 1;
		}
		k += r.kills;
		d += r.deaths;
		a += r.assists;
		cs += r.cs;
		counts.set(r.playerSpecId, (counts.get(r.playerSpecId) ?? 0) + 1);
	}
	let fav: string | null = null;
	let favCount = 0;
	for (const [specId, n] of counts) {
		if (n > favCount) {
			fav = specId;
			favCount = n;
		}
	}
	return {
		totalMatches: total,
		wins,
		winRatePct: Math.round((wins / total) * 100),
		avgKills: Math.round((k / total) * 10) / 10,
		avgDeaths: Math.round((d / total) * 10) / 10,
		avgAssists: Math.round((a / total) * 10) / 10,
		avgCs: Math.round((cs / total) * 10) / 10,
		favoriteSpecId: fav,
	};
}
