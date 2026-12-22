import * as THREE from 'three';
import { walkableSurfaceHeightAt } from './terrain';
import { CollisionVolume, LockOnTarget, PointOfInterest } from './types';

const MIN_DISTANCE = 2.65;
const MAX_DISTANCE = 9.4;
const DEFAULT_DISTANCE = 5.5;
const CAMERA_COLLISION_MARGIN = 0.36;

// Module-scoped helpers to keep per-frame GC allocations at zero
const _pivot = new THREE.Vector3();
const _desiredEye = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _inspectEye = new THREE.Vector3();
const _inspectLook = new THREE.Vector3();
const _blendedLook = new THREE.Vector3();
const _lockLook = new THREE.Vector3();

export interface ThirdPersonCameraCallbacks {
  onPrimaryAttack?: () => void;
  onSecondaryAttack?: () => void;
  onToggleLockOn?: () => void;
}

/**
 * Analytic segment intersection against registered OBB & cylinder CollisionVolumes.
 * Returns normalized fraction t in [0, 1] of earliest hit along (origin -> target)
 * so the third-person camera avoids walls, pillars, and shrine roofs with zero raycast overhead.
 */
export function computeCameraObstacleFraction(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  colliders: readonly CollisionVolume[]
): number {
  _rayDir.subVectors(target, origin);
  const segLen = _rayDir.length();
  if (segLen < 0.001) return 1.0;

  let bestT = 1.0;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind === 'box') {
      const rot = c.rotationY ?? 0;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);

      // Transform segment endpoints into box local space (inverse of Three.js Y-rotation)
      const ox = origin.x - c.center.x;
      const oy = origin.y - c.center.y;
      const oz = origin.z - c.center.z;
      const lox = ox * cos - oz * sin;
      const loz = ox * sin + oz * cos;

      const ldx = _rayDir.x * cos - _rayDir.z * sin;
      const ldy = _rayDir.y;
      const ldz = _rayDir.x * sin + _rayDir.z * cos;

      const hx = c.halfExtents.x + CAMERA_COLLISION_MARGIN;
      const hy = c.halfExtents.y + CAMERA_COLLISION_MARGIN;
      const hz = c.halfExtents.z + CAMERA_COLLISION_MARGIN;

      let tMin = 0.0;
      let tMax = bestT;

      // X slab
      if (Math.abs(ldx) < 1e-6) {
        if (lox < -hx || lox > hx) continue;
      } else {
        let t1 = (-hx - lox) / ldx;
        let t2 = (hx - lox) / ldx;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      // Y slab
      if (Math.abs(ldy) < 1e-6) {
        if (oy < -hy || oy > hy) continue;
      } else {
        let t1 = (-hy - oy) / ldy;
        let t2 = (hy - oy) / ldy;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      // Z slab
      if (Math.abs(ldz) < 1e-6) {
        if (loz < -hz || loz > hz) continue;
      } else {
        let t1 = (-hz - loz) / ldz;
        let t2 = (hz - loz) / ldz;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (tMin > 0.05 && tMin < bestT) {
        bestT = tMin;
      }
    } else {
      // Vertical finite cylinder intersection
      const r = c.radius + CAMERA_COLLISION_MARGIN;
      const ox = origin.x - c.center.x;
      const oz = origin.z - c.center.z;
      const a = _rayDir.x * _rayDir.x + _rayDir.z * _rayDir.z;
      if (a < 1e-6) continue;
      const b = 2 * (ox * _rayDir.x + oz * _rayDir.z);
      const cc = ox * ox + oz * oz - r * r;
      const disc = b * b - 4 * a * cc;
      if (disc < 0) continue;

      const tHit = (-b - Math.sqrt(disc)) / (2 * a);
      if (tHit > 0.05 && tHit < bestT) {
        const hitY = origin.y + _rayDir.y * tHit;
        const minY = c.center.y - c.height * 0.5 - CAMERA_COLLISION_MARGIN;
        const maxY = c.center.y + c.height * 0.5 + CAMERA_COLLISION_MARGIN;
        if (hitY >= minY && hitY <= maxY) {
          bestT = tHit;
        }
      }
    }
  }

  return bestT;
}

