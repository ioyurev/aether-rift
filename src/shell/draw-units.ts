import type { JungleMonster } from "../core/jungle";
import type {
	ChampionSpec,
	ChampionState,
	MinionState,
	TowerState,
	Vec2,
} from "../core/types";

export function drawTowerStructure(
	ctx: CanvasRenderingContext2D,
	t: TowerState,
	p: Vec2,
	isAlly: boolean,
	animTime: number,
	platesActive: boolean,
): void {
	ctx.save();
	ctx.translate(p.x, p.y);

	// Ground contact shadow
	ctx.fillStyle = "rgba(4, 8, 14, 0.55)";
	ctx.beginPath();
	ctx.ellipse(4, 10, t.radius * 1.04, t.radius * 0.78, 0, 0, Math.PI * 2);
	ctx.fill();

	// Octagonal stone base
	const sides = t.tier === 4 ? 10 : 8;
	ctx.fillStyle = "#1f2937";
	ctx.strokeStyle = isAlly ? "#5ba8e8" : "#d96b75";
	ctx.lineWidth = 3.5;
	ctx.beginPath();
	for (let i = 0; i < sides; i += 1) {
		const a = (i * Math.PI * 2) / sides - Math.PI / 2;
		const rx = Math.cos(a) * t.radius;
		const ry = Math.sin(a) * t.radius;
		if (i === 0) {
			ctx.moveTo(rx, ry);
		} else {
			ctx.lineTo(rx, ry);
		}
	}
	ctx.closePath();
	ctx.fill();
	ctx.stroke();

	// Inner armored ring
	ctx.fillStyle = isAlly ? "#1c3c5c" : "#54222a";
	ctx.beginPath();
	ctx.arc(0, 0, t.radius * 0.7, 0, Math.PI * 2);
	ctx.fill();

	// Rotating ether crystal core
	ctx.save();
	ctx.rotate(animTime * (t.tier === 4 ? 1.1 : 0.7));
	const cr = t.radius * (t.tier === 4 ? 0.42 : 0.34);
	ctx.fillStyle = isAlly ? "#7bd5ff" : "#ff8d96";
	ctx.strokeStyle = "#f4f8ff";
	ctx.lineWidth = 1.8;
	ctx.beginPath();
	ctx.moveTo(0, -cr);
	ctx.lineTo(cr * 0.78, 0);
	ctx.lineTo(0, cr);
	ctx.lineTo(-cr * 0.78, 0);
	ctx.closePath();
	ctx.fill();
	ctx.stroke();
	ctx.restore();

	// Extra orbital ring for Nexus
	if (t.tier === 4) {
		ctx.strokeStyle = isAlly
			? "rgba(123, 213, 255, 0.55)"
			: "rgba(255, 141, 150, 0.55)";
		ctx.lineWidth = 3;
		ctx.setLineDash([12, 10]);
		ctx.beginPath();
		ctx.arc(
			0,
			0,
			t.radius * 0.88,
			animTime * 0.6,
			animTime * 0.6 + Math.PI * 1.65,
		);
		ctx.stroke();
		ctx.setLineDash([]);
	}

	// Turret plating arcs
	if (platesActive && t.platesRemaining > 0) {
		ctx.strokeStyle = "#f2c96b";
		ctx.lineWidth = 5;
		for (let i = 0; i < t.platesRemaining; i += 1) {
			const a0 = -Math.PI * 0.5 + i * ((Math.PI * 2) / 3) + 0.14;
			ctx.beginPath();
			ctx.arc(0, 0, t.radius + 9, a0, a0 + 1.8);
			ctx.stroke();
		}
	}

	if (t.shield > 0) {
		ctx.strokeStyle = "#8ee3ff";
		ctx.lineWidth = 5;
		ctx.beginPath();
		ctx.arc(0, 0, t.radius + 15, 0, Math.PI * 2);
		ctx.stroke();
	}
	ctx.restore();
}

