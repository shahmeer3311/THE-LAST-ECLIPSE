import * as THREE from 'three';
import { BOSS_ID, BossSkeletalKing } from './bossSkeletalKing';
import { EnemyPlayerQuery, ShrineCombatEnemies } from './combatEnemies';
import { InkTrailStyle } from './combatVfx';
import { ElementalMagicSystem } from './magicSystem';
import {
  FootstepEvent,
  LocomotionAnimState,
  PlayerAnimInput,
  SamuraiCharacter,
} from './playerCharacter';
import { COMBAT_MOVE_SPECS, CombatMoveSpec } from './samuraiAnimations';
import { walkableSurfaceHeightAt } from './terrain';
import {
  CollisionVolume,
  CombatAudioEvent,
  CombatHitInfo,
  CombatMoveId,
  CombatStateSnapshot,
  DefenseStateSnapshot,
  EncounterStateSnapshot,
  EnemyAttackHitInfo,
  LockOnTarget,
  PlayerVitalitySnapshot,
  PointOfInterest,
} from './types';

export const PLAYER_RADIUS = 0.44;
export const PLAYER_HEIGHT = 1.82;
export const PLAYER_MAX_HP = 100;
const POST_HIT_INVULN_DURATION = 0.62;
const DODGE_IFRAME_START = 0.05;
const DODGE_IFRAME_END = 0.78;
const SHADOW_DASH_IFRAME_START = 0.04;
const SHADOW_DASH_IFRAME_END = 0.72;
const SHADOW_DASH_COOLDOWN = 1.15;
const SHIFT_TAP_MAX_HOLD = 0.24;
const SHIFT_DOUBLE_TAP_WINDOW = 0.28;
const WORLD_WALK_RADIUS = 52;

export const GUARD_MAX_STAMINA = 100;
const GUARD_STAMINA_REGEN_RATE = 26;
const GUARD_STAMINA_REGEN_DELAY = 0.45;
const PARRY_WINDOW_DURATION = 0.19;
const PARRY_WHIFF_COOLDOWN = 0.45;
const PARRY_STAMINA_REFUND = 22;
const PARRY_COUNTER_BONUS_DURATION = 1.8;
const GUARD_BREAK_DURATION = 0.72;
const GUARD_BREAK_RECOVERY_STAMINA = 30;
const GUARD_MOVE_SPEED = 2.05;

const WALK_SPEED = 1.85;
const COMBAT_STRAFE_SPEED = 2.85;
const RUN_SPEED = 3.95;
const SPRINT_SPEED = 5.85;
const MAX_TURN_RATE_GROUND = 10.5;
const MAX_TURN_RATE_SPRINT = 8.6;
const MAX_TURN_RATE_AIR = 6.5;
const GRAVITY = -23.5;
const JUMP_VELOCITY = 8.1;
const MAX_WALKABLE_SLOPE_RAD = (47 * Math.PI) / 180;
const ATTACK_BUFFER_LIFETIME = 0.32;
const DODGE_BUFFER_LIFETIME = 0.38;
const POST_DODGE_DASH_WINDOW = 0.34;

// Reusable module-scoped vectors for zero per-frame GC allocations
const _desiredDir = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _slopeNormal = new THREE.Vector3();
const _prevBladeBase = new THREE.Vector3();
const _prevBladeTip = new THREE.Vector3();
const _currBladeBase = new THREE.Vector3();
const _currBladeTip = new THREE.Vector3();
const _slashDir = new THREE.Vector3();
const _moveVel = new THREE.Vector3();
const _playerHitDir = new THREE.Vector3();
const _bladeHits: CombatHitInfo[] = [];

/**
 * Pure analytic circle-vs-OBB and circle-vs-cylinder horizontal collision solver
 * with vertical overlap gating and smooth multi-pass wall sliding.
 * Shared by live gameplay and automated validation tests.
 */
export function resolvePlayerCollisions(
  position: THREE.Vector3,
  radius: number,
  height: number,
  colliders: readonly CollisionVolume[]
): boolean {
  let hitAny = false;

  for (let pass = 0; pass < 3; pass++) {
    let passHit = false;
    const footY = position.y + 0.14;
    const headY = position.y + height;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.kind === 'cylinder') {
        const minY = c.center.y - c.height * 0.5;
        const maxY = c.center.y + c.height * 0.5;
        if (headY < minY || footY > maxY) continue;

        const minDist = radius + c.radius;
        const dx = position.x - c.center.x;
        if (dx > minDist || dx < -minDist) continue;
        const dz = position.z - c.center.z;
        if (dz > minDist || dz < -minDist) continue;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          if (dist > 0.0001) {
            const push = minDist - dist;
            position.x += (dx / dist) * push;
            position.z += (dz / dist) * push;
          } else {
            position.x += minDist;
          }
          passHit = true;
          hitAny = true;
        }
      } else {
        const minY = c.center.y - c.halfExtents.y;
        const maxY = c.center.y + c.halfExtents.y;
        if (headY < minY || footY > maxY) continue;

        const hx = c.halfExtents.x;
        const hz = c.halfExtents.z;
        const relX = position.x - c.center.x;
        const relZ = position.z - c.center.z;
        const rot = c.rotationY ?? 0;

        if (rot === 0) {
          // Fast zero-trig path for axis-aligned boxes (~90% of shrine colliders)
          const boundX = hx + radius;
          if (relX > boundX || relX < -boundX) continue;
          const boundZ = hz + radius;
          if (relZ > boundZ || relZ < -boundZ) continue;

          const clampedX = relX < -hx ? -hx : relX > hx ? hx : relX;
          const clampedZ = relZ < -hz ? -hz : relZ > hz ? hz : relZ;
          const diffX = relX - clampedX;
          const diffZ = relZ - clampedZ;
          const distSq = diffX * diffX + diffZ * diffZ;

          if (distSq < radius * radius) {
            if (distSq > 0.00001) {
              const dist = Math.sqrt(distSq);
              const push = (radius - dist) / dist;
              position.x += diffX * push;
              position.z += diffZ * push;
            } else {
              const penX = hx - Math.abs(relX) + radius;
              const penZ = hz - Math.abs(relZ) + radius;
              if (penX < penZ) {
                position.x += relX >= 0 ? penX : -penX;
              } else {
                position.z += relZ >= 0 ? penZ : -penZ;
              }
            }
            passHit = true;
            hitAny = true;
          }
        } else {
          // Fast conservative XZ bounding reject before trigonometric OBB projection
          const maxBroad = hx + hz + radius;
          if (relX > maxBroad || relX < -maxBroad || relZ > maxBroad || relZ < -maxBroad) {
            continue;
          }
          const cos = Math.cos(rot);
          const sin = Math.sin(rot);

          // Transform player center into box local XZ space (inverse of Three.js Y-rotation)
          const lx = relX * cos - relZ * sin;
          const lz = relX * sin + relZ * cos;

          const clampedX = lx < -hx ? -hx : lx > hx ? hx : lx;
          const clampedZ = lz < -hz ? -hz : lz > hz ? hz : lz;

          const diffX = lx - clampedX;
          const diffZ = lz - clampedZ;
          const distSq = diffX * diffX + diffZ * diffZ;

          if (distSq < radius * radius) {
            let pushLX = 0;
            let pushLZ = 0;
            if (distSq > 0.00001) {
              const dist = Math.sqrt(distSq);
              const push = radius - dist;
              pushLX = (diffX / dist) * push;
              pushLZ = (diffZ / dist) * push;
            } else {
              const penX = hx - Math.abs(lx) + radius;
              const penZ = hz - Math.abs(lz) + radius;
              if (penX < penZ) {
                pushLX = lx >= 0 ? penX : -penX;
              } else {
                pushLZ = lz >= 0 ? penZ : -penZ;
              }
            }

            // Rotate push vector back to world XZ space (forward Three.js Y-rotation)
            position.x += pushLX * cos + pushLZ * sin;
            position.z += -pushLX * sin + pushLZ * cos;
            passHit = true;
            hitAny = true;
          }
        }
      }
    }

    const horizDist = Math.hypot(position.x, position.z);
    if (horizDist > WORLD_WALK_RADIUS) {
      const ratio = WORLD_WALK_RADIUS / horizDist;
      position.x *= ratio;
      position.z *= ratio;
      passHit = true;
      hitAny = true;
    }

    if (!passHit) break;
  }

  return hitAny;
}

/** Computes unit walkable surface normal via smooth central differences */
export function sampleTerrainNormal(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const eps = 0.35;
  const hL = walkableSurfaceHeightAt(x - eps, z);
  const hR = walkableSurfaceHeightAt(x + eps, z);
  const hD = walkableSurfaceHeightAt(x, z - eps);
  const hU = walkableSurfaceHeightAt(x, z + eps);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}