/**
 * Smooth third-person follow camera featuring orbit rotation, scroll zoom,
 * analytic obstacle + terrain clearance, lock-on framing assist, subtle impact
 * impulse, click-vs-drag attack discrimination, and curated relic inspection transitions.
 */
export class ThirdPersonCameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLElement;
  private readonly colliders: readonly CollisionVolume[];
  private readonly callbacks?: ThirdPersonCameraCallbacks;

  private active = false;
  private yaw = 0;
  private targetYaw = 0;
  private pitch = 0.21;
  private targetPitch = 0.21;
  private distance = DEFAULT_DISTANCE;
  private targetDistance = DEFAULT_DISTANCE;
  private currentDistance = DEFAULT_DISTANCE;
  private sprintPullback = 0;

  private isDragging = false;
  private activePointerId: number | null = null;
  private downButton = -1;
  private downTime = 0;
  private dragAccumPx = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private smoothedPos = new THREE.Vector3();
  private smoothedLook = new THREE.Vector3();
  private initialized = false;

  private inspectingPoi: PointOfInterest | null = null;
  private inspectBlend = 0;
  private lastInspectEye = new THREE.Vector3();
  private lastInspectLook = new THREE.Vector3();
  private hasLastInspectPose = false;

  // Subtle damped combat camera impact impulse + heavy hit punch-zoom
  private shakeEnergy = 0;
  private shakePhase = 0;
  private punchZoom = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    colliders: readonly CollisionVolume[],
    callbacks?: ThirdPersonCameraCallbacks
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.colliders = colliders;
    this.callbacks = callbacks;
    this.bindEvents();
  }

  public getYaw(): number {
    return this.yaw;
  }

  public addImpulse(strength: number): void {
    this.shakeEnergy = Math.min(0.046, this.shakeEnergy + strength);
  }

  /** Subtle damped impulse + brief close-in weight kick for heavy sword strikes and enemy hits. */
  public addCombatKick(strength: number, heavy = false): void {
    this.addImpulse(strength);
    this.punchZoom = Math.min(0.2, this.punchZoom + (heavy ? 0.14 : 0.045));
  }

  public setActive(active: boolean, playerPos?: THREE.Vector3, playerYaw?: number): void {
    this.active = active;
    if (!active) {
      this.isDragging = false;
      this.activePointerId = null;
      this.inspectingPoi = null;
      this.inspectBlend = 0;
      this.shakeEnergy = 0;
      this.punchZoom = 0;
      return;
    }

    if (playerPos && playerYaw !== undefined) {
      this.snapBehindPlayer(playerPos, playerYaw);
    }
  }

  public snapBehindPlayer(playerPos: THREE.Vector3, playerYaw: number): void {
    const camYaw = playerYaw - Math.PI;
    this.yaw = this.targetYaw = camYaw;
    this.pitch = this.targetPitch = 0.21;
    this.distance = this.targetDistance = this.currentDistance = DEFAULT_DISTANCE;
    this.sprintPullback = 0;
    this.inspectingPoi = null;
    this.inspectBlend = 0;
    this.hasLastInspectPose = false;
    this.shakeEnergy = 0;
    this.punchZoom = 0;

    this.computeOrbitVectors(playerPos, this.currentDistance, _pivot, _desiredEye);
    this.smoothedPos.copy(_desiredEye);
    this.smoothedLook.copy(_pivot);
    this.initialized = true;
    this.camera.position.copy(this.smoothedPos);
    this.camera.lookAt(this.smoothedLook);
  }

  public setInspectingPoi(poi: PointOfInterest | null): void {
    this.inspectingPoi = poi;
  }

  private computeOrbitVectors(
    playerPos: THREE.Vector3,
    dist: number,
    outPivot: THREE.Vector3,
    outEye: THREE.Vector3
  ): void {
    // Mid-torso pivot frames full warrior silhouette (kabuto horns down to boots + moonlit shadows)
    outPivot.set(playerPos.x, playerPos.y + 1.24, playerPos.z);
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);

    const shoulderOffset = 0.28;
    const rightX = cosYaw;
    const rightZ = -sinYaw;

    outEye.set(
      outPivot.x + sinYaw * cosPitch * dist + rightX * shoulderOffset,
      outPivot.y + sinPitch * dist,
      outPivot.z + cosYaw * cosPitch * dist + rightZ * shoulderOffset
    );
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    lockedTarget: LockOnTarget | null = null,
    playerSpeed = 0
  ): void {
    if (!this.active) return;

    // Gentle automatic framing behind the samurai toward locked target (unless user is actively orbiting)
    if (lockedTarget && !this.isDragging && !this.inspectingPoi) {
      const dx = lockedTarget.position.x - playerPos.x;
      const dz = lockedTarget.position.z - playerPos.z;
      if (dx * dx + dz * dz > 0.25) {
        // Camera looks along (-sin(camYaw), -cos(camYaw)); match vector (dx, dz)
        const desiredCamYaw = Math.atan2(-dx, -dz);
        const diff = Math.atan2(
          Math.sin(desiredCamYaw - this.targetYaw),
          Math.cos(desiredCamYaw - this.targetYaw)
        );
        this.targetYaw += diff * (1 - Math.exp(-5.5 * dt));
        this.targetPitch = THREE.MathUtils.damp(this.targetPitch, 0.2, 4.5, dt);
      }
    }

    // Smooth orbit, zoom, subtle sprint distance pullback, & damped combat impact kick
    this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 14, dt);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 14, dt);
    const targetSprintExtra = THREE.MathUtils.smoothstep(playerSpeed, 4.1, 5.85) * 0.36;
    this.sprintPullback = THREE.MathUtils.damp(this.sprintPullback, targetSprintExtra, 4.2, dt);
    this.punchZoom = THREE.MathUtils.damp(this.punchZoom, 0, 8.8, dt);
    this.distance = THREE.MathUtils.damp(
      this.distance,
      THREE.MathUtils.clamp(
        this.targetDistance + this.sprintPullback - this.punchZoom,
        MIN_DISTANCE,
        MAX_DISTANCE
      ),
      11,
      dt
    );

    // Compute unobstructed desired camera position
    this.computeOrbitVectors(playerPos, this.distance, _pivot, _desiredEye);

    // Analytic obstacle avoidance against all shrine CollisionVolumes
    const hitFrac = computeCameraObstacleFraction(_pivot, _desiredEye, this.colliders);
    const obstructedDist = Math.max(1.25, this.distance * hitFrac);

    const distLambda = obstructedDist < this.currentDistance ? 24 : 7.5;
    this.currentDistance = THREE.MathUtils.damp(this.currentDistance, obstructedDist, distLambda, dt);
    this.computeOrbitVectors(playerPos, this.currentDistance, _pivot, _desiredEye);

    // Walkable surface floor clearance (courtyard, steps, and North Terrace)
    const camFloorY = walkableSurfaceHeightAt(_desiredEye.x, _desiredEye.z) + 0.55;
    if (_desiredEye.y < camFloorY) {
      _desiredEye.y = camFloorY;
    }

    // Lock-on framing look point blends gently between player shoulder and locked target
    if (lockedTarget && !this.inspectingPoi) {
      _lockLook.set(
        lockedTarget.position.x,
        lockedTarget.position.y + lockedTarget.heightOffset * 0.85,
        lockedTarget.position.z
      );
      _blendedLook.copy(_pivot).lerp(_lockLook, 0.32);
    } else {
      _blendedLook.copy(_pivot);
    }

    // Smoothly blend into and out of curated relic framing when inspecting a Point of Interest
    const targetInspect = this.inspectingPoi ? 1 : 0;
    this.inspectBlend = THREE.MathUtils.damp(this.inspectBlend, targetInspect, 5.2, dt);

    if (this.inspectingPoi) {
      this.lastInspectEye.set(...this.inspectingPoi.viewPosition);
      this.lastInspectLook.set(...this.inspectingPoi.viewLookAt);
      this.hasLastInspectPose = true;
    }

    if (this.hasLastInspectPose && this.inspectBlend > 0.002) {
      _inspectEye.copy(this.lastInspectEye);
      _inspectLook.copy(this.lastInspectLook).lerp(_pivot, 0.22);
      _desiredEye.lerp(_inspectEye, this.inspectBlend);
      _blendedLook.lerp(_inspectLook, this.inspectBlend);
    } else if (!this.inspectingPoi) {
      this.hasLastInspectPose = false;
    }

    if (!this.initialized) {
      this.smoothedPos.copy(_desiredEye);
      this.smoothedLook.copy(_blendedLook);
      this.initialized = true;
    } else {
      const followXZLambda = this.inspectBlend > 0.05 ? 6.5 : 14.5;
      const followYLambda = this.inspectBlend > 0.05 ? 6.5 : 10.5;
      const lookXZLambda = 16.0;
      const lookYLambda = 11.5;

      this.smoothedPos.x = THREE.MathUtils.damp(this.smoothedPos.x, _desiredEye.x, followXZLambda, dt);
      this.smoothedPos.y = THREE.MathUtils.damp(this.smoothedPos.y, _desiredEye.y, followYLambda, dt);
      this.smoothedPos.z = THREE.MathUtils.damp(this.smoothedPos.z, _desiredEye.z, followXZLambda, dt);

      this.smoothedLook.x = THREE.MathUtils.damp(this.smoothedLook.x, _blendedLook.x, lookXZLambda, dt);
      this.smoothedLook.y = THREE.MathUtils.damp(this.smoothedLook.y, _blendedLook.y, lookYLambda, dt);
      this.smoothedLook.z = THREE.MathUtils.damp(this.smoothedLook.z, _blendedLook.z, lookXZLambda, dt);
    }

    // Apply weighty damped combat impulse (vertical settle bias, zero buzzy jitter at rest)
    this.camera.position.copy(this.smoothedPos);
    if (this.shakeEnergy > 0.0005) {
      this.shakePhase += dt * 30;
      this.camera.position.x += Math.sin(this.shakePhase) * this.shakeEnergy * 0.55;
      this.camera.position.y += Math.cos(this.shakePhase * 1.18) * this.shakeEnergy * 0.85;
      this.shakeEnergy = THREE.MathUtils.damp(this.shakeEnergy, 0, 16, dt);
    } else {
      this.shakeEnergy = 0;
    }
    this.camera.lookAt(this.smoothedLook);
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (!this.active) return;

    if (e.button === 1) {
      e.preventDefault();
      this.callbacks?.onToggleLockOn?.();
      return;
    }

    if (e.button !== 0 && e.button !== 2) return;
    this.isDragging = true;
    this.activePointerId = e.pointerId;
    this.downButton = e.button;
    this.downTime = performance.now();
    this.dragAccumPx = 0;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.domElement.setPointerCapture?.(e.pointerId);
    this.domElement.style.cursor = 'grabbing';
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.active || !this.isDragging) return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragAccumPx += Math.hypot(dx, dy);

    // Wait past tiny click jitter threshold before orbiting so quick attack clicks stay rock steady
    if (this.dragAccumPx < 4.5) return;

    const sensitivity = 0.0042;
    this.targetYaw -= dx * sensitivity;
    this.targetPitch = THREE.MathUtils.clamp(
      this.targetPitch + dy * sensitivity,
      -0.28,
      1.05
    );
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

    const wasClick =
      this.active &&
      this.isDragging &&
      this.dragAccumPx < 6.5 &&
      performance.now() - this.downTime < 280;
    const btn = this.downButton;

    this.isDragging = false;
    this.activePointerId = null;
    this.downButton = -1;
    if (this.active) {
      this.domElement.style.cursor = 'grab';
    }

    if (wasClick) {
      if (btn === 0) {
        this.callbacks?.onPrimaryAttack?.();
      } else if (btn === 2) {
        this.callbacks?.onSecondaryAttack?.();
      }
    }
  };

  private handleContextMenu = (e: MouseEvent) => {
    if (this.active) {
      e.preventDefault();
    }
  };

  private handleWheel = (e: WheelEvent) => {
    if (!this.active) return;
    e.preventDefault();
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance + e.deltaY * 0.0045,
      MIN_DISTANCE,
      MAX_DISTANCE
    );
  };

  private handleBlur = () => {
    this.isDragging = false;
    this.activePointerId = null;
    this.downButton = -1;
    if (this.active) {
      this.domElement.style.cursor = 'grab';
    }
  };

  private bindEvents(): void {
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.domElement.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('blur', this.handleBlur);
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('blur', this.handleBlur);
  }
}
