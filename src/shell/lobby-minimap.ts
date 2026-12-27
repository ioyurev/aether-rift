import { getChampionSpec } from "../core/champions";
import type { Team, Vec2 } from "../core/types";
import { drawChampionMinimapPortrait } from "./draw-units";

export interface LobbyMapSlot {
	readonly role: "top" | "jungle" | "mid" | "bot" | "support";
	readonly team: Team;
	readonly specId: string;
	readonly isPlayer: boolean;
}

const LANE_NORM_POS: Readonly<
	Record<"top" | "jungle" | "mid" | "bot" | "support", Vec2>
> = {
	top: { x: 0.14, y: 0.18 },
	jungle: { x: 0.3, y: 0.48 },
	mid: { x: 0.5, y: 0.5 },
	bot: { x: 0.86, y: 0.82 },
	support: { x: 0.78, y: 0.88 },
};

const ROLE_MARK: Readonly<Record<LobbyMapSlot["role"], string>> = {
	top: "T",
	jungle: "J",
	mid: "M",
	bot: "B",
	support: "S",
};

export function drawLobbyMinimap(
	canvas: HTMLCanvasElement,
	slots: readonly LobbyMapSlot[],
	playerTeam: Team = "blue",
): void {
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		return;
	}
	const s = canvas.width;
	ctx.clearRect(0, 0, s, s);
	ctx.fillStyle = "#0e1520";
	ctx.fillRect(0, 0, s, s);

	// Subtle river & 3 lanes
	ctx.strokeStyle = "rgba(56, 152, 190, 0.35)";
	ctx.lineWidth = 10;
	ctx.beginPath();
	ctx.moveTo(s * 0.1, s * 0.1);
	ctx.lineTo(s * 0.9, s * 0.9);
	ctx.stroke();

	ctx.strokeStyle = "#2b394d";
	ctx.lineWidth = 7;
	ctx.beginPath();
	ctx.moveTo(s * 0.12, s * 0.88);
	ctx.lineTo(s * 0.12, s * 0.12);
	ctx.lineTo(s * 0.88, s * 0.12);
	ctx.moveTo(s * 0.12, s * 0.88);
	ctx.lineTo(s * 0.88, s * 0.12);
	ctx.moveTo(s * 0.12, s * 0.88);
	ctx.lineTo(s * 0.88, s * 0.88);
	ctx.lineTo(s * 0.88, s * 0.12);
	ctx.stroke();

	// 5 lane marker badges
	for (const role of ["top", "jungle", "mid", "bot", "support"] as const) {
		const p = LANE_NORM_POS[role];
		const px = p.x * s;
		const py = p.y * s;
		ctx.fillStyle = "#162232";
		ctx.strokeStyle = "#4ea8de";
		ctx.lineWidth = 1.4;
		ctx.beginPath();
		ctx.arc(px, py, 9, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();
		ctx.font = "bold 9px sans-serif";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillStyle = "#cde8ff";
		ctx.fillText(ROLE_MARK[role], px, py + 0.5);
	}

	// Selected champion portraits offset beside each lane icon (ally vs enemy side)
	for (const sl of slots) {
		const base = LANE_NORM_POS[sl.role];
		const isAlly = sl.team === playerTeam;
		const dir = isAlly ? -1 : 1;
		const offX = sl.role === "mid" ? dir * 18 : dir * 15;
		const offY = sl.role === "mid" ? -dir * 14 : dir * 11;
		const cx = Math.max(14, Math.min(s - 14, base.x * s + offX));
		const cy = Math.max(14, Math.min(s - 14, base.y * s + offY));
		const spec = getChampionSpec(sl.specId);
		drawChampionMinimapPortrait(
			ctx,
			spec,
			cx,
			cy,
			sl.isPlayer ? 10 : 8,
			sl.isPlayer,
			isAlly,
		);
	}
}
