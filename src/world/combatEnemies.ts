import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GraphicsQualityProfile } from './graphicsQuality';
import { resolvePlayerCollisions } from './playerController';
import { walkableSurfaceHeightAt } from './terrain';
import {
  CollisionVolume,
  CombatAudioEvent,
  CombatHitInfo,
  EncounterStateSnapshot,
  EnemyAIState,
  EnemyAttackHitInfo,
  EnemyAttackKind,
  LockOnTarget,
} from './types';

export interface BladeStrikeDescriptor {
  moveId: string;
  damage: number;
  heavy: boolean;
  knockbackSpeed: number;
  staggerDuration: number;
  /** World-space direction of the sword sweep at contact */
  slashDir: THREE.Vector3;
}

export interface EnemyAIConfig {
  detectionRadius: number;
  leashRadius: number;
  maxSimultaneousAttackers: number;
  globalAttackInterval: number;
  autoRespawnTestMode: boolean;
  autoRespawnDelay: number;
  /** When true, enemies wait dormant until their level encounter group is activated. */
  stagedActivation: boolean;
}

export type PlayerAttackThreatKind = 'none' | 'light' | 'heavy' | 'combo' | 'dash';

export interface EnemyPlayerQuery {
  position: THREE.Vector3;
  yaw: number;
  radius: number;
  height: number;
  isInvulnerable: boolean;
  isDead: boolean;
  combatActive: boolean;
  /** Live player attack state for intelligent enemy defensive decisions (zero raycasting). */
  attackActive: boolean;
  attackMoveId: string | null;
  attackThreatKind: PlayerAttackThreatKind;
  attackNormTime: number;
  attackHeavy: boolean;
  attackComboStep: number;
  attackSerial: number;
}

export interface EnemySystemCallbacks {
  onAttackHitPlayer?: (
    hit: EnemyAttackHitInfo
  ) => void | 'hit' | 'blocked' | 'parried' | 'evaded';
  onAttackDodged?: (attackerId: string, attackKind: EnemyAttackKind) => void;
  onAudio?: (event: CombatAudioEvent) => void;
  onEncounterStateChange?: (snapshot: EncounterStateSnapshot) => void;
}

interface EnemyAttackSpec {
  kind: EnemyAttackKind;
  windupDuration: number;
  attackDuration: number;
  recoveryDuration: number;
  /** Normalized time [start, end] within ATTACK state when hit collision is active */
  activeHitWindow: [number, number];
  /** Preferred engagement trigger distance [min, max] */
  triggerRange: [number, number];
  /** Horizontal reach of the attack from enemy center */
  hitReach: number;
  /** Minimum forward dot product (cos half-angle) required to land */
  minForwardDot: number;
  /** Max lateral offset for linear lunge attacks (0 = use cone dot only) */
  maxLateralHalfWidth: number;
  lungeSpeed: number;
  damage: number;
  heavy: boolean;
  knockbackSpeed: number;
  cooldown: number;
}

const ENEMY_ATTACK_SPECS: Record<EnemyAttackKind, EnemyAttackSpec> = {
  horizontal_slash: {
    kind: 'horizontal_slash',
    windupDuration: 0.54,
    attackDuration: 0.25,
    recoveryDuration: 0.62,
    activeHitWindow: [0.16, 0.72],
    triggerRange: [0.95, 2.55],
    hitReach: 2.28,
    minForwardDot: 0.25, // ~150 deg front sweeping arc
    maxLateralHalfWidth: 0,
    lungeSpeed: 2.35,
    damage: 14,
    heavy: false,
    knockbackSpeed: 3.4,
    cooldown: 1.85,
  },
  heavy_overhead: {
    kind: 'heavy_overhead',
    windupDuration: 0.76,
    attackDuration: 0.28,
    recoveryDuration: 0.86,
    activeHitWindow: [0.22, 0.68],
    triggerRange: [1.05, 2.75],
    hitReach: 2.48,
    minForwardDot: 0.56, // Focused crushing overhead cleave
    maxLateralHalfWidth: 0,
    lungeSpeed: 2.65,
    damage: 24,
    heavy: true,
    knockbackSpeed: 5.6,
    cooldown: 2.65,
  },
  forward_lunge: {
    kind: 'forward_lunge',
    windupDuration: 0.6,
    attackDuration: 0.3,
    recoveryDuration: 0.72,
    activeHitWindow: [0.14, 0.78],
    triggerRange: [2.2, 4.45],
    hitReach: 2.55,
    minForwardDot: 0.68,
    maxLateralHalfWidth: 0.88,
    lungeSpeed: 6.8,
    damage: 18,
    heavy: true,
    knockbackSpeed: 4.6,
    cooldown: 2.35,
  },
};

export type EnemyDefenseMode =
  | 'none'
  | 'block'
  | 'parry_ready'
  | 'parry_recover'
  | 'side_step'
  | 'back_step'
  | 'evade_recover';

export type EnemyPersonalityId = 'stalker' | 'acolyte' | 'sentinel';

interface EnemyPersonalityProfile {
  id: EnemyPersonalityId;
  blockChanceLight: number;
  blockChanceHeavy: number;
  evadeChanceLight: number;
  evadeChanceHeavy: number;
  evadeChanceCombo: number;
  parryChanceLight: number;
  parryChanceCombo: number;
  parryChanceHeavy: number;
  backStepBias: number;
  counterAfterBlockChance: number;
  counterAfterEvadeChance: number;
  counterAfterParryChance: number;
  guardPoise: number;
  defenseCooldown: number;
  evadeCooldown: number;
  parryCooldown: number;
  blockChipLight: number;
  blockChipHeavy: number;
  blockDuration: number;
  parryReadyDuration: number;
  parryRecoverDuration: number;
  evadeStepDuration: number;
  evadeRecoverDuration: number;
  pressureBonusPerHit: number;
  maxPressureBonus: number;
  counterWindupScale: number;
}

const ENEMY_PERSONALITIES: Record<EnemyPersonalityId, EnemyPersonalityProfile> = {
  // Cursed Shrine Stalker: aggressive front-liner, occasionally blocks/evades, pushes offense
  stalker: {
    id: 'stalker',
    blockChanceLight: 0.16,
    blockChanceHeavy: 0.08,
    evadeChanceLight: 0.14,
    evadeChanceHeavy: 0.2,
    evadeChanceCombo: 0.22,
    parryChanceLight: 0.0,
    parryChanceCombo: 0.04,
    parryChanceHeavy: 0.0,
    backStepBias: 0.42,
    counterAfterBlockChance: 0.45,
    counterAfterEvadeChance: 0.55,
    counterAfterParryChance: 1.0,
    guardPoise: 48,
    defenseCooldown: 2.35,
    evadeCooldown: 3.15,
    parryCooldown: 8.5,
    blockChipLight: 0.35,
    blockChipHeavy: 0.55,
    blockDuration: 0.62,
    parryReadyDuration: 0.42,
    parryRecoverDuration: 0.52,
    evadeStepDuration: 0.28,
    evadeRecoverDuration: 0.28,
    pressureBonusPerHit: 0.1,
    maxPressureBonus: 0.28,
    counterWindupScale: 0.86,
  },
  // Hollow Blade Acolyte: agile skirmisher, prefers sidesteps & back-steps into quick counters
  acolyte: {
    id: 'acolyte',
    blockChanceLight: 0.1,
    blockChanceHeavy: 0.04,
    evadeChanceLight: 0.22,
    evadeChanceHeavy: 0.28,
    evadeChanceCombo: 0.3,
    parryChanceLight: 0.04,
    parryChanceCombo: 0.08,
    parryChanceHeavy: 0.0,
    backStepBias: 0.3,
    counterAfterBlockChance: 0.35,
    counterAfterEvadeChance: 0.68,
    counterAfterParryChance: 0.88,
    guardPoise: 38,
    defenseCooldown: 2.25,
    evadeCooldown: 2.75,
    parryCooldown: 7.2,
    blockChipLight: 0.4,
    blockChipHeavy: 0.6,
    blockDuration: 0.54,
    parryReadyDuration: 0.4,
    parryRecoverDuration: 0.5,
    evadeStepDuration: 0.27,
    evadeRecoverDuration: 0.26,
    pressureBonusPerHit: 0.12,
    maxPressureBonus: 0.32,
    counterWindupScale: 0.82,
  },
  // Ashen Courtyard Oni: stronger defender, disciplined guard, occasional parry & heavy counter
  sentinel: {
    id: 'sentinel',
    blockChanceLight: 0.26,
    blockChanceHeavy: 0.16,
    evadeChanceLight: 0.1,
    evadeChanceHeavy: 0.16,
    evadeChanceCombo: 0.18,
    parryChanceLight: 0.12,
    parryChanceCombo: 0.16,
    parryChanceHeavy: 0.04,
    backStepBias: 0.58,
    counterAfterBlockChance: 0.6,
    counterAfterEvadeChance: 0.42,
    counterAfterParryChance: 0.92,
    guardPoise: 78,
    defenseCooldown: 1.85,
    evadeCooldown: 3.55,
    parryCooldown: 5.2,
    blockChipLight: 0.25,
    blockChipHeavy: 0.45,
    blockDuration: 0.72,
    parryReadyDuration: 0.46,
    parryRecoverDuration: 0.48,
    evadeStepDuration: 0.3,
    evadeRecoverDuration: 0.28,
    pressureBonusPerHit: 0.11,
    maxPressureBonus: 0.34,
    counterWindupScale: 0.8,
  },
};

const DEFAULT_AI_CONFIG: EnemyAIConfig = {
  detectionRadius: 14.5,
  leashRadius: 22.0,
  maxSimultaneousAttackers: 1,
  globalAttackInterval: 0.72,
  autoRespawnTestMode: false,
  autoRespawnDelay: 4.6,
  stagedActivation: true,
};

interface ShadowEnemyUnit {
  id: string;
  label: string;
  encounterGroup: 1 | 2;
  activated: boolean;
  spawnPos: THREE.Vector3;
  spawnYaw: number;
  position: THREE.Vector3;
  yaw: number;
  velX: number;
  velZ: number;
  hp: number;
  maxHp: number;
  state: EnemyAIState;
  stateTimer: number;
  stateDuration: number;

  // Patrol & navigation
  patrolWaypoints: THREE.Vector3[];
  patrolIndex: number;
  idleDwellDuration: number;
  strafeDir: -1 | 1;
  strafeFlipTimer: number;
  avoidSign: -1 | 1;
  avoidTimer: number;
  preferredRange: number;
  moveSpeedApproach: number;
  moveSpeedStrafe: number;
  moveSpeedPatrol: number;
  walkPhase: number;
  smoothedMoveSpeed: number;
  lastDistToPlayer: number;

  // Attack state & coordination
  availableAttacks: EnemyAttackKind[];
  activeAttack: EnemyAttackKind | null;
  lastAttackKind: EnemyAttackKind | null;
  hasAttackSlot: boolean;
  attackCooldown: number;
  attackHasHitPlayer: boolean;
  attackDodgedByPlayer: boolean;
  attackAudioFired: boolean;

  // Phase 13C: Intelligent defensive AI sub-state (layered inside existing 11-state machine)
  personality: EnemyPersonalityProfile;
  defenseMode: EnemyDefenseMode;
  defenseTimer: number;
  defenseDuration: number;
  defenseCooldown: number;
  evadeCooldown: number;
  parryCooldown: number;
  guardPoise: number;
  guardHitsAbsorbed: number;
  evadeDirX: number;
  evadeDirZ: number;
  evadeSideSign: -1 | 1;
  counterWindupScale: number;
  pendingReactionMode: EnemyDefenseMode;
  pendingReactionDelay: number;
  lastEvaluatedAttackSerial: number;
  recentHitsTaken: number;
  consecutiveDefenses: number;
  pendingCounterAfterDefense: boolean;
  defendedBlockCount: number;
  defendedParryCount: number;
  defendedEvadeCount: number;

  // Hit reaction & death dissolution
  hitFlashTimer: number;
  emissiveNeutral: boolean;
  isDissolving: boolean;
  burnTimer: number;
  burnDps: number;
  burnTickAccum: number;
  frostSlowTimer: number;
  frostSlowFactor: number;
  freezeTimer: number;
  freezeImmunityTimer: number;
  respawnTimer: number;
  knockVelX: number;
  knockVelZ: number;
  hitDirLocalX: number;
  hitDirLocalZ: number;
  hitHeavy: boolean;
  deathDissolveSpawned: number;
  // Cursed Ground Emergence state (strictly decoupled from combat AI & Phase 13C defense)
  emerging: boolean;
  emergeDelay: number;
  emergeTimer: number;
  emergeDuration: number;
  emergePoolTimer: number;
  emergePoolDuration: number;
  emergePoolPos: THREE.Vector3;
  emergeWispsSpawned: number;
  emergeSeed: number;
  emergeAudioFired: boolean;
  breathPhase: number;
  radius: number;
  capsuleMinY: number;
  capsuleMaxY: number;
  lockTarget: LockOnTarget;

  // Articulated composite hierarchy (grounded at y = 0 — original model preserved)
  root: THREE.Group;
  bodyGroup: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftWeaponPivot: THREE.Group | null;
  rightWeaponPivot: THREE.Group | null;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  hpBarGroup: THREE.Group;
  hpFillMesh: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  sashMat: THREE.MeshStandardMaterial;
  weaponMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshBasicMaterial;
  shadowMesh: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  medShadowMeshes: THREE.Mesh[];
  highShadowMeshes: THREE.Mesh[];

  // Diegetic ground attack telegraph (visible only during ATTACK_WINDUP / ATTACK)
  telegraphArcMesh: THREE.Mesh;
  telegraphLungeMesh: THREE.Mesh;
  telegraphMat: THREE.MeshBasicMaterial;
}

interface HitSparkParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