export function drawMinionUnit(
	ctx: CanvasRenderingContext2D,
	m: MinionState,
	p: Vec2,
	isEnemy: boolean,
	executable: boolean,
): void {
	ctx.save();
	ctx.translate(p.x, p.y);
	ctx.fillStyle = "rgba(0,0,0,0.4)";
	ctx.beginPath();
	ctx.ellipse(0, 8, m.radius * 0.9, m.radius * 0.5, 0, 0, Math.PI * 2);
	ctx.fill();

	const fill = isEnemy ? "#cf5660" : "#4394dc";
	const rim = executable ? "#ffe082" : isEnemy ? "#ffadb3" : "#9ad3ff";
	ctx.fillStyle = fill;
	ctx.strokeStyle = rim;
	ctx.lineWidth = executable ? 3 : 2;

	if (m.kind === "cannon") {
		ctx.fillRect(
			-m.radius * 0.85,
			-m.radius * 0.65,
			m.radius * 1.7,
			m.radius * 1.3,
		);
		ctx.strokeRect(
			-m.radius * 0.85,
			-m.radius * 0.65,
			m.radius * 1.7,
			m.radius * 1.3,
		);
		ctx.fillStyle = "#f2c96b";
		ctx.fillRect(-3, -m.radius * 1.05, 6, m.radius * 1.1);
	} else if (m.kind === "super") {
		ctx.beginPath();
		for (let i = 0; i < 6; i += 1) {
			const a = (i * Math.PI * 2) / 6;
			const rx = Math.cos(a) * m.radius;
			const ry = Math.sin(a) * m.radius;
			if (i === 0) {
				ctx.moveTo(rx, ry);
			} else {
				ctx.lineTo(rx, ry);
			}
		}
		ctx.closePath();
		ctx.fill();
		ctx.stroke();
		ctx.strokeStyle = "#ffe082";
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.arc(0, 0, m.radius * 0.55, 0, Math.PI * 2);
		ctx.stroke();
	} else if (m.kind === "ranged") {
		ctx.beginPath();
		ctx.moveTo(0, -m.radius * 1.05);
		ctx.lineTo(m.radius * 0.88, m.radius * 0.72);
		ctx.lineTo(-m.radius * 0.88, m.radius * 0.72);
		ctx.closePath();
		ctx.fill();
		ctx.stroke();
	} else {
		ctx.beginPath();
		ctx.arc(0, 0, m.radius * 0.88, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = rim;
		ctx.beginPath();
		ctx.arc(0, 0, 4, 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.restore();
}

export function drawJungleUnit(
	ctx: CanvasRenderingContext2D,
	jm: JungleMonster,
	p: Vec2,
	animTime: number,
): void {
	ctx.save();
	ctx.translate(p.x, p.y);
	ctx.fillStyle = "rgba(0,0,0,0.45)";
	ctx.beginPath();
	ctx.ellipse(0, 12, jm.radius, jm.radius * 0.55, 0, 0, Math.PI * 2);
	ctx.fill();

	const isDragon =
		jm.kind === "dragon_fire" ||
		jm.kind === "dragon_earth" ||
		jm.kind === "dragon_ocean" ||
		jm.kind === "elder_dragon";

	if (isDragon) {
		const wingSpread = 22 + Math.sin(animTime * 4.5) * 8;
		const color =
			jm.kind === "dragon_fire"
				? "#e76f51"
				: jm.kind === "dragon_earth"
					? "#d4a353"
					: jm.kind === "dragon_ocean"
						? "#38b6c7"
						: "#b06bf5";
		ctx.fillStyle = color;
		ctx.strokeStyle = "#fff3b0";
		ctx.lineWidth = 2;
		// Flapping wings
		ctx.beginPath();
		ctx.moveTo(0, -4);
		ctx.lineTo(-jm.radius - wingSpread, -16);
		ctx.lineTo(-jm.radius * 0.7, 14);
		ctx.lineTo(0, 8);
		ctx.lineTo(jm.radius * 0.7, 14);
		ctx.lineTo(jm.radius + wingSpread, -16);
		ctx.closePath();
		ctx.fill();
		ctx.stroke();
		ctx.beginPath();
		ctx.arc(0, 0, jm.radius * 0.65, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();
	} else if (jm.kind === "rift_lord" || jm.kind === "void_ram") {
		ctx.fillStyle = jm.kind === "rift_lord" ? "#8b45c7" : "#6c4aa3";
		ctx.strokeStyle = "#f2c96b";
		ctx.lineWidth = 3;
		ctx.beginPath();
		for (let i = 0; i < 8; i += 1) {
			const a = (i * Math.PI * 2) / 8 + animTime * 0.35;
			const r = i % 2 === 0 ? jm.radius * 1.08 : jm.radius * 0.78;
			if (i === 0) {
				ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
			} else {
				ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
			}
		}
		ctx.closePath();
		ctx.fill();
		ctx.stroke();
	} else if (jm.kind === "blue_buff" || jm.kind === "red_buff") {
		ctx.fillStyle = jm.kind === "blue_buff" ? "#3f9ce0" : "#e06043";
		ctx.strokeStyle = jm.kind === "blue_buff" ? "#a6e1ff" : "#ffd0b5";
		ctx.lineWidth = 2.5;
		ctx.beginPath();
		ctx.arc(0, 0, jm.radius * 0.9, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();
		const orbA = animTime * 2.2;
		ctx.fillStyle = "#fff8dc";
		for (let i = 0; i < 2; i += 1) {
			const a = orbA + i * Math.PI;
			ctx.beginPath();
			ctx.arc(
				Math.cos(a) * (jm.radius + 7),
				Math.sin(a) * (jm.radius + 7),
				4.5,
				0,
				Math.PI * 2,
			);
			ctx.fill();
		}
	} else {
		ctx.fillStyle = jm.kind === "scuttler" ? "#54b8af" : "#5e9e79";
		ctx.strokeStyle = "#d9fff4";
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.ellipse(0, 0, jm.radius * 0.95, jm.radius * 0.76, 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();
	}
	ctx.restore();
}

export function drawChampionUnit(
	ctx: CanvasRenderingContext2D,
	c: ChampionState,
	spec: ChampionSpec,
	p: Vec2,
	facingClient: Vec2,
	isPlayer: boolean,
	isAlly: boolean,
	animTime: number,
	hitFlash: number,
): void {
	const bob = Math.sin(animTime * 9) * (c.path.length > 0 ? 1.8 : 0.4);
	const angle = Math.atan2(facingClient.y, facingClient.x);

	ctx.save();
	ctx.translate(p.x, p.y + bob);

	// Ground contact shadow + team ring
	ctx.fillStyle = "rgba(0,0,0,0.48)";
	ctx.beginPath();
	ctx.ellipse(0, 14, c.radius * 1.02, c.radius * 0.56, 0, 0, Math.PI * 2);
	ctx.fill();

	if (isPlayer) {
		ctx.strokeStyle = "rgba(255, 232, 130, 0.85)";
		ctx.lineWidth = 2.5;
		ctx.beginPath();
		ctx.arc(0, 0, c.radius + 8, 0, Math.PI * 2);
		ctx.stroke();
	}

	ctx.save();
	ctx.rotate(angle);

	// Flowing cape behind champion
	ctx.fillStyle = isAlly
		? "rgba(62, 146, 224, 0.65)"
		: "rgba(214, 72, 86, 0.65)";
	ctx.beginPath();
	ctx.moveTo(-6, -12);
	ctx.lineTo(-c.radius - 10, -10 + Math.sin(animTime * 7) * 3);
	ctx.lineTo(-c.radius - 10, 10 + Math.sin(animTime * 7) * 3);
	ctx.lineTo(-6, 12);
	ctx.closePath();
	ctx.fill();

	// Main armored silhouette
	const sides =
		spec.silhouette === "octagon"
			? 8
			: spec.silhouette === "flower"
				? 7
				: spec.silhouette === "hexagon"
					? 6
					: spec.silhouette === "star" || spec.silhouette === "wings"
						? 5
						: spec.silhouette === "triangle"
							? 3
							: 4;
	ctx.fillStyle = hitFlash > 0 ? "#ffffff" : spec.colorPrimary;
	ctx.strokeStyle = isPlayer ? "#fff3b0" : isAlly ? "#6bc4ff" : "#ff8e96";
	ctx.lineWidth = isPlayer ? 3.5 : 2.6;
	ctx.beginPath();
	for (let i = 0; i < sides; i += 1) {
		const a = (i * Math.PI * 2) / sides;
		const r =
			spec.silhouette === "star" && i % 2 === 1 ? c.radius * 0.72 : c.radius;
		const rx = Math.cos(a) * r;
		const ry = Math.sin(a) * r;
		if (i === 0) {
			ctx.moveTo(rx, ry);
		} else {
			ctx.lineTo(rx, ry);
		}
	}
	ctx.closePath();
	ctx.fill();
	ctx.stroke();

	// Weapon pointing forward (kick slightly right after attacking)
	const kick = c.attackCooldown > 0.7 ? 7 : 0;
	ctx.strokeStyle = spec.colorAccent;
	ctx.fillStyle = spec.colorAccent;
	ctx.lineWidth = spec.isMelee ? 4.5 : 3;
	ctx.beginPath();
	ctx.moveTo(8, 0);
	ctx.lineTo(c.radius + 14 + kick, 0);
	ctx.stroke();
	ctx.beginPath();
	ctx.arc(c.radius + 14 + kick, 0, spec.isMelee ? 4 : 3, 0, Math.PI * 2);
	ctx.fill();

	// Inner helmet/core highlight
	ctx.fillStyle = hitFlash > 0 ? "#ffe082" : spec.colorAccent;
	ctx.beginPath();
	ctx.arc(4, 0, 5.5, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();

	// Recall channel arc
	if (c.recallRemaining > 0) {
		ctx.strokeStyle = "#79d8ff";
		ctx.lineWidth = 3.5;
		ctx.beginPath();
		ctx.arc(
			0,
			0,
			c.radius + 14,
			-Math.PI / 2,
			-Math.PI / 2 + (1 - c.recallRemaining / 6) * Math.PI * 2,
		);
		ctx.stroke();
	}

	// Active CC status label above bars
	const topCc = c.statuses[0];
	if (topCc) {
		const ccName =
			topCc.type === "stun"
				? "ОГЛ"
				: topCc.type === "silence"
					? "НЕМ"
					: topCc.type === "root"
						? "КОР"
						: topCc.type === "slow"
							? "ЗАМ"
							: "";
		if (ccName) {
			ctx.font = "bold 11px sans-serif";
			ctx.textAlign = "center";
			ctx.fillStyle = "#ffe082";
			ctx.fillText(ccName, 0, -52);
		}
	}
	ctx.restore();
}

export function drawChampionMinimapPortrait(
	ctx: CanvasRenderingContext2D,
	spec: ChampionSpec,
	x: number,
	y: number,
	radius: number,
	isPlayer: boolean,
	isAlly: boolean,
): void {
	ctx.save();
	ctx.translate(x, y);

	// Outer team ring
	ctx.fillStyle = "#0b1119";
	ctx.strokeStyle = isPlayer ? "#ffe082" : isAlly ? "#54b8ff" : "#ff6b74";
	ctx.lineWidth = isPlayer ? 2.2 : 1.7;
	ctx.beginPath();
	ctx.arc(0, 0, radius + 1.5, 0, Math.PI * 2);
	ctx.fill();
	ctx.stroke();

	// Champion silhouette emblem inside portrait circle
	const sides =
		spec.silhouette === "octagon"
			? 8
			: spec.silhouette === "flower"
				? 7
				: spec.silhouette === "hexagon"
					? 6
					: spec.silhouette === "star" || spec.silhouette === "wings"
						? 5
						: spec.silhouette === "triangle"
							? 3
							: 4;
	ctx.fillStyle = spec.colorPrimary;
	ctx.beginPath();
	for (let i = 0; i < sides; i += 1) {
		const a = (i * Math.PI * 2) / sides - Math.PI / 2;
		const r = radius * 0.85;
		const px = Math.cos(a) * r;
		const py = Math.sin(a) * r;
		if (i === 0) {
			ctx.moveTo(px, py);
		} else {
			ctx.lineTo(px, py);
		}
	}
	ctx.closePath();
	ctx.fill();

	// Inner accent core dot
	ctx.fillStyle = spec.colorAccent;
	ctx.beginPath();
	ctx.arc(0, 0, Math.max(1.4, radius * 0.28), 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();
}
