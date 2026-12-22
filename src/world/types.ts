import * as THREE from 'three';
import type { GraphicsQualityPreset } from './graphicsQuality';

/**
 * Collision volume primitive registered by environment modules so Phase 2
 * player movement, weapon raycasts, and enemy navigation can consume them
 * without rebuilding the shrine geometry.
 */
export type CollisionVolume =
  | {
      id: string;
      kind: 'box';
      center: THREE.Vector3;
      halfExtents: THREE.Vector3;
      rotationY?: number;
      category: 'architecture' | 'wall' | 'prop' | 'tree' | 'boundary';
    }
  | {
      id: string;
      kind: 'cylinder';
      center: THREE.Vector3;
      radius: number;
      height: number;
      category: 'architecture' | 'wall' | 'prop' | 'tree' | 'boundary';
    };

export interface ArenaBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centralPlazaCenter: THREE.Vector3;
  centralPlazaRadius: number;
}

export interface CameraPreset {
  id: string;
  label: string;
  position: [number, number, number];
  lookAt: [number, number, number];
}

export interface LanternAnchor {
  position: THREE.Vector3;
  hasPointLight: boolean;
  intensity: number;
  blueFlame?: boolean;
}

export interface EnvironmentModule {
  group: THREE.Group;
  update?: (delta: number, elapsed: number) => void;
  dispose: () => void;
}

export interface WorldSnapshot {
  fps: number;
  frameTimeMs: number;
  latestFps: number;
  latestFrameTimeMs: number;
  worstFrameTimeMs: number;
  activeEnemies: number;
  activeParticles: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  collisionCount: number;
  pixelRatio: number;
  renderScale: number;
  canvasWidth: number;
  canvasHeight: number;
  graphicsQuality: GraphicsQualityPreset;
  rendererName: string;
  rawRenderer: string;
  webglVersion: string;
  isSoftwareGl: boolean;
}

export interface PointOfInterest {
  id: string;
  title: string;
  subtitle: string;
  lore: string;
  hint: string;
  position: THREE.Vector3;
  viewPosition: [number, number, number];
  viewLookAt: [number, number, number];
  discoveryRadius: number;
}

export interface DiscoveryState {
  discoveredIds: string[];
  nearbyPoi: PointOfInterest | null;
  activeToastPoi: PointOfInterest | null;
  totalCount: number;
}

export type ExplorationMode = 'title' | 'player' | 'freefly';

export type CombatMoveId =
  | 'draw'
  | 'sheathe'
  | 'guard_enter'
  | 'guard_release'
  | 'parry'
  | 'guard_break'
  | 'combo_1'
  | 'combo_2'
  | 'combo_3'
  | 'horizontal'
  | 'diagonal'
  | 'vertical'
  | 'double_slash'
  | 'heavy_finisher'
  | 'dash_attack'
  | 'thrust'
  | 'dodge_forward'
  | 'dodge_back'
  | 'dodge_left'
  | 'dodge_right'
  | 'shadow_dash_forward'
  | 'shadow_dash_back'
  | 'shadow_dash_left'
  | 'shadow_dash_right';

export interface LockOnTarget {
  id: string;
  label: string;
  position: THREE.Vector3;
  heightOffset: number;
  category: 'practice' | 'enemy';
  active: boolean;
}

export type EnemyAIState =
  | 'IDLE'
  | 'PATROL'
  | 'DETECT_PLAYER'
  | 'APPROACH'
  | 'STRAFE'
  | 'ATTACK_WINDUP'
  | 'ATTACK'
  | 'ATTACK_RECOVERY'
  | 'STAGGER'
  | 'KNOCKBACK'
  | 'DEATH';

export type EnemyAttackKind = 'horizontal_slash' | 'heavy_overhead' | 'forward_lunge';

export interface EnemyAttackHitInfo {
  attackerId: string;
  attackerLabel: string;
  attackKind: EnemyAttackKind;
  damage: number;
  heavy: boolean;
  knockbackSpeed: number;
  hitDirX: number;
  hitDirZ: number;
  contactPoint: THREE.Vector3;
  unblockable?: boolean;
}

export interface PlayerVitalitySnapshot {
  hp: number;
  maxHp: number;
  isDead: boolean;
  invulnerable: boolean;
  hitCounter: number;
}

export interface DefenseStateSnapshot {
  isGuarding: boolean;
  isParryWindow: boolean;
  isGuardBroken: boolean;
  guardStamina: number;
  guardMaxStamina: number;
  parryCounter: number;
  parryCounterWindow: number;
  shadowDashCooldown: number;
  shadowDashMaxCooldown: number;
  isShadowDashing: boolean;
}