interface ShadowInkWisp {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

// Reusable scratch math (zero per-frame allocations)
const _segDir = new THREE.Vector3();
const _closestSeg = new THREE.Vector3();
const _closestCap = new THREE.Vector3();
const _contactPt = new THREE.Vector3();
const _attackContactPt = new THREE.Vector3();
const _burnOrigin = new THREE.Vector3();
const _burnUpDir = new THREE.Vector3(0, 1, 0);
const _dummy = new THREE.Object3D();
const _wispOrigin = new THREE.Vector3();
const _segAx = new Float64Array(3);
const _segAy = new Float64Array(3);
const _segAz = new Float64Array(3);
const _segBx = new Float64Array(3);
const _segBy = new Float64Array(3);
const _segBz = new Float64Array(3);
const _baseEmissive = new THREE.Color('#09070d');
const _burnEmissive = new THREE.Color('#d9461a');
const _frostEmissive = new THREE.Color('#78d0f8');
const _freezeEmissive = new THREE.Color('#b8ecff');
const _hitEmissiveLight = new THREE.Color('#8c2632');
const _hitEmissiveHeavy = new THREE.Color('#d94a52');
const _windupEmissiveLight = new THREE.Color('#9e2430');
const _windupEmissiveHeavy = new THREE.Color('#e03b44');
const _blockEmissive = new THREE.Color('#5a98cf');
const _parryEmissive = new THREE.Color('#e8be5a');
const _baseEyeColor = new THREE.Color('#ff3040');
const _hitEyeColor = new THREE.Color('#fff2dc');
const _windupEyeColor = new THREE.Color('#ffb866');
const _blockEyeColor = new THREE.Color('#9ad4ff');
const _parryEyeColor = new THREE.Color('#fff0b5');
const _telegraphLightColor = new THREE.Color('#c83242');
const _telegraphHeavyColor = new THREE.Color('#f04a3e');
const _emergeCrimsonEmissive = new THREE.Color('#5a141d');
const _emergeDarkEyeColor = new THREE.Color('#2a080c');

function wrapAngleDiff(target: number, current: number): number {
  const d = target - current;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

function segmentToVerticalSegmentDistSq(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cyMin: number,
  cyMax: number,
  cz: number,
  outBladePt: THREE.Vector3,
  outAxisPt: THREE.Vector3
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  const h = cyMax - cyMin;
  const a = dx * dx + dy * dy + dz * dz;
  const e = h * h;
  const rx = ax - cx;
  const ry = ay - cyMin;
  const rz = az - cz;

  const f = h * ry;
  let s = 0;
  let t = 0;

  if (a <= 1e-8 && e <= 1e-8) {
    s = 0;
    t = 0;
  } else if (a <= 1e-8) {
    s = 0;
    t = THREE.MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = dx * rx + dy * ry + dz * rz;
    if (e <= 1e-8) {
      t = 0;
      s = THREE.MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = dy * h;
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }

  outBladePt.set(ax + dx * s, ay + dy * s, az + dz * s);
  outAxisPt.set(cx, cyMin + h * t, cz);
  return outBladePt.distanceToSquared(outAxisPt);
}

function createEnemyShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size * 0.5;
  const grad = ctx.createRadialGradient(c, c, 2, c, c, c);
  grad.addColorStop(0, 'rgba(5, 7, 13, 0.82)');
  grad.addColorStop(0.55, 'rgba(6, 9, 16, 0.44)');
  grad.addColorStop(1, 'rgba(6, 9, 16, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTelegraphArcTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Forward-facing painted crimson brush arc (UV +V maps to +Z forward after -PI/2 X rotation)
  const grad = ctx.createRadialGradient(cx, cy, size * 0.14, cx, cy, size * 0.48);
  grad.addColorStop(0, 'rgba(220, 56, 68, 0.04)');
  grad.addColorStop(0.58, 'rgba(218, 52, 66, 0.34)');
  grad.addColorStop(0.84, 'rgba(248, 86, 86, 0.84)');
  grad.addColorStop(0.95, 'rgba(255, 198, 160, 0.92)');
  grad.addColorStop(1, 'rgba(220, 56, 68, 0.0)');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  // Arc spanning bottom-half of canvas (corresponds to +Z in world space)
  ctx.arc(cx, cy, size * 0.48, Math.PI * 0.14, Math.PI * 0.86);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTelegraphLungeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, w, h);

  // Brush-painted forward danger lane from y = 0 (near enemy) to y = h (lunge tip)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(210, 48, 60, 0.12)');
  grad.addColorStop(0.55, 'rgba(232, 64, 68, 0.48)');
  grad.addColorStop(0.88, 'rgba(252, 98, 84, 0.86)');
  grad.addColorStop(1, 'rgba(252, 98, 84, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(w * 0.18, 0, w * 0.64, h * 0.96);

  // Crisp painted side rails & arrowhead warning
  ctx.strokeStyle = 'rgba(255, 195, 155, 0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.2, h * 0.06);
  ctx.lineTo(w * 0.2, h * 0.82);
  ctx.moveTo(w * 0.8, h * 0.06);
  ctx.lineTo(w * 0.8, h * 0.82);
  ctx.moveTo(w * 0.16, h * 0.72);
  ctx.lineTo(w * 0.5, h * 0.94);
  ctx.lineTo(w * 0.84, h * 0.72);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function oniHash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function oniBrushLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
  seed: number
): void {
  const mx = (x1 + x2) * 0.5 + (oniHash(seed) - 0.5) * 6;
  const my = (y1 + y2) * 0.5 + (oniHash(seed + 2.3) - 0.5) * 5;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(mx, my, x2, y2);
  ctx.stroke();
}

/** Shared dark sumi-e ink-wash muscular hide & tattered cloth texture for Shadow-Oni (256x256). */
function createOniBodyTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Smoky soot-charcoal wash with slightly lifted ash mid-tones for readable anatomy in dark moonlit arenas
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#444956');
  grad.addColorStop(0.45, '#303541');
  grad.addColorStop(0.82, '#21252e');
  grad.addColorStop(1, '#14171e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle painted pectoral/shoulder & core muscle striations (sumi-e figure wash)
  for (let side = -1; side <= 1; side += 2) {
    const cx = size * 0.5 + side * 46;
    const g = ctx.createRadialGradient(cx, 74, 8, cx, 78, 52);
    g.addColorStop(0, 'rgba(142, 146, 158, 0.28)');
    g.addColorStop(0.65, 'rgba(72, 76, 90, 0.14)');
    g.addColorStop(1, 'rgba(12, 14, 20, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 56, 22, 112, 112);

    oniBrushLine(ctx, cx - side * 26, 98, cx + side * 32, 86, 3.0, 'rgba(8, 9, 13, 0.64)', 3.1 + side);
    oniBrushLine(ctx, cx - side * 22, 92, cx + side * 26, 81, 1.4, 'rgba(196, 198, 206, 0.24)', 9.7 + side);
  }
  // Abdominal / rib hatch lines + center sternum seam
  oniBrushLine(ctx, size * 0.5, 42, size * 0.5, 196, 2.4, 'rgba(8, 9, 13, 0.58)', 21.4);
  for (let r = 0; r < 4; r++) {
    const ry = 112 + r * 20;
    oniBrushLine(ctx, size * 0.5 - 32, ry, size * 0.5 - 6, ry + 5, 2.0, 'rgba(8, 9, 13, 0.48)', 30 + r * 3.1);
    oniBrushLine(ctx, size * 0.5 + 6, ry + 5, size * 0.5 + 32, ry, 2.0, 'rgba(8, 9, 13, 0.48)', 40 + r * 3.7);
  }

  // Heavy dry-brush vertical ink streaks & sinew shading
  for (let i = 0; i < 128; i++) {
    const x = oniHash(i * 4.3) * size;
    const y = oniHash(i * 7.9) * size;
    const len = 24 + oniHash(i * 2.1) * 72;
    const isIvory = i % 6 === 0;
    const isAsh = !isIvory && i % 4 === 0;
    oniBrushLine(
      ctx,
      x,
      y,
      x + (oniHash(i * 5.7) - 0.5) * 14,
      y + len,
      1.1 + oniHash(i * 3.1) * 2.9,
      isIvory
        ? 'rgba(212, 206, 194, 0.20)'
        : isAsh
          ? 'rgba(138, 146, 162, 0.24)'
          : 'rgba(8, 9, 13, 0.54)',
      i * 9.3
    );
  }
  // Rough cross-hatching for sinew/hide grain
  for (let i = 0; i < 64; i++) {
    const x = oniHash(i * 11.3) * size;
    const y = oniHash(i * 6.7) * size;
    oniBrushLine(
      ctx,
      x,
      y,
      x + 14 + oniHash(i * 8.9) * 32,
      y + (oniHash(i * 1.7) - 0.5) * 8,
      1.0 + oniHash(i * 4.1) * 1.8,
      i % 3 === 0 ? 'rgba(164, 168, 178, 0.18)' : 'rgba(6, 7, 10, 0.46)',
      i * 14.7
    );
  }
  // Subtle dried-crimson ritual war-paint strokes across shoulder/back hide
  for (let i = 0; i < 10; i++) {
    const rx = 28 + oniHash(i * 13.1) * (size - 56);
    const ry = 20 + oniHash(i * 17.7) * 90;
    oniBrushLine(
      ctx,
      rx,
      ry,
      rx + (oniHash(i * 6.1) - 0.5) * 34,
      ry + 18 + oniHash(i * 4.9) * 24,
      1.6 + oniHash(i * 2.7) * 2.2,
      'rgba(138, 28, 38, 0.34)',
      i * 19.3
    );
  }
  // Pooled dark ink blotches
  for (let i = 0; i < 18; i++) {
    const bx = oniHash(i * 17.3) * size;
    const by = oniHash(i * 13.7) * size;
    const br = 12 + oniHash(i * 5.1) * 26;
    const g = ctx.createRadialGradient(bx, by, 2, bx, by, br);
    g.addColorStop(0, 'rgba(6, 7, 11, 0.46)');
    g.addColorStop(1, 'rgba(6, 7, 11, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(bx - br, by - br, br * 2, br * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Shared rough hand-painted layered iron armor plate texture with crimson odoshi lacing & cracks (256x256). */
function createOniArmorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#4e5564';
  ctx.fillRect(0, 0, size, size);

  // Brutal layered Japanese o-yoroi plate bands with sharp ink seams, ivory chipped edges & crimson lacing
  const bands = 6;
  const bh = size / bands;
  for (let b = 0; b < bands; b++) {
    const y = b * bh;
    const g = ctx.createLinearGradient(0, y, 0, y + bh);
    g.addColorStop(0, '#888f9e');
    g.addColorStop(0.18, '#585f6f');
    g.addColorStop(0.76, '#303642');
    g.addColorStop(1, '#101319');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, size, bh);

    // Bold charcoal seam & aged-ivory upper bevel wear
    oniBrushLine(ctx, 0, y + 1, size, y + 1, 3.0, 'rgba(8, 9, 14, 0.94)', b * 7.1);
    oniBrushLine(ctx, 0, y + 4, size, y + 4, 1.6, 'rgba(218, 214, 204, 0.42)', b * 12.9);

    // Subtle crimson silk lacing (odoshi) pairs joining each lamellar plate
    for (let x = 14; x < size; x += 28) {
      oniBrushLine(ctx, x, y + 2, x + (oniHash(b * 9 + x) - 0.5) * 3, y + 11, 2.4, 'rgba(146, 30, 42, 0.72)', b * 31 + x);
      oniBrushLine(ctx, x + 7, y + 2, x + 7, y + 10, 2.2, 'rgba(116, 20, 30, 0.68)', b * 47 + x);
      // Tiny iron rivet highlight
      ctx.fillStyle = 'rgba(216, 212, 202, 0.42)';
      ctx.fillRect(x + 16, y + bh * 0.52, 2.4, 2.4);
    }
  }

  // Hammered iron pitting speckles
  for (let i = 0; i < 90; i++) {
    const px = oniHash(i * 7.3) * size;
    const py = oniHash(i * 11.9) * size;
    const pr = 1.0 + oniHash(i * 3.1) * 2.4;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(210, 208, 202, 0.14)' : 'rgba(8, 9, 14, 0.34)';
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Jagged battle scars, charcoal ink cracks & dry-brush scrapes
  for (let i = 0; i < 72; i++) {
    const x = oniHash(i * 5.3) * size;
    const y = oniHash(i * 9.1) * size;
    const dx = (oniHash(i * 2.9) - 0.5) * 48;
    const dy = (oniHash(i * 6.3) - 0.5) * 34;
    oniBrushLine(
      ctx,
      x,
      y,
      x + dx,
      y + dy,
      i % 5 === 0 ? 2.6 : 1.3,
      i % 3 === 0 ? 'rgba(222, 218, 208, 0.34)' : 'rgba(10, 11, 16, 0.72)',
      i * 15.1
    );
  }
  // Restrained dried-crimson ritual slashes / battle splatters
  for (let i = 0; i < 16; i++) {
    const sx = oniHash(i * 19.3) * size;
    const sy = oniHash(i * 8.7) * size;
    oniBrushLine(
      ctx,
      sx,
      sy,
      sx + (oniHash(i * 3.7) - 0.5) * 28,
      sy + 12 + oniHash(i * 5.9) * 22,
      1.6 + oniHash(i * 2.3) * 2.0,
      'rgba(148, 30, 42, 0.44)',
      i * 27.3
    );
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Shared frayed crimson war-sash texture with knotted cord detail & ash-ivory crests (128x128). */
function createOniSashTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#8d222e');
  grad.addColorStop(0.5, '#a8313e');
  grad.addColorStop(1, '#5d141d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Woven cloth brush strokes
  for (let i = 0; i < 56; i++) {
    const y = oniHash(i * 5.1) * size;
    oniBrushLine(
      ctx,
      0,
      y,
      size,
      y + (oniHash(i * 3.3) - 0.5) * 5,
      1.0 + oniHash(i * 7.7) * 2.2,
      i % 3 === 0 ? 'rgba(224, 152, 144, 0.24)' : 'rgba(22, 10, 14, 0.46)',
      i * 11.1
    );
  }
  // Restrained ivory diamond weave border motif
  ctx.strokeStyle = 'rgba(218, 206, 186, 0.34)';
  ctx.lineWidth = 1.4;
  for (let x = 16; x < size; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, size * 0.5 - 7);
    ctx.lineTo(x + 8, size * 0.5);
    ctx.lineTo(x, size * 0.5 + 7);
    ctx.lineTo(x - 8, size * 0.5);
    ctx.closePath();
    ctx.stroke();
  }
  // Darkened frayed cloth edges
  oniBrushLine(ctx, 0, 8, size, 10, 3.8, 'rgba(18, 8, 12, 0.74)', 81.2);
  oniBrushLine(ctx, 0, size - 9, size, size - 11, 3.8, 'rgba(18, 8, 12, 0.78)', 87.4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared 256x256 UV-banded sumi-e weapon sheet (zero extra draw calls / zero extra shaders):
 *   V in [0.00, 0.26] -> crimson-wrapped tsuka-ito hilt with dark charcoal diamond knots
 *   V in [0.26, 1.00] -> forged charcoal iron steel, hammered pitting, dried crimson ritual scars,
 *                        and a pale aged-ivory hamon cutting edge along U in [0.76, 1.00].
 */
function createOniWeaponTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Upper region (Canvas y = 0..190 -> UV V = 0.26..1.0): Forged dark steel & weathered iron
  const steelGrad = ctx.createLinearGradient(0, 0, size, 0);
  steelGrad.addColorStop(0.0, '#1e222a');
  steelGrad.addColorStop(0.45, '#3b4250');
  steelGrad.addColorStop(0.76, '#626978');
  steelGrad.addColorStop(0.90, '#c8c4ba'); // Aged-ivory hamon edge sheen
  steelGrad.addColorStop(1.0, '#dcd8cf');
  ctx.fillStyle = steelGrad;
  ctx.fillRect(0, 0, size, 190);

  // Forged vertical brush streaks & hammer pitting
  for (let i = 0; i < 84; i++) {
    const x = oniHash(i * 6.7) * size * 0.88;
    const y = oniHash(i * 4.1) * 182;
    oniBrushLine(
      ctx,
      x,
      y,
      x + (oniHash(i * 2.9) - 0.5) * 8,
      y + 18 + oniHash(i * 8.3) * 44,
      1.0 + oniHash(i * 3.7) * 2.0,
      i % 4 === 0 ? 'rgba(218, 214, 206, 0.24)' : 'rgba(10, 12, 16, 0.54)',
      i * 13.7
    );
  }
  // Subtle wavy hamon temper line along the cutting edge
  ctx.strokeStyle = 'rgba(232, 226, 212, 0.65)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let y = 0; y <= 188; y += 6) {
    const wx = size * 0.80 + Math.sin(y * 0.14) * 6.5 + Math.cos(y * 0.31) * 3.0;
    if (y === 0) ctx.moveTo(wx, y);
    else ctx.lineTo(wx, y);
  }
  ctx.stroke();

  // Edge chips & dark ink cracks along the blade
  for (let i = 0; i < 20; i++) {
    const cy = oniHash(i * 19.1) * 184;
    oniBrushLine(ctx, size * 0.66, cy, size, cy + (oniHash(i * 3.3) - 0.5) * 12, 1.5, 'rgba(12, 14, 18, 0.72)', i * 23.1);
  }
  // Restrained crimson dried blood / cursed sigil markings
  for (let i = 0; i < 14; i++) {
    const rx = oniHash(i * 11.7) * size * 0.86;
    const ry = 8 + oniHash(i * 14.3) * 168;
    oniBrushLine(
      ctx,
      rx,
      ry,
      rx + (oniHash(i * 5.3) - 0.5) * 26,
      ry + 8 + oniHash(i * 7.1) * 28,
      2.0 + oniHash(i * 2.1) * 2.2,
      'rgba(148, 26, 36, 0.52)',
      i * 31.3
    );
  }

  // Lower region (Canvas y = 190..256 -> UV V = 0.0..0.26): Deep crimson tsuka-ito diamond wrap
  ctx.fillStyle = '#191418';
  ctx.fillRect(0, 190, size, 66);
  for (let x = -24; x < size + 24; x += 22) {
    oniBrushLine(ctx, x, 190, x + 28, 256, 7.5, '#7e1c26', 100 + x);
    oniBrushLine(ctx, x + 28, 190, x, 256, 7.5, '#9d2834', 200 + x);
    oniBrushLine(ctx, x, 190, x + 28, 256, 1.6, 'rgba(14, 10, 12, 0.75)', 300 + x);
  }
  // Crisp separator line between hilt and forged steel
  ctx.fillStyle = '#0d0f14';
  ctx.fillRect(0, 187, size, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared 256x256 procedural sumi-e cursed ink-pool texture (R: dense ink soak wash,
 * G: jagged outer brushstroke tendrils, B: fine crimson spiritual fissure seams).
 * Rendered once at startup; animated in a single shared InstancedMesh shader.
 */
function createInkPoolTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const py = (y + 0.5 - half) / half;
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5 - half) / half;
      const r = Math.hypot(px, py);
      const ang = Math.atan2(py, px);

      // Multi-frequency angular wobble mimicking sumi ink soaking unevenly into washi paper
      const edgeWobble =
        Math.sin(ang * 5.0 + 0.4) * 0.085 +
        Math.sin(ang * 11.0 - 1.3) * 0.055 +
        Math.sin(ang * 19.0 + 2.7) * 0.032;
      const grain =
        Math.sin(px * 21.0 + py * 17.0) * 0.5 +
        Math.sin(py * 29.0 - px * 23.0) * 0.5;

      // R channel: rich ink soak density (solid core + layered dry-brush wash edge)
      const wr = r + edgeWobble + grain * 0.028;
      const coreWash = Math.max(0, Math.min(1, (0.86 - wr) / 0.42));
      const poolSmooth = coreWash * coreWash * (3 - 2 * coreWash);
      const rimBleed = Math.exp(-Math.pow((wr - 0.68) / 0.11, 2)) * 0.38;
      const inkDensity = Math.max(0, Math.min(1, poolSmooth + rimBleed));

      // G channel: swirling black brushstroke tendrils reaching outward around the edge
      const spiral = ang + r * 3.4;
      const tendrilA = Math.pow(Math.max(0, Math.sin(spiral * 7.0 + Math.sin(r * 9.0) * 1.1)), 3.2);
      const tendrilB = Math.pow(Math.max(0, Math.sin((ang - r * 2.6) * 11.0 + 1.8)), 4.0);
      const tendrilBand = Math.max(0, Math.min(1, 1 - Math.abs(r - 0.66) / 0.34));
      const tendrilMask = Math.max(0, Math.min(1, (tendrilA * 0.72 + tendrilB * 0.55) * tendrilBand));

      // B channel: restrained radial cracks / spiritual ink-seal ring for crimson glow
      const crackA = Math.pow(Math.max(0, Math.sin(ang * 9.0 + r * 2.5 + Math.sin(ang * 3.0) * 0.6)), 10.0);
      const ringMask = Math.exp(-Math.pow((r - 0.46 - edgeWobble * 0.35) / 0.055, 2));
      const innerRing = Math.exp(-Math.pow((r - 0.24 + edgeWobble * 0.2) / 0.04, 2)) * 0.6;
      const fissureMask = Math.max(
        0,
        Math.min(1, ringMask * 0.85 + innerRing + crackA * Math.max(0, 1 - r / 0.82) * 0.7)
      );

      // Soft outer alpha fade to avoid quad border clipping
      const outerAlpha = Math.max(0, Math.min(1, (0.98 - r) / 0.14));

      const i = (y * size + x) * 4;
      data[i] = Math.round(inkDensity * 255);
      data[i + 1] = Math.round(tendrilMask * 255);
      data[i + 2] = Math.round(fissureMask * 255);
      data[i + 3] = Math.round(outerAlpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Hand-painted ink splatter droplets around the soak perimeter into R/G
  ctx.globalCompositeOperation = 'lighter';
  for (let s = 0; s < 38; s++) {
    const a = oniHash(s * 9.7 + 1.1) * Math.PI * 2;
    const dist = 0.58 + oniHash(s * 13.3 + 2.4) * 0.30;
    const sx = half + Math.cos(a) * dist * half;
    const sy = half + Math.sin(a) * dist * half;
    const rad = 1.6 + oniHash(s * 5.9) * 5.2;
    ctx.fillStyle = `rgba(180, 160, 0, ${0.42 + oniHash(s * 7.1) * 0.38})`;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rad * 1.35, rad * 0.72, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Complete Action-Game Enemy AI & Combat System for the Shrine Shadow-Oni:
 * - Preserves the 3 articulated Shadow-Oni composite models, grounding, shadows, and HP bars
 * - Full 11-state AI state machine: IDLE, PATROL, DETECT_PLAYER, APPROACH, STRAFE,
 *   ATTACK_WINDUP, ATTACK, ATTACK_RECOVERY, STAGGER, KNOCKBACK, DEATH
 * - Distinct telegraphed attack patterns (horizontal_slash, heavy_overhead, forward_lunge)
 *   with dodgeable timing and damage gated strictly to the active ATTACK window
 * - Multi-enemy coordination (max 1 active attacker by default, flanking strafers, spacing)
 * - Persistent death with ink dissolution (no automatic infinite respawn unless test mode enabled)
 */
export class ShrineCombatEnemies {
  public readonly group = new THREE.Group();
  private readonly units: ShadowEnemyUnit[] = [];
  private readonly colliders: readonly CollisionVolume[];
  private readonly callbacks?: EnemySystemCallbacks;
  private readonly config: EnemyAIConfig;

  private readonly shadowTex: THREE.CanvasTexture | null;
  private readonly telegraphArcTex: THREE.CanvasTexture | null;
  private readonly telegraphLungeTex: THREE.CanvasTexture | null;
  private readonly oniBodyTex: THREE.CanvasTexture | null;
  private readonly oniArmorTex: THREE.CanvasTexture | null;
  private readonly oniSashTex: THREE.CanvasTexture | null;
  private readonly oniWeaponTex: THREE.CanvasTexture | null;
  private readonly inkPoolTex: THREE.CanvasTexture | null;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Pooled steel clash sparks & shadow-ink dissolution wisps (2 draw calls total, zero per-frame alloc)
  private readonly sparkInst: THREE.InstancedMesh;
  private readonly sparks: HitSparkParticle[] = [];
  private readonly inkWispInst: THREE.InstancedMesh;
  private readonly inkWisps: ShadowInkWisp[] = [];
  // Single shared InstancedMesh for Cursed Ground Emergence ink pools (1 draw call, 0 when idle)
  private readonly inkPoolInst: THREE.InstancedMesh;
  private readonly inkPoolMat: THREE.ShaderMaterial;
  private readonly inkPoolProgressArr: Float32Array;
  private readonly inkPoolSeedArr: Float32Array;
  private readonly inkPoolProgressAttr: THREE.InstancedBufferAttribute;
  private readonly inkPoolSeedAttr: THREE.InstancedBufferAttribute;
  private inkPoolWasActive = false;

  // Group combat coordination & encounter lifecycle state
  private globalAttackCooldown = 0;
  private maxSimultaneousAttackersOverride: number | null = null;
  private lastAttackerId: string | null = null;
  private encounterStatus: 'active' | 'completed' | 'defeated' = 'active';
  private lastEmittedAlive = -1;
  private lastEmittedStatus: 'active' | 'completed' | 'defeated' | null = null;

  // Pooled combat hit info records (zero per-hit object or Vector3.clone allocations)
  private readonly playerHitPool: CombatHitInfo[] = Array.from({ length: 6 }, () => ({
    targetId: '',
    targetLabel: '',
    contactPoint: new THREE.Vector3(),
    damage: 0,
    heavy: false,
    remainingHp: 0,
    maxHp: 100,
    defeated: false,
  }));
  private readonly scratchEnemyHit: EnemyAttackHitInfo = {
    attackerId: '',
    attackerLabel: '',
    attackKind: 'horizontal_slash',
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    hitDirX: 0,
    hitDirZ: 1,
    contactPoint: new THREE.Vector3(),
  };

  constructor(
    colliders: readonly CollisionVolume[],
    callbacks?: EnemySystemCallbacks,
    configOverrides?: Partial<EnemyAIConfig>
  ) {
    this.group.name = 'InkboundShrineEnemies';
    this.colliders = colliders;
    this.callbacks = callbacks;
    this.config = { ...DEFAULT_AI_CONFIG, ...configOverrides };

    this.shadowTex = createEnemyShadowTexture();
    this.telegraphArcTex = createTelegraphArcTexture();
    this.telegraphLungeTex = createTelegraphLungeTexture();
    this.oniBodyTex = createOniBodyTexture();
    this.oniArmorTex = createOniArmorTexture();
    this.oniSashTex = createOniSashTexture();
    this.oniWeaponTex = createOniWeaponTexture();
    this.inkPoolTex = createInkPoolTexture();

    const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    // Helper to merge rigid same-material sub-meshes within a single bone group (with optional scale & UV remap)
    const mergeBoneParts = (
      parts: Array<{
        geo: THREE.BufferGeometry;
        x?: number;
        y?: number;
        z?: number;
        rx?: number;
        ry?: number;
        rz?: number;
        sx?: number;
        sy?: number;
        sz?: number;
        uRange?: [number, number];
        vRange?: [number, number];
      }>
    ): THREE.BufferGeometry => {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3(1, 1, 1);
      const list = parts.map((part) => {
        const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
        p.set(part.x ?? 0, part.y ?? 0, part.z ?? 0);
        e.set(part.rx ?? 0, part.ry ?? 0, part.rz ?? 0);
        s.set(part.sx ?? 1, part.sy ?? 1, part.sz ?? 1);
        q.setFromEuler(e);
        m.compose(p, q, s);
        g.applyMatrix4(m);
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv) {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        } else if (part.uRange || part.vRange) {
          const uv = g.attributes.uv;
          const [u0, u1] = part.uRange ?? [0, 1];
          const [v0, v1] = part.vRange ?? [0, 1];
          for (let k = 0; k < uv.count; k++) {
            uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
          }
        }
        return g;
      });
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) {
        return parts[0].geo.clone();
      }
      return regGeo(merged);
    };

    // Sculpted shared enemy geometries (richer anatomy, separated armor plates, jaw/brow, gauntlets & grounded war boots;
    // still merged per bone so body draw calls stay identical to before!)
    const torsoBaseGeo = new THREE.CylinderGeometry(0.25, 0.16, 0.56, 8);
    const chestMuscleGeo = new THREE.BoxGeometry(0.42, 0.22, 0.22);
    const backHunchGeo = new THREE.SphereGeometry(0.2, 8, 6);
    const skirtPanelGeo = new THREE.BoxGeometry(0.22, 0.46, 0.055);
    const torsoParts: Array<Parameters<typeof mergeBoneParts>[0][number]> = [
      { geo: torsoBaseGeo, y: 0.28, sx: 1.04, sz: 0.88 },
      { geo: chestMuscleGeo, y: 0.40, z: 0.08, rx: 0.14 },
      { geo: backHunchGeo, y: 0.46, z: -0.11, sx: 1.15, sy: 0.82, sz: 0.78 },
    ];
    // 6 separated tattered kusazuri battle-skirt panels flared around the waist
    for (let pIdx = 0; pIdx < 6; pIdx++) {
      const a = (pIdx / 6) * Math.PI * 2 + Math.PI / 6;
      const r = 0.235;
      torsoParts.push({
        geo: skirtPanelGeo,
        x: Math.sin(a) * r,
        y: -0.18,
        z: Math.cos(a) * r,
        rx: -Math.cos(a) * 0.28,
        ry: a,
        rz: Math.sin(a) * 0.18,
        sy: pIdx % 2 === 0 ? 1.06 : 0.92,
      });
    }
    const torsoBodyGeo = mergeBoneParts(torsoParts);
    torsoBaseGeo.dispose();
    chestMuscleGeo.dispose();
    backHunchGeo.dispose();
    skirtPanelGeo.dispose();

    // Layered iron do breastplate + collar gorget + belt buckle + overhanging hip tassets + back spine guard
    const doUpperGeo = new THREE.CylinderGeometry(0.27, 0.22, 0.18, 8);
    const doLowerGeo = new THREE.CylinderGeometry(0.23, 0.20, 0.13, 8);
    const gorgetGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.10, 8);
    const plateRidgeGeo = new THREE.BoxGeometry(0.12, 0.28, 0.08);
    const tassetGeo = new THREE.BoxGeometry(0.21, 0.24, 0.06);
    const buckleGeo = new THREE.BoxGeometry(0.13, 0.10, 0.08);
    const chestWrapGeo = mergeBoneParts([
      { geo: doUpperGeo, y: 0.06, sx: 1.04, sz: 0.92 },
      { geo: doLowerGeo, y: -0.10, sx: 1.0, sz: 0.90 },
      { geo: gorgetGeo, y: 0.18, z: 0.02 },
      { geo: plateRidgeGeo, y: 0.02, z: 0.21, rx: -0.12 },
      { geo: plateRidgeGeo, y: 0.04, z: -0.19, rx: 0.16, sx: 1.35, sy: 0.9 },
      { geo: buckleGeo, y: -0.36, z: 0.21 },
      { geo: tassetGeo, x: 0.23, y: -0.44, z: 0.05, ry: Math.PI * 0.42, rz: 0.24 },
      { geo: tassetGeo, x: -0.23, y: -0.44, z: 0.05, ry: -Math.PI * 0.42, rz: -0.24 },
      { geo: tassetGeo, x: 0, y: -0.46, z: 0.23, rx: -0.26, sx: 0.9 },
      { geo: tassetGeo, x: 0, y: -0.45, z: -0.22, rx: 0.24, sx: 1.08 },
    ]);
    doUpperGeo.dispose();
    doLowerGeo.dispose();
    gorgetGeo.dispose();
    plateRidgeGeo.dispose();
    tassetGeo.dispose();
    buckleGeo.dispose();

    // Knotted crimson war-sash obi + trailing frayed ribbons
    const obiGeo = new THREE.CylinderGeometry(0.20, 0.21, 0.12, 8);
    const knotGeo = new THREE.BoxGeometry(0.11, 0.09, 0.08);
    const ribbonGeo = new THREE.BoxGeometry(0.07, 0.34, 0.028);
    const sashGeo = mergeBoneParts([
      { geo: obiGeo, sx: 1.04, sz: 0.94 },
      { geo: knotGeo, y: -0.01, z: -0.20 },
      { geo: ribbonGeo, x: 0.18, y: -0.19, z: 0.12, rx: -0.18, ry: 0.35, rz: 0.20 },
      { geo: ribbonGeo, x: -0.17, y: -0.21, z: -0.11, rx: 0.22, ry: -0.25, rz: -0.16, sy: 1.15 },
    ]);
    obiGeo.dispose();
    knotGeo.dispose();
    ribbonGeo.dispose();

    // Sculpted Oni skull with fierce projecting lower jaw, cheekbones & overhanging brow ridge
    const skullCoreGeo = new THREE.SphereGeometry(0.145, 10, 8);
    const jawGeo = new THREE.BoxGeometry(0.16, 0.11, 0.15);
    const browGeo = new THREE.BoxGeometry(0.20, 0.048, 0.09);
    const headGeo = mergeBoneParts([
      { geo: skullCoreGeo, y: 0.12, sx: 0.94, sy: 1.08, sz: 1.02 },
      { geo: jawGeo, y: 0.015, z: 0.055, rx: 0.14, sx: 0.98, sz: 0.95 },
      { geo: browGeo, y: 0.175, z: 0.105, rx: 0.22 },
    ]);
    skullCoreGeo.dispose();
    jawGeo.dispose();
    browGeo.dispose();

    // Variant-distinctive horned silhouettes + iron menpo face masks (1 merged draw call per enemy)
    const hornSegGeo = new THREE.ConeGeometry(0.036, 0.16, 6);
    const hornTipGeo = new THREE.ConeGeometry(0.022, 0.13, 5);
    const menpoGeo = new THREE.BoxGeometry(0.165, 0.075, 0.09);
    const crownBandGeo = new THREE.TorusGeometry(0.135, 0.018, 5, 10);

    const hornsStalkerGeo = mergeBoneParts([
      // Swept-back curved twin samurai oni horns + iron half-mask menpo
      { geo: hornSegGeo, x: 0.085, y: 0.24, z: 0.01, rx: -0.18, rz: -0.36 },
      { geo: hornTipGeo, x: 0.135, y: 0.34, z: -0.05, rx: -0.58, rz: -0.22 },
      { geo: hornSegGeo, x: -0.085, y: 0.24, z: 0.01, rx: -0.18, rz: 0.36 },
      { geo: hornTipGeo, x: -0.135, y: 0.34, z: -0.05, rx: -0.58, rz: 0.22 },
      { geo: menpoGeo, y: 0.025, z: 0.098, rx: 0.12 },
    ]);
    const hornsAcolyteGeo = mergeBoneParts([
      // Asymmetric battle-broken jagged forked horns (one tall twin-prong, one snapped!)
      { geo: hornSegGeo, x: 0.078, y: 0.25, z: 0.02, rx: 0.28, rz: -0.32, sy: 1.25 },
      { geo: hornTipGeo, x: 0.128, y: 0.36, z: 0.06, rx: 0.14, rz: -0.58, sy: 0.9 },
      { geo: hornSegGeo, x: -0.082, y: 0.21, z: 0.02, rx: 0.24, rz: 0.42, sy: 0.65 },
      { geo: menpoGeo, y: 0.02, z: 0.105, rx: 0.16, sx: 0.86, sy: 1.15 },
    ]);
    const hornsSentinelGeo = mergeBoneParts([
      // Broad bull-oni war horns + spiked iron crown band + heavy jaw guard
      { geo: crownBandGeo, y: 0.19, z: 0.01, rx: Math.PI * 0.5 - 0.18 },
      { geo: hornSegGeo, x: 0.11, y: 0.23, z: 0.02, rx: 0.34, rz: -0.78, sx: 1.28, sy: 1.15, sz: 1.28 },
      { geo: hornTipGeo, x: 0.20, y: 0.32, z: 0.07, rx: 0.52, rz: -0.22, sx: 1.3, sy: 1.25 },
      { geo: hornSegGeo, x: -0.11, y: 0.23, z: 0.02, rx: 0.34, rz: 0.78, sx: 1.28, sy: 1.15, sz: 1.28 },
      { geo: hornTipGeo, x: -0.20, y: 0.32, z: 0.07, rx: 0.52, rz: 0.22, sx: 1.3, sy: 1.25 },
      { geo: menpoGeo, y: 0.018, z: 0.108, rx: 0.08, sx: 1.16, sy: 1.25 },
    ]);
    hornSegGeo.dispose();
    hornTipGeo.dispose();
    menpoGeo.dispose();
    crownBandGeo.dispose();

    const eyeBaseGeo = new THREE.BoxGeometry(0.048, 0.019, 0.022);
    const eyesGeo = mergeBoneParts([
      { geo: eyeBaseGeo, x: 0.052, y: 0.135, z: 0.132, rz: -0.20 },
      { geo: eyeBaseGeo, x: -0.052, y: 0.135, z: 0.132, rz: 0.20 },
    ]);
    eyeBaseGeo.dispose();

    // Multi-tier shoulder sode pauldron, elbow spike, flared armored kote bracer & sculpted gripping fist
    const sodeMainGeo = new THREE.BoxGeometry(0.22, 0.16, 0.22);
    const sodeTierGeo = new THREE.BoxGeometry(0.19, 0.12, 0.18);
    const elbowSpikeGeo = new THREE.ConeGeometry(0.036, 0.11, 5);
    const forearmBaseGeo = new THREE.CylinderGeometry(0.062, 0.046, 0.34, 7);
    const knuckleGeo = new THREE.BoxGeometry(0.095, 0.085, 0.105);
    const armArmorGeo = mergeBoneParts([
      { geo: sodeMainGeo, y: 0.02, rz: -0.18 },
      { geo: sodeTierGeo, y: -0.09, rz: -0.10 },
      { geo: elbowSpikeGeo, y: -0.34, z: -0.06, rx: -Math.PI * 0.62 },
      { geo: forearmBaseGeo, y: -0.46, z: 0.09, rx: -0.48 },
      { geo: knuckleGeo, y: -0.61, z: 0.17, rx: -0.45 },
    ]);
    sodeMainGeo.dispose();
    sodeTierGeo.dispose();
    elbowSpikeGeo.dispose();
    forearmBaseGeo.dispose();
    knuckleGeo.dispose();

    // Muscular upper arm, muscular thigh, knee guard, suneate greave & flat-soled war boot (sole at local y=-0.86)
    const armUpperGeo = regGeo(new THREE.CylinderGeometry(0.082, 0.058, 0.36, 8));
    const thighBaseGeo = new THREE.CylinderGeometry(0.092, 0.064, 0.44, 8);
    const calfBaseGeo = new THREE.CylinderGeometry(0.062, 0.046, 0.28, 7);
    const legGeo = mergeBoneParts([
      { geo: thighBaseGeo, y: -0.22 },
      { geo: calfBaseGeo, y: -0.58 },
    ]);
    thighBaseGeo.dispose();
    calfBaseGeo.dispose();

    const kneeGeo = new THREE.BoxGeometry(0.11, 0.11, 0.08);
    const greaveGeo = new THREE.CylinderGeometry(0.064, 0.052, 0.38, 7);
    const bootFootGeo = new THREE.BoxGeometry(0.115, 0.085, 0.24);
    const shinGeo = mergeBoneParts([
      { geo: kneeGeo, y: 0.20, z: 0.045, rx: 0.16 },
      { geo: greaveGeo, y: 0.0, z: 0.0 },
      { geo: bootFootGeo, y: -0.177, z: 0.055 }, // Bottom of boot: 0.86 - 0.64 - 0.177 - 0.0425 = 0.0005m flush!
    ]);
    kneeGeo.dispose();
    greaveGeo.dispose();
    bootFootGeo.dispose();

    // --- Procedural Sumi-e Enemy Weapons (UV-banded: V[0..0.24]=crimson hilt wrap, V[0.28..0.98]=forged dark steel) ---
    // 1. Damaged Dark Katana (Cursed Shrine Stalker, 1.42m total, slight sori curve + battle notch)
    const buildOniKatanaGeo = (): THREE.BufferGeometry => {
      const bladeShape = new THREE.Shape();
      // X = weapon width/edge height (Y in world), Y = length along blade (mapped to +Z)
      bladeShape.moveTo(-0.022, 0.0);
      bladeShape.lineTo(0.022, 0.0);
      bladeShape.lineTo(0.022, 0.44);
      // Damaged jagged battle notch on cutting edge
      bladeShape.lineTo(0.008, 0.47);
      bladeShape.lineTo(0.020, 0.50);
      bladeShape.lineTo(0.018, 0.88);
      bladeShape.lineTo(0.002, 1.07); // kissaki tip
      bladeShape.lineTo(-0.024, 0.96);
      bladeShape.lineTo(-0.032, 0.48);
      bladeShape.closePath();

      const bladeRaw = new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.003,
        bevelSegments: 1,
        steps: 1,
      });
      // Map blade to +Z length, +Y edge-up, centered X thickness, and align U so cutting edge hits ivory hamon!
      bladeRaw.translate(0, 0, -0.007);
      bladeRaw.rotateY(Math.PI * 0.5);
      bladeRaw.rotateX(Math.PI * 0.5);
      const pos = bladeRaw.attributes.position;
      const uv = bladeRaw.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const uEdge = THREE.MathUtils.clamp((py + 0.032) / 0.056, 0, 1);
        const vLen = 0.28 + THREE.MathUtils.clamp(pz / 1.07, 0, 1) * 0.68;
        uv.setXY(i, uEdge * 0.98, vLen);
      }

      const hiltGeo = new THREE.CylinderGeometry(0.021, 0.023, 0.34, 7);
      const pommelGeo = new THREE.CylinderGeometry(0.027, 0.025, 0.038, 7);
      const tsubaGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.02, 8);
      const habakiGeo = new THREE.BoxGeometry(0.026, 0.056, 0.052);

      const merged = mergeBoneParts([
        { geo: hiltGeo, z: -0.03, rx: Math.PI * 0.5, uRange: [0.05, 0.95], vRange: [0.02, 0.24] },
        { geo: pommelGeo, z: -0.20, rx: Math.PI * 0.5, uRange: [0.05, 0.65], vRange: [0.30, 0.72] },
        { geo: tsubaGeo, z: 0.145, rx: Math.PI * 0.5, uRange: [0.08, 0.72], vRange: [0.34, 0.80] },
        { geo: habakiGeo, z: 0.175, uRange: [0.10, 0.70], vRange: [0.38, 0.82] },
        { geo: bladeRaw, z: 0.155 },
      ]);
      bladeRaw.dispose();
      hiltGeo.dispose();
      pommelGeo.dispose();
      tsubaGeo.dispose();
      habakiGeo.dispose();
      return merged;
    };

    // 2. Cursed Short Blade / Kodachi (Hollow Blade Acolyte, dual-wielded, 0.94m each)
    const buildOniTwinBladeGeo = (): THREE.BufferGeometry => {
      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(-0.020, 0.0);
      bladeShape.lineTo(0.026, 0.0);
      bladeShape.lineTo(0.034, 0.26);
      bladeShape.lineTo(0.014, 0.31);
      bladeShape.lineTo(0.030, 0.36);
      bladeShape.lineTo(0.024, 0.56);
      bladeShape.lineTo(-0.002, 0.72); // hooked cursed tip
      bladeShape.lineTo(-0.026, 0.60);
      bladeShape.lineTo(-0.022, 0.28);
      bladeShape.closePath();

      const bladeRaw = new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 1,
        steps: 1,
      });
      bladeRaw.translate(0, 0, -0.007);
      bladeRaw.rotateY(Math.PI * 0.5);
      bladeRaw.rotateX(Math.PI * 0.5);
      const pos = bladeRaw.attributes.position;
      const uv = bladeRaw.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const uEdge = THREE.MathUtils.clamp((py + 0.028) / 0.064, 0, 1);
        const vLen = 0.28 + THREE.MathUtils.clamp(pz / 0.72, 0, 1) * 0.68;
        uv.setXY(i, uEdge * 0.98, vLen);
      }

      const hiltGeo = new THREE.CylinderGeometry(0.019, 0.021, 0.24, 6);
      const guardGeo = new THREE.BoxGeometry(0.024, 0.11, 0.026);
      const pommelGeo = new THREE.OctahedronGeometry(0.028, 0);

      const merged = mergeBoneParts([
        { geo: hiltGeo, z: -0.02, rx: Math.PI * 0.5, uRange: [0.05, 0.95], vRange: [0.02, 0.24] },
        { geo: pommelGeo, z: -0.15, uRange: [0.1, 0.7], vRange: [0.32, 0.78] },
        { geo: guardGeo, z: 0.105, uRange: [0.1, 0.72], vRange: [0.34, 0.80] },
        { geo: bladeRaw, z: 0.10 },
      ]);
      bladeRaw.dispose();
      hiltGeo.dispose();
      guardGeo.dispose();
      pommelGeo.dispose();
      return merged;
    };

    // 3. Heavy Iron Kanabo War-Club (Ashen Courtyard Oni, 1.68m total, octagonal barrel + 24 forged studs)
    const buildOniKanaboGeo = (): THREE.BufferGeometry => {
      const handleGeo = new THREE.CylinderGeometry(0.028, 0.031, 0.48, 8);
      const pommelGeo = new THREE.TorusGeometry(0.038, 0.012, 5, 8);
      const collarGeo = new THREE.CylinderGeometry(0.058, 0.044, 0.10, 8);
      const shaftGeo = new THREE.CylinderGeometry(0.088, 0.052, 1.06, 8);
      const endCapGeo = new THREE.SphereGeometry(0.086, 8, 5);
      const bandGeo = new THREE.CylinderGeometry(0.092, 0.092, 0.045, 8);
      const studGeo = new THREE.ConeGeometry(0.024, 0.046, 4);

      const parts: Array<Parameters<typeof mergeBoneParts>[0][number]> = [
        { geo: handleGeo, z: -0.04, rx: Math.PI * 0.5, uRange: [0.05, 0.95], vRange: [0.02, 0.24] },
        { geo: pommelGeo, z: -0.29, uRange: [0.10, 0.72], vRange: [0.34, 0.76] },
        { geo: collarGeo, z: 0.23, rx: Math.PI * 0.5, uRange: [0.12, 0.78], vRange: [0.32, 0.72] },
        { geo: shaftGeo, z: 0.78, rx: Math.PI * 0.5, uRange: [0.04, 0.80], vRange: [0.28, 0.96] },
        { geo: endCapGeo, z: 1.31, sz: 0.75, uRange: [0.08, 0.78], vRange: [0.36, 0.88] },
        { geo: bandGeo, z: 1.24, rx: Math.PI * 0.5, uRange: [0.02, 0.92], vRange: [0.04, 0.20] },
      ];
      // 4 staggered rings x 6 iron bosses = 24 menacing kanabo studs
      for (let ring = 0; ring < 4; ring++) {
        const z = 0.44 + ring * 0.23;
        const r = 0.056 + ring * 0.011;
        const twist = ring * 0.52;
        for (let s = 0; s < 6; s++) {
          const a = (s / 6) * Math.PI * 2 + twist;
          parts.push({
            geo: studGeo,
            x: Math.sin(a) * r,
            y: Math.cos(a) * r,
            z,
            rx: 0,
            ry: 0,
            rz: -a,
            uRange: [0.76, 0.98],
            vRange: [0.42, 0.92],
          });
        }
      }

      const merged = mergeBoneParts(parts);
      handleGeo.dispose();
      pommelGeo.dispose();
      collarGeo.dispose();
      shaftGeo.dispose();
      endCapGeo.dispose();
      bandGeo.dispose();
      studGeo.dispose();
      return merged;
    };

    const katanaGeo = buildOniKatanaGeo();
    const twinBladeGeo = buildOniTwinBladeGeo();
    const kanaboGeo = buildOniKanaboGeo();

    const shadowGeo = regGeo(new THREE.PlaneGeometry(1.38, 1.38));
    shadowGeo.rotateX(-Math.PI * 0.5);

    // Shared ground telegraph planes
    const telegraphArcGeo = regGeo(new THREE.PlaneGeometry(4.6, 4.6));
    telegraphArcGeo.rotateX(-Math.PI * 0.5);
    const telegraphLungeGeo = regGeo(new THREE.PlaneGeometry(1.55, 3.6));
    telegraphLungeGeo.rotateX(-Math.PI * 0.5);
    telegraphLungeGeo.translate(0, 0, 1.95);

    const hpBgGeo = regGeo(new THREE.PlaneGeometry(0.92, 0.085));
    const hpFillGeo = regGeo(new THREE.PlaneGeometry(0.86, 0.05));
    hpFillGeo.translate(0.43, 0, 0);

    const hpBgMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#0c1018'),
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthTest: false,
    });
    const hpFillMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d43c4a'),
      side: THREE.DoubleSide,
      depthTest: false,
    });
    this.materials.push(hpBgMat, hpFillMat);

    const spawns: Array<{
      id: string;
      label: string;
      personality: EnemyPersonalityId;
      encounterGroup: 1 | 2;
      x: number;
      z: number;
      maxHp: number;
      preferredRange: number;
      approachSpeed: number;
      strafeSpeed: number;
      attacks: EnemyAttackKind[];
      patrolOffsets: Array<[number, number]>;
    }> = [
      {
        id: 'enemy-shadow-center',
        label: 'Cursed Shrine Stalker',
        personality: 'stalker',
        encounterGroup: 1,
        x: -2.4,
        z: 5.2,
        maxHp: 120,
        preferredRange: 2.25,
        approachSpeed: 3.05,
        strafeSpeed: 1.85,
        attacks: ['horizontal_slash', 'forward_lunge'],
        patrolOffsets: [
          [0, 0],
          [1.6, 0.8],
          [-1.5, 0.5],
        ],
      },
      {
        id: 'enemy-shadow-west',
        label: 'Hollow Blade Acolyte',
        personality: 'acolyte',
        encounterGroup: 1,
        x: 2.6,
        z: 4.5,
        maxHp: 100,
        preferredRange: 2.35,
        approachSpeed: 3.35,
        strafeSpeed: 2.1,
        attacks: ['horizontal_slash', 'forward_lunge', 'heavy_overhead'],
        patrolOffsets: [
          [0, 0],
          [-1.4, 1.1],
          [1.4, 0.9],
        ],
      },
      {
        id: 'enemy-shadow-east',
        label: 'Ashen Courtyard Oni',
        personality: 'sentinel',
        encounterGroup: 2,
        x: 0.0,
        z: -8.6,
        maxHp: 150,
        preferredRange: 2.15,
        approachSpeed: 2.85,
        strafeSpeed: 1.72,
        attacks: ['horizontal_slash', 'heavy_overhead', 'forward_lunge'],
        patrolOffsets: [
          [0, 0],
          [2.2, 1.4],
          [-2.2, 1.4],
        ],
      },
    ];

    for (let idx = 0; idx < spawns.length; idx++) {
      const cfg = spawns[idx];
      const groundY = walkableSurfaceHeightAt(cfg.x, cfg.z);

      // Same-pass rough, broken sumi-e ink contour + dry-brush surface grain + ash edge separation
      // Reuses inkbound-enemy-ink-v1 across bodyMat, armorMat, and sashMat (preserves dissolve alpha & combat emissives)
      const attachEnemyInkContour = (mat: THREE.MeshStandardMaterial, edgeGain: number, rimLift: number) => {
        const inkParams = { value: new THREE.Vector2(edgeGain, rimLift) };
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uEnemyInk = inkParams;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
               varying vec3 vEnemyInkPos;`
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
               vEnemyInkPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
               varying vec3 vEnemyInkPos;
               uniform vec2 uEnemyInk;`
            )
            .replace(
              '#include <dithering_fragment>',
              `{
                 float eNdv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
                 // Two-octave jagged brush wobble + broken-ink gap modulation for menacing rough silhouettes
                 float eWobble = sin(vEnemyInkPos.x * 7.8 + vEnemyInkPos.y * 6.2) * 0.55
                               + sin(vEnemyInkPos.z * 8.9 - vEnemyInkPos.y * 10.4) * 0.45;
                 float eBreak = sin(vEnemyInkPos.y * 17.5 + vEnemyInkPos.x * 13.0 - vEnemyInkPos.z * 11.0);
                 // Rough dry-brush surface grain unifies Oni with Prototype 01 stone & shrine woodwork
                 float eGrain = sin(vEnemyInkPos.x * 5.2 - vEnemyInkPos.y * 4.1 + vEnemyInkPos.z * 4.8) * 0.5
                              + sin(vEnemyInkPos.y * 11.3 + vEnemyInkPos.x * 7.7) * 0.5;
                 gl_FragColor.rgb *= 1.0 + eGrain * 0.085;
                 // Cool ivory-ash edge rim just inside the ink contour keeps dark Oni legible in combat
                 float eRim = smoothstep(0.16, 0.46, 1.0 - eNdv) * (1.0 - smoothstep(0.66, 0.86, 1.0 - eNdv));
                 gl_FragColor.rgb += vec3(0.56, 0.60, 0.70) * (eRim * uEnemyInk.y);
                 // Broken, variable-width charcoal sumi-e contour (thicker strokes with occasional flicked gaps)
                 float eEdgeWidth = clamp(0.28 + eWobble * 0.10 - smoothstep(0.52, 0.95, eBreak) * 0.07, 0.14, 0.39);
                 float eInk = 1.0 - smoothstep(0.04, eEdgeWidth, eNdv);
                 gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.024, 0.026, 0.036), clamp(eInk * uEnemyInk.x, 0.0, 0.88));
               }
               #include <dithering_fragment>`
            );
        };
        mat.customProgramCacheKey = () => 'inkbound-enemy-ink-v1';
      };

      // Keep transparent=true permanently (with depthWrite=true while alive) so death
      // dissolution & revival never toggle material.transparent or trigger mid-combat shader recompiles.
      const bodyMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#606674'),
        ...(this.oniBodyTex ? { map: this.oniBodyTex } : {}),
        roughness: 0.92,
        metalness: 0.06,
        emissive: _baseEmissive.clone(),
        emissiveIntensity: 0.2,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      });
      attachEnemyInkContour(bodyMat, 0.84, 0.2);
      const armorMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#767d8f'),
        ...(this.oniArmorTex ? { map: this.oniArmorTex } : {}),
        roughness: 0.62,
        metalness: 0.42,
        emissive: _baseEmissive.clone(),
        emissiveIntensity: 0.2,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      });
      attachEnemyInkContour(armorMat, 0.86, 0.26);
      const sashMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#b2424e'),
        ...(this.oniSashTex ? { map: this.oniSashTex } : {}),
        roughness: 0.9,
        metalness: 0.02,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      });
      attachEnemyInkContour(sashMat, 0.72, 0.14);
      // Forged weapon material reusing exact inkbound-enemy-ink-v1 program key (zero new shader variants!)
      const weaponMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#c8ccd6'),
        ...(this.oniWeaponTex ? { map: this.oniWeaponTex } : {}),
        roughness: 0.36,
        metalness: 0.72,
        emissive: _baseEmissive.clone(),
        emissiveIntensity: 0.18,
        transparent: true,
        opacity: 1,
        depthWrite: true,
      });
      attachEnemyInkContour(weaponMat, 0.90, 0.34);
      const eyeMat = new THREE.MeshBasicMaterial({ color: _baseEyeColor.clone() });
      const shadowMat = new THREE.MeshBasicMaterial({
        ...(this.shadowTex ? { map: this.shadowTex } : {}),
        color: new THREE.Color('#080b12'),
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const telegraphMat = new THREE.MeshBasicMaterial({
        ...(this.telegraphArcTex ? { map: this.telegraphArcTex } : {}),
        color: _telegraphLightColor.clone(),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      });
      this.materials.push(bodyMat, armorMat, sashMat, weaponMat, eyeMat, shadowMat, telegraphMat);

      const root = new THREE.Group();
      root.name = cfg.id;
      root.position.set(cfg.x, groundY, cfg.z);
      // Variant silhouette scaling (feet stay strictly flush at groundY)
      const bodyScale =
        cfg.personality === 'sentinel' ? 1.12 : cfg.personality === 'acolyte' ? 0.95 : 1.0;
      root.scale.setScalar(bodyScale);

      const bodyGroup = new THREE.Group();
      root.add(bodyGroup);

      const torso = new THREE.Group();
      torso.position.set(0, 0.86, 0);
      bodyGroup.add(torso);

      const torsoBodyMesh = new THREE.Mesh(torsoBodyGeo, bodyMat);
      torsoBodyMesh.castShadow = true;
      torsoBodyMesh.receiveShadow = true;

      const chestWrap = new THREE.Mesh(chestWrapGeo, armorMat);
      chestWrap.position.y = 0.42;
      chestWrap.castShadow = true;

      const sash = new THREE.Mesh(sashGeo, sashMat);
      sash.position.y = 0.04;

      torso.add(torsoBodyMesh, chestWrap, sash);

      const head = new THREE.Group();
      head.position.set(0, 0.62, 0.04);
      const skull = new THREE.Mesh(headGeo, bodyMat);
      skull.castShadow = true;

      const variantHornsGeo =
        cfg.personality === 'sentinel'
          ? hornsSentinelGeo
          : cfg.personality === 'acolyte'
            ? hornsAcolyteGeo
            : hornsStalkerGeo;
      const horns = new THREE.Mesh(variantHornsGeo, armorMat);
      const eyes = new THREE.Mesh(eyesGeo, eyeMat);

      head.add(skull, horns, eyes);
      torso.add(head);

      const buildEnemyArm = (side: -1 | 1): { arm: THREE.Group; upper: THREE.Mesh; armor: THREE.Mesh } => {
        const arm = new THREE.Group();
        arm.position.set(side * 0.29, 0.51, 0);
        const upper = new THREE.Mesh(armUpperGeo, bodyMat);
        upper.position.y = -0.18;
        upper.castShadow = true;
        const armor = new THREE.Mesh(armArmorGeo, armorMat);
        armor.castShadow = true;
        arm.add(upper, armor);
        return { arm, upper, armor };
      };
      const leftArmBuilt = buildEnemyArm(1);
      const rightArmBuilt = buildEnemyArm(-1);
      const leftArm = leftArmBuilt.arm;
      const rightArm = rightArmBuilt.arm;
      torso.add(leftArm, rightArm);

      // Hand-attached weapons (mounted strictly at the sculpted gauntlet grip center: 0, -0.61, 0.17)
      let rightWeaponPivot: THREE.Group | null = null;
      let leftWeaponPivot: THREE.Group | null = null;
      const weaponShadowMeshes: THREE.Mesh[] = [];

      const attachWeaponToArm = (
        armGroup: THREE.Group,
        geo: THREE.BufferGeometry,
        name: string
      ): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.name = name;
        pivot.position.set(0, -0.61, 0.17);
        const mesh = new THREE.Mesh(geo, weaponMat);
        mesh.castShadow = true;
        pivot.add(mesh);
        armGroup.add(pivot);
        weaponShadowMeshes.push(mesh);
        return pivot;
      };

      if (cfg.personality === 'stalker') {
        rightWeaponPivot = attachWeaponToArm(rightArm, katanaGeo, 'oni-katana');
      } else if (cfg.personality === 'acolyte') {
        rightWeaponPivot = attachWeaponToArm(rightArm, twinBladeGeo, 'oni-twin-blade-r');
        leftWeaponPivot = attachWeaponToArm(leftArm, twinBladeGeo, 'oni-twin-blade-l');
      } else {
        rightWeaponPivot = attachWeaponToArm(rightArm, kanaboGeo, 'oni-kanabo');
      }

      const buildEnemyLeg = (side: -1 | 1): { leg: THREE.Group; thigh: THREE.Mesh; shin: THREE.Mesh } => {
        const leg = new THREE.Group();
        leg.position.set(side * 0.13, 0.86, 0);
        const thigh = new THREE.Mesh(legGeo, bodyMat);
        thigh.castShadow = true;
        const shin = new THREE.Mesh(shinGeo, armorMat);
        shin.position.y = -0.64;
        shin.castShadow = true;
        leg.add(thigh, shin);
        return { leg, thigh, shin };
      };
      const leftLegBuilt = buildEnemyLeg(1);
      const rightLegBuilt = buildEnemyLeg(-1);
      const leftLeg = leftLegBuilt.leg;
      const rightLeg = rightLegBuilt.leg;
      bodyGroup.add(leftLeg, rightLeg);

      const medShadowMeshes: THREE.Mesh[] = [
        torsoBodyMesh,
        chestWrap,
        skull,
        leftLegBuilt.thigh,
        rightLegBuilt.thigh,
      ];
      const highShadowMeshes: THREE.Mesh[] = [
        torsoBodyMesh,
        chestWrap,
        skull,
        leftArmBuilt.upper,
        leftArmBuilt.armor,
        rightArmBuilt.upper,
        rightArmBuilt.armor,
        leftLegBuilt.thigh,
        leftLegBuilt.shin,
        rightLegBuilt.thigh,
        rightLegBuilt.shin,
        ...weaponShadowMeshes,
      ];

      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.position.set(0, 0.018, 0);
      shadowMesh.renderOrder = 1;
      root.add(shadowMesh);

      // Ground attack warning decals (arc for slash/overhead, lane for lunge)
      const telegraphArcMesh = new THREE.Mesh(telegraphArcGeo, telegraphMat);
      telegraphArcMesh.position.set(0, 0.028, 0);
      telegraphArcMesh.renderOrder = 3;
      telegraphArcMesh.visible = false;
      root.add(telegraphArcMesh);

      const lungeMat = telegraphMat.clone();
      if (this.telegraphLungeTex) lungeMat.map = this.telegraphLungeTex;
      this.materials.push(lungeMat);
      const telegraphLungeMesh = new THREE.Mesh(telegraphLungeGeo, lungeMat);
      telegraphLungeMesh.position.set(0, 0.028, 0);
      telegraphLungeMesh.renderOrder = 3;
      telegraphLungeMesh.visible = false;
      root.add(telegraphLungeMesh);

      const hpBarGroup = new THREE.Group();
      hpBarGroup.position.set(0, 2.04, 0);
      hpBarGroup.visible = false;
      const hpBg = new THREE.Mesh(hpBgGeo, hpBgMat);
      hpBg.renderOrder = 18;
      const hpFillMesh = new THREE.Mesh(hpFillGeo, hpFillMat);
      hpFillMesh.position.set(-0.43, 0, 0.004);
      hpFillMesh.renderOrder = 19;
      hpBarGroup.add(hpBg, hpFillMesh);
      root.add(hpBarGroup);

      this.group.add(root);

      const startsActivated = !this.config.stagedActivation;
      root.visible = startsActivated;

      const pos = new THREE.Vector3(cfg.x, groundY, cfg.z);
      const lockTarget: LockOnTarget = {
        id: cfg.id,
        label: cfg.label,
        position: pos,
        heightOffset: 1.24,
        category: 'enemy',
        active: startsActivated,
      };

      const patrolWaypoints = cfg.patrolOffsets.map(([ox, oz]) => {
        const wx = cfg.x + ox;
        const wz = cfg.z + oz;
        return new THREE.Vector3(wx, walkableSurfaceHeightAt(wx, wz), wz);
      });

      this.units.push({
        id: cfg.id,
        label: cfg.label,
        encounterGroup: cfg.encounterGroup,
        activated: startsActivated,
        spawnPos: pos.clone(),
        spawnYaw: 0,
        position: pos,
        yaw: 0,
        velX: 0,
        velZ: 0,
        hp: cfg.maxHp,
        maxHp: cfg.maxHp,
        state: 'IDLE',
        stateTimer: 0,
        stateDuration: 1.6 + idx * 0.75,
        patrolWaypoints,
        patrolIndex: 1 % patrolWaypoints.length,
        idleDwellDuration: 1.8 + idx * 0.65,
        strafeDir: idx % 2 === 0 ? 1 : -1,
        strafeFlipTimer: 2.2 + idx * 0.9,
        avoidSign: idx % 2 === 0 ? 1 : -1,
        avoidTimer: 0,
        preferredRange: cfg.preferredRange,
        moveSpeedApproach: cfg.approachSpeed,
        moveSpeedStrafe: cfg.strafeSpeed,
        moveSpeedPatrol: 1.25,
        walkPhase: idx * 1.4,
        smoothedMoveSpeed: 0,
        lastDistToPlayer: 99,
        availableAttacks: cfg.attacks,
        activeAttack: null,
        lastAttackKind: null,
        hasAttackSlot: false,
        attackCooldown: 0.65 + idx * 0.45,
        attackHasHitPlayer: false,
        attackDodgedByPlayer: false,
        attackAudioFired: false,
        personality: ENEMY_PERSONALITIES[cfg.personality],
        defenseMode: 'none',
        defenseTimer: 0,
        defenseDuration: 0,
        defenseCooldown: 0.25 + idx * 0.15,
        evadeCooldown: 0.5 + idx * 0.2,
        parryCooldown: 2.5 + idx * 0.8,
        guardPoise: ENEMY_PERSONALITIES[cfg.personality].guardPoise,
        guardHitsAbsorbed: 0,
        evadeDirX: 1,
        evadeDirZ: 0,
        evadeSideSign: idx % 2 === 0 ? 1 : -1,
        counterWindupScale: 1,
        pendingReactionMode: 'none',
        pendingReactionDelay: 0,
        lastEvaluatedAttackSerial: -1,
        recentHitsTaken: 0,
        consecutiveDefenses: 0,
        pendingCounterAfterDefense: false,
        defendedBlockCount: 0,
        defendedParryCount: 0,
        defendedEvadeCount: 0,
        hitFlashTimer: 0,
        emissiveNeutral: true,
        isDissolving: false,
        burnTimer: 0,
        burnDps: 0,
        burnTickAccum: 0,
        frostSlowTimer: 0,
        frostSlowFactor: 1.0,
        freezeTimer: 0,
        freezeImmunityTimer: 0,
        respawnTimer: 0,
        knockVelX: 0,
        knockVelZ: 0,
        hitDirLocalX: 0,
        hitDirLocalZ: -1,
        hitHeavy: false,
        deathDissolveSpawned: 0,
        emerging: false,
        emergeDelay: 0,
        emergeTimer: 0,
        emergeDuration: 1.38,
        emergePoolTimer: 0,
        emergePoolDuration: 2.55,
        emergePoolPos: pos.clone(),
        emergeWispsSpawned: 0,
        emergeSeed: idx * 2.17 + 0.43,
        emergeAudioFired: false,
        breathPhase: idx * 2.1,
        radius: 0.56,
        capsuleMinY: 0.14,
        capsuleMaxY: 1.78,
        lockTarget,
        root,
        bodyGroup,
        torso,
        head,
        leftArm,
        rightArm,
        leftWeaponPivot,
        rightWeaponPivot,
        leftLeg,
        rightLeg,
        hpBarGroup,
        hpFillMesh,
        bodyMat,
        armorMat,
        sashMat,
        weaponMat,
        eyeMat,
        shadowMesh,
        shadowMat,
        medShadowMeshes,
        highShadowMeshes,
        telegraphArcMesh,
        telegraphLungeMesh,
        telegraphMat,
      });
    }

    // Instanced metallic blade-contact spark shards (1 draw call)
    const sparkGeo = regGeo(new THREE.OctahedronGeometry(0.055, 0));
    sparkGeo.scale(0.32, 0.32, 2.6);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffdca4'),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.materials.push(sparkMat);
    const sparkCount = 42;
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCount);
    this.sparkInst.frustumCulled = false;
    this.sparkInst.renderOrder = 14;
    for (let i = 0; i < sparkCount; i++) {
      this.sparks.push({
        active: false,
        age: 0,
        lifetime: 0.22,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.sparkInst);

    // Instanced dark sumi-e ink wisps for enemy attacks & death dissolution (1 draw call)
    const wispGeo = regGeo(new THREE.DodecahedronGeometry(0.11, 0));
    const wispMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#121019'),
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    this.materials.push(wispMat);
    const wispCount = 64;
    this.inkWispInst = new THREE.InstancedMesh(wispGeo, wispMat, wispCount);
    this.inkWispInst.frustumCulled = false;
    this.inkWispInst.renderOrder = 12;
    for (let i = 0; i < wispCount; i++) {
      this.inkWisps.push({
        active: false,
        age: 0,
        lifetime: 0.75,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.inkWispInst.setMatrixAt(i, _dummy.matrix);
    }
    this.inkWispInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.inkWispInst);

    // Instanced Cursed Ground Emergence ink pools (1 draw call total when active, 0 when idle)
    const poolCount = Math.max(1, this.units.length);
    const poolGeo = regGeo(new THREE.PlaneGeometry(3.6, 3.6, 1, 1));
    poolGeo.rotateX(-Math.PI * 0.5);
    this.inkPoolProgressArr = new Float32Array(poolCount);
    this.inkPoolSeedArr = new Float32Array(poolCount);
    for (let i = 0; i < poolCount; i++) {
      this.inkPoolProgressArr[i] = 0;
      this.inkPoolSeedArr[i] = i * 2.17 + 0.43;
    }
    this.inkPoolProgressAttr = new THREE.InstancedBufferAttribute(this.inkPoolProgressArr, 1);
    this.inkPoolProgressAttr.setUsage(THREE.DynamicDrawUsage);
    this.inkPoolSeedAttr = new THREE.InstancedBufferAttribute(this.inkPoolSeedArr, 1);
    poolGeo.setAttribute('aProgress', this.inkPoolProgressAttr);
    poolGeo.setAttribute('aSeed', this.inkPoolSeedAttr);

    this.inkPoolMat = new THREE.ShaderMaterial({
      uniforms: {
        uInkPoolTex: { value: this.inkPoolTex },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aProgress;
        attribute float aSeed;
        varying vec2 vUv;
        varying float vProgress;
        varying float vSeed;
        void main() {
          vUv = uv;
          vProgress = aProgress;
          vSeed = aSeed;
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uInkPoolTex;
        uniform float uTime;
        varying vec2 vUv;
        varying float vProgress;
        varying float vSeed;

        void main() {
          if (vProgress <= 0.001 || vProgress >= 0.999) {
            gl_FragColor = vec4(0.0);
            return;
          }

          vec2 centered = vUv * 2.0 - 1.0;
          float dist = length(centered);
          float ang = atan(centered.y, centered.x);

          // Rotate primary stain uniquely per enemy & counter-rotate tendrils for living ink feel
          float ca = cos(vSeed);
          float sa = sin(vSeed);
          vec2 rotUv = vec2(centered.x * ca - centered.y * sa, centered.x * sa + centered.y * ca) * 0.5 + 0.5;

          float spin = uTime * 0.38 + vSeed * 1.9;
          float cs = cos(spin);
          float ss = sin(spin);
          vec2 tendUv = vec2(centered.x * cs - centered.y * ss, centered.x * ss + centered.y * cs) * 0.5 + 0.5;

          float spinB = -uTime * 0.24 - vSeed * 1.3;
          float csB = cos(spinB);
          float ssB = sin(spinB);
          vec2 fissureUv = vec2(centered.x * csB - centered.y * ssB, centered.x * ssB + centered.y * csB) * 0.5 + 0.5;

          vec4 texA = texture2D(uInkPoolTex, rotUv);
          vec4 texB = texture2D(uInkPoolTex, tendUv);
          vec4 texC = texture2D(uInkPoolTex, fissureUv);

          // Spread outward rapidly like black ink soaking into washi paper, hold, then softly fade back
          float expand = smoothstep(0.0, 0.30, vProgress);
          float soakOut = 1.0 - smoothstep(0.70, 1.0, vProgress);
          float wobble = sin(ang * 5.0 + vSeed * 2.0 + uTime * 0.7) * 0.055
                       + sin(ang * 11.0 - vSeed * 3.1 - uTime * 1.1) * 0.035;
          float frontRadius = mix(0.06, 0.94, expand) + wobble * expand;
          float frontMask = 1.0 - smoothstep(frontRadius - 0.22, frontRadius + 0.03, dist);

          // Core dark charcoal/sumi-e pool + curling outer black brushstroke tendrils
          float baseInk = texA.r * frontMask;
          float tendrils = texB.g * smoothstep(0.18, 0.45, expand) * (1.0 - smoothstep(0.92, 1.0, dist));
          float inkAlpha = clamp((baseInk * 0.95 + tendrils * 0.68) * soakOut * texA.a, 0.0, 0.94);

          // Restrained deep crimson spiritual energy (subtle edge ring & fissures, never neon)
          float breachPulse = sin(smoothstep(0.08, 0.66, vProgress) * 3.14159265);
          float breath = 0.76 + 0.24 * sin(uTime * 4.2 + vSeed * 3.0);
          float soakRim = exp(-pow((dist - (frontRadius - 0.09)) / 0.075, 2.0)) * expand;
          float fissureGlow = (texC.b * 0.85 + soakRim * 0.58) * breachPulse * breath * frontMask * soakOut;

          vec3 sumiBlack = vec3(0.018, 0.016, 0.024);
          vec3 darkCrimson = vec3(0.56, 0.11, 0.14);
          vec3 emberCrimson = vec3(0.76, 0.18, 0.21);
          vec3 finalCol = mix(sumiBlack, darkCrimson, clamp(fissureGlow * 0.78, 0.0, 0.82));
          finalCol += emberCrimson * (soakRim * breachPulse * 0.22 * frontMask);

          float finalAlpha = clamp(inkAlpha + fissureGlow * 0.26, 0.0, 0.95);
          gl_FragColor = vec4(finalCol, finalAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.materials.push(this.inkPoolMat);

    this.inkPoolInst = new THREE.InstancedMesh(poolGeo, this.inkPoolMat, poolCount);
    this.inkPoolInst.name = 'ShadowOniInkPools';
    this.inkPoolInst.frustumCulled = false;
    this.inkPoolInst.renderOrder = 3;
    this.inkPoolInst.visible = false;
    for (let i = 0; i < poolCount; i++) {
      _dummy.position.set(this.units[i].spawnPos.x, this.units[i].spawnPos.y + 0.022, this.units[i].spawnPos.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.inkPoolInst.setMatrixAt(i, _dummy.matrix);
    }
    this.inkPoolInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.inkPoolInst);
  }

  public getLockOnTargets(): LockOnTarget[] {
    return this.units.map((u) => u.lockTarget);
  }

  public getConfig(): Readonly<EnemyAIConfig> {
    return this.config;
  }

  public setAutoRespawnTestMode(enabled: boolean): void {
    this.config.autoRespawnTestMode = enabled;
    // If test mode is turned on while activated enemies are already dead, start their respawn timer cleanly
    if (enabled) {
      for (let i = 0; i < this.units.length; i++) {
        const u = this.units[i];
        if (u.activated && u.state === 'DEATH' && u.respawnTimer <= 0) {
          u.respawnTimer = 1.2;
        }
      }
    }
    this.emitEncounterState(true);
  }

  /**
   * Idempotently activates all dormant Shadow-Oni belonging to a level encounter group (1 or 2).
   * Returns true if at least one enemy was newly revealed; returns false if already activated.
   */
  public activateEncounterGroup(groupId: 1 | 2): boolean {
    let activatedAny = false;
    let groupOrder = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.encounterGroup !== groupId || u.activated) continue;
      this.reviveUnitAtSpawn(u, i, true);

      // Begin Cursed Ground Emergence cleanly separated from combat AI.
      // Slight stagger spreads particle bursts and avoids two identical pop-ins on the same frame.
      u.emerging = true;
      u.emergeDelay = groupOrder * 0.2;
      u.emergeTimer = 0;
      u.emergeDuration = 1.38;
      u.emergePoolTimer = 0.001;
      u.emergePoolDuration = 2.65;
      u.emergePoolPos.copy(u.spawnPos);
      u.emergeWispsSpawned = 0;
      u.emergeAudioFired = false;
      u.lockTarget.active = false;
      u.root.visible = false;
      u.hpBarGroup.visible = false;
      u.bodyMat.depthWrite = false;
      u.armorMat.depthWrite = false;
      u.sashMat.depthWrite = false;
      u.weaponMat.depthWrite = false;
      u.bodyMat.opacity = 0;
      u.armorMat.opacity = 0;
      u.sashMat.opacity = 0;
      u.weaponMat.opacity = 0;
      u.shadowMat.opacity = 0;
      u.shadowMesh.scale.setScalar(0.2);

      // Face spawn orientation toward player immediately once rising (updated cleanly in update())
      u.bodyGroup.position.y = -1.78;
      u.bodyGroup.rotation.x = 0.26;
      u.torso.rotation.set(0.62, 0, 0);
      u.head.rotation.set(0.45, 0, 0);
      u.leftArm.rotation.set(-1.65, 0, 0.42);
      u.rightArm.rotation.set(-1.55, 0, -0.42);

      // Immediate subtle dark ink puff right at ground level on the first enemy
      if (groupOrder === 0) {
        this.spawnGroundInkWisps(u.emergePoolPos, 4, 0.9);
      }

      groupOrder++;
      activatedAny = true;
    }
    if (activatedAny) {
      this.inkPoolInst.visible = true;
      this.emitEncounterState(true);
    }
    return activatedAny;
  }

  /** Non-destructive benchmark helper that awakens all courtyard enemies cleanly with standard AI/stats. */
  public activateAllForBenchmark(): void {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      this.reviveUnitAtSpawn(u, i, true);
      this.transitionState(u, 'DETECT_PLAYER');
    }
    this.emitEncounterState(true);
  }

  /** Temporary override used strictly by the Phase 5 three-enemy simultaneous attack benchmark scenario. */
  public setMaxSimultaneousAttackersOverride(count: number | null): void {
    this.maxSimultaneousAttackersOverride = count;
    if (count !== null && count >= 3) {
      this.globalAttackCooldown = 0;
      for (let i = 0; i < this.units.length; i++) {
        this.units[i].attackCooldown = Math.min(this.units[i].attackCooldown, 0.12 * i);
      }
    }
  }

  /** Tiers enemy shadow-map draw calls per preset while keeping grounded contact shadows on all tiers. */
  public applyQuality(profile: GraphicsQualityProfile): void {
    const isLow = profile.id === 'low';
    const isMed = profile.id === 'medium';
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      for (let m = 0; m < u.highShadowMeshes.length; m++) {
        u.highShadowMeshes[m].castShadow = false;
      }
      if (!isLow) {
        const list = isMed ? u.medShadowMeshes : u.highShadowMeshes;
        for (let m = 0; m < list.length; m++) {
          list[m].castShadow = true;
        }
      }
    }
  }

  public getEncounterGroupCounts(groupId: 1 | 2): {
    activated: boolean;
    alive: number;
    total: number;
  } {
    let activated = false;
    let alive = 0;
    let total = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.encounterGroup !== groupId) continue;
      total++;
      if (u.activated) activated = true;
      if (u.state !== 'DEATH') alive++;
    }
    return { activated, alive, total };
  }

  public getAliveCount(): number {
    let alive = 0;
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i].state !== 'DEATH') alive++;
    }
    return alive;
  }

  /** Count of currently activated & alive Shadow-Oni active in the courtyard. */
  public getActiveAliveCount(): number {
    let alive = 0;
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i].activated && this.units[i].state !== 'DEATH') alive++;
    }
    return alive;
  }

  /** Zero-allocation check whether any enemy is actively moving, fighting, dissolving, or affected by magic. */
  public hasActiveCombatOrMotion(): boolean {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.emerging || u.emergePoolTimer > 0) return true;
      if (!u.activated) continue;
      if (u.isDissolving || u.burnTimer > 0) return true;
      if (u.state !== 'DEATH' && u.state !== 'IDLE') return true;
    }
    return false;
  }

  /** Zero-allocation count of active steel clash sparks and shadow-ink dissolution wisps. */
  public getActiveParticleCount(): number {
    let count = 0;
    for (let i = 0; i < this.sparks.length; i++) if (this.sparks[i].active) count++;
    for (let i = 0; i < this.inkWisps.length; i++) if (this.inkWisps[i].active) count++;
    return count;
  }

  /**
   * Uploads all Shadow-Oni CanvasTextures (body, armor, sash, contact shadow, telegraphs,
   * and cursed ink pool) to the GPU at startup so first encounter reveal never stalls on
   * synchronous texImage2D / mipmap uploads.
   */
  public prewarmTextures(renderer: THREE.WebGLRenderer): void {
    const texList = [
      this.shadowTex,
      this.telegraphArcTex,
      this.telegraphLungeTex,
      this.oniBodyTex,
      this.oniArmorTex,
      this.oniSashTex,
      this.oniWeaponTex,
      this.inkPoolTex,
    ];
    for (let i = 0; i < texList.length; i++) {
      const t = texList[i];
      if (t) renderer.initTexture(t);
    }
  }

  /**
   * Temporarily reveals dormant enemies, telegraphs, HP bars, ink pools, and instanced VFX
   * during startup `renderer.compile()` so WebGL compiles every GLSL program up front instead
   * of freezing mid-combat or on encounter trigger.
   */
  public setPrewarmVisible(prewarm: boolean): void {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (prewarm) {
        u.root.visible = true;
        u.hpBarGroup.visible = true;
        u.telegraphArcMesh.visible = true;
        u.telegraphLungeMesh.visible = true;
      } else {
        u.root.visible = u.activated && u.state !== 'DEATH' && !(u.emerging && (u.emergeDelay > 0 || u.emergeTimer < 0.08));
        u.hpBarGroup.visible = u.activated && !u.emerging && u.state !== 'DEATH' && u.hp < u.maxHp;
        u.telegraphArcMesh.visible = false;
        u.telegraphLungeMesh.visible = false;
      }
    }
    if (prewarm) {
      this.inkPoolInst.visible = true;
      this.inkWispInst.visible = true;
      this.sparkInst.visible = true;
    } else {
      let anyPool = false;
      for (let i = 0; i < this.units.length; i++) {
        if (this.units[i].emergePoolTimer > 0) {
          anyPool = true;
          break;
        }
      }
      this.inkPoolInst.visible = anyPool;
      let anyWisp = false;
      for (let i = 0; i < this.inkWisps.length; i++) {
        if (this.inkWisps[i].active) {
          anyWisp = true;
          break;
        }
      }
      this.inkWispInst.visible = anyWisp;
      let anySpark = false;
      for (let i = 0; i < this.sparks.length; i++) {
        if (this.sparks[i].active) {
          anySpark = true;
          break;
        }
      }
      this.sparkInst.visible = anySpark;
    }
  }

  public getEncounterSnapshot(playerDead = false): EncounterStateSnapshot {
    const aliveEnemies = this.getAliveCount();
    let status: 'active' | 'completed' | 'defeated' = this.encounterStatus;
    if (playerDead) {
      status = 'defeated';
    } else if (aliveEnemies === 0 && !this.config.autoRespawnTestMode) {
      status = 'completed';
    } else {
      status = 'active';
    }
    return {
      status,
      aliveEnemies,
      totalEnemies: this.units.length,
      autoRespawnTestMode: this.config.autoRespawnTestMode,
    };
  }

  public resetAll(staged = this.config.stagedActivation): void {
    this.globalAttackCooldown = 0.45;
    this.lastAttackerId = null;
    this.encounterStatus = 'active';

    for (let i = 0; i < this.units.length; i++) {
      this.reviveUnitAtSpawn(this.units[i], i, !staged);
    }

    // Clear active ink wisps & sparks cleanly
    for (let i = 0; i < this.inkWisps.length; i++) {
      this.inkWisps[i].active = false;
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.inkWispInst.setMatrixAt(i, _dummy.matrix);
    }
    this.inkWispInst.instanceMatrix.needsUpdate = true;
    this.inkWispInst.visible = false;
    // Clear active emergence ground pools
    for (let i = 0; i < this.units.length; i++) {
      this.inkPoolProgressArr[i] = 0;
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.inkPoolInst.setMatrixAt(i, _dummy.matrix);
    }
    this.inkPoolProgressAttr.needsUpdate = true;
    this.inkPoolInst.instanceMatrix.needsUpdate = true;
    this.inkPoolInst.visible = false;
    this.inkPoolWasActive = false;
    this.emitEncounterState(true);
  }

  private reviveUnitAtSpawn(u: ShadowEnemyUnit, idx: number, activated = true): void {
    u.activated = activated;
    u.position.copy(u.spawnPos);
    u.position.y = walkableSurfaceHeightAt(u.position.x, u.position.z);
    u.yaw = u.spawnYaw;
    u.velX = 0;
    u.velZ = 0;
    u.hp = u.maxHp;
    u.state = 'IDLE';
    u.stateTimer = 0;
    u.stateDuration = 1.5 + idx * 0.6;
    u.activeAttack = null;
    u.hasAttackSlot = false;
    u.attackCooldown = 0.7 + idx * 0.4;
    u.attackHasHitPlayer = false;
    u.attackDodgedByPlayer = false;
    u.attackAudioFired = false;
    u.defenseMode = 'none';
    u.defenseTimer = 0;
    u.defenseDuration = 0;
    u.defenseCooldown = 0.25 + idx * 0.15;
    u.evadeCooldown = 0.5 + idx * 0.2;
    u.parryCooldown = 2.4 + idx * 0.7;
    u.guardPoise = u.personality.guardPoise;
    u.guardHitsAbsorbed = 0;
    u.counterWindupScale = 1;
    u.pendingReactionMode = 'none';
    u.pendingReactionDelay = 0;
    u.lastEvaluatedAttackSerial = -1;
    u.recentHitsTaken = 0;
    u.consecutiveDefenses = 0;
    u.pendingCounterAfterDefense = false;
    u.defendedBlockCount = 0;
    u.defendedParryCount = 0;
    u.defendedEvadeCount = 0;
    u.hitFlashTimer = 0;
    u.emissiveNeutral = true;
    u.burnTimer = 0;
    u.burnDps = 0;
    u.burnTickAccum = 0;
    u.frostSlowTimer = 0;
    u.frostSlowFactor = 1.0;
    u.freezeTimer = 0;
    u.freezeImmunityTimer = 0;
    u.respawnTimer = 0;
    u.knockVelX = 0;
    u.knockVelZ = 0;
    u.deathDissolveSpawned = 0;
    u.smoothedMoveSpeed = 0;
    u.avoidTimer = 0;
    u.emerging = false;
    u.emergeDelay = 0;
    u.emergeTimer = 0;
    u.emergePoolTimer = 0;
    u.emergePoolPos.copy(u.spawnPos);
    u.emergeWispsSpawned = 0;
    u.emergeAudioFired = false;

    if (u.isDissolving) {
      u.isDissolving = false;
    }
    u.bodyMat.depthWrite = true;
    u.armorMat.depthWrite = true;
    u.sashMat.depthWrite = true;
    u.weaponMat.depthWrite = true;
    u.bodyMat.opacity = 1;
    u.bodyMat.emissive.copy(_baseEmissive);
    u.bodyMat.emissiveIntensity = 0.2;
    u.armorMat.opacity = 1;
    u.armorMat.emissive.copy(_baseEmissive);
    u.armorMat.emissiveIntensity = 0.2;
    u.sashMat.opacity = 1;
    u.weaponMat.opacity = 1;
    u.weaponMat.emissive.copy(_baseEmissive);
    u.weaponMat.emissiveIntensity = 0.18;
    u.eyeMat.color.copy(_baseEyeColor);
    u.shadowMat.opacity = 0.65;
    u.shadowMesh.scale.setScalar(1);
    if (u.rightWeaponPivot) u.rightWeaponPivot.rotation.set(-0.2, 0, 0);
    if (u.leftWeaponPivot) u.leftWeaponPivot.rotation.set(-0.28, 0.25, 0.2);

    u.bodyGroup.rotation.set(0, 0, 0);
    u.bodyGroup.position.set(0, 0, 0);
    u.torso.rotation.set(0.14, 0, 0);
    u.head.rotation.set(-0.06, 0, 0);
    u.leftArm.rotation.set(-0.32, 0, 0.24);
    u.rightArm.rotation.set(-0.28, 0, -0.24);
    u.leftLeg.rotation.set(-0.08, 0, 0);
    u.rightLeg.rotation.set(0.08, 0, 0);

    this.hideTelegraphs(u);
    u.lockTarget.active = activated;
    u.root.visible = activated;
    u.root.position.copy(u.position);
    u.root.rotation.y = u.yaw;
    u.hpBarGroup.visible = false;
    u.hpFillMesh.scale.x = 1;
  }

  private hideTelegraphs(u: ShadowEnemyUnit): void {
    u.telegraphArcMesh.visible = false;
    u.telegraphLungeMesh.visible = false;
    u.telegraphMat.opacity = 0;
    (u.telegraphLungeMesh.material as THREE.MeshBasicMaterial).opacity = 0;
  }

  private transitionState(
    u: ShadowEnemyUnit,
    next: EnemyAIState,
    duration = 0,
    attackKind: EnemyAttackKind | null = null,
    silentAudio = false
  ): void {
    const leavingAttackPhase = u.state === 'ATTACK_WINDUP' || u.state === 'ATTACK';
    const enteringAttackPhase = next === 'ATTACK_WINDUP' || next === 'ATTACK';

    if (leavingAttackPhase && !enteringAttackPhase) {
      if (u.hasAttackSlot) {
        u.hasAttackSlot = false;
        if (this.maxSimultaneousAttackersOverride === null || this.maxSimultaneousAttackersOverride < 3) {
          this.globalAttackCooldown = Math.max(
            this.globalAttackCooldown,
            this.config.globalAttackInterval
          );
        }
      }
      this.hideTelegraphs(u);
    }

    if (next !== 'ATTACK_WINDUP' && next !== 'ATTACK' && next !== 'ATTACK_RECOVERY') {
      u.activeAttack = null;
      u.counterWindupScale = 1;
    }

    if (next === 'STAGGER' || next === 'KNOCKBACK' || next === 'DEATH' || next === 'ATTACK_WINDUP') {
      u.defenseMode = 'none';
      u.defenseTimer = 0;
      u.defenseDuration = 0;
      u.pendingReactionMode = 'none';
      u.pendingReactionDelay = 0;
    }

    u.state = next;
    u.stateTimer = 0;
    u.stateDuration = duration;

    if (next === 'ATTACK_WINDUP' && attackKind) {
      const spec = ENEMY_ATTACK_SPECS[attackKind];
      u.activeAttack = attackKind;
      u.lastAttackKind = attackKind;
      u.hasAttackSlot = true;
      u.attackHasHitPlayer = false;
      u.attackDodgedByPlayer = false;
      u.attackAudioFired = false;
      u.stateDuration = spec.windupDuration * u.counterWindupScale;
      u.consecutiveDefenses = 0;
      this.lastAttackerId = u.id;
      this.callbacks?.onAudio?.({
        kind: 'enemy_telegraph',
        intensity: spec.heavy ? 1.0 : 0.78,
      });
    } else if (next === 'ATTACK' && u.activeAttack) {
      const spec = ENEMY_ATTACK_SPECS[u.activeAttack];
      u.stateDuration = spec.attackDuration;
      u.attackHasHitPlayer = false;
      u.attackDodgedByPlayer = false;
      u.attackAudioFired = false;
    } else if (next === 'ATTACK_RECOVERY' && u.activeAttack) {
      const spec = ENEMY_ATTACK_SPECS[u.activeAttack];
      u.stateDuration = spec.recoveryDuration;
      u.attackCooldown = spec.cooldown;
    } else if (next === 'DETECT_PLAYER') {
      u.stateDuration = 0.42;
      if (!silentAudio) {
        this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 0.55 });
      }
    } else if (next === 'DEATH') {
      u.hasAttackSlot = false;
      u.activeAttack = null;
      this.hideTelegraphs(u);
      u.lockTarget.active = false;
      u.hpBarGroup.visible = false;
      u.stateDuration = 0.74;
      u.deathDissolveSpawned = 0;
      u.respawnTimer = this.config.autoRespawnTestMode ? this.config.autoRespawnDelay : 0;
      this.callbacks?.onAudio?.({ kind: 'enemy_death', intensity: 1.0 });

      const alive = this.getAliveCount();
      if (alive === 0 && !this.config.autoRespawnTestMode) {
        this.encounterStatus = 'completed';
        this.callbacks?.onAudio?.({ kind: 'encounter_complete', intensity: 1.0 });
      }
      this.emitEncounterState(true);
    }
  }

  private emitEncounterState(force = false, playerDead = false): void {
    const snap = this.getEncounterSnapshot(playerDead);
    if (
      !force &&
      snap.aliveEnemies === this.lastEmittedAlive &&
      snap.status === this.lastEmittedStatus
    ) {
      return;
    }
    this.lastEmittedAlive = snap.aliveEnemies;
    this.lastEmittedStatus = snap.status;
    this.callbacks?.onEncounterStateChange?.(snap);
  }

  private countActiveAttackers(): number {
    let count = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.activated) continue;
      if (u.state === 'ATTACK_WINDUP' || u.state === 'ATTACK' || u.hasAttackSlot) {
        count++;
      }
    }
    return count;
  }

  private chooseAttackPattern(u: ShadowEnemyUnit, distToPlayer: number): EnemyAttackKind | null {
    const candidates: EnemyAttackKind[] = [];
    for (let i = 0; i < u.availableAttacks.length; i++) {
      const kind = u.availableAttacks[i];
      const spec = ENEMY_ATTACK_SPECS[kind];
      if (distToPlayer >= spec.triggerRange[0] && distToPlayer <= spec.triggerRange[1]) {
        candidates.push(kind);
      }
    }
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];

    // Prefer variety over repeating the exact same move consecutively
    const fresh = candidates.filter((k) => k !== u.lastAttackKind);
    const pool = fresh.length > 0 ? fresh : candidates;
    // Prefer lunge if at mid-range, otherwise deterministic rotation
    if (distToPlayer > 2.75 && pool.includes('forward_lunge')) {
      return 'forward_lunge';
    }
    const pickIdx = Math.floor((u.breathPhase * 3 + u.hp) % pool.length);
    return pool[Math.abs(pickIdx) % pool.length];
  }

  /** Finds closest active enemy within a front combat assist cone for soft attack magnetization. */
  public findNearestTargetInRange(
    origin: THREE.Vector3,
    forwardX: number,
    forwardZ: number,
    maxDist = 4.4
  ): { position: THREE.Vector3; radius: number; dist: number } | null {
    let best: { position: THREE.Vector3; radius: number; dist: number } | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.activated || u.state === 'DEATH') continue;
      const dx = u.position.x - origin.x;
      const dz = u.position.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist || dist < 0.05) continue;
      const dot = (dx * forwardX + dz * forwardZ) / dist;
      if (dot < -0.15) continue;
      const score = dist - dot * 1.4;
      if (score < bestScore) {
        bestScore = score;
        best = { position: u.position, radius: u.radius, dist };
      }
    }
    return best;
  }

  /**
   * Synchronized swept-blade hit detection:
   * Tests the actual world-space katana blade segment against every alive enemy's torso capsule.
   */
  public testBladeSweep(
    prevBase: THREE.Vector3,
    prevTip: THREE.Vector3,
    currBase: THREE.Vector3,
    currTip: THREE.Vector3,
    strike: BladeStrikeDescriptor,
    alreadyHitIds: Set<string>,
    outHits: CombatHitInfo[]
  ): number {
    let hitCount = 0;
    const bladeRadius = strike.heavy ? 0.28 : 0.22;

    _segAx[0] = currBase.x;
    _segAx[1] = (prevBase.x + currBase.x) * 0.5;
    _segAx[2] = prevTip.x;
    _segAy[0] = currBase.y;
    _segAy[1] = (prevBase.y + currBase.y) * 0.5;
    _segAy[2] = prevTip.y;
    _segAz[0] = currBase.z;
    _segAz[1] = (prevBase.z + currBase.z) * 0.5;
    _segAz[2] = prevTip.z;
    _segBx[0] = currTip.x;
    _segBx[1] = (prevTip.x + currTip.x) * 0.5;
    _segBx[2] = currTip.x;
    _segBy[0] = currTip.y;
    _segBy[1] = (prevTip.y + currTip.y) * 0.5;
    _segBy[2] = currTip.y;
    _segBz[0] = currTip.z;
    _segBz[1] = (prevTip.z + currTip.z) * 0.5;
    _segBz[2] = currTip.z;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.activated || u.emerging || u.state === 'DEATH' || alreadyHitIds.has(u.id)) continue;

      const hitThreshold = u.radius + bladeRadius;
      const hitThresholdSq = hitThreshold * hitThreshold;
      const capMinY = u.position.y + u.capsuleMinY;
      const capMaxY = u.position.y + u.capsuleMaxY;

      let bestDistSq = Infinity;
      let hit = false;

      for (let s = 0; s < 3; s++) {
        const dSq = segmentToVerticalSegmentDistSq(
          _segAx[s],
          _segAy[s],
          _segAz[s],
          _segBx[s],
          _segBy[s],
          _segBz[s],
          u.position.x,
          capMinY,
          capMaxY,
          u.position.z,
          _closestSeg,
          _closestCap
        );
        if (dSq <= hitThresholdSq && dSq < bestDistSq) {
          bestDistSq = dSq;
          _contactPt.lerpVectors(_closestSeg, _closestCap, 0.35);
          hit = true;
        }
      }

      if (hit) {
        alreadyHitIds.add(u.id);
        const defenseOutcome = this.resolvePlayerStrikeAgainstDefense(u, strike, _contactPt);
        if (defenseOutcome === 'evaded') {
          // Clean dodge: blade whiffs through peak side-step/back-step i-frames
          continue;
        }
        if (defenseOutcome === 'parried') {
          const slot = this.playerHitPool[hitCount % this.playerHitPool.length];
          slot.targetId = u.id;
          slot.targetLabel = u.label;
          slot.contactPoint.copy(_contactPt);
          slot.damage = 0;
          slot.heavy = strike.heavy;
          slot.remainingHp = u.hp;
          slot.maxHp = u.maxHp;
          slot.defeated = false;
          slot.outcome = 'parried';
          outHits.push(slot);
          hitCount++;
          continue;
        }
        if (defenseOutcome === 'blocked') {
          const chipDmg = Math.max(
            1,
            Math.round(
              strike.damage *
                (strike.heavy ? u.personality.blockChipHeavy : u.personality.blockChipLight)
            )
          );
          const slot = this.playerHitPool[hitCount % this.playerHitPool.length];
          slot.targetId = u.id;
          slot.targetLabel = u.label;
          slot.contactPoint.copy(_contactPt);
          slot.damage = chipDmg;
          slot.heavy = strike.heavy;
          slot.remainingHp = u.hp;
          slot.maxHp = u.maxHp;
          slot.defeated = u.hp <= 0;
          slot.outcome = 'blocked';
          outHits.push(slot);
          hitCount++;
          continue;
        }

        this.applyHitToUnit(u, strike, _contactPt);
        const sparkCount = hitCount === 0 ? (strike.heavy ? 8 : 4) : strike.heavy ? 4 : 2;
        this.spawnSteelSparks(_contactPt, strike.slashDir, sparkCount, strike.heavy);
        const slot = this.playerHitPool[hitCount % this.playerHitPool.length];
        slot.targetId = u.id;
        slot.targetLabel = u.label;
        slot.contactPoint.copy(_contactPt);
        slot.damage = strike.damage;
        slot.heavy = strike.heavy;
        slot.remainingHp = u.hp;
        slot.maxHp = u.maxHp;
        slot.defeated = u.hp <= 0;
        slot.outcome = 'hit';
        outHits.push(slot);
        hitCount++;
      }
    }

    return hitCount;
  }

  private resolvePlayerStrikeAgainstDefense(
    u: ShadowEnemyUnit,
    strike: BladeStrikeDescriptor,
    contactPoint: THREE.Vector3
  ): 'hit' | 'blocked' | 'parried' | 'evaded' {
    if (u.freezeTimer > 0) return 'hit';

    // Mid-evade peak window: crisp fair i-frames (early startup & late settle remain punishable)
    if (u.defenseMode === 'side_step' || u.defenseMode === 'back_step') {
      const normT = u.defenseTimer / Math.max(0.05, u.defenseDuration);
      if (normT >= 0.12 && normT <= 0.62) {
        u.defendedEvadeCount++;
        u.pendingCounterAfterDefense =
          Math.random() < u.personality.counterAfterEvadeChance;
        this.spawnShadowInkWisps(u.position, 4, 0.7);
        return 'evaded';
      }
      return 'hit';
    }

    // Check frontal defensive arc (attacks from behind bypass block & parry!)
    const fwdX = Math.sin(u.yaw);
    const fwdZ = Math.cos(u.yaw);
    const sLen = Math.hypot(strike.slashDir.x, strike.slashDir.z) || 1;
    const facingHitDot = -(strike.slashDir.x * fwdX + strike.slashDir.z * fwdZ) / sLen;
    if (facingHitDot < -0.35) return 'hit';

    if (u.defenseMode === 'parry_ready') {
      // Enemy landed a readable parry deflect!
      u.defendedParryCount++;
      u.defenseMode = 'none';
      u.defenseTimer = 0;
      u.pendingReactionMode = 'none';
      u.recentHitsTaken = 0;
      u.guardPoise = u.personality.guardPoise;
      u.parryCooldown = u.personality.parryCooldown;
      u.defenseCooldown = Math.max(u.defenseCooldown, 1.15);
      u.hitFlashTimer = 0.08;
      this.spawnSteelSparks(contactPoint, _segDir.set(fwdX, 0.4, fwdZ), 12, true);
      this.callbacks?.onAudio?.({ kind: 'parry', intensity: 0.96 });

      // Launch a readable, telegraphed counterattack (respects attack slot ceiling!)
      if (Math.random() < u.personality.counterAfterParryChance) {
        const counterKind =
          u.lastDistToPlayer > 2.65 && u.availableAttacks.includes('forward_lunge')
            ? 'forward_lunge'
            : u.availableAttacks.includes('heavy_overhead') && u.personality.id === 'sentinel'
              ? 'heavy_overhead'
              : 'horizontal_slash';
        u.counterWindupScale = u.personality.counterWindupScale;
        u.attackCooldown = 0;
        if (this.countActiveAttackers() < (this.maxSimultaneousAttackersOverride ?? this.config.maxSimultaneousAttackers) + 1) {
          this.transitionState(u, 'ATTACK_WINDUP', 0, counterKind);
        }
      }
      return 'parried';
    }

    if (u.defenseMode === 'block') {
      const chipMult = strike.heavy ? u.personality.blockChipHeavy : u.personality.blockChipLight;
      const chipDmg = Math.max(1, Math.round(strike.damage * chipMult));
      const poiseLoss = strike.heavy ? 38 : 20;
      u.guardPoise -= poiseLoss;
      u.guardHitsAbsorbed++;
      u.defendedBlockCount++;
      u.hp = Math.max(0, u.hp - chipDmg);
      u.hitFlashTimer = 0.06;
      u.recentHitsTaken = Math.max(0, u.recentHitsTaken - 0.35);

      const awayX = u.position.x - contactPoint.x;
      const awayZ = u.position.z - contactPoint.z;
      const awayLen = Math.hypot(awayX, awayZ) || 1;
      const pushSpd = strike.heavy ? 4.2 : 2.3;
      u.knockVelX = (awayX / awayLen) * pushSpd;
      u.knockVelZ = (awayZ / awayLen) * pushSpd;

      const hpRatio = THREE.MathUtils.clamp(u.hp / u.maxHp, 0, 1);
      u.hpFillMesh.scale.x = Math.max(0.001, hpRatio);
      u.hpBarGroup.visible = u.hp > 0;

      this.spawnSteelSparks(contactPoint, _segDir.set(fwdX, 0.35, fwdZ), strike.heavy ? 10 : 7, strike.heavy);
      this.callbacks?.onAudio?.({ kind: 'block', intensity: strike.heavy ? 0.95 : 0.82 });

      if (u.hp <= 0) {
        this.transitionState(u, 'DEATH');
        this.spawnShadowInkWisps(u.position, 10, 1.35);
      } else if (u.guardPoise <= 0) {
        // GUARD BREAK: rewarding wide punish window for the player!
        u.guardPoise = u.personality.guardPoise;
        u.defenseMode = 'none';
        u.defenseCooldown = Math.max(u.defenseCooldown, 1.6);
        this.callbacks?.onAudio?.({ kind: 'guard_break', intensity: 0.9 });
        this.transitionState(u, 'STAGGER', 0.96);
      } else {
        // Chance to counterattack cleanly after holding guard against a strike
        u.pendingCounterAfterDefense =
          u.pendingCounterAfterDefense ||
          Math.random() < u.personality.counterAfterBlockChance;
        u.defenseTimer = Math.max(u.defenseTimer, u.defenseDuration - 0.18);
      }
      return 'blocked';
    }

    return 'hit';
  }

  private evaluateIncomingPlayerThreat(
    u: ShadowEnemyUnit,
    player: EnemyPlayerQuery,
    distToPlayer: number,
    yawToPlayer: number
  ): void {
    if (
      u.defenseMode !== 'none' ||
      u.pendingReactionMode !== 'none' ||
      u.state === 'ATTACK_WINDUP' ||
      u.state === 'ATTACK' ||
      u.state === 'ATTACK_RECOVERY' ||
      u.state === 'STAGGER' ||
      u.state === 'KNOCKBACK' ||
      u.state === 'DEATH'
    ) {
      return;
    }

    if (!player.attackActive || player.attackSerial === u.lastEvaluatedAttackSerial) return;
    // Ignore frame-0 instant reactions & late recovery frames (enemies are imperfect!)
    if (player.attackNormTime < 0.06 || player.attackNormTime > 0.5) return;

    const maxThreatDist = player.attackThreatKind === 'dash' ? 6.1 : 4.5;
    if (distToPlayer > maxThreatDist) return;

    // Ensure the player is actually swinging roughly toward this enemy
    const toEnemyX = u.position.x - player.position.x;
    const toEnemyZ = u.position.z - player.position.z;
    const dLen = Math.hypot(toEnemyX, toEnemyZ) || 1;
    const pFwdX = Math.sin(player.yaw);
    const pFwdZ = Math.cos(player.yaw);
    const playerAimDot = (toEnemyX * pFwdX + toEnemyZ * pFwdZ) / dLen;
    if (playerAimDot < 0.36) return;

    u.lastEvaluatedAttackSerial = player.attackSerial;

    if (u.defenseCooldown > 0) return;

    const p = u.personality;
    const isHeavy = player.attackThreatKind === 'heavy' || player.attackHeavy;
    const isCombo = player.attackThreatKind === 'combo' || player.attackComboStep >= 2;
    const isApproaching = u.state === 'APPROACH';

    // Anti-spam pressure grows as player repeatedly lands hits; dampens if enemy keeps defending
    const pressureBonus = Math.min(p.maxPressureBonus, u.recentHitsTaken * p.pressureBonusPerHit);
    const streakMult = u.consecutiveDefenses === 0 ? 1.0 : u.consecutiveDefenses === 1 ? 0.55 : 0.24;
    const stateMult = isApproaching ? 0.72 : 1.0;

    const evadeChance =
      u.evadeCooldown <= 0
        ? (isHeavy ? p.evadeChanceHeavy : isCombo ? p.evadeChanceCombo : p.evadeChanceLight) +
          pressureBonus * 0.55
        : 0;
    const parryChance =
      u.parryCooldown <= 0
        ? (isHeavy ? p.parryChanceHeavy : isCombo ? p.parryChanceCombo : p.parryChanceLight) +
          (u.recentHitsTaken >= 2.2 ? 0.06 : 0)
        : 0;
    const blockChance =
      (isHeavy ? p.blockChanceHeavy : p.blockChanceLight) + pressureBonus * 0.45;

    const rParry = parryChance * streakMult * stateMult;
    const rEvade = evadeChance * streakMult * stateMult;
    const rBlock = blockChance * streakMult * stateMult;

    const roll = Math.random();
    let chosen: EnemyDefenseMode = 'none';
    if (roll < rParry) {
      chosen = 'parry_ready';
    } else if (roll < rParry + rEvade) {
      chosen = Math.random() < p.backStepBias || (isHeavy && Math.random() < 0.65)
        ? 'back_step'
        : 'side_step';
    } else if (roll < rParry + rEvade + rBlock) {
      chosen = 'block';
    }

    if (chosen === 'none') return;

    // Brief human-like reaction delay (0.05–0.11s) so fast attacks occasionally beat reactions cleanly!
    u.pendingReactionMode = chosen;
    u.pendingReactionDelay = 0.05 + Math.random() * 0.06;
    // Slight turn prep toward attacker
    u.yaw += wrapAngleDiff(yawToPlayer, u.yaw) * 0.2;
  }

  private beginDefenseMode(
    u: ShadowEnemyUnit,
    mode: EnemyDefenseMode,
    playerPos: THREE.Vector3
  ): void {
    const p = u.personality;
    u.defenseMode = mode;
    u.defenseTimer = 0;
    u.pendingCounterAfterDefense = false;
    u.consecutiveDefenses++;

    const awayX = u.position.x - playerPos.x;
    const awayZ = u.position.z - playerPos.z;
    const awayLen = Math.hypot(awayX, awayZ) || 1;
    const bx = awayX / awayLen;
    const bz = awayZ / awayLen;

    if (mode === 'block') {
      u.defenseDuration = p.blockDuration;
      u.defenseCooldown = p.defenseCooldown + Math.random() * 0.55;
      u.guardHitsAbsorbed = 0;
      u.guardPoise = Math.max(u.guardPoise, p.guardPoise * 0.7);
      this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 0.42 });
    } else if (mode === 'parry_ready') {
      u.defenseDuration = p.parryReadyDuration;
      u.defenseCooldown = p.defenseCooldown + 0.35 + Math.random() * 0.5;
      u.parryCooldown = p.parryCooldown + Math.random() * 1.2;
      this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 0.72 });
    } else if (mode === 'back_step') {
      u.defenseDuration = p.evadeStepDuration;
      u.defenseCooldown = p.defenseCooldown + Math.random() * 0.45;
      u.evadeCooldown = p.evadeCooldown + Math.random() * 0.9;
      u.evadeDirX = bx;
      u.evadeDirZ = bz;
      this.callbacks?.onAudio?.({ kind: 'dodge', intensity: 0.68 });
      this.spawnShadowInkWisps(u.position, 5, 0.78);
    } else if (mode === 'side_step') {
      u.defenseDuration = p.evadeStepDuration;
      u.defenseCooldown = p.defenseCooldown + Math.random() * 0.4;
      u.evadeCooldown = p.evadeCooldown + Math.random() * 0.75;
      u.evadeSideSign = Math.random() < 0.5 ? 1 : -1;
      const sx = -bz * u.evadeSideSign;
      const sz = bx * u.evadeSideSign;
      u.evadeDirX = sx * 0.92 + bx * 0.38;
      u.evadeDirZ = sz * 0.92 + bz * 0.38;
      const len = Math.hypot(u.evadeDirX, u.evadeDirZ) || 1;
      u.evadeDirX /= len;
      u.evadeDirZ /= len;
      this.callbacks?.onAudio?.({ kind: 'dodge', intensity: 0.72 });
      this.spawnShadowInkWisps(u.position, 5, 0.74);
    }
  }

  private tryTriggerCounterattack(u: ShadowEnemyUnit, distToPlayer: number): boolean {
    if (!u.pendingCounterAfterDefense) return false;
    u.pendingCounterAfterDefense = false;
    const effectiveMaxAttackers =
      this.maxSimultaneousAttackersOverride ?? this.config.maxSimultaneousAttackers;
    if (this.countActiveAttackers() >= effectiveMaxAttackers) return false;
    const chosen = this.chooseAttackPattern(u, distToPlayer);
    if (!chosen) return false;
    u.counterWindupScale = u.personality.counterWindupScale;
    u.attackCooldown = 0;
    this.transitionState(u, 'ATTACK_WINDUP', 0, chosen);
    return true;
  }

  private applyHitToUnit(
    u: ShadowEnemyUnit,
    strike: BladeStrikeDescriptor,
    contactPoint: THREE.Vector3
  ): void {
    u.hp = Math.max(0, u.hp - strike.damage);
    u.hitFlashTimer = strike.heavy ? 0.16 : 0.11;
    u.hitHeavy = strike.heavy;
    u.recentHitsTaken = Math.min(5, u.recentHitsTaken + (strike.heavy ? 1.5 : 1.0));
    u.consecutiveDefenses = 0;
    u.pendingReactionMode = 'none';
    u.pendingReactionDelay = 0;

    // Project world slash direction into enemy's local XZ frame for authentic directional flinch
    const sinY = Math.sin(u.yaw);
    const cosY = Math.cos(u.yaw);
    const sx = strike.slashDir.x;
    const sz = strike.slashDir.z;
    const sLen = Math.hypot(sx, sz) || 1;
    const nsx = sx / sLen;
    const nsz = sz / sLen;
    u.hitDirLocalX = nsx * cosY - nsz * sinY;
    u.hitDirLocalZ = nsx * sinY + nsz * cosY;

    // Knockback away from contact point + along slash momentum
    const awayX = u.position.x - contactPoint.x;
    const awayZ = u.position.z - contactPoint.z;
    const awayLen = Math.hypot(awayX, awayZ) || 1;
    const kx = (awayX / awayLen) * 0.65 + nsx * 0.35;
    const kz = (awayZ / awayLen) * 0.65 + nsz * 0.35;
    const kLen = Math.hypot(kx, kz) || 1;
    u.knockVelX = (kx / kLen) * strike.knockbackSpeed;
    u.knockVelZ = (kz / kLen) * strike.knockbackSpeed;

    const hpRatio = THREE.MathUtils.clamp(u.hp / u.maxHp, 0, 1);
    u.hpFillMesh.scale.x = Math.max(0.001, hpRatio);
    u.hpBarGroup.visible = u.hp > 0;

    if (u.hp <= 0) {
      this.transitionState(u, 'DEATH');
      this.spawnShadowInkWisps(u.position, 10, 1.35);
    } else if (strike.heavy) {
      this.transitionState(u, 'KNOCKBACK', Math.max(0.42, strike.staggerDuration));
    } else {
      this.transitionState(u, 'STAGGER', Math.max(0.24, strike.staggerDuration));
    }
  }

  /** Iterates living, activated enemies (zero GC allocation) for Elemental Magic projectile/AoE checks. */
  public forEachActiveAlive(
    fn: (info: { id: string; label: string; position: THREE.Vector3; radius: number }) => void
  ): void {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.activated || u.emerging || u.state === 'DEATH' || u.hp <= 0) continue;
      fn({ id: u.id, label: u.label, position: u.position, radius: u.radius });
    }
  }

  /** Applies elemental magic damage (Crimson Fireball / Frost Seal) to a specific enemy by ID. */
  public applyMagicDamage(
    id: string,
    damage: number,
    heavy: boolean,
    contactPoint: THREE.Vector3,
    knockDirX = 0,
    knockDirZ = 0
  ): boolean {
    const u = this.units.find((unit) => unit.id === id);
    if (!u || !u.activated || u.emerging || u.state === 'DEATH' || u.hp <= 0) return false;
    u.hp = Math.max(0, u.hp - damage);
    u.hitFlashTimer = heavy ? 0.19 : 0.12;
    u.hitHeavy = heavy;
    const len = Math.hypot(knockDirX, knockDirZ) || 1;
    const spd = heavy ? 4.8 : 2.2;
    u.knockVelX = (knockDirX / len) * spd;
    u.knockVelZ = (knockDirZ / len) * spd;
    const hpRatio = THREE.MathUtils.clamp(u.hp / u.maxHp, 0, 1);
    u.hpFillMesh.scale.x = Math.max(0.001, hpRatio);
    u.hpBarGroup.visible = u.hp > 0;
    this.spawnSteelSparks(contactPoint, _contactPt.set(knockDirX, 0.25, knockDirZ), heavy ? 8 : 5, heavy);
    if (u.hp <= 0) {
      this.transitionState(u, 'DEATH');
      this.spawnShadowInkWisps(u.position, 10, 1.35);
    } else if (heavy) {
      this.transitionState(u, 'KNOCKBACK', 0.45);
    } else {
      this.transitionState(u, 'STAGGER', 0.28);
    }
    return true;
  }

  /** Applies Soul Flame burn DoT to an enemy by ID. */
  public applyBurn(id: string, dps: number, duration: number): void {
    const u = this.units.find((unit) => unit.id === id);
    if (!u || !u.activated || u.emerging || u.state === 'DEATH' || u.hp <= 0) return;
    u.burnDps = Math.max(u.burnDps, dps);
    u.burnTimer = Math.max(u.burnTimer, duration);
  }

  /** Applies Frost Seal slow and brief freeze (with immunity window preventing permastun). */
  public applyFrost(id: string, slowFactor: number, slowDuration: number, freezeDuration = 0): void {
    const u = this.units.find((unit) => unit.id === id);
    if (!u || !u.activated || u.emerging || u.state === 'DEATH' || u.hp <= 0) return;
    u.frostSlowFactor = Math.min(u.frostSlowFactor, Math.max(0.35, slowFactor));
    u.frostSlowTimer = Math.max(u.frostSlowTimer, slowDuration);
    if (freezeDuration > 0 && u.freezeImmunityTimer <= 0 && u.freezeTimer <= 0) {
      u.freezeTimer = Math.min(2.0, freezeDuration);
      u.freezeImmunityTimer = freezeDuration + 4.5;
      u.velX = 0;
      u.velZ = 0;
      u.telegraphArcMesh.visible = false;
      u.telegraphLungeMesh.visible = false;
      if (u.state === 'ATTACK_WINDUP' || u.state === 'ATTACK') {
        this.transitionState(u, 'STAGGER', 0.28);
      } else {
        u.hasAttackSlot = false;
      }
    }
  }

  private spawnSteelSparks(
    origin: THREE.Vector3,
    slashDir: THREE.Vector3,
    count: number,
    heavy: boolean
  ): void {
    let spawned = 0;
    _segDir.copy(slashDir);
    if (_segDir.lengthSq() < 0.001) _segDir.set(0, 0.3, 1);
    _segDir.normalize();

    for (let i = 0; i < this.sparks.length && spawned < count; i++) {
      const p = this.sparks[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.lifetime = (heavy ? 0.24 : 0.17) + (i % 3) * 0.04;
      p.pos.copy(origin);
      const spreadA = (spawned / Math.max(1, count)) * Math.PI * 2 + origin.x * 5.1;
      const radial = heavy ? 4.2 : 2.9;
      p.vel.set(
        _segDir.x * (heavy ? 4.6 : 3.2) + Math.cos(spreadA) * radial,
        1.2 + Math.sin(spreadA * 1.7) * 2.6 + (heavy ? 1.4 : 0.5),
        _segDir.z * (heavy ? 4.6 : 3.2) + Math.sin(spreadA) * radial
      );
      p.scale = (heavy ? 1.25 : 0.85) + (i % 2) * 0.28;
      spawned++;
    }
  }

  private spawnShadowInkWisps(origin: THREE.Vector3, count: number, spreadScale = 1): void {
    let spawned = 0;
    for (let i = 0; i < this.inkWisps.length && spawned < count; i++) {
      const w = this.inkWisps[i];
      if (w.active) continue;
      w.active = true;
      w.age = 0;
      w.lifetime = 0.52 + (i % 4) * 0.16;
      const ang = (spawned / Math.max(1, count)) * Math.PI * 2 + origin.z * 2.3;
      const r = (0.18 + (i % 3) * 0.14) * spreadScale;
      w.pos.set(
        origin.x + Math.cos(ang) * r,
        origin.y + 0.35 + (i % 5) * 0.26,
        origin.z + Math.sin(ang) * r
      );
      w.vel.set(
        Math.cos(ang) * (0.65 + (i % 3) * 0.35) * spreadScale,
        1.05 + (i % 4) * 0.42,
        Math.sin(ang) * (0.65 + (i % 3) * 0.35) * spreadScale
      );
      w.scale = (0.65 + (i % 3) * 0.32) * spreadScale;
      spawned++;
    }
  }

  /** Low, curling sumi-e ink wisps rising directly from a cursed ground emergence pool. */
  private spawnGroundInkWisps(origin: THREE.Vector3, count: number, spreadScale = 1): void {
    let spawned = 0;
    for (let i = 0; i < this.inkWisps.length && spawned < count; i++) {
      const w = this.inkWisps[i];
      if (w.active) continue;
      w.active = true;
      w.age = 0;
      w.lifetime = 0.68 + (i % 4) * 0.18;
      const ang =
        (spawned / Math.max(1, count)) * Math.PI * 2 +
        origin.x * 1.9 +
        origin.z * 2.7 +
        i * 0.7;
      const r = (0.35 + (i % 3) * 0.34) * spreadScale;
      w.pos.set(
        origin.x + Math.cos(ang) * r,
        origin.y + 0.08 + (i % 3) * 0.08,
        origin.z + Math.sin(ang) * r
      );
      w.vel.set(
        Math.cos(ang) * (0.28 + (i % 3) * 0.18) * spreadScale,
        0.58 + (i % 4) * 0.28,
        Math.sin(ang) * (0.28 + (i % 3) * 0.18) * spreadScale
      );
      w.scale = (0.58 + (i % 3) * 0.24) * spreadScale;
      spawned++;
    }
  }

  /** Interrupts and staggers an attacking enemy immediately when the player lands a Perfect Parry. */
  public applyParryStagger(enemyId: string, duration = 1.35): boolean {
    const u = this.units.find((item) => item.id === enemyId);
    if (!u || !u.activated || u.emerging || u.state === 'DEATH') return false;

    u.hitHeavy = true;
    u.hitFlashTimer = 0.24;
    u.hitDirLocalX = 0;
    u.hitDirLocalZ = -1;
    u.knockVelX = -Math.sin(u.yaw) * 4.4;
    u.knockVelZ = -Math.cos(u.yaw) * 4.4;
    u.attackCooldown = Math.max(u.attackCooldown, duration);

    _attackContactPt.set(
      u.position.x + Math.sin(u.yaw) * 0.55,
      u.position.y + 1.12,
      u.position.z + Math.cos(u.yaw) * 0.55
    );
    _segDir.set(-Math.sin(u.yaw), 0.35, -Math.cos(u.yaw));
    this.spawnSteelSparks(_attackContactPt, _segDir, 7, true);
    this.transitionState(u, 'STAGGER', duration);
    this.emitEncounterState(false);
    return true;
  }

  /** Soft body separation so the protagonist never walks or dashes straight through live enemies. */
  public resolvePlayerOverlap(playerPos: THREE.Vector3, playerRadius: number): boolean {
    let pushed = false;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.activated || u.emerging || u.state === 'DEATH') continue;
      const dx = playerPos.x - u.position.x;
      const dz = playerPos.z - u.position.z;
      const minDist = playerRadius + u.radius * 0.82;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = minDist - dist;
          playerPos.x += (dx / dist) * push;
          playerPos.z += (dz / dist) * push;
        } else {
          playerPos.x += minDist;
        }
        pushed = true;
      }
    }
    return pushed;
  }

  /** Smooth enemy-to-enemy separation so Shadow-Oni never stack on top of one another. */
  private resolveEnemySeparation(dt: number): void {
    const minSep = 1.38;
    const minSepSq = minSep * minSep;
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      if (!a.activated || a.emerging || a.state === 'DEATH') continue;
      for (let j = i + 1; j < this.units.length; j++) {
        const b = this.units[j];
        if (!b.activated || b.emerging || b.state === 'DEATH') continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < minSepSq && distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const overlap = (minSep - dist) * Math.min(1, dt * 11.0);
          const nx = dx / dist;
          const nz = dz / dist;
          a.position.x -= nx * overlap * 0.5;
          a.position.z -= nz * overlap * 0.5;
          b.position.x += nx * overlap * 0.5;
          b.position.z += nz * overlap * 0.5;
        }
      }
    }
  }

  /**
   * Moves an enemy along desired XZ velocity with obstacle collision resolution,
   * automatic tangent obstacle steering, player personal-space guard, and terrain grounding.
   */
  private moveUnitWithAvoidance(
    u: ShadowEnemyUnit,
    desiredVx: number,
    desiredVz: number,
    dt: number,
    playerPos: THREE.Vector3,
    playerRadius: number,
    allowCloseToPlayer = false
  ): void {
    const slowMult = u.frostSlowTimer > 0 ? u.frostSlowFactor : 1.0;
    let steerVx = desiredVx * slowMult;
    let steerVz = desiredVz * slowMult;

    // If recently deflected by a pillar/wall, bias steering smoothly around the obstacle
    if (u.avoidTimer > 0) {
      u.avoidTimer = Math.max(0, u.avoidTimer - dt);
      const spd = Math.hypot(steerVx, steerVz);
      if (spd > 0.1) {
        const tangX = (-steerVz / spd) * u.avoidSign;
        const tangZ = (steerVx / spd) * u.avoidSign;
        steerVx = steerVx * 0.55 + tangX * spd * 0.75;
        steerVz = steerVz * 0.55 + tangZ * spd * 0.75;
      }
    }

    const dampRate = u.state === 'ATTACK' ? 14.0 : 8.5;
    u.velX = THREE.MathUtils.damp(u.velX, steerVx, dampRate, dt);
    u.velZ = THREE.MathUtils.damp(u.velZ, steerVz, dampRate, dt);

    const prevX = u.position.x;
    const prevZ = u.position.z;
    const dxMove = u.velX * dt;
    const dzMove = u.velZ * dt;
    u.position.x += dxMove;
    u.position.z += dzMove;

    // Keep out of player capsule so enemies never run through the samurai
    const minPlayerDist = playerRadius + u.radius * (allowCloseToPlayer ? 0.85 : 1.05);
    const pdx = u.position.x - playerPos.x;
    const pdz = u.position.z - playerPos.z;
    const pDistSq = pdx * pdx + pdz * pdz;
    let pushedByPlayer = false;
    if (pDistSq < minPlayerDist * minPlayerDist && pDistSq > 1e-6) {
      const pDist = Math.sqrt(pDistSq);
      const push = minPlayerDist - pDist;
      u.position.x += (pdx / pDist) * push;
      u.position.z += (pdz / pDist) * push;
      pushedByPlayer = true;
    }

    if (pushedByPlayer || dxMove * dxMove + dzMove * dzMove > 1e-7) {
      const hitObstacle = resolvePlayerCollisions(u.position, u.radius, 1.75, this.colliders);
      if (hitObstacle && Math.hypot(desiredVx, desiredVz) > 0.35) {
        if (u.avoidTimer <= 0.05) {
          u.avoidSign = u.avoidSign === 1 ? -1 : 1;
        }
        u.avoidTimer = 0.55;
      }
    }

    // Note: u.position.y is sampled once per frame after resolveEnemySeparation in update()
    const actualSpeed = dt > 0.0005 ? Math.hypot(u.position.x - prevX, u.position.z - prevZ) / dt : 0;
    u.smoothedMoveSpeed = THREE.MathUtils.damp(u.smoothedMoveSpeed, actualSpeed, 10, dt);
  }

  private turnUnitToward(u: ShadowEnemyUnit, targetYaw: number, turnSpeed: number, dt: number): void {
    const diff = wrapAngleDiff(targetYaw, u.yaw);
    u.yaw += diff * (1 - Math.exp(-turnSpeed * dt));
  }

  private evaluateEnemyAttackHit(
    u: ShadowEnemyUnit,
    spec: EnemyAttackSpec,
    player: EnemyPlayerQuery
  ): void {
    if (u.attackHasHitPlayer || u.attackDodgedByPlayer || player.isDead) return;

    const dx = player.position.x - u.position.x;
    const dz = player.position.z - u.position.z;
    const horizDist = Math.hypot(dx, dz);
    const maxReach = spec.hitReach + player.radius;
    if (horizDist > maxReach) return;

    // Vertical capsule overlap check (prevents hits across tall ledges/stairs)
    const enemyMinY = u.position.y;
    const enemyMaxY = u.position.y + 2.05;
    const playerMinY = player.position.y;
    const playerMaxY = player.position.y + player.height;
    if (playerMaxY < enemyMinY || playerMinY > enemyMaxY) return;

    const fwdX = Math.sin(u.yaw);
    const fwdZ = Math.cos(u.yaw);

    if (horizDist > 0.05) {
      const nx = dx / horizDist;
      const nz = dz / horizDist;
      const dot = nx * fwdX + nz * fwdZ;
      if (dot < spec.minForwardDot) return;

      if (spec.maxLateralHalfWidth > 0) {
        const rightX = -fwdZ;
        const rightZ = fwdX;
        const lateral = Math.abs(dx * rightX + dz * rightZ);
        if (lateral > spec.maxLateralHalfWidth + player.radius * 0.6) return;
      }
    }

    // Valid hit inside active weapon volume — respect player dodge / post-hit i-frames!
    if (player.isInvulnerable) {
      u.attackDodgedByPlayer = true;
      this.callbacks?.onAttackDodged?.(u.id, spec.kind);
      return;
    }

    u.attackHasHitPlayer = true;
    const hitDirLen = horizDist > 0.05 ? horizDist : 1;
    const hitDirX = horizDist > 0.05 ? dx / hitDirLen : fwdX;
    const hitDirZ = horizDist > 0.05 ? dz / hitDirLen : fwdZ;

    _attackContactPt.set(
      THREE.MathUtils.lerp(u.position.x, player.position.x, 0.65),
      player.position.y + 1.05,
      THREE.MathUtils.lerp(u.position.z, player.position.z, 0.65)
    );

    const hitPayload = this.scratchEnemyHit;
    hitPayload.attackerId = u.id;
    hitPayload.attackerLabel = u.label;
    hitPayload.attackKind = spec.kind;
    hitPayload.damage = spec.damage;
    hitPayload.heavy = spec.heavy;
    hitPayload.knockbackSpeed = spec.knockbackSpeed;
    hitPayload.hitDirX = hitDirX;
    hitPayload.hitDirZ = hitDirZ;
    hitPayload.contactPoint.copy(_attackContactPt);
    const outcome = this.callbacks?.onAttackHitPlayer?.(hitPayload);
    if (outcome === 'parried') {
      this.applyParryStagger(u.id, 1.35);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    player: EnemyPlayerQuery,
    cameraPos: THREE.Vector3
  ): void {
    if (dt <= 0) return;

    if (this.globalAttackCooldown > 0) {
      this.globalAttackCooldown = Math.max(0, this.globalAttackCooldown - dt);
    }

    const playerPos = player.position;
    const canEngagePlayer = player.combatActive && !player.isDead;

    // Pre-calculate distances so group attack slot assignment favors the best-positioned enemy
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      u.lastDistToPlayer = Math.hypot(playerPos.x - u.position.x, playerPos.z - u.position.z);
    }

    for (let idx = 0; idx < this.units.length; idx++) {
      const u = this.units[idx];
      if (!u.activated) continue;

      // 0. Cursed Ground Emergence sequence (kept separate from combat AI & Phase 13C defense)
      if (u.emerging) {
        this.updateUnitEmergence(u, dt, playerPos);
        continue;
      }

      // Elemental status timers (Soul Flame burn DoT, Frost Seal slow & brief freeze with immunity)
      if (u.freezeImmunityTimer > 0) {
        u.freezeImmunityTimer = Math.max(0, u.freezeImmunityTimer - dt);
      }
      if (u.frostSlowTimer > 0) {
        u.frostSlowTimer = Math.max(0, u.frostSlowTimer - dt);
        if (u.frostSlowTimer <= 0) u.frostSlowFactor = 1.0;
      }
      if (u.burnTimer > 0 && u.state !== 'DEATH') {
        u.burnTimer = Math.max(0, u.burnTimer - dt);
        u.burnTickAccum += dt;
        if (u.burnTickAccum >= 0.5) {
          u.burnTickAccum -= 0.5;
          const tickDmg = Math.max(2, Math.round(u.burnDps * 0.5));
          u.hp = Math.max(0, u.hp - tickDmg);
          const hpRatio = THREE.MathUtils.clamp(u.hp / u.maxHp, 0, 1);
          u.hpFillMesh.scale.x = Math.max(0.001, hpRatio);
          u.hpBarGroup.visible = u.hp > 0;
          this.spawnSteelSparks(
            _burnOrigin.set(u.position.x, u.position.y + 1.15, u.position.z),
            _burnUpDir,
            3,
            false
          );
          if (u.hp <= 0) {
            this.transitionState(u, 'DEATH');
            this.spawnShadowInkWisps(u.position, 10, 1.35);
            continue;
          }
        }
        if (u.burnTimer <= 0) {
          u.burnDps = 0;
          u.burnTickAccum = 0;
        }
      }

      // Frozen Shadow-Oni hold briefly in crystalline stasis before resuming slow movement
      if (u.freezeTimer > 0 && u.state !== 'DEATH') {
        u.freezeTimer = Math.max(0, u.freezeTimer - dt);
        u.velX = 0;
        u.velZ = 0;
        u.smoothedMoveSpeed = 0;
        u.telegraphArcMesh.visible = false;
        u.telegraphLungeMesh.visible = false;
        this.updateUnitMaterialsAndPose(u, dt, elapsed);
        continue;
      }

      const effDt = u.frostSlowTimer > 0 && u.state !== 'DEATH' ? dt * u.frostSlowFactor : dt;
      u.stateTimer += effDt;
      if (u.attackCooldown > 0) {
        u.attackCooldown = Math.max(0, u.attackCooldown - effDt);
      }
      if (u.defenseCooldown > 0) {
        u.defenseCooldown = Math.max(0, u.defenseCooldown - effDt);
      }
      if (u.evadeCooldown > 0) {
        u.evadeCooldown = Math.max(0, u.evadeCooldown - effDt);
      }
      if (u.parryCooldown > 0) {
        u.parryCooldown = Math.max(0, u.parryCooldown - effDt);
      }
      if (u.recentHitsTaken > 0) {
        u.recentHitsTaken = Math.max(0, u.recentHitsTaken - effDt * 0.42);
      }
      if (u.defenseMode === 'none' && u.guardPoise < u.personality.guardPoise) {
        u.guardPoise = Math.min(u.personality.guardPoise, u.guardPoise + effDt * 11);
      }

      // =====================================================================
      // 1. DEATH STATE: Collapse -> Sumi-e Ink Dissolution -> Stay Defeated
      // =====================================================================
      if (u.state === 'DEATH') {
        u.knockVelX = THREE.MathUtils.damp(u.knockVelX, 0, 7.5, dt);
        u.knockVelZ = THREE.MathUtils.damp(u.knockVelZ, 0, 7.5, dt);
        if (u.knockVelX * u.knockVelX + u.knockVelZ * u.knockVelZ > 0.0004) {
          u.position.x += u.knockVelX * dt;
          u.position.z += u.knockVelZ * dt;
          resolvePlayerCollisions(u.position, u.radius, 1.7, this.colliders);
          u.position.y = walkableSurfaceHeightAt(u.position.x, u.position.z);
          u.root.position.copy(u.position);
        }

        const fallT = THREE.MathUtils.clamp(u.stateTimer / Math.max(0.1, u.stateDuration), 0, 1);
        const easeFall = 1 - Math.pow(1 - fallT, 3);
        u.bodyGroup.rotation.x = -easeFall * 1.48;
        u.bodyGroup.position.y = -easeFall * 0.44;
        u.torso.rotation.x = -easeFall * 0.25;
        u.leftArm.rotation.z = 0.24 + easeFall * 0.72;
        u.rightArm.rotation.z = -0.24 - easeFall * 0.72;

        // Progressive ink dissolution fade after collapse
        const dissolveStart = 0.55;
        const dissolveDur = 0.85;
        if (u.stateTimer >= dissolveStart) {
          if (!u.isDissolving) {
            u.isDissolving = true;
            u.bodyMat.depthWrite = false;
            u.armorMat.depthWrite = false;
            u.sashMat.depthWrite = false;
            u.weaponMat.depthWrite = false;
          }
          const dissolveT = THREE.MathUtils.clamp((u.stateTimer - dissolveStart) / dissolveDur, 0, 1);
          const alpha = 1 - dissolveT;
          u.bodyMat.opacity = alpha;
          u.armorMat.opacity = alpha;
          u.sashMat.opacity = alpha;
          u.weaponMat.opacity = alpha;
          u.shadowMat.opacity = Math.max(0, 0.55 * alpha);

          // Emit dark ink dissolution wisps during fade
          const targetWisps = Math.floor(dissolveT * 4);
          if (targetWisps > u.deathDissolveSpawned) {
            u.deathDissolveSpawned = targetWisps;
            this.spawnShadowInkWisps(u.position, 4, 1.05);
          }
          if (dissolveT >= 1) {
            u.root.visible = false;
          }
        } else {
          u.shadowMat.opacity = Math.max(0.12, 0.65 * (1 - fallT * 0.35));
        }

        // Only respawn automatically when explicit test mode is enabled!
        if (this.config.autoRespawnTestMode) {
          u.respawnTimer -= dt;
          if (u.respawnTimer <= 0) {
            this.reviveUnitAtSpawn(u, idx);
            this.emitEncounterState(true, player.isDead);
          }
        }
        continue;
      }

      const dxToPlayer = playerPos.x - u.position.x;
      const dzToPlayer = playerPos.z - u.position.z;
      const distToPlayer = u.lastDistToPlayer;
      const yawToPlayer = distToPlayer > 0.05 ? Math.atan2(dxToPlayer, dzToPlayer) : u.yaw;
      const distFromSpawn = Math.hypot(u.position.x - u.spawnPos.x, u.position.z - u.spawnPos.z);

      // =====================================================================
      // 2. STAGGER / KNOCKBACK REACTION STATES
      // =====================================================================
      if (u.state === 'STAGGER' || u.state === 'KNOCKBACK') {
        if (u.knockVelX * u.knockVelX + u.knockVelZ * u.knockVelZ > 0.0004) {
          u.position.x += u.knockVelX * dt;
          u.position.z += u.knockVelZ * dt;
          resolvePlayerCollisions(u.position, u.radius, 1.75, this.colliders);
          const damp = u.state === 'KNOCKBACK' ? 7.4 : 12.2;
          u.knockVelX = THREE.MathUtils.damp(u.knockVelX, 0, damp, dt);
          u.knockVelZ = THREE.MathUtils.damp(u.knockVelZ, 0, damp, dt);
        }
        u.velX = 0;
        u.velZ = 0;
        u.smoothedMoveSpeed = THREE.MathUtils.damp(u.smoothedMoveSpeed, 0, 12, dt);
        u.position.y = walkableSurfaceHeightAt(u.position.x, u.position.z);

        if (u.stateTimer >= u.stateDuration) {
          if (canEngagePlayer && distToPlayer <= this.config.leashRadius) {
            this.transitionState(
              u,
              distToPlayer > u.preferredRange + 1.05 ? 'APPROACH' : 'STRAFE'
            );
            // Anti-spam intelligence: after absorbing repeated hits, try a disciplined escape or guard
            if (u.recentHitsTaken >= 2.2 && u.defenseCooldown <= 0 && distToPlayer <= 4.6) {
              const spamRoll = Math.random();
              const escapeChoice: EnemyDefenseMode =
                u.parryCooldown <= 0 && spamRoll < u.personality.parryChanceCombo * 1.4
                  ? 'parry_ready'
                  : u.evadeCooldown <= 0 && spamRoll < 0.58
                    ? Math.random() < u.personality.backStepBias + 0.15
                      ? 'back_step'
                      : 'side_step'
                    : 'block';
              this.beginDefenseMode(u, escapeChoice, playerPos);
            }
          } else {
            this.transitionState(u, 'IDLE', u.idleDwellDuration);
          }
        }
      }

      // =====================================================================
      // 3. IDLE & PATROL STATES (Pre-Detection / Disengaged)
      // =====================================================================
      else if (u.state === 'IDLE') {
        this.moveUnitWithAvoidance(u, 0, 0, dt, playerPos, player.radius);
        if (canEngagePlayer && distToPlayer <= this.config.detectionRadius) {
          this.transitionState(u, 'DETECT_PLAYER');
        } else if (u.stateTimer >= u.stateDuration) {
          this.transitionState(u, 'PATROL');
        }
      } else if (u.state === 'PATROL') {
        if (canEngagePlayer && distToPlayer <= this.config.detectionRadius) {
          this.transitionState(u, 'DETECT_PLAYER');
        } else {
          const wp = u.patrolWaypoints[u.patrolIndex];
          const wdx = wp.x - u.position.x;
          const wdz = wp.z - u.position.z;
          const wDist = Math.hypot(wdx, wdz);
          if (wDist < 0.45) {
            u.patrolIndex = (u.patrolIndex + 1) % u.patrolWaypoints.length;
            this.transitionState(u, 'IDLE', u.idleDwellDuration);
          } else {
            const nx = wdx / wDist;
            const nz = wdz / wDist;
            this.turnUnitToward(u, Math.atan2(nx, nz), 4.6, dt);
            this.moveUnitWithAvoidance(
              u,
              nx * u.moveSpeedPatrol,
              nz * u.moveSpeedPatrol,
              dt,
              playerPos,
              player.radius
            );
          }
        }
      }

      // =====================================================================
      // 4. DETECT_PLAYER ALERT STATE
      // =====================================================================
      else if (u.state === 'DETECT_PLAYER') {
        this.turnUnitToward(u, yawToPlayer, 9.5, dt);
        this.moveUnitWithAvoidance(u, 0, 0, dt, playerPos, player.radius);
        if (!canEngagePlayer || distToPlayer > this.config.leashRadius) {
          this.transitionState(u, 'PATROL');
        } else if (u.stateTimer >= u.stateDuration) {
          this.transitionState(
            u,
            distToPlayer > u.preferredRange + 0.9 ? 'APPROACH' : 'STRAFE'
          );
        }
      }

      // =====================================================================
      // 5. APPROACH & STRAFE COMBAT POSITIONING + GROUP COORDINATION
      // =====================================================================
      else if (u.state === 'APPROACH' || u.state === 'STRAFE') {
        if (!canEngagePlayer || distToPlayer > this.config.leashRadius || distFromSpawn > 26) {
          u.patrolIndex = 0; // Return smoothly toward home courtyard post
          this.transitionState(u, 'PATROL');
        } else {
          this.turnUnitToward(u, yawToPlayer, 7.2, dt);

          // Tick active pending reaction delay (human-like imperfection)
          if (u.defenseMode === 'none' && u.pendingReactionMode !== 'none') {
            u.pendingReactionDelay -= effDt;
            if (u.pendingReactionDelay <= 0) {
              const mode = u.pendingReactionMode;
              u.pendingReactionMode = 'none';
              u.pendingReactionDelay = 0;
              if (distToPlayer <= 6.2) {
                this.beginDefenseMode(u, mode, playerPos);
              }
            }
          } else if (u.defenseMode === 'none') {
            this.evaluateIncomingPlayerThreat(u, player, distToPlayer, yawToPlayer);
          }

          // Execute active defensive sub-state (Block / Parry Stance / Side-Step / Back-Step / Recovery)
          if (u.defenseMode !== 'none') {
            u.defenseTimer += effDt;
            if (u.knockVelX * u.knockVelX + u.knockVelZ * u.knockVelZ > 0.0004) {
              u.position.x += u.knockVelX * dt;
              u.position.z += u.knockVelZ * dt;
              resolvePlayerCollisions(u.position, u.radius, 1.75, this.colliders);
              u.knockVelX = THREE.MathUtils.damp(u.knockVelX, 0, 10.5, dt);
              u.knockVelZ = THREE.MathUtils.damp(u.knockVelZ, 0, 10.5, dt);
            }

            const dNorm = THREE.MathUtils.clamp(u.defenseTimer / Math.max(0.05, u.defenseDuration), 0, 1);
            if (u.defenseMode === 'block' || u.defenseMode === 'parry_ready') {
              this.moveUnitWithAvoidance(u, 0, 0, dt, playerPos, player.radius);
              this.turnUnitToward(u, yawToPlayer, 10.5, dt);
              if (u.defenseTimer >= u.defenseDuration) {
                if (u.defenseMode === 'block') {
                  u.defenseMode = 'none';
                  u.defenseTimer = 0;
                  this.tryTriggerCounterattack(u, distToPlayer);
                } else {
                  // Baited parry whiff -> fair punish recovery window!
                  u.defenseMode = 'parry_recover';
                  u.defenseTimer = 0;
                  u.defenseDuration = u.personality.parryRecoverDuration;
                }
              }
            } else if (u.defenseMode === 'side_step' || u.defenseMode === 'back_step') {
              const stepEnv = Math.pow(Math.sin(dNorm * Math.PI), 0.72);
              const stepSpd = u.defenseMode === 'back_step' ? 8.8 : 9.4;
              this.moveUnitWithAvoidance(
                u,
                u.evadeDirX * stepSpd * stepEnv,
                u.evadeDirZ * stepSpd * stepEnv,
                dt,
                playerPos,
                player.radius
              );
              this.turnUnitToward(u, yawToPlayer, 9.5, dt);
              if (u.defenseTimer >= u.defenseDuration) {
                u.defenseMode = 'evade_recover';
                u.defenseTimer = 0;
                u.defenseDuration = u.personality.evadeRecoverDuration;
              }
            } else if (u.defenseMode === 'parry_recover' || u.defenseMode === 'evade_recover') {
              this.moveUnitWithAvoidance(u, 0, 0, dt, playerPos, player.radius);
              if (u.defenseTimer >= u.defenseDuration) {
                const wasEvade = u.defenseMode === 'evade_recover';
                u.defenseMode = 'none';
                u.defenseTimer = 0;
                if (wasEvade) {
                  this.tryTriggerCounterattack(u, distToPlayer);
                }
              }
            }
          } else {

          // Check whether this enemy may initiate an attack under group coordination rules
          const effectiveMaxAttackers =
            this.maxSimultaneousAttackersOverride ?? this.config.maxSimultaneousAttackers;
          const forceSimultaneous =
            this.maxSimultaneousAttackersOverride !== null && this.maxSimultaneousAttackersOverride >= 3;
          const activeAttackers = this.countActiveAttackers();
          const canClaimSlot =
            activeAttackers < effectiveMaxAttackers &&
            (forceSimultaneous || this.globalAttackCooldown <= 0) &&
            u.attackCooldown <= 0;

          if (canClaimSlot) {
            // Avoid having the same enemy monopolize every attack when another ally is ready and nearby
            let yieldToOtherReady = false;
            if (!forceSimultaneous && u.id === this.lastAttackerId) {
              for (let j = 0; j < this.units.length; j++) {
                const other = this.units[j];
                if (
                  other !== u &&
                  other.activated &&
                  other.state !== 'DEATH' &&
                  (other.state === 'STRAFE' || other.state === 'APPROACH') &&
                  other.attackCooldown <= 0 &&
                  other.lastDistToPlayer <= 4.35
                ) {
                  yieldToOtherReady = true;
                  break;
                }
              }
            }

            if (!yieldToOtherReady) {
              const chosenAttack = this.chooseAttackPattern(u, distToPlayer);
              if (chosenAttack) {
                this.transitionState(u, 'ATTACK_WINDUP', 0, chosenAttack);
              }
            }
          }

          if (u.state === 'APPROACH' || u.state === 'STRAFE') {
            // Determine flank offset angle so multiple enemies circle and spread naturally
            const flankAngle = idx === 0 ? 0 : idx === 1 ? -0.92 : 0.92;
            const desiredDist =
              activeAttackers >= effectiveMaxAttackers
                ? u.preferredRange + 0.85
                : u.preferredRange;

            // Desired world-space anchor around the player
            const fromPlayerYaw = Math.atan2(u.position.x - playerPos.x, u.position.z - playerPos.z);
            const targetOrbitYaw = fromPlayerYaw + flankAngle * 0.25;
            const anchorX = playerPos.x + Math.sin(targetOrbitYaw) * desiredDist;
            const anchorZ = playerPos.z + Math.cos(targetOrbitYaw) * desiredDist;

            if (u.state === 'APPROACH') {
              const adx = anchorX - u.position.x;
              const adz = anchorZ - u.position.z;
              const aDist = Math.hypot(adx, adz);

              if (distToPlayer <= desiredDist + 0.55) {
                this.transitionState(u, 'STRAFE');
              } else if (aDist > 0.1) {
                const nx = adx / aDist;
                const nz = adz / aDist;
                this.moveUnitWithAvoidance(
                  u,
                  nx * u.moveSpeedApproach,
                  nz * u.moveSpeedApproach,
                  dt,
                  playerPos,
                  player.radius
                );
              }
            } else {
              // STRAFE: circle smoothly, maintain combat distance, back off if crowded
              u.strafeFlipTimer -= dt;
              if (u.strafeFlipTimer <= 0) {
                u.strafeDir = u.strafeDir === 1 ? -1 : 1;
                u.strafeFlipTimer = 2.1 + ((idx + 1) % 3) * 0.85;
              }

              if (distToPlayer > desiredDist + 1.45) {
                this.transitionState(u, 'APPROACH');
              } else {
                const toPlayerX = distToPlayer > 0.05 ? dxToPlayer / distToPlayer : 0;
                const toPlayerZ = distToPlayer > 0.05 ? dzToPlayer / distToPlayer : 1;
                const tangentX = -toPlayerZ * u.strafeDir;
                const tangentZ = toPlayerX * u.strafeDir;

                // Radial spring to keep cleanly in preferred combat band
                let radialFactor = 0;
                if (distToPlayer < desiredDist - 0.55) {
                  radialFactor = -0.85; // Step back smoothly if too close
                } else if (distToPlayer > desiredDist + 0.45) {
                  radialFactor = 0.65; // Drift inward smoothly
                }

                const mvX = tangentX * u.moveSpeedStrafe + toPlayerX * radialFactor * 1.9;
                const mvZ = tangentZ * u.moveSpeedStrafe + toPlayerZ * radialFactor * 1.9;
                this.moveUnitWithAvoidance(u, mvX, mvZ, dt, playerPos, player.radius);
              }
            }
          }
          }
        }
      }

      // =====================================================================
      // 6. ATTACK_WINDUP (Readable Telegraph — Zero Damage Dealt Here!)
      // =====================================================================
      else if (u.state === 'ATTACK_WINDUP') {
        const spec = u.activeAttack ? ENEMY_ATTACK_SPECS[u.activeAttack] : null;
        if (!spec || !canEngagePlayer) {
          this.transitionState(u, 'STRAFE');
        } else {
          const windupDur = Math.max(0.05, u.stateDuration || spec.windupDuration);
          const normT = THREE.MathUtils.clamp(u.stateTimer / windupDur, 0, 1);
          // Track player during early telegraph (first 58%), then lock heading so dodges cleanly evade!
          if (normT < 0.58) {
            this.turnUnitToward(u, yawToPlayer, 8.5, dt);
          }

          // Plant feet during windup anticipation (damps prior strafe velocity cleanly without stepping backward)
          this.moveUnitWithAvoidance(
            u,
            0,
            0,
            dt,
            playerPos,
            player.radius
          );

          // Update diegetic ground telegraph visibility & intensity
          this.updateTelegraphVisual(u, spec, normT, true);

          if (u.stateTimer >= windupDur) {
            this.transitionState(u, 'ATTACK');
          }
        }
      }

      // =====================================================================
      // 7. ATTACK (Active Execution + Strictly Gated Hit Collision)
      // =====================================================================
      else if (u.state === 'ATTACK') {
        const spec = u.activeAttack ? ENEMY_ATTACK_SPECS[u.activeAttack] : null;
        if (!spec) {
          this.transitionState(u, 'ATTACK_RECOVERY');
        } else {
          const normT = THREE.MathUtils.clamp(u.stateTimer / Math.max(0.05, spec.attackDuration), 0, 1);

          if (!u.attackAudioFired) {
            u.attackAudioFired = true;
            this.callbacks?.onAudio?.({
              kind: 'enemy_attack',
              intensity: spec.heavy ? 1.0 : 0.85,
            });
            _wispOrigin.set(
              u.position.x + Math.sin(u.yaw) * 0.75,
              u.position.y + 0.9,
              u.position.z + Math.cos(u.yaw) * 0.75
            );
            this.spawnShadowInkWisps(_wispOrigin, spec.heavy ? 6 : 4, 0.72);
          }

          // Forward lunge burst peaking during active strike frames
          const lungeEnv = Math.sin(normT * Math.PI);
          const fwdX = Math.sin(u.yaw);
          const fwdZ = Math.cos(u.yaw);
          // Avoid sliding past player during close strikes
          const lungeScale =
            distToPlayer < 1.35 && spec.kind !== 'forward_lunge' ? 0.25 : 1.0;
          const speed = spec.lungeSpeed * lungeEnv * lungeScale;
          this.moveUnitWithAvoidance(
            u,
            fwdX * speed,
            fwdZ * speed,
            dt,
            playerPos,
            player.radius,
            true
          );

          // Fade telegraph out sharply across strike execution
          this.updateTelegraphVisual(u, spec, 1 - normT, false);

          // Hit detection ONLY inside the valid active window!
          const [hitStart, hitEnd] = spec.activeHitWindow;
          if (normT >= hitStart && normT <= hitEnd) {
            this.evaluateEnemyAttackHit(u, spec, player);
          }

          if (u.stateTimer >= spec.attackDuration) {
            this.transitionState(u, 'ATTACK_RECOVERY');
          }
        }
      }

      // =====================================================================
      // 8. ATTACK_RECOVERY (Vulnerable Follow-Through Opening)
      // =====================================================================
      else if (u.state === 'ATTACK_RECOVERY') {
        this.moveUnitWithAvoidance(u, 0, 0, dt, playerPos, player.radius);
        // Slowly resume facing player in second half of recovery
        if (u.stateTimer > u.stateDuration * 0.5 && canEngagePlayer) {
          this.turnUnitToward(u, yawToPlayer, 3.8, dt);
        }
        if (u.stateTimer >= u.stateDuration) {
          if (canEngagePlayer && distToPlayer <= this.config.leashRadius) {
            this.transitionState(
              u,
              distToPlayer > u.preferredRange + 1.0 ? 'APPROACH' : 'STRAFE'
            );
          } else {
            this.transitionState(u, 'IDLE', u.idleDwellDuration);
          }
        }
      }
    }

    // Apply soft enemy-to-enemy separation after individual updates
    this.resolveEnemySeparation(dt);

    // Finalize transforms, emissives, articulated procedural animation, & HP billboard
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.activated || u.state === 'DEATH') continue;

      u.position.y = walkableSurfaceHeightAt(u.position.x, u.position.z);
      u.root.position.copy(u.position);
      u.root.rotation.y = u.yaw;

      this.updateUnitMaterialsAndPose(u, dt, elapsed);

      if (u.hpBarGroup.visible) {
        u.hpBarGroup.lookAt(cameraPos);
      }
    }

    this.updateInkPools(dt, elapsed);
    this.updateSparks(dt);
    this.updateInkWisps(dt);
    this.emitEncounterState(false, player.isDead);
  }

  /**
   * Drives a Shadow-Oni's cinematic rise out of its cursed sumi-e ink pool.
   * Once fully risen and grounded, cleanly hands off to the existing DETECT_PLAYER state.
   */
  private updateUnitEmergence(
    u: ShadowEnemyUnit,
    dt: number,
    playerPos: THREE.Vector3
  ): void {
    if (u.emergeDelay > 0) {
      u.emergeDelay = Math.max(0, u.emergeDelay - dt);
      if (u.emergeDelay <= 0) {
        this.spawnGroundInkWisps(u.emergePoolPos, 3, 0.85);
      }
      u.root.visible = false;
      return;
    }

    u.emergeTimer += dt;
    const t = THREE.MathUtils.clamp(u.emergeTimer / Math.max(0.2, u.emergeDuration), 0, 1);

    // Subtle rising ink wisps spread across the awakening window
    const targetBursts = Math.floor(t * 3.0);
    if (targetBursts > u.emergeWispsSpawned && t < 0.85) {
      u.emergeWispsSpawned = targetBursts;
      this.spawnGroundInkWisps(u.emergePoolPos, 3, 0.72 + t * 0.45);
    }

    // Face the player smoothly while rising from the ink
    const dx = playerPos.x - u.position.x;
    const dz = playerPos.z - u.position.z;
    if (dx * dx + dz * dz > 0.04) {
      const targetYaw = Math.atan2(dx, dz);
      this.turnUnitToward(u, targetYaw, 6.5, dt);
    }
    u.root.position.copy(u.position);
    u.root.rotation.y = u.yaw;

    // Remain hidden for the first sliver while the dark ink stain spreads open
    if (t < 0.08) {
      u.root.visible = false;
      return;
    }
    u.root.visible = true;

    if (!u.emergeAudioFired && t >= 0.24) {
      u.emergeAudioFired = true;
      this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 0.48 });
    }

    const riseNorm = THREE.MathUtils.clamp((t - 0.08) / 0.78, 0, 1);
    const easeOut = 1 - Math.pow(1 - riseNorm, 3);
    const alpha = THREE.MathUtils.clamp(riseNorm * 1.18, 0, 1);
    const settle = THREE.MathUtils.clamp((t - 0.68) / 0.32, 0, 1);
    const easeSettle = settle * settle * (3 - 2 * settle);

    // Rise smoothly from below the ground plane into grounded combat stance
    u.bodyGroup.position.y = THREE.MathUtils.lerp(-1.78, 0, easeOut);
    u.bodyGroup.rotation.x = THREE.MathUtils.lerp(0.28, 0.08, easeSettle);
    u.torso.rotation.x = THREE.MathUtils.lerp(0.62, 0.14, easeSettle);
    u.torso.rotation.y = Math.sin(riseNorm * Math.PI) * (u.emergeSeed > 2 ? 0.16 : -0.16);
    u.torso.rotation.z = 0;

    // Head bows into the pool, then wrenches up to lock onto the samurai
    u.head.rotation.x = THREE.MathUtils.lerp(0.48, -0.06, easeSettle);
    u.head.rotation.y = 0;

    // Arms claw upward out of the ink carrying weapons aloft, then settle into menacing guard
    u.leftArm.rotation.x = THREE.MathUtils.lerp(-1.68, -0.32, easeSettle);
    u.leftArm.rotation.z = THREE.MathUtils.lerp(0.48, 0.24, easeSettle);
    u.rightArm.rotation.x = THREE.MathUtils.lerp(-1.58, -0.28, easeSettle);
    u.rightArm.rotation.z = THREE.MathUtils.lerp(-0.48, -0.24, easeSettle);
    if (u.rightWeaponPivot) {
      u.rightWeaponPivot.rotation.set(
        THREE.MathUtils.lerp(0.65, -0.2, easeSettle),
        THREE.MathUtils.lerp(0.2, 0, easeSettle),
        0
      );
    }
    if (u.leftWeaponPivot) {
      u.leftWeaponPivot.rotation.set(
        THREE.MathUtils.lerp(0.55, -0.28, easeSettle),
        THREE.MathUtils.lerp(-0.2, 0.25, easeSettle),
        THREE.MathUtils.lerp(0, 0.2, easeSettle)
      );
    }

    // Legs straighten from tucked emergence kneel to wide stance
    u.leftLeg.rotation.x = THREE.MathUtils.lerp(-0.34, -0.08, easeSettle);
    u.rightLeg.rotation.x = THREE.MathUtils.lerp(0.32, 0.08, easeSettle);

    // Opacity & depthWrite (transparent stays true permanently -> zero shader recompiles!)
    const solidReady = t >= 0.88;
    u.bodyMat.depthWrite = solidReady;
    u.armorMat.depthWrite = solidReady;
    u.sashMat.depthWrite = solidReady;
    u.weaponMat.depthWrite = solidReady;
    u.bodyMat.opacity = solidReady ? 1 : alpha;
    u.armorMat.opacity = solidReady ? 1 : alpha;
    u.sashMat.opacity = solidReady ? 1 : alpha;
    u.weaponMat.opacity = solidReady ? 1 : alpha;

    // Subtle crimson spiritual energy glow fading cleanly to standard base emissive
    const crimsonPulse = Math.sin(riseNorm * Math.PI) * 0.75;
    u.bodyMat.emissive.copy(_baseEmissive).lerp(_emergeCrimsonEmissive, crimsonPulse);
    u.bodyMat.emissiveIntensity = 0.2 + crimsonPulse * 0.85;
    u.armorMat.emissive.copy(_baseEmissive).lerp(_emergeCrimsonEmissive, crimsonPulse * 0.9);
    u.armorMat.emissiveIntensity = 0.2 + crimsonPulse * 0.95;
    u.weaponMat.emissive.copy(_baseEmissive).lerp(_emergeCrimsonEmissive, crimsonPulse * 0.85);
    u.weaponMat.emissiveIntensity = 0.18 + crimsonPulse * 0.85;
    u.eyeMat.color.copy(_emergeDarkEyeColor).lerp(_baseEyeColor, THREE.MathUtils.clamp((t - 0.18) / 0.55, 0, 1));
    u.emissiveNeutral = false;

    // Contact shadow grows into place under the rising silhouette
    u.shadowMesh.scale.setScalar(THREE.MathUtils.lerp(0.24, 1.0, easeOut));
    u.shadowMat.opacity = 0.65 * easeOut;

    if (t >= 1) {
      u.emerging = false;
      u.emergeTimer = 0;
      u.lockTarget.active = true;
      u.bodyGroup.position.y = 0;
      u.bodyMat.depthWrite = true;
      u.armorMat.depthWrite = true;
      u.sashMat.depthWrite = true;
      u.weaponMat.depthWrite = true;
      u.bodyMat.opacity = 1;
      u.armorMat.opacity = 1;
      u.sashMat.opacity = 1;
      u.weaponMat.opacity = 1;
      u.bodyMat.emissive.copy(_baseEmissive);
      u.bodyMat.emissiveIntensity = 0.2;
      u.armorMat.emissive.copy(_baseEmissive);
      u.armorMat.emissiveIntensity = 0.2;
      u.weaponMat.emissive.copy(_baseEmissive);
      u.weaponMat.emissiveIntensity = 0.18;
      u.eyeMat.color.copy(_baseEyeColor);
      u.emissiveNeutral = true;
      u.shadowMesh.scale.setScalar(1);
      u.shadowMat.opacity = 0.65;
      // Hand off cleanly into existing detection & Phase 13C combat AI (silent: breach cue already played)
      this.transitionState(u, 'DETECT_PLAYER', 0, null, true);
    }
  }

  /** Animates the single shared InstancedMesh of ground ink pools; hides completely when idle (0 draw calls). */
  private updateInkPools(dt: number, elapsed: number): void {
    let anyActive = false;
    let dirty = false;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.emergePoolTimer <= 0) {
        if (this.inkPoolProgressArr[i] !== 0) {
          this.inkPoolProgressArr[i] = 0;
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          this.inkPoolInst.setMatrixAt(i, _dummy.matrix);
          dirty = true;
        }
        continue;
      }

      dirty = true;
      u.emergePoolTimer += dt;
      const p = u.emergePoolTimer / Math.max(0.2, u.emergePoolDuration);
      if (p >= 1) {
        u.emergePoolTimer = 0;
        this.inkPoolProgressArr[i] = 0;
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.inkPoolInst.setMatrixAt(i, _dummy.matrix);
      } else {
        anyActive = true;
        this.inkPoolProgressArr[i] = p;
        _dummy.position.set(u.emergePoolPos.x, u.emergePoolPos.y + 0.022, u.emergePoolPos.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(1.0);
        _dummy.updateMatrix();
        this.inkPoolInst.setMatrixAt(i, _dummy.matrix);
      }
    }

    if (anyActive) {
      this.inkPoolMat.uniforms.uTime.value = elapsed;
    }
    if (dirty) {
      this.inkPoolProgressAttr.needsUpdate = true;
      this.inkPoolInst.instanceMatrix.needsUpdate = true;
    }
    if (anyActive !== this.inkPoolWasActive) {
      this.inkPoolWasActive = anyActive;
      this.inkPoolInst.visible = anyActive;
    }
  }

  private updateTelegraphVisual(
    u: ShadowEnemyUnit,
    spec: EnemyAttackSpec,
    intensity: number,
    isWindup: boolean
  ): void {
    const isLunge = spec.kind === 'forward_lunge';
    const pulse = isWindup ? 0.42 + intensity * 0.58 : intensity * 0.55;
    const targetColor = spec.heavy ? _telegraphHeavyColor : _telegraphLightColor;

    if (isLunge) {
      u.telegraphArcMesh.visible = false;
      u.telegraphLungeMesh.visible = pulse > 0.04;
      const mat = u.telegraphLungeMesh.material as THREE.MeshBasicMaterial;
      mat.color.copy(targetColor);
      mat.opacity = THREE.MathUtils.clamp(pulse * 0.68, 0, 0.72);
      const scaleZ = 0.75 + (isWindup ? intensity * 0.35 : 0.35);
      u.telegraphLungeMesh.scale.set(1.0, 1, scaleZ);
    } else {
      u.telegraphLungeMesh.visible = false;
      u.telegraphArcMesh.visible = pulse > 0.04;
      u.telegraphMat.color.copy(targetColor);
      u.telegraphMat.opacity = THREE.MathUtils.clamp(pulse * (spec.heavy ? 0.74 : 0.6), 0, 0.76);
      const s = (spec.hitReach / 2.25) * (isWindup ? 0.82 + intensity * 0.22 : 1.04);
      u.telegraphArcMesh.scale.set(s, 1, s);
    }
  }

  private updateUnitMaterialsAndPose(u: ShadowEnemyUnit, dt: number, elapsed: number): void {
    // 1. Emissive feedback: hit-flash overrides windup telegraph flare
    if (u.hitFlashTimer > 0) {
      u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
      const flashT = u.hitFlashTimer / (u.hitHeavy ? 0.16 : 0.11);
      const targetCol = u.hitHeavy ? _hitEmissiveHeavy : _hitEmissiveLight;
      u.bodyMat.emissive.copy(_baseEmissive).lerp(targetCol, flashT);
      u.bodyMat.emissiveIntensity = 0.2 + flashT * (u.hitHeavy ? 1.85 : 1.15);
      u.armorMat.emissive.copy(_baseEmissive).lerp(targetCol, flashT);
      u.armorMat.emissiveIntensity = 0.2 + flashT * (u.hitHeavy ? 2.1 : 1.25);
      u.weaponMat.emissive.copy(_baseEmissive).lerp(targetCol, flashT);
      u.weaponMat.emissiveIntensity = 0.18 + flashT * (u.hitHeavy ? 1.9 : 1.15);
      u.eyeMat.color.copy(_baseEyeColor).lerp(_hitEyeColor, flashT);
      u.emissiveNeutral = false;
    } else if (u.state === 'ATTACK_WINDUP' && u.activeAttack) {
      const spec = ENEMY_ATTACK_SPECS[u.activeAttack];
      const windupDur = Math.max(0.05, u.stateDuration || spec.windupDuration);
      const t = THREE.MathUtils.clamp(u.stateTimer / windupDur, 0, 1);
      const flareCol = spec.heavy ? _windupEmissiveHeavy : _windupEmissiveLight;
      u.bodyMat.emissive.copy(_baseEmissive).lerp(flareCol, t * 0.72);
      u.bodyMat.emissiveIntensity = 0.25 + t * (spec.heavy ? 1.35 : 0.85);
      u.armorMat.emissive.copy(_baseEmissive).lerp(flareCol, t * 0.85);
      u.armorMat.emissiveIntensity = 0.25 + t * (spec.heavy ? 1.65 : 1.05);
      u.weaponMat.emissive.copy(_baseEmissive).lerp(flareCol, t * 0.92);
      u.weaponMat.emissiveIntensity = 0.22 + t * (spec.heavy ? 1.75 : 1.18);
      u.eyeMat.color.copy(_baseEyeColor).lerp(_windupEyeColor, t);
      u.emissiveNeutral = false;
    } else if (u.defenseMode === 'parry_ready') {
      const glint = 0.72 + Math.sin(elapsed * 26 + u.breathPhase) * 0.22;
      u.bodyMat.emissive.copy(_baseEmissive).lerp(_parryEmissive, 0.78);
      u.bodyMat.emissiveIntensity = glint * 0.95;
      u.armorMat.emissive.copy(_baseEmissive).lerp(_parryEmissive, 0.96);
      u.armorMat.emissiveIntensity = glint * 1.45;
      u.weaponMat.emissive.copy(_baseEmissive).lerp(_parryEmissive, 1.0);
      u.weaponMat.emissiveIntensity = glint * 1.85;
      u.eyeMat.color.copy(_parryEyeColor);
      u.emissiveNeutral = false;
    } else if (u.defenseMode === 'block') {
      u.bodyMat.emissive.copy(_baseEmissive).lerp(_blockEmissive, 0.58);
      u.bodyMat.emissiveIntensity = 0.54;
      u.armorMat.emissive.copy(_baseEmissive).lerp(_blockEmissive, 0.85);
      u.armorMat.emissiveIntensity = 0.82;
      u.weaponMat.emissive.copy(_baseEmissive).lerp(_blockEmissive, 0.9);
      u.weaponMat.emissiveIntensity = 0.92;
      u.eyeMat.color.copy(_blockEyeColor);
      u.emissiveNeutral = false;
    } else if (u.state === 'DETECT_PLAYER') {
      const t = Math.sin(THREE.MathUtils.clamp(u.stateTimer / 0.42, 0, 1) * Math.PI);
      u.bodyMat.emissive.copy(_baseEmissive).lerp(_windupEmissiveLight, t * 0.45);
      u.bodyMat.emissiveIntensity = 0.2 + t * 0.6;
      u.armorMat.emissive.copy(_baseEmissive).lerp(_windupEmissiveLight, t * 0.5);
      u.armorMat.emissiveIntensity = 0.2 + t * 0.75;
      u.weaponMat.emissive.copy(_baseEmissive).lerp(_windupEmissiveLight, t * 0.6);
      u.weaponMat.emissiveIntensity = 0.18 + t * 0.82;
      u.eyeMat.color.copy(_baseEyeColor).lerp(_windupEyeColor, t * 0.7);
      u.emissiveNeutral = false;
    } else if (u.freezeTimer > 0) {
      u.bodyMat.emissive.copy(_freezeEmissive);
      u.bodyMat.emissiveIntensity = 0.92;
      u.armorMat.emissive.copy(_freezeEmissive);
      u.armorMat.emissiveIntensity = 1.05;
      u.weaponMat.emissive.copy(_freezeEmissive);
      u.weaponMat.emissiveIntensity = 1.1;
      u.eyeMat.color.copy(_freezeEmissive);
      u.emissiveNeutral = false;
    } else if (u.frostSlowTimer > 0) {
      u.bodyMat.emissive.copy(_frostEmissive);
      u.bodyMat.emissiveIntensity = 0.56;
      u.armorMat.emissive.copy(_frostEmissive);
      u.armorMat.emissiveIntensity = 0.68;
      u.weaponMat.emissive.copy(_frostEmissive);
      u.weaponMat.emissiveIntensity = 0.72;
      u.emissiveNeutral = false;
    } else if (u.burnTimer > 0) {
      const flicker = 0.45 + Math.sin(elapsed * 18 + u.breathPhase) * 0.2;
      u.bodyMat.emissive.copy(_burnEmissive);
      u.bodyMat.emissiveIntensity = flicker;
      u.armorMat.emissive.copy(_burnEmissive);
      u.armorMat.emissiveIntensity = flicker * 1.15;
      u.weaponMat.emissive.copy(_burnEmissive);
      u.weaponMat.emissiveIntensity = flicker * 1.2;
      u.emissiveNeutral = false;
    } else if (!u.emissiveNeutral) {
      u.bodyMat.emissive.copy(_baseEmissive);
      u.bodyMat.emissiveIntensity = 0.2;
      u.armorMat.emissive.copy(_baseEmissive);
      u.armorMat.emissiveIntensity = 0.2;
      u.weaponMat.emissive.copy(_baseEmissive);
      u.weaponMat.emissiveIntensity = 0.18;
      u.eyeMat.color.copy(_baseEyeColor);
      u.emissiveNeutral = true;
    }

    // 2. Articulated skeletal animation per AI state
    const breath = Math.sin(elapsed * 2.1 + u.breathPhase);
    const isBladed = u.personality.id !== 'sentinel';
    const isDual = u.personality.id === 'acolyte';
    const rW = u.rightWeaponPivot;
    const lW = u.leftWeaponPivot;

    if (u.state === 'STAGGER' || u.state === 'KNOCKBACK') {
      const p = THREE.MathUtils.clamp(u.stateTimer / Math.max(0.05, u.stateDuration), 0, 1);
      const recoil = Math.sin(Math.pow(p, 0.55) * Math.PI);
      const amp = u.state === 'KNOCKBACK' ? 1.52 : 0.96;

      u.bodyGroup.position.y = -recoil * (u.state === 'KNOCKBACK' ? 0.14 : 0.06);
      u.bodyGroup.rotation.x = THREE.MathUtils.damp(
        u.bodyGroup.rotation.x,
        -recoil * 0.3 * amp,
        22,
        dt
      );
      u.torso.rotation.x = -recoil * 0.42 * amp;
      u.torso.rotation.y = recoil * u.hitDirLocalX * 0.68 * amp;
      u.torso.rotation.z = -recoil * u.hitDirLocalX * 0.26 * amp;
      u.head.rotation.x = -recoil * 0.55 * amp;
      u.head.rotation.y = recoil * u.hitDirLocalX * 0.52 * amp;
      u.leftArm.rotation.x = -0.35 - recoil * 0.72 * amp;
      u.leftArm.rotation.z = 0.22 + recoil * 0.65 * amp;
      u.rightArm.rotation.x = -0.35 - recoil * 0.72 * amp;
      u.rightArm.rotation.z = -0.22 - recoil * 0.65 * amp;
      u.leftLeg.rotation.x = -recoil * 0.28 * amp;
      u.rightLeg.rotation.x = recoil * 0.2 * amp;
      if (rW) {
        rW.rotation.set(
          THREE.MathUtils.damp(rW.rotation.x, 0.18 + recoil * 0.34, 16, dt),
          THREE.MathUtils.damp(rW.rotation.y, -0.18 * recoil, 16, dt),
          THREE.MathUtils.damp(rW.rotation.z, -0.38 * recoil, 16, dt)
        );
      }
      if (lW) {
        lW.rotation.set(
          THREE.MathUtils.damp(lW.rotation.x, 0.15 + recoil * 0.32, 16, dt),
          THREE.MathUtils.damp(lW.rotation.y, 0.22 * recoil, 16, dt),
          THREE.MathUtils.damp(lW.rotation.z, 0.38 * recoil, 16, dt)
        );
      }
      return;
    }

    if (u.state === 'ATTACK_WINDUP' && u.activeAttack) {
      const spec = ENEMY_ATTACK_SPECS[u.activeAttack];
      const windupDur = Math.max(0.05, u.stateDuration || spec.windupDuration);
      const p = THREE.MathUtils.clamp(u.stateTimer / windupDur, 0, 1);
      const ease = 1 - Math.pow(1 - p, 2);

      if (u.activeAttack === 'horizontal_slash') {
        // Coil weapon far out-right, twist torso open for a wide sweeping cleave
        u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, -0.06 * ease, 14, dt);
        u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, 0.12, 12, dt);
        u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, 0.16, 12, dt);
        u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, -0.88 * ease, 12, dt);
        u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, -0.14 * ease, 12, dt);
        u.head.rotation.y = THREE.MathUtils.damp(u.head.rotation.y, 0.56 * ease, 12, dt);
        u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -1.28 * ease, 14, dt);
        u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -1.22 * ease, 14, dt);
        u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, isDual ? -0.92 * ease : -0.52, 12, dt);
        u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, isDual ? 0.68 * ease : 0.42, 12, dt);
        u.leftLeg.rotation.x = THREE.MathUtils.damp(u.leftLeg.rotation.x, -0.22 * ease, 12, dt);
        u.rightLeg.rotation.x = THREE.MathUtils.damp(u.rightLeg.rotation.x, 0.24 * ease, 12, dt);
        if (rW) {
          rW.rotation.set(
            THREE.MathUtils.damp(rW.rotation.x, 0.96 * ease, 14, dt),
            THREE.MathUtils.damp(rW.rotation.y, -0.22 * ease, 14, dt),
            THREE.MathUtils.damp(rW.rotation.z, (isBladed ? 1.25 : 0.0) * ease, 14, dt)
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.damp(lW.rotation.x, -0.18, 14, dt),
            THREE.MathUtils.damp(lW.rotation.y, 0.42 * ease, 14, dt),
            THREE.MathUtils.damp(lW.rotation.z, 0.35 * ease, 14, dt)
          );
        }
      } else if (u.activeAttack === 'heavy_overhead') {
        // Planted feet with restrained upper-body coil; hoist weapon high overhead
        u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, 0.03 * ease, 12, dt);
        u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, -0.06 * ease, 12, dt);
        u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, -0.16 * ease, 12, dt);
        u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, 0, 12, dt);
        u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, 0, 12, dt);
        u.head.rotation.x = THREE.MathUtils.damp(u.head.rotation.x, -0.18 * ease, 12, dt);
        u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, -2.42 * ease, 13, dt);
        u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, 0.30 * ease, 13, dt);
        u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -2.45 * ease, 13, dt);
        u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -0.30 * ease, 13, dt);
        u.leftLeg.rotation.x = THREE.MathUtils.damp(u.leftLeg.rotation.x, -0.18 * ease, 12, dt);
        u.rightLeg.rotation.x = THREE.MathUtils.damp(u.rightLeg.rotation.x, 0.18 * ease, 12, dt);
        if (rW) {
          rW.rotation.set(
            THREE.MathUtils.damp(rW.rotation.x, 0.28 * ease, 13, dt),
            THREE.MathUtils.damp(rW.rotation.y, 0, 13, dt),
            THREE.MathUtils.damp(rW.rotation.z, 0, 13, dt)
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.damp(lW.rotation.x, 0.28 * ease, 13, dt),
            THREE.MathUtils.damp(lW.rotation.y, 0, 13, dt),
            THREE.MathUtils.damp(lW.rotation.z, 0, 13, dt)
          );
        }
      } else {
        // forward_lunge: low predatory coil forward with weapon tucked pointing forward-down ready to pierce
        u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, -0.20 * ease, 14, dt);
        u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, 0.32 * ease, 14, dt);
        u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, 0.38 * ease, 14, dt);
        u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, -0.28 * ease, 12, dt);
        u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, 0, 12, dt);
        u.head.rotation.x = THREE.MathUtils.damp(u.head.rotation.x, -0.40 * ease, 14, dt);
        u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, 0.42 * ease, 14, dt);
        u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, 0.48 * ease, 14, dt);
        u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, 0.48 * ease, 14, dt);
        u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -0.48 * ease, 14, dt);
        u.leftLeg.rotation.x = THREE.MathUtils.damp(u.leftLeg.rotation.x, -0.42 * ease, 14, dt);
        u.rightLeg.rotation.x = THREE.MathUtils.damp(u.rightLeg.rotation.x, 0.38 * ease, 14, dt);
        if (rW) {
          rW.rotation.set(
            THREE.MathUtils.damp(rW.rotation.x, -0.65 * ease, 14, dt),
            THREE.MathUtils.damp(rW.rotation.y, 0.12 * ease, 14, dt),
            THREE.MathUtils.damp(rW.rotation.z, 0, 14, dt)
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.damp(lW.rotation.x, -0.58 * ease, 14, dt),
            THREE.MathUtils.damp(lW.rotation.y, -0.14 * ease, 14, dt),
            THREE.MathUtils.damp(lW.rotation.z, 0, 14, dt)
          );
        }
      }
      return;
    }

    if (u.state === 'ATTACK' && u.activeAttack) {
      const spec = ENEMY_ATTACK_SPECS[u.activeAttack];
      const p = THREE.MathUtils.clamp(u.stateTimer / Math.max(0.05, spec.attackDuration), 0, 1);
      const snap = 1 - Math.pow(1 - p, 3);

      if (u.activeAttack === 'horizontal_slash') {
        u.bodyGroup.position.y = -0.05;
        u.bodyGroup.rotation.x = 0.22;
        u.torso.rotation.x = 0.24;
        u.torso.rotation.y = THREE.MathUtils.lerp(-0.88, 0.94, snap);
        u.torso.rotation.z = THREE.MathUtils.lerp(-0.14, 0.16, snap);
        u.head.rotation.y = THREE.MathUtils.lerp(0.56, -0.44, snap);
        u.rightArm.rotation.x = -1.44;
        u.rightArm.rotation.z = THREE.MathUtils.lerp(-1.22, 0.88, snap);
        u.leftArm.rotation.x = isDual ? THREE.MathUtils.lerp(-0.92, -1.28, snap) : -0.25;
        u.leftArm.rotation.z = isDual ? THREE.MathUtils.lerp(0.68, -0.35, snap) : 0.52;
        if (rW) {
          rW.rotation.set(
            THREE.MathUtils.lerp(0.96, 1.32, snap),
            THREE.MathUtils.lerp(-0.22, 0.28, snap),
            isBladed ? 1.25 : 0.0
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.lerp(-0.18, 0.88, snap),
            THREE.MathUtils.lerp(0.42, -0.25, snap),
            -1.05
          );
        }
      } else if (u.activeAttack === 'heavy_overhead') {
        u.bodyGroup.position.y = THREE.MathUtils.lerp(0.03, -0.18, snap);
        u.bodyGroup.rotation.x = THREE.MathUtils.lerp(-0.06, 0.42, snap);
        u.torso.rotation.x = THREE.MathUtils.lerp(-0.16, 0.52, snap);
        u.torso.rotation.y = 0;
        u.leftArm.rotation.x = THREE.MathUtils.lerp(-2.42, -0.78, snap);
        u.rightArm.rotation.x = THREE.MathUtils.lerp(-2.45, -0.78, snap);
        u.leftArm.rotation.z = 0.18;
        u.rightArm.rotation.z = -0.18;
        if (rW) {
          rW.rotation.set(THREE.MathUtils.lerp(0.28, 0.72, snap), 0, 0);
        }
        if (lW) {
          lW.rotation.set(THREE.MathUtils.lerp(0.28, 0.68, snap), 0, 0);
        }
      } else {
        // forward_lunge: straight horizontal pierce aligning weapon tip dead-forward along +Z hitbox!
        u.bodyGroup.position.y = -0.14;
        u.bodyGroup.rotation.x = 0.34;
        u.torso.rotation.x = 0.38;
        u.torso.rotation.y = THREE.MathUtils.lerp(-0.28, 0.36, snap);
        u.leftArm.rotation.x = THREE.MathUtils.lerp(0.42, -1.58, snap);
        u.rightArm.rotation.x = THREE.MathUtils.lerp(0.48, -1.68, snap);
        u.leftArm.rotation.z = 0.22;
        u.rightArm.rotation.z = -0.22;
        if (rW) {
          rW.rotation.set(
            THREE.MathUtils.lerp(-0.65, 1.55, snap),
            THREE.MathUtils.lerp(0.12, 0.0, snap),
            0
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.lerp(-0.58, 1.48, snap),
            THREE.MathUtils.lerp(-0.14, 0.0, snap),
            0
          );
        }
      }
      u.leftLeg.rotation.x = -0.35;
      u.rightLeg.rotation.x = 0.38;
      return;
    }

    if (u.state === 'ATTACK_RECOVERY') {
      u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, -0.07 + breath * 0.02, 6, dt);
      u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, 0.2, 6, dt);
      u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, 0.28, 6, dt);
      u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, 0.12, 5, dt);
      u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, 0, 6, dt);
      u.head.rotation.x = THREE.MathUtils.damp(u.head.rotation.x, -0.12, 6, dt);
      u.head.rotation.y = THREE.MathUtils.damp(u.head.rotation.y, 0, 6, dt);
      u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, -0.18, 6, dt);
      u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, 0.32, 6, dt);
      u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -0.22, 6, dt);
      u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -0.32, 6, dt);
      u.leftLeg.rotation.x = THREE.MathUtils.damp(u.leftLeg.rotation.x, -0.12, 7, dt);
      u.rightLeg.rotation.x = THREE.MathUtils.damp(u.rightLeg.rotation.x, 0.12, 7, dt);
      if (rW) {
        rW.rotation.set(
          THREE.MathUtils.damp(rW.rotation.x, 0.24, 6, dt),
          THREE.MathUtils.damp(rW.rotation.y, -0.1, 6, dt),
          THREE.MathUtils.damp(rW.rotation.z, 0, 6, dt)
        );
      }
      if (lW) {
        lW.rotation.set(
          THREE.MathUtils.damp(lW.rotation.x, 0.18, 6, dt),
          THREE.MathUtils.damp(lW.rotation.y, 0.18, 6, dt),
          THREE.MathUtils.damp(lW.rotation.z, 0.12, 6, dt)
        );
      }
      return;
    }

    if (u.state === 'DETECT_PLAYER') {
      const p = THREE.MathUtils.clamp(u.stateTimer / 0.42, 0, 1);
      const snarl = Math.sin(p * Math.PI);
      u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, -0.08 * snarl, 14, dt);
      u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, 0.18, 12, dt);
      u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, 0.24 + snarl * 0.12, 12, dt);
      u.head.rotation.x = THREE.MathUtils.damp(u.head.rotation.x, -0.24 * snarl, 14, dt);
      u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, -0.58 - snarl * 0.35, 12, dt);
      u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, 0.48 + snarl * 0.3, 12, dt);
      u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -0.58 - snarl * 0.35, 12, dt);
      u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -0.48 - snarl * 0.3, 12, dt);
      if (rW) {
        rW.rotation.set(
          THREE.MathUtils.damp(rW.rotation.x, -0.42 - snarl * 0.25, 12, dt),
          THREE.MathUtils.damp(rW.rotation.y, 0.18 * snarl, 12, dt),
          THREE.MathUtils.damp(rW.rotation.z, -0.2 * snarl, 12, dt)
        );
      }
      if (lW) {
        lW.rotation.set(
          THREE.MathUtils.damp(lW.rotation.x, -0.42 - snarl * 0.22, 12, dt),
          THREE.MathUtils.damp(lW.rotation.y, -0.18 * snarl, 12, dt),
          THREE.MathUtils.damp(lW.rotation.z, 0.2 * snarl, 12, dt)
        );
      }
      return;
    }

    // Phase 13C: Distinct, readable defensive animations (Block, Parry Stance, Sidestep, Backstep, Recovery)
    if (u.defenseMode !== 'none') {
      const dNorm = THREE.MathUtils.clamp(u.defenseTimer / Math.max(0.05, u.defenseDuration), 0, 1);
      if (u.defenseMode === 'block') {
        // Variant-readable weapon guard braced high across the chest
        u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, -0.1, 18, dt);
        u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, 0.16, 16, dt);
        u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, 0.24, 16, dt);
        u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, -0.26, 14, dt);
        u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, 0.08, 14, dt);
        u.head.rotation.x = THREE.MathUtils.damp(u.head.rotation.x, -0.18, 14, dt);
        u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, -1.48, 22, dt);
        u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, -0.58, 22, dt);
        u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -1.42, 22, dt);
        u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, 0.54, 22, dt);
        u.leftLeg.rotation.x = THREE.MathUtils.damp(u.leftLeg.rotation.x, -0.26, 14, dt);
        u.rightLeg.rotation.x = THREE.MathUtils.damp(u.rightLeg.rotation.x, 0.28, 14, dt);
        if (rW) {
          const rx = isDual ? 0.45 : isBladed ? 0.22 : 0.15;
          const ry = isDual ? 0.45 : isBladed ? 0.42 : 0.28;
          const rz = isDual ? 0.95 : isBladed ? 0.92 : 0.55;
          rW.rotation.set(
            THREE.MathUtils.damp(rW.rotation.x, rx, 22, dt),
            THREE.MathUtils.damp(rW.rotation.y, ry, 22, dt),
            THREE.MathUtils.damp(rW.rotation.z, rz, 22, dt)
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.damp(lW.rotation.x, 0.45, 22, dt),
            THREE.MathUtils.damp(lW.rotation.y, -0.45, 22, dt),
            THREE.MathUtils.damp(lW.rotation.z, -0.95, 22, dt)
          );
        }
        return;
      }
      if (u.defenseMode === 'parry_ready') {
        // Distinct coiled deflect stance: weapon hoisted high diagonally catching golden parry glint
        u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, -0.05, 18, dt);
        u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, -0.06, 16, dt);
        u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, -0.08, 16, dt);
        u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, -0.58, 18, dt);
        u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, -0.12, 16, dt);
        u.head.rotation.y = THREE.MathUtils.damp(u.head.rotation.y, 0.42, 16, dt);
        u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -2.02, 22, dt);
        u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -0.68, 22, dt);
        u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, -0.92, 20, dt);
        u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, 0.46, 20, dt);
        u.leftLeg.rotation.x = THREE.MathUtils.damp(u.leftLeg.rotation.x, -0.18, 14, dt);
        u.rightLeg.rotation.x = THREE.MathUtils.damp(u.rightLeg.rotation.x, 0.22, 14, dt);
        if (rW) {
          rW.rotation.set(
            THREE.MathUtils.damp(rW.rotation.x, 0.42, 22, dt),
            THREE.MathUtils.damp(rW.rotation.y, 0.35, 22, dt),
            THREE.MathUtils.damp(rW.rotation.z, isBladed ? 0.65 : 0.35, 22, dt)
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.damp(lW.rotation.x, 0.12, 20, dt),
            THREE.MathUtils.damp(lW.rotation.y, -0.25, 20, dt),
            THREE.MathUtils.damp(lW.rotation.z, -0.35, 20, dt)
          );
        }
        return;
      }
      if (u.defenseMode === 'side_step' || u.defenseMode === 'back_step') {
        const arc = Math.sin(dNorm * Math.PI);
        const sideLean = u.defenseMode === 'side_step' ? -u.evadeSideSign * 0.34 * arc : 0;
        const backLean = u.defenseMode === 'back_step' ? -0.28 * arc : 0.14 * arc;
        u.bodyGroup.position.y = arc * 0.16;
        u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, backLean, 18, dt);
        u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, backLean * 0.8, 18, dt);
        u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, sideLean, 20, dt);
        u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, sideLean * 0.9, 18, dt);
        u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, -0.58, 16, dt);
        u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, 0.56, 16, dt);
        u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -0.58, 16, dt);
        u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -0.56, 16, dt);
        u.leftLeg.rotation.x = THREE.MathUtils.damp(u.leftLeg.rotation.x, -0.35 * arc, 16, dt);
        u.rightLeg.rotation.x = THREE.MathUtils.damp(u.rightLeg.rotation.x, 0.38 * arc, 16, dt);
        if (rW) {
          rW.rotation.set(
            THREE.MathUtils.damp(rW.rotation.x, -0.35, 16, dt),
            THREE.MathUtils.damp(rW.rotation.y, -0.22, 16, dt),
            THREE.MathUtils.damp(rW.rotation.z, -0.18 * sideLean, 16, dt)
          );
        }
        if (lW) {
          lW.rotation.set(
            THREE.MathUtils.damp(lW.rotation.x, -0.35, 16, dt),
            THREE.MathUtils.damp(lW.rotation.y, 0.28, 16, dt),
            THREE.MathUtils.damp(lW.rotation.z, 0.18, 16, dt)
          );
        }
        return;
      }
      // parry_recover / evade_recover: arms lowered, weapon dropped open for punish window!
      u.bodyGroup.position.y = THREE.MathUtils.damp(u.bodyGroup.position.y, -0.08, 10, dt);
      u.bodyGroup.rotation.x = THREE.MathUtils.damp(u.bodyGroup.rotation.x, 0.22, 10, dt);
      u.torso.rotation.x = THREE.MathUtils.damp(u.torso.rotation.x, 0.26, 10, dt);
      u.torso.rotation.y = THREE.MathUtils.damp(u.torso.rotation.y, 0.14, 9, dt);
      u.torso.rotation.z = THREE.MathUtils.damp(u.torso.rotation.z, 0, 10, dt);
      u.leftArm.rotation.x = THREE.MathUtils.damp(u.leftArm.rotation.x, -0.1, 10, dt);
      u.leftArm.rotation.z = THREE.MathUtils.damp(u.leftArm.rotation.z, 0.38, 10, dt);
      u.rightArm.rotation.x = THREE.MathUtils.damp(u.rightArm.rotation.x, -0.12, 10, dt);
      u.rightArm.rotation.z = THREE.MathUtils.damp(u.rightArm.rotation.z, -0.38, 10, dt);
      if (rW) {
        rW.rotation.set(
          THREE.MathUtils.damp(rW.rotation.x, 0.32, 10, dt),
          THREE.MathUtils.damp(rW.rotation.y, -0.12, 10, dt),
          THREE.MathUtils.damp(rW.rotation.z, -0.16, 10, dt)
        );
      }
      if (lW) {
        lW.rotation.set(
          THREE.MathUtils.damp(lW.rotation.x, 0.28, 10, dt),
          THREE.MathUtils.damp(lW.rotation.y, 0.18, 10, dt),
          THREE.MathUtils.damp(lW.rotation.z, 0.16, 10, dt)
        );
      }
      return;
    }

    // Locomotion & Idle pose (IDLE, PATROL, APPROACH, STRAFE)
    const moveRatio = THREE.MathUtils.clamp(u.smoothedMoveSpeed / 3.0, 0, 1);
    if (moveRatio > 0.06) {
      u.walkPhase += dt * (3.8 + moveRatio * 4.4);
    }
    const stride = Math.sin(u.walkPhase) * moveRatio;
    const bounce = Math.abs(Math.sin(u.walkPhase)) * 0.045 * moveRatio;
    const isStrafing = u.state === 'STRAFE';

    u.bodyGroup.position.y = THREE.MathUtils.damp(
      u.bodyGroup.position.y,
      breath * 0.018 + bounce - (isStrafing ? 0.04 : 0),
      10,
      dt
    );
    u.bodyGroup.rotation.x = THREE.MathUtils.damp(
      u.bodyGroup.rotation.x,
      0.08 + moveRatio * 0.14,
      9,
      dt
    );
    u.torso.rotation.x = THREE.MathUtils.damp(
      u.torso.rotation.x,
      0.14 + breath * 0.03 + moveRatio * 0.12,
      9,
      dt
    );
    u.torso.rotation.y = THREE.MathUtils.damp(
      u.torso.rotation.y,
      Math.sin(elapsed * 1.1 + u.breathPhase) * 0.06 - stride * 0.16 + (isStrafing ? u.strafeDir * 0.18 : 0),
      8,
      dt
    );
    u.torso.rotation.z = THREE.MathUtils.damp(
      u.torso.rotation.z,
      isStrafing ? -u.strafeDir * 0.09 * moveRatio : 0,
      9,
      dt
    );
    u.head.rotation.x = THREE.MathUtils.damp(u.head.rotation.x, -0.08 - moveRatio * 0.08, 10, dt);
    u.head.rotation.y = THREE.MathUtils.damp(u.head.rotation.y, 0, 10, dt);

    u.leftArm.rotation.x = THREE.MathUtils.damp(
      u.leftArm.rotation.x,
      -0.36 + breath * 0.05 - stride * 0.42,
      10,
      dt
    );
    u.leftArm.rotation.z = THREE.MathUtils.damp(
      u.leftArm.rotation.z,
      0.24 + (isStrafing ? 0.14 : 0),
      8,
      dt
    );
    u.rightArm.rotation.x = THREE.MathUtils.damp(
      u.rightArm.rotation.x,
      -0.32 - breath * 0.05 + stride * 0.42,
      10,
      dt
    );
    u.rightArm.rotation.z = THREE.MathUtils.damp(
      u.rightArm.rotation.z,
      -0.24 - (isStrafing ? 0.14 : 0),
      8,
      dt
    );

    if (rW) {
      const idleRx = u.personality.id === 'sentinel' ? -0.34 : -0.2;
      const idleRy = u.personality.id === 'sentinel' ? -0.14 : 0;
      const idleRz = u.personality.id === 'sentinel' ? -0.16 : 0;
      rW.rotation.set(
        THREE.MathUtils.damp(rW.rotation.x, idleRx + breath * 0.025, 10, dt),
        THREE.MathUtils.damp(rW.rotation.y, idleRy, 10, dt),
        THREE.MathUtils.damp(rW.rotation.z, idleRz, 10, dt)
      );
    }
    if (lW) {
      lW.rotation.set(
        THREE.MathUtils.damp(lW.rotation.x, -0.28 - breath * 0.025, 10, dt),
        THREE.MathUtils.damp(lW.rotation.y, 0.25, 10, dt),
        THREE.MathUtils.damp(lW.rotation.z, 0.2, 10, dt)
      );
    }

    u.leftLeg.rotation.x = THREE.MathUtils.damp(
      u.leftLeg.rotation.x,
      -0.08 + stride * 0.56,
      12,
      dt
    );
    u.rightLeg.rotation.x = THREE.MathUtils.damp(
      u.rightLeg.rotation.x,
      0.08 - stride * 0.56,
      12,
      dt
    );
  }

  private updateSparks(dt: number): void {
    let anySparkDirty = false;
    let activeSparks = 0;
    for (let i = 0; i < this.sparks.length; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      anySparkDirty = true;
      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.sparkInst.setMatrixAt(i, _dummy.matrix);
      } else {
        activeSparks++;
        const t = p.age / p.lifetime;
        p.vel.y -= 13.5 * dt;
        p.pos.addScaledVector(p.vel, dt);
        _dummy.position.copy(p.pos);
        _dummy.lookAt(p.pos.x + p.vel.x, p.pos.y + p.vel.y, p.pos.z + p.vel.z);
        const s = p.scale * (1 - t * 0.85);
        _dummy.scale.set(s, s, s * (1.2 + (1 - t) * 1.1));
        _dummy.updateMatrix();
        this.sparkInst.setMatrixAt(i, _dummy.matrix);
      }
    }
    this.sparkInst.visible = activeSparks > 0;
    if (anySparkDirty) {
      this.sparkInst.instanceMatrix.needsUpdate = true;
    }
  }

  private updateInkWisps(dt: number): void {
    let anyDirty = false;
    let activeWisps = 0;
    for (let i = 0; i < this.inkWisps.length; i++) {
      const w = this.inkWisps[i];
      if (!w.active) continue;
      anyDirty = true;
      w.age += dt;
      if (w.age >= w.lifetime) {
        w.active = false;
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.inkWispInst.setMatrixAt(i, _dummy.matrix);
      } else {
        activeWisps++;
        const t = w.age / w.lifetime;
        w.pos.addScaledVector(w.vel, dt);
        w.vel.multiplyScalar(Math.max(0, 1 - dt * 1.8));
        w.vel.y += 0.65 * dt;
        const s = w.scale * (0.65 + t * 0.8) * (1 - t);
        _dummy.position.copy(w.pos);
        _dummy.rotation.set(t * 2.4, t * 3.1, 0);
        _dummy.scale.setScalar(Math.max(0.001, s));
        _dummy.updateMatrix();
        this.inkWispInst.setMatrixAt(i, _dummy.matrix);
      }
    }
    this.inkWispInst.visible = activeWisps > 0;
    if (anyDirty) {
      this.inkWispInst.instanceMatrix.needsUpdate = true;
    }
  }

  /** Diagnostic snapshot for automated verification tests. */
  public getDebugStates(): Array<{
    id: string;
    label: string;
    personality: EnemyPersonalityId;
    encounterGroup: 1 | 2;
    activated: boolean;
    hp: number;
    maxHp: number;
    state: EnemyAIState;
    defenseMode: EnemyDefenseMode;
    guardPoise: number;
    recentHitsTaken: number;
    defendedBlockCount: number;
    defendedParryCount: number;
    defendedEvadeCount: number;
    activeAttack: EnemyAttackKind | null;
    hasAttackSlot: boolean;
    visible: boolean;
    x: number;
    y: number;
    z: number;
    yaw: number;
    distToPlayer: number;
    torsoRotX: number;
    torsoRotY: number;
  }> {
    return this.units.map((u) => ({
      id: u.id,
      label: u.label,
      personality: u.personality.id,
      encounterGroup: u.encounterGroup,
      activated: u.activated,
      hp: u.hp,
      maxHp: u.maxHp,
      state: u.state,
      defenseMode: u.defenseMode,
      guardPoise: u.guardPoise,
      recentHitsTaken: Number(u.recentHitsTaken.toFixed(2)),
      defendedBlockCount: u.defendedBlockCount,
      defendedParryCount: u.defendedParryCount,
      defendedEvadeCount: u.defendedEvadeCount,
      activeAttack: u.activeAttack,
      hasAttackSlot: u.hasAttackSlot,
      visible: u.root.visible,
      x: u.position.x,
      y: u.position.y,
      z: u.position.z,
      yaw: u.yaw,
      distToPlayer: u.lastDistToPlayer,
      torsoRotX: u.torso.rotation.x,
      torsoRotY: u.torso.rotation.y,
    }));
  }

  public dispose(): void {
    this.shadowTex?.dispose();
    this.telegraphArcTex?.dispose();
    this.telegraphLungeTex?.dispose();
    this.oniBodyTex?.dispose();
    this.oniArmorTex?.dispose();
    this.oniSashTex?.dispose();
    this.oniWeaponTex?.dispose();
    this.inkPoolTex?.dispose();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
