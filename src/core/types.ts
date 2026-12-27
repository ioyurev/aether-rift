export type Team = "blue" | "red";
type Role = "top" | "jungle" | "mid" | "bot" | "support";
export type Lane = "top" | "mid" | "bot";
export type DamageType = "physical" | "magic" | "true";
type CcType = "stun" | "root" | "slow" | "silence" | "knockback" | "stasis";
export type AbilitySlot = "q" | "w" | "e" | "r";
export type SummonerSpellId = "flash" | "heal" | "smite" | "ignite";
export type TrinketId = "ward" | "control_ward" | "sweeper";
type FocusPreference = "auto" | "minion" | "tower";
type KeystoneType = "sustained" | "burst" | "tempo" | "bulwark" | "aegis";

export interface Vec2 {
	readonly x: number;
	readonly y: number;
}

export interface RectObstacle {
	readonly id: string;
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
}

export interface BushZone {
	readonly id: string;
	readonly x: number;
	readonly y: number;
	readonly radius: number;
}

export interface JungleAnchor {
	readonly id: string;
	readonly kind: "blue_buff" | "red_buff" | "camp" | "dragon_pit" | "void_pit";
	readonly team: Team | "neutral";
	readonly pos: Vec2;
}

type AbilityPrimitiveKind =
	| "skillshot"
	| "aoe_zone"
	| "dash"
	| "self_buff"
	| "ally_cast"
	| "cone_cleave"
	| "targeted_bolt"
	| "channel_spin";

export interface AbilitySpec {
	readonly slot: AbilitySlot;
	readonly id: string;
	readonly name: string;
	readonly kind: AbilityPrimitiveKind;
	readonly cooldown: number;
	readonly manaCost: number;
	readonly range: number;
	readonly radius?: number;
	readonly width?: number;
	readonly speed?: number;
	readonly baseDamage: number;
	readonly adRatio: number;
	readonly apRatio: number;
	readonly damageType: DamageType;
	readonly shield?: number;
	readonly heal?: number;
	readonly ccType?: CcType;
	readonly ccDuration?: number;
	readonly ccMagnitude?: number;
	readonly moveSpeedBonus?: number;
	readonly attackSpeedBonus?: number;
	readonly buffDuration?: number;
	readonly pierceCount?: number;
	readonly executeMissingHpRatio?: number;
	readonly dashThroughWalls?: boolean;
	readonly outerEdgeHealRatio?: number;
	readonly pullDistance?: number;
	readonly backwardDash?: boolean;
	readonly stunScaleByDistance?: boolean;
}

export interface ChampionSpec {
	readonly id: string;
	readonly name: string;
	readonly role: Role;
	readonly silhouette:
		| "hexagon"
		| "crystal"
		| "triangle"
		| "star"
		| "shield"
		| "diamond"
		| "octagon"
		| "crescent"
		| "wings"
		| "flower";
	readonly colorPrimary: string;
	readonly colorAccent: string;
	readonly maxHp: number;
	readonly hpPerLevel: number;
	readonly maxMana: number;
	readonly manaPerLevel: number;
	readonly manaRegen: number;
	readonly ad: number;
	readonly adPerLevel: number;
	readonly ap: number;
	readonly armor: number;
	readonly armorPerLevel: number;
	readonly mr: number;
	readonly mrPerLevel: number;
	readonly moveSpeed: number;
	readonly attackRange: number;
	readonly attackSpeed: number;
	readonly isMelee: boolean;
	readonly passiveName: string;
	readonly abilities: Readonly<Record<AbilitySlot, AbilitySpec>>;
}

interface StatusEffect {
	readonly type: CcType;
	remaining: number;
	readonly magnitude: number;
}

interface BuffEffect {
	readonly kind:
		| "shield"
		| "move_speed"
		| "attack_speed"
		| "armor_mr"
		| "grievous_wounds"
		| "fountain_recall_regen"
		| "bonus_on_hit";
	remaining: number;
	value: number;
}

export interface ChampionState {
	readonly id: string;
	readonly specId: string;
	readonly team: Team;
	readonly role: Role;
	pos: Vec2;
	facing: Vec2;
	path: Vec2[];
	hp: number;
	maxHp: number;
	mana: number;
	maxMana: number;
	manaRegen: number;
	ad: number;
	ap: number;
	armor: number;
	mr: number;
	moveSpeed: number;
	attackRange: number;
	attackSpeed: number;
	critPct: number;
	vampPct: number;
	abilityHaste: number;
	armorPenPct: number;
	hasAntiHeal: boolean;
	keystone: KeystoneType;
	keystoneStacks: number;
	keystoneCd: number;
	radius: number;
	level: number;
	xp: number;
	gold: number;
	skillPoints: number;
	abilityLevels: Record<AbilitySlot, number>;
	abilityCooldowns: Record<AbilitySlot, number>;
	summonerSpells: [SummonerSpellId, SummonerSpellId];
	summonerCooldowns: [number, number];
	attackCooldown: number;
	recallRemaining: number;
	deadTimer: number;
	kills: number;
	deaths: number;
	assists: number;
	cs: number;
	killStreak: number;
	passiveStacks: number;
	statuses: StatusEffect[];
	buffs: BuffEffect[];
	recentDamagers: Record<string, number>;
}

