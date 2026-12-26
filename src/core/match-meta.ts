import type { ChampionState } from "./types";

export interface MvpSummary {
	readonly championId: string;
	readonly specId: string;
	readonly score: number;
	readonly medal: string;
}

export function computeMvp(
	champions: readonly ChampionState[],
): MvpSummary | null {
	if (champions.length === 0) {
		return null;
	}
	let best: MvpSummary | null = null;
	for (const c of champions) {
		const assistWeight = c.role === "support" ? 2.4 : 1.5;
		const csWeight = c.role === "support" ? 0.05 : 0.14;
		const score =
			c.kills * 3.0 +
			c.assists * assistWeight -
			c.deaths * 1.4 +
			c.cs * csWeight +
			c.gold * 0.0005;
		const medal =
			c.role === "support" && c.assists >= c.kills
				? "Мастер поддержки"
				: c.deaths === 0 && c.kills >= 2
					? "Безупречная игра"
					: c.cs >= 25
						? "Мастер фарма"
						: "Лидер матча";
		if (!best || score > best.score) {
			best = { championId: c.id, specId: c.specId, score, medal };
		}
	}
	return best;
}

export function canSurrender(matchTime: number): boolean {
	return matchTime >= 300;
}