function wrapAngleDiff(target: number, current: number): number {
  const d = target - current;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

export interface PlayerControllerCallbacks {
  onFootstep?: (event: FootstepEvent) => void;
  onCombatAudio?: (event: CombatAudioEvent) => void;
  onCameraImpulse?: (strength: number) => void;
  onCameraKick?: (strength: number, heavy: boolean) => void;
  onCombatHit?: (hit: CombatHitInfo) => void;
  onPlayerDamaged?: (hit: EnemyAttackHitInfo, remainingHp: number) => void;
  onPlayerDeath?: () => void;
  onExitInspectByMove?: () => void;
  onWalkToggleChange?: (isWalk: boolean) => void;
  onCombatStateChange?: () => void;
  onRequestToggleLockOn?: (cycle: boolean) => void;
  onRequestDodge?: () => void;
}

export type DirectAttackKind =
  | 'horizontal'
  | 'diagonal'
  | 'vertical'
  | 'double_slash'
  | 'heavy_finisher'
  | 'dash_attack'
  | 'thrust';

/**
 * Responsive third-person exploration + Milestone B katana combat movement controller:
 * - Terrain-aware grounding, slope handling, coyote-time jumping, and OBB/cylinder sliding
 * - Distinct sword attacks: horizontal, vertical, diagonal, double slash, heavy finisher, dash attack
 * - Input buffering with expiry, recovery & dodge-cancel windows, and accidental-interrupt protection
 * - Frame-synchronized 3D swept-blade hit detection, enemy hit reactions, hit-stop, & camera feedback
 */
export class PlayerMovementController {
  public readonly position = new THREE.Vector3(0, 0, 18.8);
  public yaw = Math.PI; // Faces north (-Z) toward shrine & Blood-Red Moon

  private readonly character: SamuraiCharacter;
  private readonly colliders: readonly CollisionVolume[];
  private readonly callbacks?: PlayerControllerCallbacks;
  private readonly enemies?: ShrineCombatEnemies;
  private boss?: BossSkeletalKing;

  private active = false;
  private keysHeld = new Set<string>();
  private walkToggle = false;
  private benchmarkMoveOverride: {
    forward: number;
    right: number;
    sprint: boolean;
    walk: boolean;
  } | null = null;

  private velocityX = 0;
  private velocityZ = 0;
  private velocityY = 0;
  private isGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private turnRate = 0;
  private moveHoldTime = 0;

  private inspectingPoi: PointOfInterest | null = null;
  private inspectLockGrace = 0;

  // Combat State Machine, Input Buffer, Synchronized Blade Sweep & Hitstop
  private inCombatStance = false;
  private activeMove: CombatMoveId | null = null;
  private moveElapsed = 0;
  private queuedComboMove: CombatMoveId | null = null;
  private queuedAttackTimer = 0;
  private queuedDodge = false;
  private queuedDodgeTimer = 0;
  private postDodgeWindow = 0;
  private moveAudioFired = false;
  private moveSecondAudioFired = false;
  private moveSparkFired = false;
  private moveShakeFired = false;
  private moveSwapFired = false;
  private moveHitstopFired = false;
  private moveGroundInkFired = false;
  private nextAfterimageIdx = 0;
  private smoothMoveTargetYaw: number | null = null;
  private hitstopTimer = 0;
  private lastCameraYaw = 0;

  // Player Vitality, Dodge i-frames, Post-Hit Invulnerability & Hit Reaction
  private hp = PLAYER_MAX_HP;
  private isDead = false;
  private postHitInvulnTimer = 0;
  private hitReactTimer = 0;
  private hitCounter = 0;
  private attackSerial = 0;

  // Katana Guard, Stamina, Guard Break, Perfect Parry & Shadow Dash
  private guardKeyHeld = false;
  private guardStamina = GUARD_MAX_STAMINA;
  private guardRegenDelayTimer = 0;
  private guardBroken = false;
  private guardBreakTimer = 0;
  private parryWindowTimer = 0;
  private parryLockoutTimer = 0;
  private parryCounter = 0;
  private parryBonusTimer = 0;
  private magicSystem: ElementalMagicSystem | null = null;
  private dodgeQualityScale = 1.0;
  private dodgeReformFired = false;
  private dodgeDirX = 0;
  private dodgeDirZ = 1;

  private shiftHeldTime = 0;
  private shiftTapArmed = false;
  private shiftTapWindowTimer = 0;
  private shadowDashCooldownTimer = 0;
  private shadowDashDirX = 0;
  private shadowDashDirZ = -1;
  private lastLockedTarget: LockOnTarget | null = null;

  private activeHitWindowIdx = -1;
  private hasPrevBladeSample = false;
  private readonly hitIdsThisWindow = new Set<string>();
  private readonly animInput: PlayerAnimInput = {
    locomotion: 'idle',
    activeCombatMove: null,
    combatMoveNormalizedTime: 0,
    inCombatStance: false,
    isGuarding: false,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    turnRate: 0,
    slopePitch: 0,
    isGrounded: true,
    justLandedStrength: 0,
    windGust: 1,
    trailActive: false,
    trailWidthScale: 1.3,
    crimsonMix: 0.22,
    trailStyle: 'normal',
    trailLifetime: 0.38,
    groundSurfaceY: 0,
    terrainNormal: _slopeNormal,
    hitstopActive: false,
  };

  constructor(
    character: SamuraiCharacter,
    colliders: readonly CollisionVolume[],
    callbacks?: PlayerControllerCallbacks,
    enemies?: ShrineCombatEnemies
  ) {
    this.character = character;
    this.colliders = colliders;
    this.callbacks = callbacks;
    this.enemies = enemies;

    this.resetToCourtyardStart(false);
    this.bindEvents();
  }

  public setBoss(boss: BossSkeletalKing): void {
    this.boss = boss;
  }

  public setMagicSystem(magic: ElementalMagicSystem): void {
    this.magicSystem = magic;
  }

  public setVfxQualityScale(scale: number): void {
    this.dodgeQualityScale = scale;
  }

  private findNearestCombatTarget(
    fwdX: number,
    fwdZ: number,
    maxRange: number
  ): { position: THREE.Vector3 } | null {
    const eTarget = this.enemies?.findNearestTargetInRange(this.position, fwdX, fwdZ, maxRange) ?? null;
    const bTarget = this.boss?.findTargetInRange(this.position, fwdX, fwdZ, maxRange) ?? null;
    if (!eTarget) return bTarget;
    if (!bTarget) return eTarget;
    const ed = this.position.distanceToSquared(eTarget.position);
    const bd = this.position.distanceToSquared(bTarget.position);
    return bd < ed ? bTarget : eTarget;
  }

  public resetToCourtyardStart(emitState = true): void {
    this.position.set(0, walkableSurfaceHeightAt(0, 18.8), 18.8);
    this.yaw = Math.PI;
    this.velocityX = 0;
    this.velocityY = 0;
    this.velocityZ = 0;
    this.isGrounded = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.turnRate = 0;
    this.moveHoldTime = 0;
    this.inspectingPoi = null;

    this.activeMove = null;
    this.moveElapsed = 0;
    this.nextAfterimageIdx = 0;
    this.smoothMoveTargetYaw = null;
    this.hitstopTimer = 0;
    this.queuedComboMove = null;
    this.queuedAttackTimer = 0;
    this.queuedDodge = false;
    this.queuedDodgeTimer = 0;
    this.postDodgeWindow = 0;
    this.activeHitWindowIdx = -1;
    this.hasPrevBladeSample = false;
    this.hitIdsThisWindow.clear();
    this.inCombatStance = false;

    this.hp = PLAYER_MAX_HP;
    this.isDead = false;
    this.postHitInvulnTimer = 0;
    this.hitReactTimer = 0;

    this.guardKeyHeld = false;
    this.guardStamina = GUARD_MAX_STAMINA;
    this.guardRegenDelayTimer = 0;
    this.guardBroken = false;
    this.guardBreakTimer = 0;
    this.parryWindowTimer = 0;
    this.parryLockoutTimer = 0;
    this.parryCounter = 0;
    this.parryBonusTimer = 0;
    this.shiftHeldTime = 0;
    this.shiftTapArmed = false;
    this.shiftTapWindowTimer = 0;
    this.shadowDashCooldownTimer = 0;
    this.benchmarkMoveOverride = null;
    this.lastLockedTarget = null;

    this.character.setDeadState(false);
    this.character.finishCombatMove(0.05);
    this.character.setWeaponDrawn(false);
    this.character.clearVfx();
    this.syncCharacterTransform();
    if (emitState) {
      this.callbacks?.onCombatStateChange?.();
    }
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.keysHeld.clear();
      this.benchmarkMoveOverride = null;
      this.velocityX = 0;
      this.velocityZ = 0;
      this.jumpBufferTimer = 0;
      this.queuedComboMove = null;
      this.queuedAttackTimer = 0;
      this.queuedDodge = false;
      this.queuedDodgeTimer = 0;
      this.postDodgeWindow = 0;
      this.guardKeyHeld = false;
      this.parryWindowTimer = 0;
      this.shiftHeldTime = 0;
      this.shiftTapArmed = false;
      this.shiftTapWindowTimer = 0;
    }
  }

  /** Resets samurai position/facing cleanly for repeatable performance test scenarios. */
  public setBenchmarkPose(x: number, z: number, yaw: number): void {
    this.position.set(x, walkableSurfaceHeightAt(x, z), z);
    resolvePlayerCollisions(this.position, PLAYER_RADIUS, PLAYER_HEIGHT, this.colliders);
    this.position.y = walkableSurfaceHeightAt(this.position.x, this.position.z);
    this.yaw = yaw;
    this.velocityX = 0;
    this.velocityY = 0;
    this.velocityZ = 0;
    this.isGrounded = true;
    this.hp = PLAYER_MAX_HP;
    this.isDead = false;
    this.postHitInvulnTimer = 0;
    this.hitReactTimer = 0;
    this.guardKeyHeld = false;
    this.guardBroken = false;
    this.guardBreakTimer = 0;
    this.guardStamina = GUARD_MAX_STAMINA;
    this.parryWindowTimer = 0;
    this.parryLockoutTimer = 0;
    this.shadowDashCooldownTimer = 0;
    this.activeMove = null;
    this.moveElapsed = 0;
    this.queuedComboMove = null;
    this.queuedAttackTimer = 0;
    this.queuedDodge = false;
    this.queuedDodgeTimer = 0;
    this.hitstopTimer = 0;
    this.character.setDeadState(false);
    this.character.finishCombatMove(0.05);
    this.character.clearVfx();
    this.syncCharacterTransform();
    this.callbacks?.onCombatStateChange?.();
  }

  public setBenchmarkMoveOverride(
    override: { forward: number; right: number; sprint: boolean; walk: boolean } | null
  ): void {
    this.benchmarkMoveOverride = override;
  }

  public isWalkToggled(): boolean {
    return this.walkToggle;
  }

  public getHorizontalSpeed(): number {
    return Math.hypot(this.velocityX, this.velocityZ);
  }

  /** Zero-allocation check for active player combat moves, dodges, guard, or hit reaction. */
  public isBusyInCombat(): boolean {
    return this.activeMove !== null || this.guardKeyHeld || this.hitReactTimer > 0;
  }

  /** Zero-allocation threat state snapshot for intelligent enemy & boss defensive AI. */
  public fillEnemyPlayerQuery(out: EnemyPlayerQuery): void {
    out.position.copy(this.position);
    out.yaw = this.yaw;
    out.isInvulnerable = this.isDamageInvulnerable();
    out.isDead = this.isDead;

    const move = this.activeMove;
    const isAttack =
      move !== null &&
      move !== 'draw' &&
      move !== 'sheathe' &&
      !move.startsWith('dodge_') &&
      !move.startsWith('shadow_dash_') &&
      move !== 'guard_enter' &&
      move !== 'guard_release' &&
      move !== 'parry' &&
      move !== 'guard_break';

    out.attackActive = isAttack;
    out.attackMoveId = isAttack ? move : null;
    out.attackSerial = this.attackSerial;

    if (!isAttack || !move) {
      out.attackThreatKind = 'none';
      out.attackNormTime = 0;
      out.attackHeavy = false;
      out.attackComboStep = 0;
      return;
    }

    const spec = COMBAT_MOVE_SPECS[move];
    const heavy = Boolean(spec.heavy);
    out.attackHeavy = heavy;
    out.attackNormTime = Math.max(0, Math.min(1, this.moveElapsed / Math.max(0.05, spec.duration)));

    if (move === 'dash_attack') {
      out.attackThreatKind = 'dash';
      out.attackComboStep = 0;
    } else if (move === 'combo_1' || move === 'combo_2' || move === 'combo_3') {
      out.attackThreatKind = move === 'combo_1' ? 'light' : 'combo';
      out.attackComboStep = move === 'combo_1' ? 1 : move === 'combo_2' ? 2 : 3;
    } else if (heavy) {
      out.attackThreatKind = 'heavy';
      out.attackComboStep = 0;
    } else {
      out.attackThreatKind = 'light';
      out.attackComboStep = 0;
    }
  }

  private isGuardTransitionMove(moveId: CombatMoveId | null): boolean {
    return moveId === 'guard_enter' || moveId === 'guard_release';
  }

  private isShadowDashMove(moveId: CombatMoveId | null): boolean {
    return moveId !== null && moveId.startsWith('shadow_dash_');
  }

  /** True when the samurai is actively holding a defensive katana guard stance. */
  public isGuarding(): boolean {
    return (
      this.active &&
      !this.isDead &&
      !this.guardBroken &&
      this.hitReactTimer <= 0 &&
      this.guardKeyHeld &&
      this.isGrounded &&
      (!this.activeMove || this.activeMove === 'guard_enter')
    );
  }

  /** Returns true while inside the active invulnerability window of a directional dodge (F). */
  public isDodgeInvulnerable(): boolean {
    if (!this.activeMove || !this.activeMove.startsWith('dodge_')) return false;
    const spec = COMBAT_MOVE_SPECS[this.activeMove];
    const normT = this.moveElapsed / Math.max(0.05, spec.duration);
    return normT >= DODGE_IFRAME_START && normT <= DODGE_IFRAME_END;
  }

  /** Returns true while inside the brief i-frame window of a Shadow Dash. */
  public isShadowDashInvulnerable(): boolean {
    if (!this.activeMove || !this.isShadowDashMove(this.activeMove)) return false;
    const spec = COMBAT_MOVE_SPECS[this.activeMove];
    const normT = this.moveElapsed / Math.max(0.05, spec.duration);
    return normT >= SHADOW_DASH_IFRAME_START && normT <= SHADOW_DASH_IFRAME_END;
  }

  /** True if player cannot take damage (dead, dodge i-frames, shadow dash i-frames, or brief post-hit protection). */
  public isDamageInvulnerable(): boolean {
    return (
      this.isDead ||
      this.postHitInvulnTimer > 0 ||
      this.isDodgeInvulnerable() ||
      this.isShadowDashInvulnerable()
    );
  }

  public isPlayerDead(): boolean {
    return this.isDead;
  }

  public getVitalitySnapshot(): PlayerVitalitySnapshot {
    return {
      hp: Math.max(0, Math.ceil(this.hp)),
      maxHp: PLAYER_MAX_HP,
      isDead: this.isDead,
      invulnerable: this.isDamageInvulnerable(),
      hitCounter: this.hitCounter,
    };
  }

  public getDefenseSnapshot(): DefenseStateSnapshot {
    return {
      isGuarding: this.isGuarding(),
      isParryWindow: this.parryWindowTimer > 0 && this.isGuarding(),
      isGuardBroken: this.guardBroken,
      guardStamina: Math.round(this.guardStamina),
      guardMaxStamina: GUARD_MAX_STAMINA,
      parryCounter: this.parryCounter,
      parryCounterWindow: Number(this.parryBonusTimer.toFixed(2)),
      shadowDashCooldown: Number(this.shadowDashCooldownTimer.toFixed(2)),
      shadowDashMaxCooldown: SHADOW_DASH_COOLDOWN,
      isShadowDashing: this.isShadowDashMove(this.activeMove),
    };
  }

  /**
   * Resolves a validated enemy attack against Dodge/Shadow Dash i-frames, Perfect Parry,
   * Katana Guard (with stamina drain + Guard Break), or direct HP damage.
   */
  public resolveEnemyAttack(
    hit: EnemyAttackHitInfo
  ): 'hit' | 'blocked' | 'parried' | 'evaded' {
    if (this.isDamageInvulnerable()) return 'evaded';

    // Check frontal/lateral defensive arc (samurai facing vs vector toward attacker)
    const dotToEnemy = -(hit.hitDirX * Math.sin(this.yaw) + hit.hitDirZ * Math.cos(this.yaw));
    // Unblockable attacks (e.g. boss shockwave slam) bypass guard/parry — must dodge or Shadow Dash
    const canDefend = !hit.unblockable && this.isGuarding() && dotToEnemy >= -0.5;

    if (canDefend && this.parryWindowTimer > 0) {
      // PERFECT PARRY!
      this.parryWindowTimer = 0;
      this.parryLockoutTimer = 0;
      this.parryCounter++;
      this.parryBonusTimer = PARRY_COUNTER_BONUS_DURATION;
      this.magicSystem?.gainEnergy(20);
      this.guardStamina = Math.min(GUARD_MAX_STAMINA, this.guardStamina + PARRY_STAMINA_REFUND);
      this.guardRegenDelayTimer = 0;
      this.postHitInvulnTimer = Math.max(this.postHitInvulnTimer, 0.24);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.075);
      this.velocityX *= 0.18;
      this.velocityZ *= 0.18;

      const enemyYaw = Math.atan2(-hit.hitDirX, -hit.hitDirZ);
      this.startMove('parry', enemyYaw);
      this.character.triggerGuardImpact(hit.heavy, true, false);
      _playerHitDir.set(-hit.hitDirX, 0.35, -hit.hitDirZ).normalize();
      this.character.spawnParryFlash(hit.contactPoint, _playerHitDir);
      this.callbacks?.onCombatAudio?.({ kind: 'parry', intensity: 1.0 });
      if (this.callbacks?.onCameraKick) {
        this.callbacks.onCameraKick(0.056, true);
      } else {
        this.callbacks?.onCameraImpulse?.(0.056);
      }
      this.callbacks?.onCombatStateChange?.();
      return 'parried';
    }

    if (canDefend) {
      const staminaDrain =
        hit.attackKind === 'heavy_overhead'
          ? 48
          : hit.attackKind === 'forward_lunge'
            ? 36
            : hit.heavy
              ? 36
              : 22;
      this.guardStamina = Math.max(0, this.guardStamina - staminaDrain);
      this.guardRegenDelayTimer = GUARD_STAMINA_REGEN_DELAY;

      if (this.guardStamina <= 0) {
        // GUARD BREAK!
        this.guardBroken = true;
        this.guardBreakTimer = GUARD_BREAK_DURATION;
        this.guardKeyHeld = false;
        this.parryWindowTimer = 0;
        this.hitReactTimer = Math.max(this.hitReactTimer, GUARD_BREAK_DURATION * 0.85);
        this.velocityX = hit.hitDirX * (hit.knockbackSpeed * 1.15);
        this.velocityZ = hit.hitDirZ * (hit.knockbackSpeed * 1.15);
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.082);
        this.startMove('guard_break');
        this.character.triggerGuardImpact(true, false, true);
        _playerHitDir.set(-hit.hitDirX, 0.3, -hit.hitDirZ).normalize();
        this.character.spawnBlockClash(hit.contactPoint, _playerHitDir, true, true);
        this.callbacks?.onCombatAudio?.({ kind: 'guard_break', intensity: 1.0 });
        if (this.callbacks?.onCameraKick) {
          this.callbacks.onCameraKick(0.064, true);
        } else {
          this.callbacks?.onCameraImpulse?.(0.064);
        }
        this.callbacks?.onCombatStateChange?.();
        return 'blocked';
      }

      // NORMAL GUARD BLOCK
      this.hitstopTimer = Math.max(this.hitstopTimer, hit.heavy ? 0.048 : 0.032);
      const push = hit.heavy ? 3.8 : 2.2;
      this.velocityX = hit.hitDirX * push;
      this.velocityZ = hit.hitDirZ * push;
      this.character.triggerGuardImpact(hit.heavy, false, false);
      _playerHitDir.set(-hit.hitDirX, 0.3, -hit.hitDirZ).normalize();
      this.character.spawnBlockClash(hit.contactPoint, _playerHitDir, hit.heavy, false);
      this.callbacks?.onCombatAudio?.({ kind: 'block', intensity: hit.heavy ? 1.0 : 0.86 });
      if (this.callbacks?.onCameraKick) {
        this.callbacks.onCameraKick(hit.heavy ? 0.038 : 0.022, hit.heavy);
      } else {
        this.callbacks?.onCameraImpulse?.(hit.heavy ? 0.038 : 0.022);
      }
      this.callbacks?.onCombatStateChange?.();
      return 'blocked';
    }

    // UNBLOCKED HIT
    this.guardKeyHeld = false;
    this.parryWindowTimer = 0;
    this.hp = Math.max(0, this.hp - hit.damage);
    this.hitCounter++;
    this.postHitInvulnTimer = POST_HIT_INVULN_DURATION;
    this.hitReactTimer = hit.heavy ? 0.34 : 0.22;

    // Interrupt active non-dodge swing cleanly so player hit reaction reads unmistakably
    if (this.activeMove && !this.activeMove.startsWith('dodge_') && !this.isShadowDashMove(this.activeMove)) {
      this.activeMove = null;
      this.moveElapsed = 0;
      this.activeHitWindowIdx = -1;
      this.hasPrevBladeSample = false;
      this.hitIdsThisWindow.clear();
      this.character.finishCombatMove(0.08);
    }
    this.queuedComboMove = null;
    this.queuedAttackTimer = 0;
    this.queuedDodge = false;
    this.queuedDodgeTimer = 0;

    // Knockback impulse away from enemy strike
    this.velocityX = hit.hitDirX * hit.knockbackSpeed;
    this.velocityZ = hit.hitDirZ * hit.knockbackSpeed;
    this.hitstopTimer = Math.max(this.hitstopTimer, hit.heavy ? 0.072 : 0.044);

    // Directional recoil & armor flash on samurai character
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const dirLocalX = hit.hitDirX * cosY - hit.hitDirZ * sinY;
    const dirLocalZ = hit.hitDirX * sinY + hit.hitDirZ * cosY;
    this.character.triggerDamageFeedback(hit.heavy, dirLocalX, dirLocalZ);

    // Sumi-e ink & crimson splash at contact point
    const groundY = walkableSurfaceHeightAt(hit.contactPoint.x, hit.contactPoint.z);
    sampleTerrainNormal(hit.contactPoint.x, hit.contactPoint.z, _slopeNormal);
    _playerHitDir.set(hit.hitDirX, 0.2, hit.hitDirZ).normalize();
    this.character.spawnPlayerHitInkBurst(
      hit.contactPoint,
      _playerHitDir,
      groundY,
      _slopeNormal,
      hit.heavy
    );

    const kick = hit.heavy ? 0.068 : 0.036;
    if (this.callbacks?.onCameraKick) {
      this.callbacks.onCameraKick(kick, hit.heavy);
    } else {
      this.callbacks?.onCameraImpulse?.(kick);
    }

    if (this.hp <= 0) {
      this.isDead = true;
      this.character.setDeadState(true);
      this.callbacks?.onCombatAudio?.({ kind: 'player_death', intensity: 1.0 });
      this.callbacks?.onPlayerDeath?.();
    } else {
      this.callbacks?.onCombatAudio?.({ kind: 'player_hit', intensity: hit.heavy ? 1.0 : 0.84 });
      this.callbacks?.onPlayerDamaged?.(hit, this.hp);
    }

    this.callbacks?.onCombatStateChange?.();
    return 'hit';
  }

  /**
   * Legacy boolean wrapper delegating to resolveEnemyAttack (returns true if HP damage landed).
   */
  public applyEnemyDamage(hit: EnemyAttackHitInfo): boolean {
    return this.resolveEnemyAttack(hit) === 'hit';
  }

  /** Returns combat time-dilation scale (0.12 during contact hit-stop, 1.0 normally) so enemies freeze in sync with blade contact. */
  public getCombatTimeScale(): number {
    return this.hitstopTimer > 0 ? 0.12 : 1.0;
  }

  public getCombatSnapshot(
    lockedTargetLabel: string | null,
    encounter?: EncounterStateSnapshot
  ): CombatStateSnapshot {
    let comboStep = 0;
    if (this.activeMove === 'combo_1') comboStep = 1;
    else if (this.activeMove === 'combo_2') comboStep = 2;
    else if (this.activeMove === 'combo_3') comboStep = 3;
    const encounterSnap: EncounterStateSnapshot =
      encounter ??
      this.enemies?.getEncounterSnapshot(this.isDead) ?? {
        status: this.isDead ? 'defeated' : 'active',
        aliveEnemies: 0,
        totalEnemies: 0,
        autoRespawnTestMode: false,
      };
    return {
      inCombatStance: this.inCombatStance,
      activeMove: this.activeMove,
      comboStep,
      lockedTargetLabel,
      vitality: this.getVitalitySnapshot(),
      defense: this.getDefenseSnapshot(),
      encounter: encounterSnap,
    };
  }

  public setInspectingPoi(poi: PointOfInterest | null): void {
    this.inspectingPoi = poi;
    this.inspectLockGrace = poi ? 0.25 : 0;
    if (poi) {
      this.jumpBufferTimer = 0;
      this.queuedComboMove = null;
      if (this.activeMove) {
        this.activeMove = null;
        this.character.finishCombatMove(0.14);
        this.callbacks?.onCombatStateChange?.();
      }
    }
  }

  public moveToVantage(viewPos: [number, number, number], lookTarget: [number, number, number]): void {
    const dx = viewPos[0] - lookTarget[0];
    const dz = viewPos[2] - lookTarget[2];
    const dist = Math.hypot(dx, dz) || 1;
    const standDist = Math.min(dist, 3.1);
    const px = lookTarget[0] + (dx / dist) * standDist;
    const pz = lookTarget[2] + (dz / dist) * standDist;

    this.position.set(px, walkableSurfaceHeightAt(px, pz), pz);
    resolvePlayerCollisions(this.position, PLAYER_RADIUS, PLAYER_HEIGHT, this.colliders);
    this.position.y = walkableSurfaceHeightAt(this.position.x, this.position.z);

    this.yaw = Math.atan2(lookTarget[0] - this.position.x, lookTarget[2] - this.position.z);
    this.velocityX = 0;
    this.velocityY = 0;
    this.velocityZ = 0;
    this.isGrounded = true;
    this.inspectingPoi = null;
    this.activeMove = null;
    this.queuedComboMove = null;
    this.character.finishCombatMove(0.08);
    this.character.clearVfx();
    this.syncCharacterTransform();
    this.callbacks?.onCombatStateChange?.();
  }

  // =========================================================================
  // PUBLIC COMBAT ACTIONS (Called by Keyboard, Mouse Click, HUD, or Tests)
  // =========================================================================

  /** Hold or release Katana Guard (G). Fresh press opens a short 0.19s Perfect Parry window unless on whiff lockout. */
  public setGuardHeld(held: boolean, allowParry = true): void {
    if (!this.active || this.isDead) return;

    if (held) {
      if (this.guardBroken) return;
      if (!this.guardKeyHeld) {
        this.guardKeyHeld = true;
        if (this.inspectingPoi) {
          this.inspectingPoi = null;
          this.callbacks?.onExitInspectByMove?.();
        }
        this.ensureWeaponDrawnForInstantStrike();
        let canEnterGuard =
          this.isGrounded &&
          this.hitReactTimer <= 0 &&
          (!this.activeMove || this.activeMove === 'guard_release' || this.activeMove === 'guard_enter');
        // Allow crisp late-recovery guard/parry cancel matching each attack's dodgeCancelAt window
        if (
          !canEnterGuard &&
          this.isGrounded &&
          this.hitReactTimer <= 0 &&
          this.activeMove &&
          !this.activeMove.startsWith('dodge_') &&
          !this.isShadowDashMove(this.activeMove)
        ) {
          const spec = COMBAT_MOVE_SPECS[this.activeMove];
          const normT = this.moveElapsed / spec.duration;
          if (normT >= (spec.dodgeCancelAt ?? 0.46)) {
            canEnterGuard = true;
          }
        }
        if (canEnterGuard) {
          if (allowParry && this.parryLockoutTimer <= 0) {
            this.parryWindowTimer = PARRY_WINDOW_DURATION;
            this.parryLockoutTimer = PARRY_WHIFF_COOLDOWN;
          }
          if (this.activeMove !== 'guard_enter') {
            this.startMove('guard_enter');
          }
        }
        this.callbacks?.onCombatStateChange?.();
      }
      return;
    }

    if (this.guardKeyHeld) {
      this.guardKeyHeld = false;
      this.parryWindowTimer = 0;
      if (
        this.isGrounded &&
        this.hitReactTimer <= 0 &&
        !this.guardBroken &&
        (this.activeMove === 'guard_enter' || (!this.activeMove && this.inCombatStance))
      ) {
        this.startMove('guard_release');
      }
      this.callbacks?.onCombatStateChange?.();
    }
  }

  /**
   * High-speed directional Shadow Dash (double-tap Shift in a direction).
   * Preserves F dodge, Shift sprint, and Shift+LMB dash slash.
   */
  public triggerShadowDash(
    explicitDirection?: 'forward' | 'back' | 'left' | 'right',
    lockedTarget: LockOnTarget | null = this.lastLockedTarget
  ): boolean {
    if (!this.active || !this.isGrounded || this.isDead || this.hitReactTimer > 0 || this.guardBreakTimer > 0) {
      return false;
    }
    if (this.shadowDashCooldownTimer > 0) {
      return false;
    }
    if (this.inspectingPoi) {
      this.inspectingPoi = null;
      this.callbacks?.onExitInspectByMove?.();
    }

    if (this.activeMove) {
      if (this.isShadowDashMove(this.activeMove) || this.activeMove.startsWith('dodge_')) {
        return false;
      }
      const spec = COMBAT_MOVE_SPECS[this.activeMove];
      const normT = this.moveElapsed / spec.duration;
      const canCancel =
        this.isGuardTransitionMove(this.activeMove) ||
        (this.activeMove === 'parry' && normT >= 0.4) ||
        normT >= (spec.dodgeCancelAt ?? 0.48);
      if (!canCancel) {
        return false;
      }
    }

    this.guardKeyHeld = false;
    this.parryWindowTimer = 0;

    let dashMove: CombatMoveId = 'shadow_dash_forward';
    let targetYaw: number | null = null;
    let dirX = Math.sin(this.yaw);
    let dirZ = Math.cos(this.yaw);

    if (explicitDirection) {
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const leftX = Math.cos(this.yaw);
      const leftZ = -Math.sin(this.yaw);
      if (explicitDirection === 'forward') {
        dashMove = 'shadow_dash_forward';
        dirX = fwdX;
        dirZ = fwdZ;
      } else if (explicitDirection === 'back') {
        dashMove = 'shadow_dash_back';
        dirX = -fwdX;
        dirZ = -fwdZ;
      } else if (explicitDirection === 'left') {
        dashMove = 'shadow_dash_left';
        dirX = leftX;
        dirZ = leftZ;
      } else {
        dashMove = 'shadow_dash_right';
        dirX = -leftX;
        dirZ = -leftZ;
      }
    } else {
      const { inputForward, inputRight } = this.readMoveInputs();
      const hasInput = inputForward !== 0 || inputRight !== 0;

      if (lockedTarget) {
        const dx = lockedTarget.position.x - this.position.x;
        const dz = lockedTarget.position.z - this.position.z;
        const refYaw = dx * dx + dz * dz > 0.04 ? Math.atan2(dx, dz) : this.yaw;
        targetYaw = refYaw;

        if (!hasInput) {
          dashMove = 'shadow_dash_back';
          dirX = -Math.sin(refYaw);
          dirZ = -Math.cos(refYaw);
        } else {
          _camForward.set(-Math.sin(this.lastCameraYaw), 0, -Math.cos(this.lastCameraYaw));
          _camRight.set(Math.cos(this.lastCameraYaw), 0, -Math.sin(this.lastCameraYaw));
          _desiredDir
            .set(0, 0, 0)
            .addScaledVector(_camForward, inputForward)
            .addScaledVector(_camRight, inputRight)
            .normalize();
          dirX = _desiredDir.x;
          dirZ = _desiredDir.z;

          const fwdDot = dirX * Math.sin(refYaw) + dirZ * Math.cos(refYaw);
          const leftDot = dirX * Math.cos(refYaw) - dirZ * Math.sin(refYaw);
          if (Math.abs(fwdDot) >= Math.abs(leftDot)) {
            dashMove = fwdDot >= 0 ? 'shadow_dash_forward' : 'shadow_dash_back';
          } else {
            dashMove = leftDot >= 0 ? 'shadow_dash_left' : 'shadow_dash_right';
          }
        }
      } else if (hasInput) {
        _camForward.set(-Math.sin(this.lastCameraYaw), 0, -Math.cos(this.lastCameraYaw));
        _camRight.set(Math.cos(this.lastCameraYaw), 0, -Math.sin(this.lastCameraYaw));
        _desiredDir
          .set(0, 0, 0)
          .addScaledVector(_camForward, inputForward)
          .addScaledVector(_camRight, inputRight)
          .normalize();
        dirX = _desiredDir.x;
        dirZ = _desiredDir.z;
        targetYaw = Math.atan2(dirX, dirZ);
        dashMove = 'shadow_dash_forward';
      }
    }

    const dirLen = Math.hypot(dirX, dirZ) || 1;
    this.shadowDashDirX = dirX / dirLen;
    this.shadowDashDirZ = dirZ / dirLen;
    this.shadowDashCooldownTimer = SHADOW_DASH_COOLDOWN;
    this.postDodgeWindow = POST_DODGE_DASH_WINDOW;

    this.queuedComboMove = null;
    this.queuedAttackTimer = 0;
    this.queuedDodge = false;
    this.queuedDodgeTimer = 0;

    _moveVel.set(this.shadowDashDirX, 0, this.shadowDashDirZ);
    this.character.spawnShadowDashBurst(_moveVel);
    this.startMove(dashMove, targetYaw);
    this.callbacks?.onCameraImpulse?.(0.018);
    this.callbacks?.onCombatStateChange?.();
    return true;
  }

  public toggleCombatStance(): void {
    if (!this.active || !this.isGrounded || this.isDead || this.hitReactTimer > 0 || this.guardBreakTimer > 0) {
      return;
    }
    if (this.inspectingPoi) {
      this.inspectingPoi = null;
      this.callbacks?.onExitInspectByMove?.();
    }
    // Never interrupt an active sword swing or dodge roll
    if (
      this.activeMove &&
      this.activeMove !== 'draw' &&
      this.activeMove !== 'sheathe' &&
      !this.isGuardTransitionMove(this.activeMove)
    ) {
      return;
    }
    this.guardKeyHeld = false;
    this.parryWindowTimer = 0;

    if (this.inCombatStance) {
      this.startMove('sheathe');
    } else {
      this.startMove('draw');
    }
  }

  /**
   * Left-Click / K:
   * - Sprinting or immediately after a dodge -> Razor-low Dash Attack
   * - From neutral -> 3-Hit Combo (Horizontal -> Diagonal -> Heavy Finisher)
   * - Mid-swing -> Reliable buffered combo chaining (with expiry timer)
   */
  public triggerLightCombo(): void {
    if (!this.active || !this.isGrounded || this.isDead || this.hitReactTimer > 0 || this.guardBreakTimer > 0) {
      return;
    }
    if (this.inspectingPoi) {
      this.inspectingPoi = null;
      this.callbacks?.onExitInspectByMove?.();
    }

    this.guardKeyHeld = false;
    this.parryWindowTimer = 0;

    if (!this.activeMove || this.isGuardTransitionMove(this.activeMove)) {
      const sprintHeld = this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight');
      const curSpeed = Math.hypot(this.velocityX, this.velocityZ);
      this.ensureWeaponDrawnForInstantStrike();
      if ((sprintHeld && curSpeed > 3.6) || this.postDodgeWindow > 0) {
        this.postDodgeWindow = 0;
        this.startMove('dash_attack');
      } else {
        this.startMove('combo_1');
      }
      return;
    }

    const spec = COMBAT_MOVE_SPECS[this.activeMove];
    const normT = this.moveElapsed / spec.duration;
    if ((this.activeMove.startsWith('dodge_') || this.isShadowDashMove(this.activeMove)) && normT >= 0.42) {
      this.bufferAttack('dash_attack');
    } else if (this.activeMove === 'parry' && normT >= 0.25) {
      this.bufferAttack('combo_1');
    } else if (spec.nextCombo && normT >= 0.1) {
      this.bufferAttack(spec.nextCombo);
    } else if (this.activeMove === 'draw' && normT >= 0.28) {
      this.bufferAttack('combo_1');
    } else if (
      (this.activeMove === 'combo_3' ||
        this.activeMove === 'heavy_finisher' ||
        this.activeMove === 'double_slash' ||
        this.activeMove === 'dash_attack' ||
        this.activeMove === 'horizontal' ||
        this.activeMove === 'diagonal' ||
        this.activeMove === 'vertical') &&
      normT >= 0.46
    ) {
      this.bufferAttack('combo_1');
    }
  }

  /** Standalone Horizontal, Vertical, Diagonal, Double Slash, Heavy Finisher, Dash Attack, or Thrust */
  public triggerAttack(kind: DirectAttackKind): void {
    if (!this.active || !this.isGrounded || this.isDead || this.hitReactTimer > 0 || this.guardBreakTimer > 0) {
      return;
    }
    if (this.inspectingPoi) {
      this.inspectingPoi = null;
      this.callbacks?.onExitInspectByMove?.();
    }

    this.guardKeyHeld = false;
    this.parryWindowTimer = 0;

    if (this.activeMove && !this.isGuardTransitionMove(this.activeMove)) {
      const spec = COMBAT_MOVE_SPECS[this.activeMove];
      const normT = this.moveElapsed / spec.duration;
      // Right-click / L out of combo_2 seamlessly chains into the Heavy Finisher
      if (kind === 'vertical' && this.activeMove === 'combo_2' && normT >= 0.14) {
        this.bufferAttack('heavy_finisher');
        return;
      }
      if (normT >= 0.24) {
        this.bufferAttack(kind);
      }
      return;
    }

    this.ensureWeaponDrawnForInstantStrike();
    this.postDodgeWindow = 0;
    this.startMove(kind);
  }

  /** Directional Combat Dodge / Roll with mid-swing interrupt guard + clean dodge buffering */
  public triggerDodge(lockedTarget: LockOnTarget | null = null): void {
    if (!this.active || !this.isGrounded || this.isDead || this.hitReactTimer > 0 || this.guardBreakTimer > 0) {
      return;
    }
    if (this.inspectingPoi) {
      this.inspectingPoi = null;
      this.callbacks?.onExitInspectByMove?.();
    }

    this.guardKeyHeld = false;
    this.parryWindowTimer = 0;

    if (this.activeMove && !this.isGuardTransitionMove(this.activeMove)) {
      if (this.activeMove.startsWith('dodge_') || this.isShadowDashMove(this.activeMove)) return;
      const spec = COMBAT_MOVE_SPECS[this.activeMove];
      const normT = this.moveElapsed / spec.duration;
      const dodgeCancelAt = spec.dodgeCancelAt ?? 0.46;
      if (normT < dodgeCancelAt) {
        // Buffer dodge from ANY frame of the attack so pressing F mid-swing never gets dropped;
        // dodge executes the exact frame dodgeCancelAt opens and takes strict priority over combo queue!
        this.queuedDodge = true;
        this.queuedDodgeTimer = DODGE_BUFFER_LIFETIME;
        return;
      }
    }

    this.executeDodgeNow(lockedTarget);
  }

  private executeDodgeNow(lockedTarget: LockOnTarget | null): void {
    const { inputForward, inputRight } = this.readMoveInputs();
    const hasInput = inputForward !== 0 || inputRight !== 0;

    let dodgeMove: CombatMoveId = 'dodge_back';
    let targetYaw: number | null = null;

    if (lockedTarget) {
      // Smoothly orient dodge relative to locked-on target facing
      const dx = lockedTarget.position.x - this.position.x;
      const dz = lockedTarget.position.z - this.position.z;
      const refYaw = dx * dx + dz * dz > 0.04 ? Math.atan2(dx, dz) : this.yaw;
      targetYaw = refYaw;

      if (!hasInput) {
        dodgeMove = 'dodge_back';
      } else {
        // Project desired world movement onto character's local forward/left axes
        _camForward.set(-Math.sin(this.lastCameraYaw), 0, -Math.cos(this.lastCameraYaw));
        _camRight.set(Math.cos(this.lastCameraYaw), 0, -Math.sin(this.lastCameraYaw));
        _desiredDir
          .set(0, 0, 0)
          .addScaledVector(_camForward, inputForward)
          .addScaledVector(_camRight, inputRight)
          .normalize();

        const fwdX = Math.sin(refYaw);
        const fwdZ = Math.cos(refYaw);
        const leftX = Math.cos(refYaw);
        const leftZ = -Math.sin(refYaw);

        const fwdDot = _desiredDir.x * fwdX + _desiredDir.z * fwdZ;
        const leftDot = _desiredDir.x * leftX + _desiredDir.z * leftZ;

        if (Math.abs(fwdDot) >= Math.abs(leftDot)) {
          dodgeMove = fwdDot >= 0 ? 'dodge_forward' : 'dodge_back';
        } else {
          dodgeMove = leftDot >= 0 ? 'dodge_left' : 'dodge_right';
        }
      }
    } else if (hasInput) {
      // Free movement: steer smoothly into input direction without 1-frame snapping
      _camForward.set(-Math.sin(this.lastCameraYaw), 0, -Math.cos(this.lastCameraYaw));
      _camRight.set(Math.cos(this.lastCameraYaw), 0, -Math.sin(this.lastCameraYaw));
      _desiredDir
        .set(0, 0, 0)
        .addScaledVector(_camForward, inputForward)
        .addScaledVector(_camRight, inputRight)
        .normalize();
      targetYaw = Math.atan2(_desiredDir.x, _desiredDir.z);
      dodgeMove = 'dodge_forward';
    } else {
      dodgeMove = 'dodge_back';
    }

    this.queuedComboMove = null;
    this.queuedAttackTimer = 0;
    this.queuedDodge = false;
    this.queuedDodgeTimer = 0;
    this.dodgeReformFired = false;
    const refYaw = targetYaw ?? this.yaw;
    const spec = COMBAT_MOVE_SPECS[dodgeMove];
    const [dLeft, dFwd] = spec.impulseDir;
    const fX = Math.sin(refYaw);
    const fZ = Math.cos(refYaw);
    const lX = Math.cos(refYaw);
    const lZ = -Math.sin(refYaw);
    this.dodgeDirX = fX * dFwd + lX * dLeft;
    this.dodgeDirZ = fZ * dFwd + lZ * dLeft;
    const dLen = Math.hypot(this.dodgeDirX, this.dodgeDirZ) || 1;
    this.dodgeDirX /= dLen;
    this.dodgeDirZ /= dLen;
    _moveVel.set(this.dodgeDirX, 0, this.dodgeDirZ);
    this.character.spawnShadowInkEvasionStart(_moveVel, this.dodgeQualityScale);
    this.startMove(dodgeMove, targetYaw);
  }

  private bufferAttack(moveId: CombatMoveId): void {
    this.queuedComboMove = moveId;
    this.queuedAttackTimer = ATTACK_BUFFER_LIFETIME;
  }

  private ensureWeaponDrawnForInstantStrike(): void {
    if (!this.inCombatStance || !this.character.isWeaponDrawn()) {
      this.inCombatStance = true;
      this.character.setWeaponDrawn(true);
      this.callbacks?.onCombatAudio?.({ kind: 'draw', intensity: 0.72 });
    }
  }

  private startMove(moveId: CombatMoveId, initialTargetYaw: number | null = null): void {
    this.activeMove = moveId;
    this.moveElapsed = 0;
    if (moveId !== 'parry' && moveId !== 'guard_break') {
      this.hitstopTimer = 0;
    }
    this.queuedComboMove = null;
    this.queuedAttackTimer = 0;
    this.queuedDodge = false;
    this.queuedDodgeTimer = 0;
    this.jumpBufferTimer = 0;
    this.moveAudioFired = false;
    this.moveSecondAudioFired = false;
    this.moveSparkFired = false;
    this.moveShakeFired = false;
    this.moveSwapFired = false;
    this.moveHitstopFired = false;
    this.moveGroundInkFired = false;
    this.nextAfterimageIdx = 0;
    this.smoothMoveTargetYaw = initialTargetYaw;
    this.activeHitWindowIdx = -1;
    this.hasPrevBladeSample = false;
    this.hitIdsThisWindow.clear();

    const prevStance = this.inCombatStance;
    const isAttack =
      moveId !== 'draw' &&
      moveId !== 'sheathe' &&
      !moveId.startsWith('dodge_') &&
      !moveId.startsWith('shadow_dash_') &&
      moveId !== 'guard_enter' &&
      moveId !== 'guard_release' &&
      moveId !== 'parry' &&
      moveId !== 'guard_break';
    if (isAttack) {
      this.attackSerial++;
      this.inCombatStance = true;
      if (!this.character.isWeaponDrawn()) {
        this.character.setWeaponDrawn(true);
      }
      // Smooth soft target-assist on attack startup if an enemy or boss is in front of the samurai
      if (this.smoothMoveTargetYaw === null && (this.enemies || this.boss)) {
        const { inputForward, inputRight } = this.readMoveInputs();
        if (inputForward === 0 && inputRight === 0) {
          const near = this.findNearestCombatTarget(
            Math.sin(this.yaw),
            Math.cos(this.yaw),
            moveId === 'dash_attack' ? 6.2 : 4.6
          );
          if (near) {
            const dx = near.position.x - this.position.x;
            const dz = near.position.z - this.position.z;
            if (dx * dx + dz * dz > 0.04) {
              this.smoothMoveTargetYaw = Math.atan2(dx, dz);
            }
          }
        }
      }
    }

    this.character.playCombatMove(moveId);
    if (
      this.inCombatStance !== prevStance ||
      this.isShadowDashMove(moveId) ||
      moveId === 'parry' ||
      moveId === 'guard_break'
    ) {
      this.callbacks?.onCombatStateChange?.();
    }
  }

  private readMoveInputs(): { inputForward: number; inputRight: number } {
    if (this.active && this.benchmarkMoveOverride) {
      return {
        inputForward: this.benchmarkMoveOverride.forward,
        inputRight: this.benchmarkMoveOverride.right,
      };
    }
    let inputForward = 0;
    let inputRight = 0;
    if (this.active) {
      if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) inputForward += 1;
      if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) inputForward -= 1;
      if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) inputRight += 1;
      if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) inputRight -= 1;
    }
    return { inputForward, inputRight };
  }

  public update(
    dt: number,
    elapsed: number,
    cameraYaw: number,
    windGust: number,
    cameraPos: THREE.Vector3,
    lockedTarget: LockOnTarget | null = null
  ): void {
    this.lastCameraYaw = cameraYaw;
    this.lastLockedTarget = lockedTarget;
    let justLandedStrength = 0;

    if (this.inspectLockGrace > 0) {
      this.inspectLockGrace = Math.max(0, this.inspectLockGrace - dt);
    }
    if (this.postHitInvulnTimer > 0) {
      this.postHitInvulnTimer = Math.max(0, this.postHitInvulnTimer - dt);
    }
    if (this.hitReactTimer > 0) {
      this.hitReactTimer = Math.max(0, this.hitReactTimer - dt);
    }

    // Tick defensive & mobility timers
    if (this.parryWindowTimer > 0) {
      this.parryWindowTimer = Math.max(0, this.parryWindowTimer - dt);
    }
    if (this.parryLockoutTimer > 0) {
      this.parryLockoutTimer = Math.max(0, this.parryLockoutTimer - dt);
    }
    if (this.parryBonusTimer > 0) {
      this.parryBonusTimer = Math.max(0, this.parryBonusTimer - dt);
      if (this.parryBonusTimer === 0) {
        this.callbacks?.onCombatStateChange?.();
      }
    }
    if (this.shadowDashCooldownTimer > 0) {
      const prevTenth = Math.ceil(this.shadowDashCooldownTimer * 10);
      this.shadowDashCooldownTimer = Math.max(0, this.shadowDashCooldownTimer - dt);
      const nextTenth =
        this.shadowDashCooldownTimer > 0 ? Math.ceil(this.shadowDashCooldownTimer * 10) : 0;
      if (nextTenth !== prevTenth) {
        this.callbacks?.onCombatStateChange?.();
      }
    }
    if (this.shiftTapWindowTimer > 0) {
      this.shiftTapWindowTimer = Math.max(0, this.shiftTapWindowTimer - dt);
    }
    if (this.active && (this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight'))) {
      this.shiftHeldTime += dt;
    } else {
      this.shiftHeldTime = 0;
    }

    if (this.guardRegenDelayTimer > 0) {
      this.guardRegenDelayTimer = Math.max(0, this.guardRegenDelayTimer - dt);
    }
    if (this.guardBreakTimer > 0) {
      this.guardBreakTimer = Math.max(0, this.guardBreakTimer - dt);
    }
    // Guard stamina regenerates smoothly whenever not actively guarding & regen delay has elapsed
    if (!this.isDead && !this.isGuarding() && this.guardRegenDelayTimer <= 0 && this.guardStamina < GUARD_MAX_STAMINA) {
      const prevBucket = Math.round(this.guardStamina / 4);
      this.guardStamina = Math.min(GUARD_MAX_STAMINA, this.guardStamina + GUARD_STAMINA_REGEN_RATE * dt);
      const nextBucket = Math.round(this.guardStamina / 4);
      if (nextBucket !== prevBucket || this.guardStamina >= GUARD_MAX_STAMINA) {
        this.callbacks?.onCombatStateChange?.();
      }
    }
    if (this.guardBroken && this.guardBreakTimer <= 0 && this.guardStamina >= GUARD_BREAK_RECOVERY_STAMINA) {
      this.guardBroken = false;
      this.callbacks?.onCombatStateChange?.();
    }

    const canControl = !this.isDead && this.hitReactTimer <= 0 && this.guardBreakTimer <= 0;
    if (
      canControl &&
      !this.guardBroken &&
      !this.activeMove &&
      !this.inspectingPoi &&
      this.isGrounded &&
      !this.guardKeyHeld &&
      this.keysHeld.has('KeyG')
    ) {
      this.setGuardHeld(true, false);
    }
    const rawMove = canControl ? this.readMoveInputs() : { inputForward: 0, inputRight: 0 };
    const inputForward = rawMove.inputForward;
    const inputRight = rawMove.inputRight;
    const hasMoveInput = inputForward !== 0 || inputRight !== 0;

    if (this.inspectingPoi && this.inspectLockGrace <= 0 && (hasMoveInput || this.jumpBufferTimer > 0)) {
      this.inspectingPoi = null;
      this.callbacks?.onExitInspectByMove?.();
    }

    if (this.postDodgeWindow > 0) {
      this.postDodgeWindow = Math.max(0, this.postDodgeWindow - dt);
    }
    if (this.queuedAttackTimer > 0) {
      this.queuedAttackTimer = Math.max(0, this.queuedAttackTimer - dt);
      if (this.queuedAttackTimer <= 0) {
        this.queuedComboMove = null;
      }
    }
    if (this.queuedDodgeTimer > 0) {
      this.queuedDodgeTimer = Math.max(0, this.queuedDodgeTimer - dt);
      if (this.queuedDodgeTimer <= 0) {
        this.queuedDodge = false;
      }
    }

    // =========================================================================
    // 1. ADVANCE ACTIVE COMBAT / DODGE / DRAW / SHEATHE MOVE (+ HITSTOP)
    // =========================================================================
    const hitstopActive = this.hitstopTimer > 0;
    if (hitstopActive) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    }
    const combatDt = hitstopActive ? dt * 0.1 : dt;

    let trailActive = false;
    let trailWidthScale = 1.85;
    let crimsonMix = 0.72;
    let trailStyle: InkTrailStyle = 'normal';
    let trailLifetime = 0.44;
    let activeSpec: CombatMoveSpec | null = null;
    let moveNormT = 0;

    if (this.activeMove) {
      activeSpec = COMBAT_MOVE_SPECS[this.activeMove];
      this.moveElapsed += combatDt;
      moveNormT = THREE.MathUtils.clamp(this.moveElapsed / activeSpec.duration, 0, 1);

      // Weapon draw / sheathe physical socket handoff
      if (
        activeSpec.weaponSwapAt !== undefined &&
        !this.moveSwapFired &&
        moveNormT >= activeSpec.weaponSwapAt
      ) {
        this.moveSwapFired = true;
        if (this.activeMove === 'draw') {
          this.character.setWeaponDrawn(true);
          this.inCombatStance = true;
        } else if (this.activeMove === 'sheathe') {
          this.character.setWeaponDrawn(false);
          this.inCombatStance = false;
        }
        this.callbacks?.onCombatStateChange?.();
      }

      // Synchronized blade audio cue
      if (!this.moveAudioFired && moveNormT >= activeSpec.audioAt) {
        this.moveAudioFired = true;
        this.callbacks?.onCombatAudio?.({
          kind: activeSpec.audioKind,
          intensity: activeSpec.audioKind === 'slash_heavy' ? 1.0 : 0.88,
        });
      }

      // Secondary slash audio cue (Double Slash twin cut)
      if (
        activeSpec.secondAudioAt !== undefined &&
        !this.moveSecondAudioFired &&
        moveNormT >= activeSpec.secondAudioAt
      ) {
        this.moveSecondAudioFired = true;
        this.callbacks?.onCombatAudio?.({
          kind: 'slash_light',
          intensity: 0.96,
        });
      }

      // Black-and-crimson samurai silhouette afterimages during dashes and dodges
      if (activeSpec.afterimageTimes) {
        while (
          this.nextAfterimageIdx < activeSpec.afterimageTimes.length &&
          moveNormT >= activeSpec.afterimageTimes[this.nextAfterimageIdx]
        ) {
          this.nextAfterimageIdx++;
          _moveVel.set(this.velocityX, 0, this.velocityZ);
          this.character.spawnDashAfterimage(
            this.activeMove === 'dash_attack' ||
              this.activeMove.startsWith('dodge_') ||
              this.isShadowDashMove(this.activeMove),
            _moveVel
          );
        }
      }

      // Shadow Ink Evasion reform crimson energy burst as character materializes out of dodge
      if (this.activeMove.startsWith('dodge_') && !this.dodgeReformFired && moveNormT >= 0.7) {
        this.dodgeReformFired = true;
        _moveVel.set(this.dodgeDirX, 0, this.dodgeDirZ);
        this.character.spawnShadowInkEvasionReform(_moveVel, this.dodgeQualityScale);
      }

      // Restrained calligraphic air-flick on empty swings (full ink splash fires on actual enemy contact)
      if (
        activeSpec.sparkAt !== undefined &&
        !this.moveSparkFired &&
        moveNormT >= activeSpec.sparkAt
      ) {
        this.moveSparkFired = true;
        const isHeavy = Boolean(activeSpec.heavy);
        this.character.spawnAirBrushFlick(isHeavy);
        if (isHeavy) {
          this.character.spawnDust(this.position, 4, 0.8);
        }
      }

      // Ground ink brush scar on heavy cleaves (aligned along the samurai's cutting vector)
      if (
        activeSpec.groundInkAt !== undefined &&
        !this.moveGroundInkFired &&
        moveNormT >= activeSpec.groundInkAt
      ) {
        this.moveGroundInkFired = true;
        sampleTerrainNormal(this.position.x, this.position.z, _slopeNormal);
        const surfaceY = walkableSurfaceHeightAt(this.position.x, this.position.z);
        const inkScale =
          this.activeMove === 'combo_3' || this.activeMove === 'heavy_finisher'
            ? 1.55
            : this.activeMove === 'vertical'
              ? 1.38
              : 1.15;
        this.character.spawnGroundInkSplatter(surfaceY, _slopeNormal, inkScale, this.yaw);
      }

      // Air-cleave micro-hitstop (only if explicitly defined on spec; enemy-contact hit-stop fires on hit!)
      if (
        activeSpec.hitstopAt !== undefined &&
        activeSpec.hitstopDuration !== undefined &&
        !this.moveHitstopFired &&
        moveNormT >= activeSpec.hitstopAt
      ) {
        this.moveHitstopFired = true;
        this.hitstopTimer = Math.max(this.hitstopTimer, activeSpec.hitstopDuration);
      }

      // Subtle micro-shake only on heavy empty-air swings (heavy punch-zoom is reserved strictly for enemy contact!)
      if (
        activeSpec.cameraShakeAt !== undefined &&
        !this.moveShakeFired &&
        moveNormT >= activeSpec.cameraShakeAt
      ) {
        this.moveShakeFired = true;
        const shakeStrength = activeSpec.cameraShakeStrength ?? 0.011;
        this.callbacks?.onCameraImpulse?.(shakeStrength);
      }

      // Blade sumi-e ink brush ribbon window (supports multi-stroke windows like Double Slash)
      if (activeSpec.trailWidthScale > 0) {
        let inTrailWindow = false;
        if (activeSpec.trailWindows && activeSpec.trailWindows.length > 0) {
          for (let i = 0; i < activeSpec.trailWindows.length; i++) {
            const [twStart, twEnd] = activeSpec.trailWindows[i];
            if (moveNormT >= twStart && moveNormT <= twEnd) {
              inTrailWindow = true;
              break;
            }
          }
        } else if (
          moveNormT >= activeSpec.trailWindow[0] &&
          moveNormT <= activeSpec.trailWindow[1]
        ) {
          inTrailWindow = true;
        }
        if (inTrailWindow) {
          trailActive = true;
          trailWidthScale = activeSpec.trailWidthScale;
          crimsonMix = activeSpec.crimsonMix;
          trailStyle = activeSpec.trailStyle;
          trailLifetime = activeSpec.trailLifetime;
        }
      }

      // Buffered dodge fires cleanly the exact moment the move's dodgeCancelAt window opens
      const dodgeCancelAt = activeSpec.dodgeCancelAt ?? 0.48;
      const canFireBufferedDodge =
        this.queuedDodge &&
        !this.activeMove.startsWith('dodge_') &&
        !this.isShadowDashMove(this.activeMove) &&
        moveNormT >= dodgeCancelAt;

      // Buffered combo / follow-up attack transition inside responsive comboWindow
      const inComboCancel =
        this.queuedComboMove &&
        ((activeSpec.comboWindow && moveNormT >= activeSpec.comboWindow[0]) || moveNormT >= 0.66);

      // Early recovery movement cancel (never interrupts early or active swing frames!)
      const canMoveCancel =
        !this.queuedComboMove &&
        !this.queuedDodge &&
        hasMoveInput &&
        activeSpec.moveCancelAt !== undefined &&
        moveNormT >= activeSpec.moveCancelAt;

      if (canFireBufferedDodge) {
        this.executeDodgeNow(lockedTarget);
        activeSpec = this.activeMove ? COMBAT_MOVE_SPECS[this.activeMove] : null;
        moveNormT = 0;
      } else if (inComboCancel && this.queuedComboMove) {
        const nextId = this.queuedComboMove;
        const nextAimYaw = this.computeAimTargetYaw(lockedTarget, cameraYaw, inputForward, inputRight);
        this.startMove(nextId, nextAimYaw);
        activeSpec = COMBAT_MOVE_SPECS[this.activeMove];
        moveNormT = 0;
      } else if (canMoveCancel || this.moveElapsed >= activeSpec.duration) {
        const finishedId = this.activeMove;
        const prevStance = this.inCombatStance;
        const wasDodge =
          this.activeMove.startsWith('dodge_') || this.isShadowDashMove(this.activeMove);
        if (wasDodge) {
          this.postDodgeWindow = POST_DODGE_DASH_WINDOW;
        } else {
          this.inCombatStance = activeSpec.endsInCombatStance;
        }
        const fadeOut = canMoveCancel
          ? Math.max(0.18, Math.min(0.22, activeSpec.fadeOut))
          : activeSpec.fadeOut;
        this.activeMove = null;
        this.moveElapsed = 0;
        this.queuedComboMove = null;
        this.queuedAttackTimer = 0;
        this.queuedDodge = false;
        this.queuedDodgeTimer = 0;
        this.activeHitWindowIdx = -1;
        this.hasPrevBladeSample = false;
        this.hitIdsThisWindow.clear();
        activeSpec = null;
        this.character.finishCombatMove(fadeOut);
        if (
          this.inCombatStance !== prevStance ||
          this.isShadowDashMove(finishedId) ||
          finishedId === 'parry' ||
          finishedId === 'guard_break'
        ) {
          this.callbacks?.onCombatStateChange?.();
        }
      }
    }

    // =========================================================================
    // 2. COMPUTE DESIRED HORIZONTAL VELOCITY & CHARACTER FACING
    // =========================================================================
    const isGuardingNow = this.isGuarding();
    const isGuardTransition = this.isGuardTransitionMove(this.activeMove);
    const isSprinting =
      this.active &&
      !isGuardingNow &&
      (!this.activeMove || isGuardTransition) &&
      (this.benchmarkMoveOverride
        ? this.benchmarkMoveOverride.sprint
        : this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight'));
    const isWalking =
      (this.active && this.benchmarkMoveOverride?.walk) ||
      this.walkToggle ||
      (this.active && (this.keysHeld.has('AltLeft') || this.keysHeld.has('AltRight')));

    let targetVelX = 0;
    let targetVelZ = 0;

    if (activeSpec && !isGuardTransition) {
      // Smoothly steer into dodge/attack/parry target yaw during early startup frames (zero 1-frame snapping)
      const isDodge = activeSpec.id.startsWith('dodge_');
      const isShadowDash = this.isShadowDashMove(activeSpec.id);
      const isAttack =
        !isDodge &&
        !isShadowDash &&
        activeSpec.id !== 'draw' &&
        activeSpec.id !== 'sheathe' &&
        activeSpec.id !== 'parry' &&
        activeSpec.id !== 'guard_break';
      if (this.smoothMoveTargetYaw !== null && moveNormT < 0.26) {
        const diff = wrapAngleDiff(this.smoothMoveTargetYaw, this.yaw);
        this.yaw += diff * (1 - Math.exp(-14.5 * dt));
      }
      if (isAttack && moveNormT < 0.28) {
        this.smoothTrackAim(dt, lockedTarget, cameraYaw, inputForward, inputRight, 11.0);
      }

      // Momentum lunge / dodge / Shadow Dash impulse curve with clean push-off and grounded deceleration tail
      const [impStart, impEnd] = activeSpec.impulseWindow;
      if (activeSpec.impulseSpeed > 0 && moveNormT >= impStart && moveNormT <= impEnd) {
        const impPhase = (moveNormT - impStart) / Math.max(0.001, impEnd - impStart);
        // Smooth asymmetric launch-and-settle curve (fast push-off, natural foot-plant brake)
        const envelope =
          isDodge || isShadowDash
            ? Math.pow(Math.sin(impPhase * Math.PI), 0.72) * (1 - impPhase * 0.22)
            : Math.sin(impPhase * Math.PI);
        let speed =
          activeSpec.impulseSpeed *
          (isDodge || isShadowDash ? 0.18 + 0.82 * envelope : 0.3 + 0.7 * envelope);

        if (isShadowDash) {
          targetVelX = this.shadowDashDirX * speed;
          targetVelZ = this.shadowDashDirZ * speed;
        } else {
          const fwdX = Math.sin(this.yaw);
          const fwdZ = Math.cos(this.yaw);
          const leftX = Math.cos(this.yaw);
          const leftZ = -Math.sin(this.yaw);
          const [dirLeft, dirFwd] = activeSpec.impulseDir;

          // Prevent forward attack lunges from overshooting past an enemy or boss already at cutting range
          if (isAttack && dirFwd > 0.5 && (this.enemies || this.boss)) {
            const closeEnemy = this.findNearestCombatTarget(fwdX, fwdZ, 1.65);
            if (closeEnemy) {
              const dist = Math.hypot(
                closeEnemy.position.x - this.position.x,
                closeEnemy.position.z - this.position.z
              );
              if (dist < 1.55) {
                speed *= THREE.MathUtils.clamp((dist - 1.0) / 0.55, 0.12, 1.0);
              }
            }
          }

          targetVelX = (fwdX * dirFwd + leftX * dirLeft) * speed;
          targetVelZ = (fwdZ * dirFwd + leftZ * dirLeft) * speed;
        }
      }
      this.moveHoldTime = Math.max(0, this.moveHoldTime - dt * 3.0);
      this.turnRate = THREE.MathUtils.damp(this.turnRate, 0, 12, dt);
    } else if (hasMoveInput && !this.inspectingPoi) {
      this.moveHoldTime = Math.min(0.4, this.moveHoldTime + dt);
      _camForward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      _camRight.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      _desiredDir
        .set(0, 0, 0)
        .addScaledVector(_camForward, inputForward)
        .addScaledVector(_camRight, inputRight);

      if (_desiredDir.lengthSq() > 0.0001) {
        _desiredDir.normalize();
        const useStrafeSpeed = Boolean(lockedTarget) && !isSprinting && !isWalking;
        let targetSpeed = isGuardingNow
          ? GUARD_MOVE_SPEED
          : isSprinting
            ? SPRINT_SPEED
            : isWalking
              ? WALK_SPEED
              : useStrafeSpeed
                ? COMBAT_STRAFE_SPEED
                : RUN_SPEED;

        // Walkable surface slope awareness
        sampleTerrainNormal(this.position.x, this.position.z, _slopeNormal);
        const slopeAngle = Math.acos(THREE.MathUtils.clamp(_slopeNormal.y, 0, 1));
        const uphillDot = -(_desiredDir.x * _slopeNormal.x + _desiredDir.z * _slopeNormal.z);

        if (slopeAngle > MAX_WALKABLE_SLOPE_RAD && uphillDot > 0) {
          const nLen = Math.hypot(_slopeNormal.x, _slopeNormal.z) || 1;
          const unx = _slopeNormal.x / nLen;
          const unz = _slopeNormal.z / nLen;
          const dot = _desiredDir.x * unx + _desiredDir.z * unz;
          _desiredDir.x -= unx * dot;
          _desiredDir.z -= unz * dot;
          if (_desiredDir.lengthSq() > 0.0001) _desiredDir.normalize();
          targetSpeed *= 0.68;
        } else if (uphillDot > 0.05) {
          targetSpeed *= 1 - Math.min(0.24, uphillDot * 0.42);
        }

        // Smooth, grounded character rotation toward movement or locked target
        let desiredYaw = Math.atan2(_desiredDir.x, _desiredDir.z);
        if (lockedTarget && !isSprinting) {
          const tdx = lockedTarget.position.x - this.position.x;
          const tdz = lockedTarget.position.z - this.position.z;
          if (tdx * tdx + tdz * tdz > 0.04) {
            desiredYaw = Math.atan2(tdx, tdz);
          }
        }
        const yawDiff = wrapAngleDiff(desiredYaw, this.yaw);
        const absYawDiff = Math.abs(yawDiff);

        // Planted pivot braking on sharp (>45 deg) non-locked turns so reversals pivot with real weight instead of sliding sideways
        let turnBoost = 1.0;
        if (!lockedTarget && absYawDiff > 0.65) {
          const alignFactor = THREE.MathUtils.clamp(
            0.3 + 0.7 * Math.max(0, Math.cos(Math.min(absYawDiff, Math.PI) * 0.56)),
            0.28,
            1.0
          );
          targetSpeed *= alignFactor;
          turnBoost = 1 + 0.35 * THREE.MathUtils.smoothstep(absYawDiff, 0.85, 2.7);
        }

        targetVelX = _desiredDir.x * targetSpeed;
        targetVelZ = _desiredDir.z * targetSpeed;

        const prevYaw = this.yaw;
        const turnSpeed = (this.isGrounded ? (isSprinting ? 6.6 : 8.0) : 4.8) * turnBoost;
        const maxTurnRate =
          (this.isGrounded
            ? isSprinting
              ? MAX_TURN_RATE_SPRINT
              : MAX_TURN_RATE_GROUND
            : MAX_TURN_RATE_AIR) * turnBoost;
        const maxYawStep = maxTurnRate * dt;
        const rawYawStep = yawDiff * (1 - Math.exp(-turnSpeed * dt));
        this.yaw += THREE.MathUtils.clamp(rawYawStep, -maxYawStep, maxYawStep);
        const instantTurnRate = (this.yaw - prevYaw) / Math.max(dt, 0.001);
        this.turnRate = THREE.MathUtils.damp(this.turnRate, instantTurnRate, 16, dt);
      }
    } else if (this.inspectingPoi) {
      this.moveHoldTime = 0;
      const dx = this.inspectingPoi.position.x - this.position.x;
      const dz = this.inspectingPoi.position.z - this.position.z;
      if (dx * dx + dz * dz > 0.01) {
        const desiredYaw = Math.atan2(dx, dz);
        const yawDiff = wrapAngleDiff(desiredYaw, this.yaw);
        const prevYaw = this.yaw;
        this.yaw += yawDiff * (1 - Math.exp(-7.5 * dt));
        const instantTurnRate = (this.yaw - prevYaw) / Math.max(dt, 0.001);
        this.turnRate = THREE.MathUtils.damp(this.turnRate, instantTurnRate, 16, dt);
      } else {
        this.turnRate = THREE.MathUtils.damp(this.turnRate, 0, 14, dt);
      }
    } else if (lockedTarget) {
      this.moveHoldTime = Math.max(0, this.moveHoldTime - dt * 3.5);
      const dx = lockedTarget.position.x - this.position.x;
      const dz = lockedTarget.position.z - this.position.z;
      if (dx * dx + dz * dz > 0.04) {
        const desiredYaw = Math.atan2(dx, dz);
        const yawDiff = wrapAngleDiff(desiredYaw, this.yaw);
        const prevYaw = this.yaw;
        this.yaw += yawDiff * (1 - Math.exp(-8.2 * dt));
        const instantTurnRate = (this.yaw - prevYaw) / Math.max(dt, 0.001);
        this.turnRate = THREE.MathUtils.damp(this.turnRate, instantTurnRate, 16, dt);
      } else {
        this.turnRate = THREE.MathUtils.damp(this.turnRate, 0, 14, dt);
      }
    } else {
      this.moveHoldTime = Math.max(0, this.moveHoldTime - dt * 4.0);
      this.turnRate = THREE.MathUtils.damp(this.turnRate, 0, 9.5, dt);
    }

    // Grounded ease-in push-off ramp, planted deceleration, & weighted pivot braking on reversals
    const curSpeed = Math.hypot(this.velocityX, this.velocityZ);
    const targetSpd = Math.hypot(targetVelX, targetVelZ);
    const isReversing =
      curSpeed > 0.85 &&
      targetSpd > 0.5 &&
      (this.velocityX * targetVelX + this.velocityZ * targetVelZ) / (curSpeed * targetSpd) < -0.25;

    const launchLambda = THREE.MathUtils.lerp(
      5.2,
      7.8,
      THREE.MathUtils.smoothstep(this.moveHoldTime, 0, 0.18)
    );
    const isPostImpulseRecovery =
      activeSpec !== null &&
      !isGuardTransition &&
      activeSpec.impulseSpeed > 0 &&
      moveNormT > activeSpec.impulseWindow[1];
    const activeMoveLambda =
      !activeSpec || isGuardTransition
        ? 14.0
        : isPostImpulseRecovery
          ? activeSpec.id === 'dash_attack'
            ? 8.6
            : activeSpec.id.startsWith('dodge_') || this.isShadowDashMove(activeSpec.id)
              ? 10.5
              : 10.8
          : activeSpec.id.startsWith('dodge_') || this.isShadowDashMove(activeSpec.id)
            ? 21.0
            : 16.5;

    const accelLambda =
      activeSpec && !isGuardTransition
        ? activeMoveLambda
        : this.isGrounded
          ? isReversing
            ? 11.2
            : hasMoveInput
              ? launchLambda
              : 6.8
          : hasMoveInput
            ? 4.2
            : 1.8;

    this.velocityX = THREE.MathUtils.damp(this.velocityX, targetVelX, accelLambda, dt);
    this.velocityZ = THREE.MathUtils.damp(this.velocityZ, targetVelZ, accelLambda, dt);

    // Prevent micro-drift when coming to a complete stop
    if (!hasMoveInput && (!activeSpec || isGuardTransition) && this.isGrounded) {
      if (this.velocityX * this.velocityX + this.velocityZ * this.velocityZ < 0.0025) {
        this.velocityX = 0;
        this.velocityZ = 0;
      }
    }

    // Coyote time & jump buffer
    if (this.isGrounded) {
      this.coyoteTimer = 0.12;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
      if (
        canControl &&
        this.coyoteTimer > 0 &&
        !this.inspectingPoi &&
        (!this.activeMove || isGuardTransition)
      ) {
        this.guardKeyHeld = false;
        this.parryWindowTimer = 0;
        this.velocityY = JUMP_VELOCITY;
        this.isGrounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.character.spawnDust(this.position, 4, 0.78);
        this.callbacks?.onFootstep?.({ type: 'jump', intensity: 0.72 });
      }
    }

    // Apply horizontal motion (pauses briefly during micro-hitstop) & resolve swept collisions
    // High-speed Shadow Dash sub-steps movement in <=0.16m increments so walls/pillars/enemies are NEVER tunneled through.
    const moveDt = hitstopActive ? dt * 0.15 : dt;
    const prevX = this.position.x;
    const prevZ = this.position.z;
    const stepDx = this.velocityX * moveDt;
    const stepDz = this.velocityZ * moveDt;
    const stepDist = Math.hypot(stepDx, stepDz);
    const subSteps = this.isShadowDashMove(this.activeMove)
      ? Math.max(1, Math.min(10, Math.ceil(stepDist / 0.16)))
      : 1;

    let hitWall = false;
    let hitEnemyBody = false;
    for (let s = 0; s < subSteps; s++) {
      this.position.x += stepDx / subSteps;
      this.position.z += stepDz / subSteps;

      if (resolvePlayerCollisions(this.position, PLAYER_RADIUS, PLAYER_HEIGHT, this.colliders)) {
        hitWall = true;
      }
      if (this.enemies && this.enemies.resolvePlayerOverlap(this.position, PLAYER_RADIUS)) {
        hitEnemyBody = true;
      }
      if (this.boss && this.boss.resolvePlayerOverlap(this.position, PLAYER_RADIUS)) {
        hitEnemyBody = true;
      }
    }

    if ((hitWall || hitEnemyBody) && moveDt > 0.0005) {
      const actualVx = (this.position.x - prevX) / moveDt;
      const actualVz = (this.position.z - prevZ) / moveDt;
      this.velocityX = THREE.MathUtils.lerp(this.velocityX, actualVx, 0.7);
      this.velocityZ = THREE.MathUtils.lerp(this.velocityZ, actualVz, 0.7);
    }

    // Exact walkable stone/stair/terrace surface vertical grounding
    const groundY = walkableSurfaceHeightAt(this.position.x, this.position.z);
    if (this.isGrounded) {
      const dropDiff = this.position.y - groundY;
      if (dropDiff > 0.48) {
        this.isGrounded = false;
        this.velocityY = 0;
      } else {
        this.position.y = groundY;
        this.velocityY = 0;
      }
    } else {
      this.velocityY += GRAVITY * dt;
      this.position.y += this.velocityY * dt;
      if (this.position.y <= groundY) {
        const impactSpeed = Math.abs(this.velocityY);
        this.position.y = groundY;
        this.velocityY = 0;
        this.isGrounded = true;
        justLandedStrength = THREE.MathUtils.clamp((impactSpeed - 2.2) / 10.5, 0.22, 1.0);
      }
    }

    this.syncCharacterTransform();

    // Sample surface normal & centered forward/back slope pitch for smooth stair/hill leaning
    sampleTerrainNormal(this.position.x, this.position.z, _slopeNormal);
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const aheadY = walkableSurfaceHeightAt(this.position.x + fwdX * 0.45, this.position.z + fwdZ * 0.45);
    const behindY = walkableSurfaceHeightAt(this.position.x - fwdX * 0.45, this.position.z - fwdZ * 0.45);
    const slopePitch = Math.atan2(aheadY - behindY, 0.9);

    // Choose locomotion state (continuous walk/run/sprint blending handled inside SamuraiCharacter!)
    const actualHorizSpeed = Math.hypot(this.velocityX, this.velocityZ);
    const wasLocomoting =
      this.animInput.locomotion !== 'idle' && this.animInput.locomotion !== 'combatIdle';
    const moveThreshold = wasLocomoting ? 0.14 : 0.24;
    let locomotion: LocomotionAnimState = this.inCombatStance ? 'combatIdle' : 'idle';

    if (this.inspectingPoi) {
      locomotion = 'inspect';
    } else if (!this.isGrounded) {
      locomotion = this.velocityY >= 0 ? 'jumpRise' : 'jumpFall';
    } else if (actualHorizSpeed > moveThreshold && (!this.activeMove || isGuardTransition)) {
      if ((lockedTarget || isGuardingNow) && !isSprinting) {
        const leftX = Math.cos(this.yaw);
        const leftZ = -Math.sin(this.yaw);
        const fwdComp = (this.velocityX * fwdX + this.velocityZ * fwdZ) / actualHorizSpeed;
        const leftComp = (this.velocityX * leftX + this.velocityZ * leftZ) / actualHorizSpeed;
        if (Math.abs(leftComp) > Math.abs(fwdComp) * 0.85) {
          locomotion = leftComp > 0 ? 'strafeLeft' : 'strafeRight';
        } else if (fwdComp < -0.2) {
          locomotion = 'walkBack';
        } else {
          locomotion = actualHorizSpeed > 2.95 ? 'run' : 'walk';
        }
      } else if (actualHorizSpeed > 4.75) {
        locomotion = 'sprint';
      } else if (actualHorizSpeed > 2.55) {
        locomotion = 'run';
      } else {
        locomotion = 'walk';
      }
    }

    this.animInput.locomotion = locomotion;
    this.animInput.activeCombatMove = this.activeMove;
    this.animInput.combatMoveNormalizedTime = moveNormT;
    this.animInput.inCombatStance = this.inCombatStance;
    this.animInput.isGuarding = isGuardingNow;
    this.animInput.horizontalSpeed = actualHorizSpeed;
    this.animInput.verticalVelocity = this.velocityY;
    this.animInput.turnRate = this.turnRate;
    this.animInput.slopePitch = this.isGrounded ? slopePitch : 0;
    this.animInput.isGrounded = this.isGrounded;
    this.animInput.justLandedStrength = justLandedStrength;
    this.animInput.windGust = windGust;
    this.animInput.trailActive = trailActive;
    this.animInput.trailWidthScale = trailWidthScale;
    this.animInput.crimsonMix = crimsonMix;
    this.animInput.trailStyle = trailStyle;
    this.animInput.trailLifetime = trailLifetime;
    this.animInput.groundSurfaceY = groundY;
    this.animInput.terrainNormal = _slopeNormal;
    this.animInput.hitstopActive = hitstopActive;

    const stepEvent = this.character.update(dt, elapsed, this.animInput, cameraPos);
    if (stepEvent) {
      this.callbacks?.onFootstep?.(stepEvent);
    }

    // =========================================================================
    // 3. FRAME-SYNCHRONIZED 3D SWEPT-BLADE HIT DETECTION AGAINST ENEMIES
    // =========================================================================
    if (this.activeMove && activeSpec && activeSpec.hitWindows && this.character.isWeaponDrawn()) {
      this.character.getBladeSegmentWorld(_currBladeBase, _currBladeTip);

      let winIdx = -1;
      for (let i = 0; i < activeSpec.hitWindows.length; i++) {
        const [wStart, wEnd] = activeSpec.hitWindows[i];
        if (moveNormT >= wStart && moveNormT <= wEnd) {
          winIdx = i;
          break;
        }
      }

      if (winIdx !== this.activeHitWindowIdx) {
        this.activeHitWindowIdx = winIdx;
        this.hitIdsThisWindow.clear();
      }

      if (winIdx >= 0 && (this.enemies || this.boss)) {
        if (!this.hasPrevBladeSample) {
          _prevBladeBase.copy(_currBladeBase);
          _prevBladeTip.copy(_currBladeTip);
        }

        _slashDir.subVectors(_currBladeTip, _prevBladeTip);
        if (_slashDir.lengthSq() < 0.0001) {
          _slashDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        } else {
          _slashDir.normalize();
        }

        _bladeHits.length = 0;
        const soulFlameActive = Boolean(this.magicSystem?.isSoulFlameActive());
        const soulFlameMult = this.magicSystem ? this.magicSystem.getSoulFlameDamageMultiplier() : 1.0;
        const damageMult = (this.parryBonusTimer > 0 ? 1.25 : 1.0) * soulFlameMult;
        const strikeDesc = {
          moveId: this.activeMove,
          damage: Math.round((activeSpec.damage ?? 22) * damageMult),
          heavy: Boolean(activeSpec.heavy),
          knockbackSpeed: activeSpec.knockbackSpeed ?? 2.6,
          staggerDuration: activeSpec.staggerDuration ?? 0.34,
          slashDir: _slashDir,
        };
        let hitCount = 0;
        if (this.enemies) {
          hitCount += this.enemies.testBladeSweep(
            _prevBladeBase,
            _prevBladeTip,
            _currBladeBase,
            _currBladeTip,
            strikeDesc,
            this.hitIdsThisWindow,
            _bladeHits
          );
        }
        if (this.boss) {
          hitCount += this.boss.testBladeSweep(
            _prevBladeBase,
            _prevBladeTip,
            _currBladeBase,
            _currBladeTip,
            strikeDesc,
            this.hitIdsThisWindow,
            _bladeHits
          );
        }
        if (hitCount > 0 && this.parryBonusTimer > 0) {
          this.parryBonusTimer = 0;
        }

        if (hitCount > 0) {
          const isHeavy = Boolean(activeSpec.heavy);
          let hasCleanHit = false;
          let hasBlocked = false;
          let hasParried = false;

          for (let h = 0; h < hitCount; h++) {
            const hit = _bladeHits[h];
            const outcome = hit.outcome ?? 'hit';

            if (outcome === 'parried') {
              hasParried = true;
              // Defender cleanly deflected our blade — recoil without unfair instant HP loss
              _playerHitDir.set(
                this.position.x - hit.contactPoint.x,
                0,
                this.position.z - hit.contactPoint.z
              );
              const dLen = Math.hypot(_playerHitDir.x, _playerHitDir.z) || 1;
              const rx = _playerHitDir.x / dLen;
              const rz = _playerHitDir.z / dLen;
              this.velocityX = rx * 4.2;
              this.velocityZ = rz * 4.2;
              this.hitReactTimer = Math.max(this.hitReactTimer, 0.28);
              this.activeMove = null;
              this.moveElapsed = 0;
              this.queuedComboMove = null;
              this.queuedAttackTimer = 0;
              this.hasPrevBladeSample = false;
              this.activeHitWindowIdx = -1;
              this.hitstopTimer = Math.max(this.hitstopTimer, 0.068);
              _playerHitDir.set(rx, 0.35, rz).normalize();
              this.character.spawnBlockClash(hit.contactPoint, _playerHitDir, true, false);
              this.callbacks?.onCombatAudio?.({ kind: 'parry', intensity: 1.0 });
              if (this.callbacks?.onCameraKick) {
                this.callbacks.onCameraKick(0.042, true);
              } else {
                this.callbacks?.onCameraImpulse?.(0.042);
              }
              continue;
            }

            if (outcome === 'blocked') {
              hasBlocked = true;
              _playerHitDir.set(
                this.position.x - hit.contactPoint.x,
                0.28,
                this.position.z - hit.contactPoint.z
              ).normalize();
              this.character.spawnBlockClash(hit.contactPoint, _playerHitDir, isHeavy, false);
              this.magicSystem?.gainEnergy(3);
              this.callbacks?.onCombatHit?.(hit);
              continue;
            }

            hasCleanHit = true;
            // Apply Soul Flame burn DoT on clean sword hits while blade enchantment is active
            if (soulFlameActive) {
              if (hit.targetId === BOSS_ID) {
                this.boss?.applyBurn(10, 3.0);
              } else {
                this.enemies?.applyBurn(hit.targetId, 10, 3.0);
              }
            }
            // Only query surface height & normal when stamping a primary heavy ground scar
            let hitGroundY = this.position.y;
            if (isHeavy && h === 0) {
              hitGroundY = walkableSurfaceHeightAt(hit.contactPoint.x, hit.contactPoint.z);
              sampleTerrainNormal(hit.contactPoint.x, hit.contactPoint.z, _slopeNormal);
            }
            this.character.spawnContactInkBurst(
              hit.contactPoint,
              _slashDir,
              hitGroundY,
              _slopeNormal,
              isHeavy,
              h
            );
            if (isHeavy) {
              this.moveGroundInkFired = true;
            }
            this.callbacks?.onCombatHit?.(hit);
          }

          if (hasCleanHit) {
            const contactStop = activeSpec.hitstopOnContact ?? (isHeavy ? 0.068 : 0.036);
            this.hitstopTimer = Math.max(this.hitstopTimer, contactStop);
            this.callbacks?.onCombatAudio?.({
              kind: isHeavy ? 'hit_heavy' : 'hit_light',
              intensity: isHeavy ? 1.0 : 0.88,
            });
            const kickStrength = activeSpec.cameraKickOnHit ?? (isHeavy ? 0.052 : 0.022);
            if (this.callbacks?.onCameraKick) {
              this.callbacks.onCameraKick(kickStrength, isHeavy);
            } else {
              this.callbacks?.onCameraImpulse?.(kickStrength);
            }
            this.magicSystem?.gainEnergy(9);
          } else if (hasBlocked && !hasParried) {
            this.hitstopTimer = Math.max(this.hitstopTimer, isHeavy ? 0.042 : 0.026);
            this.callbacks?.onCombatAudio?.({
              kind: 'block',
              intensity: isHeavy ? 0.92 : 0.78,
            });
            const kickStrength = isHeavy ? 0.026 : 0.014;
            if (this.callbacks?.onCameraKick) {
              this.callbacks.onCameraKick(kickStrength, false);
            } else {
              this.callbacks?.onCameraImpulse?.(kickStrength);
            }
          }
        }
      }

      _prevBladeBase.copy(_currBladeBase);
      _prevBladeTip.copy(_currBladeTip);
      this.hasPrevBladeSample = true;
    } else {
      this.hasPrevBladeSample = false;
      this.activeHitWindowIdx = -1;
    }
  }

  private computeAimTargetYaw(
    lockedTarget: LockOnTarget | null,
    cameraYaw: number,
    inputForward: number,
    inputRight: number
  ): number | null {
    if (lockedTarget) {
      const dx = lockedTarget.position.x - this.position.x;
      const dz = lockedTarget.position.z - this.position.z;
      if (dx * dx + dz * dz > 0.04) {
        return Math.atan2(dx, dz);
      }
    }
    if (inputForward !== 0 || inputRight !== 0) {
      _camForward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      _camRight.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      _desiredDir
        .set(0, 0, 0)
        .addScaledVector(_camForward, inputForward)
        .addScaledVector(_camRight, inputRight);
      if (_desiredDir.lengthSq() > 0.001) {
        return Math.atan2(_desiredDir.x, _desiredDir.z);
      }
    }
    if (this.enemies || this.boss) {
      const near = this.findNearestCombatTarget(Math.sin(this.yaw), Math.cos(this.yaw), 4.8);
      if (near) {
        const dx = near.position.x - this.position.x;
        const dz = near.position.z - this.position.z;
        if (dx * dx + dz * dz > 0.04) {
          return Math.atan2(dx, dz);
        }
      }
    }
    return null;
  }

  private smoothTrackAim(
    dt: number,
    lockedTarget: LockOnTarget | null,
    cameraYaw: number,
    inputForward: number,
    inputRight: number,
    speed: number
  ): void {
    let desiredYaw: number | null = null;
    if (lockedTarget) {
      const dx = lockedTarget.position.x - this.position.x;
      const dz = lockedTarget.position.z - this.position.z;
      if (dx * dx + dz * dz > 0.04) {
        desiredYaw = Math.atan2(dx, dz);
      }
    } else if (inputForward !== 0 || inputRight !== 0) {
      _camForward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      _camRight.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      _desiredDir
        .set(0, 0, 0)
        .addScaledVector(_camForward, inputForward)
        .addScaledVector(_camRight, inputRight);
      if (_desiredDir.lengthSq() > 0.001) {
        desiredYaw = Math.atan2(_desiredDir.x, _desiredDir.z);
      }
    } else if (this.enemies || this.boss) {
      const near = this.findNearestCombatTarget(Math.sin(this.yaw), Math.cos(this.yaw), 4.6);
      if (near) {
        const dx = near.position.x - this.position.x;
        const dz = near.position.z - this.position.z;
        if (dx * dx + dz * dz > 0.04) {
          desiredYaw = Math.atan2(dx, dz);
        }
      }
    }
    if (desiredYaw !== null) {
      const diff = wrapAngleDiff(desiredYaw, this.yaw);
      this.yaw += diff * (1 - Math.exp(-speed * dt));
    }
  }

  private syncCharacterTransform(): void {
    this.character.group.position.copy(this.position);
    this.character.group.rotation.y = this.yaw;
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (!this.active) return;

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (!e.repeat) {
        if (this.shiftTapWindowTimer > 0) {
          this.shiftTapWindowTimer = 0;
          this.shiftTapArmed = false;
          this.triggerShadowDash(undefined, this.lastLockedTarget);
        } else {
          this.shiftHeldTime = 0;
          this.shiftTapArmed = true;
        }
      }
      this.keysHeld.add(e.code);
    } else if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'AltLeft' ||
      e.code === 'AltRight'
    ) {
      this.keysHeld.add(e.code);
    } else if (e.code === 'KeyG') {
      this.keysHeld.add('KeyG');
      if (!e.repeat) {
        this.setGuardHeld(true);
      }
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (!this.activeMove) {
        this.jumpBufferTimer = 0.14;
      }
    } else if ((e.code === 'KeyC' || e.code === 'CapsLock') && !e.repeat) {
      this.walkToggle = !this.walkToggle;
      this.callbacks?.onWalkToggleChange?.(this.walkToggle);
    } else if (e.code === 'KeyR' && !e.repeat) {
      this.toggleCombatStance();
    } else if (e.code === 'KeyK' && !e.repeat) {
      this.triggerLightCombo();
    } else if (e.code === 'KeyL' && !e.repeat) {
      this.triggerAttack('vertical');
    } else if (e.code === 'KeyU' && !e.repeat) {
      this.triggerAttack('double_slash');
    } else if (e.code === 'KeyO' && !e.repeat) {
      this.triggerAttack('heavy_finisher');
    } else if (e.code === 'KeyQ' && !e.repeat) {
      this.triggerAttack('dash_attack');
    } else if (e.code === 'KeyT' && !e.repeat) {
      this.triggerAttack('diagonal');
    } else if (e.code === 'KeyX' && !e.repeat) {
      this.triggerAttack('horizontal');
    } else if (e.code === 'KeyF' && !e.repeat) {
      this.callbacks?.onRequestDodge?.();
    } else if (e.code === 'Tab' && !e.repeat) {
      e.preventDefault();
      this.callbacks?.onRequestToggleLockOn?.(true);
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keysHeld.delete(e.code);
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (this.shiftTapArmed && this.shiftHeldTime <= SHIFT_TAP_MAX_HOLD) {
        this.shiftTapWindowTimer = SHIFT_DOUBLE_TAP_WINDOW;
      }
      this.shiftTapArmed = false;
      this.shiftHeldTime = 0;
    } else if (e.code === 'KeyG') {
      this.setGuardHeld(false);
    }
  };

  private handleBlur = () => {
    this.keysHeld.clear();
    this.guardKeyHeld = false;
    this.parryWindowTimer = 0;
    this.shiftTapArmed = false;
    this.shiftTapWindowTimer = 0;
    this.shiftHeldTime = 0;
  };

  private bindEvents(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  public dispose(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}