export interface MinionState {
	readonly id: string;
	readonly team: Team;
	readonly lane: Lane;
	readonly kind: "melee" | "ranged" | "cannon" | "super";
	pos: Vec2;
	hp: number;
	maxHp: number;
	ad: number;
	attackRange: number;
	moveSpeed: number;
	radius: number;
	waypointIndex: number;
	attackCooldown: number;
	goldValue: number;
	xpValue: number;
	firstWaveBoost: boolean;
}

export interface TowerState {
	readonly id: string;
	readonly team: Team;
	readonly lane: Lane | "nexus";
	readonly tier: 1 | 2 | 3 | 4;
	readonly pos: Vec2;
	hp: number;
	maxHp: number;
	readonly ad: number;
	readonly attackRange: number;
	readonly radius: number;
	attackCooldown: number;
	targetId: string | null;
	consecutiveHits: number;
	platesRemaining: number;
	destroyed: boolean;
	respawnTimer: number;
	nonAttackingRespawn: boolean;
	shield: number;
	shieldRemaining: number;
}

interface ProjectileState {
	readonly id: string;
	readonly ownerId: string;
	readonly team: Team;
	pos: Vec2;
	readonly origin: Vec2;
	readonly dir: Vec2;
	readonly speed: number;
	readonly maxRange: number;
	readonly width: number;
	readonly color?: string;
	readonly damage: number;
	readonly damageType: DamageType;
	readonly pierceLeft: number;
	hitIds: string[];
	readonly ccType?: CcType;
	readonly ccDuration?: number;
	readonly ccMagnitude?: number;
	readonly stunScaleByDistance?: boolean;
}

interface ZoneState {
	readonly id: string;
	readonly ownerId: string;
	readonly team: Team;
	readonly pos: Vec2;
	readonly radius: number;
	readonly color?: string;
	remaining: number;
	readonly damage: number;
	readonly damageType: DamageType;
	readonly ccType?: CcType;
	readonly ccDuration?: number;
	readonly ccMagnitude?: number;
}

interface AbilityFx {
	readonly kind:
		| "volley"
		| "cleave"
		| "dash_trail"
		| "bolt_beam"
		| "spin_vortex"
		| "aura_ring";
	readonly from: Vec2;
	readonly to: Vec2;
	readonly dir: Vec2;
	readonly radius: number;
	readonly color: string;
	readonly accent: string;
	remaining: number;
	readonly maxLife: number;
}

interface CombatEvent {
	readonly time: number;
	readonly kind:
		| "kill"
		| "first_blood"
		| "tower_plate"
		| "tower_destroyed"
		| "nexus_shield"
		| "match_end";
	readonly actorId?: string;
	readonly targetId?: string;
	readonly team?: Team;
	readonly value?: number;
}

export interface PlayerCommand {
	readonly championId: string;
	readonly moveDir?: Vec2;
	readonly moveTarget?: Vec2;
	readonly attackPressed?: boolean;
	readonly attackTargetId?: string;
	readonly focusPreference?: FocusPreference;
	readonly castSlot?: AbilitySlot;
	readonly castDir?: Vec2;
	readonly castPos?: Vec2;
	readonly castTargetId?: string;
	readonly summonerIndex?: 0 | 1;
	readonly recall?: boolean;
	readonly levelUpSlot?: AbilitySlot;
}

export interface MatchParticipantConfig {
	readonly id: string;
	readonly specId: string;
	readonly team: Team;
	readonly role: Role;
	readonly keystone?: KeystoneType;
	readonly trinket?: TrinketId;
	readonly summonerSpells?: [SummonerSpellId, SummonerSpellId];
}

interface AttackFx {
	readonly from: Vec2;
	readonly to: Vec2;
	readonly kind: "slash" | "bolt";
	readonly team: Team;
	remaining: number;
	readonly maxLife: number;
}

export interface GameState {
	tick: number;
	time: number;
	phase: "playing" | "ended";
	winner: Team | null;
	firstBloodTaken: boolean;
	nexusShieldUsed: Record<Team, boolean>;
	waveIndex: number;
	nextWaveTime: number;
	nextEntityId: number;
	champions: ChampionState[];
	minions: MinionState[];
	towers: TowerState[];
	projectiles: ProjectileState[];
	zones: ZoneState[];
	events: CombatEvent[];
	attackFx: AttackFx[];
	abilityFx: AbilityFx[];
}
