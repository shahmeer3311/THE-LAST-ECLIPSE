import * as THREE from 'three';
import { LockOnTarget } from './types';

const MAX_LOCK_RANGE = 26.5;
const BREAK_LOCK_RANGE = 30.5;

const _toTarget = new THREE.Vector3();
const _camForward = new THREE.Vector3();

/**
 * Extensible Phase 4+ Lock-On Targeting System ready for future enemies.
 * Supports registering/unregistering combat targets, camera-cone target selection,
 * smooth target cycling, automatic out-of-range release, and a subtle diegetic
 * crimson-gold 3D world-space lock diamond reticle.
 */
export class LockOnSystem {
  public readonly group = new THREE.Group();
  private readonly targets: LockOnTarget[] = [];
  private lockedTarget: LockOnTarget | null = null;

  // Subtle 3D crimson-gold diamond reticle mounted in world space
  private readonly reticleGroup = new THREE.Group();
  private readonly outerRing: THREE.LineLoop;
  private readonly innerDiamond: THREE.Mesh;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'InkboundLockOnReticle';
    this.reticleGroup.visible = false;

    // Crisp outer diamond ring
    const pts = [
      new THREE.Vector3(0, 0.22, 0),
      new THREE.Vector3(0.22, 0, 0),
      new THREE.Vector3(0, -0.22, 0),
      new THREE.Vector3(-0.22, 0, 0),
    ];
    const ringGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const ringMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#df5564'),
      transparent: true,
      opacity: 0.88,
      depthTest: false,
    });
    this.outerRing = new THREE.LineLoop(ringGeo, ringMat);
    this.outerRing.renderOrder = 20;

    // Tiny solid burnished-gold center pip
    const pipGeo = new THREE.PlaneGeometry(0.068, 0.068);
    pipGeo.rotateZ(Math.PI / 4);
    const pipMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e6b85c'),
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.innerDiamond = new THREE.Mesh(pipGeo, pipMat);
    this.innerDiamond.renderOrder = 21;

    this.geometries.push(ringGeo, pipGeo);
    this.materials.push(ringMat, pipMat);

    this.reticleGroup.add(this.outerRing, this.innerDiamond);
    this.group.add(this.reticleGroup);
  }

  public registerTarget(target: LockOnTarget): void {
    if (!this.targets.some((t) => t.id === target.id)) {
      this.targets.push(target);
    }
  }

  public unregisterTarget(id: string): void {
    const idx = this.targets.findIndex((t) => t.id === id);
    if (idx !== -1) {
      if (this.lockedTarget?.id === id) {
        this.lockedTarget = null;
      }
      this.targets.splice(idx, 1);
    }
  }

  public getTargets(): readonly LockOnTarget[] {
    return this.targets;
  }

  public getLockedTarget(): LockOnTarget | null {
    return this.lockedTarget;
  }

  public clearLock(): void {
    this.lockedTarget = null;
    this.reticleGroup.visible = false;
  }

  /**
   * Toggles lock-on to the best valid target in front of the player/camera,
   * or cycles to the next valid target if `cycleIfLocked` is true.
   */
  public toggleOrCycle(
    playerPos: THREE.Vector3,
    cameraYaw: number,
    cycleIfLocked = false
  ): LockOnTarget | null {
    if (this.lockedTarget && !this.lockedTarget.active) {
      this.clearLock();
    }

    const candidates = this.findSortedCandidates(playerPos, cameraYaw);
    if (candidates.length === 0) {
      this.clearLock();
      return null;
    }

    if (!this.lockedTarget) {
      this.lockedTarget = candidates[0];
      return this.lockedTarget;
    }

    // If an active enemy entered range while locked onto a non-combat practice anchor,
    // snap immediately to the highest-priority enemy instead of staying on scenery.
    if (this.lockedTarget.category !== 'enemy' && candidates[0].category === 'enemy') {
      this.lockedTarget = candidates[0];
      return this.lockedTarget;
    }

    if (!cycleIfLocked) {
      this.clearLock();
      return null;
    }

    if (candidates.length === 1) {
      this.clearLock();
      return null;
    }

    const curIdx = candidates.findIndex((t) => t.id === this.lockedTarget?.id);
    if (curIdx === -1 || curIdx === candidates.length - 1) {
      // Completed full cycle -> disengage cleanly
      this.clearLock();
      return null;
    }

    this.lockedTarget = candidates[curIdx + 1];
    return this.lockedTarget;
  }

  /**
   * Scores active targets within MAX_LOCK_RANGE prioritizing camera forward cone + proximity.
   * When any living active enemy is within lock range, only enemy targets are returned so
   * Shrine Relics and practice pillars cannot interrupt combat targeting.
   */
  public findSortedCandidates(playerPos: THREE.Vector3, cameraYaw: number): LockOnTarget[] {
    _camForward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    const enemyScored: { target: LockOnTarget; score: number }[] = [];
    const practiceScored: { target: LockOnTarget; score: number }[] = [];

    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      if (!t.active) continue;
      _toTarget.subVectors(t.position, playerPos);
      _toTarget.y = 0;
      const dist = _toTarget.length();
      if (dist > MAX_LOCK_RANGE || dist < 0.4) continue;

      _toTarget.divideScalar(dist);
      const facingDot = _toTarget.dot(_camForward); // -1..1
      const score = dist * 0.65 - facingDot * 8.5;
      if (t.category === 'enemy') {
        enemyScored.push({ target: t, score });
      } else {
        practiceScored.push({ target: t, score });
      }
    }

    const chosen = enemyScored.length > 0 ? enemyScored : practiceScored;
    chosen.sort((a, b) => a.score - b.score);
    return chosen.map((s) => s.target);
  }

  public update(
    elapsed: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    isPlayerMode: boolean
  ): boolean {
    if (!isPlayerMode || !this.lockedTarget || !this.lockedTarget.active) {
      const hadLock = this.lockedTarget !== null;
      this.reticleGroup.visible = false;
      if (hadLock) {
        this.lockedTarget = null;
        return true;
      }
      return false;
    }

    const dist = Math.hypot(
      this.lockedTarget.position.x - playerPos.x,
      this.lockedTarget.position.z - playerPos.z
    );
    if (dist > BREAK_LOCK_RANGE) {
      this.lockedTarget = null;
      this.reticleGroup.visible = false;
      return true;
    }

    this.reticleGroup.visible = true;
    this.reticleGroup.position.set(
      this.lockedTarget.position.x,
      this.lockedTarget.position.y + this.lockedTarget.heightOffset,
      this.lockedTarget.position.z
    );
    this.reticleGroup.lookAt(cameraPos);
    const subtleBreath = 1.0 + Math.sin(elapsed * 3.4) * 0.05;
    this.outerRing.scale.setScalar(subtleBreath);
    this.outerRing.rotation.z = Math.sin(elapsed * 1.4) * 0.06;
    return false;
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
