export interface HostCandidate {
	readonly peerId: string;
	readonly isDesktop: boolean;
	readonly effectiveType: "4g" | "3g" | "2g" | "slow-2g" | "unknown";
	readonly downlinkMbps: number;
	readonly avgRttMs: number;
}

function networkBonus(type: HostCandidate["effectiveType"]): number {
	switch (type) {
		case "4g":
			return 25;
		case "3g":
			return 8;
		case "2g":
		case "slow-2g":
			return -25;
		default:
			return 10;
	}
}

export function scoreHostCandidate(c: HostCandidate): number {
	const desktopScore = c.isDesktop ? 30 : 0;
	const downlinkScore = Math.min(25, Math.max(0, c.downlinkMbps * 1.5));
	const rttPenalty = Math.min(60, Math.max(0, c.avgRttMs * 0.25));
	return (
		desktopScore + networkBonus(c.effectiveType) + downlinkScore - rttPenalty
	);
}

export function electBestHost(
	candidates: readonly HostCandidate[],
): string | null {
	if (candidates.length === 0) {
		return null;
	}
	const sorted = [...candidates].sort((a, b) => {
		const diff = scoreHostCandidate(b) - scoreHostCandidate(a);
		if (Math.abs(diff) > 0.01) {
			return diff;
		}
		return a.peerId.localeCompare(b.peerId);
	});
	return sorted[0]?.peerId ?? null;
}