export interface EncounterStateSnapshot {
  status: 'active' | 'completed' | 'defeated';
  aliveEnemies: number;
  totalEnemies: number;
  autoRespawnTestMode: boolean;
}

export type LevelAreaId =
  | 'entrance'
  | 'first_encounter'
  | 'main_courtyard'
  | 'shrine_gate'
  | 'boss_approach';

export type EncounterStageStatus = 'pending' | 'active' | 'completed';

export interface LevelBannerEvent {
  id: number;
  eyebrow: string;
  title: string;
  subtitle: string;
  tone: 'area' | 'encounter' | 'gate' | 'complete';
}

export interface LevelProgressSnapshot {
  areaId: LevelAreaId;
  areaIndex: number; // 1..5
  areaTitle: string;
  objectiveText: string;
  encounter1Status: EncounterStageStatus;
  encounter2Status: EncounterStageStatus;
  activeEncounterAlive: number;
  activeEncounterTotal: number;
  gateUnlocked: boolean;
  levelCompleted: boolean;
  bossApproachIntensity: number;
  bannerEvent: LevelBannerEvent | null;
}

export interface CombatAudioEvent {
  kind:
    | 'draw'
    | 'sheathe'
    | 'slash_light'
    | 'slash_heavy'
    | 'thrust'
    | 'dodge'
    | 'shadow_dash'
    | 'block'
    | 'parry'
    | 'guard_break'
    | 'spark'
    | 'hit_light'
    | 'hit_heavy'
    | 'enemy_telegraph'
    | 'enemy_attack'
    | 'enemy_death'
    | 'player_hit'
    | 'player_death'
    | 'encounter_complete'
    | 'encounter_start'
    | 'gate_unlock'
    | 'boss_approach'
    | 'boss_intro'
    | 'boss_charge'
    | 'boss_slam'
    | 'boss_phase2'
    | 'boss_defeat'
    | 'level_complete'
    | 'magic_soul_flame'
    | 'magic_fireball_cast'
    | 'magic_fireball_hit'
    | 'magic_frost_seal'
    | 'magic_no_energy';
  intensity: number;
}

export interface CombatHitInfo {
  targetId: string;
  targetLabel: string;
  contactPoint: THREE.Vector3;
  damage: number;
  heavy: boolean;
  remainingHp: number;
  maxHp: number;
  defeated: boolean;
  /** Outcome when a sword strike connects with an enemy (defaults to 'hit' for unblocked flesh contact). */
  outcome?: 'hit' | 'blocked' | 'parried';
}

export interface CombatStateSnapshot {
  inCombatStance: boolean;
  activeMove: CombatMoveId | null;
  comboStep: number; // 0 = none, 1..3 = active combo hit
  lockedTargetLabel: string | null;
  vitality: PlayerVitalitySnapshot;
  defense: DefenseStateSnapshot;
  encounter: EncounterStateSnapshot;
}

export type BossPhase = 1 | 2;

export type BossEncounterStatus =
  | 'dormant'
  | 'intro'
  | 'active'
  | 'transition'
  | 'defeating'
  | 'defeated';

export interface BossStateSnapshot {
  status: BossEncounterStatus;
  name: string;
  title: string;
  phase: BossPhase;
  phaseLabel: string;
  hp: number;
  maxHp: number;
  mounted: boolean;
  isStaggered: boolean;
  activeAttackLabel: string | null;
  bannerText: string | null;
  bannerSubtext: string | null;
}

export type MagicAbilityId = 'soul_flame' | 'crimson_fireball' | 'frost_seal';

export interface MagicAbilitySlotSnapshot {
  id: MagicAbilityId;
  name: string;
  keyHint: string;
  cost: number;
  cooldownRemaining: number;
  cooldownDuration: number;
  activeRemaining: number;
  activeDuration: number;
  canCast: boolean;
  insufficientEnergyFlash: boolean;
}

export interface MagicStateSnapshot {
  energy: number;
  maxEnergy: number;
  soulFlameActive: boolean;
  soulFlameRemaining: number;
  soulFlameDuration: number;
  insufficientFlashTimer: number;
  slots: MagicAbilitySlotSnapshot[];
}

export interface InteractionState {
  promptPoi: PointOfInterest | null;
  promptDiscovered: boolean;
  inspectingPoi: PointOfInterest | null;
  isWalkToggle: boolean;
  combat: CombatStateSnapshot;
  level: LevelProgressSnapshot;
  boss: BossStateSnapshot;
  magic: MagicStateSnapshot;
}

/** Deterministic PRNG (Mulberry32) for reproducible painterly world placement. */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
