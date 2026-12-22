import * as THREE from 'three';
import { groundHeightAt } from './terrain';
import { CameraPreset, ExplorationMode } from './types';

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'vista',
    label: 'Main Vista',
    position: [0.2, 3.1, 14.6],
    lookAt: [0.0, 4.6, -24.0],
  },
  {
    id: 'arena',
    label: 'Central Arena',
    position: [-12.8, 5.8, 11.4],
    lookAt: [1.5, 2.2, -5.0],
  },
  {
    id: 'shrine',
    label: 'East Shrine',
    position: [4.2, 3.9, 4.4],
    lookAt: [22.8, 4.4, -4.0],
  },
  {
    id: 'ruins',
    label: 'Ruined Wing',
    position: [-5.8, 4.2, 7.6],
    lookAt: [-22.5, 2.8, -5.0],
  },
  {
    id: 'aerial',
    label: 'Aerial Map',
    position: [0.0, 34.0, 31.0],
    lookAt: [0.0, 0.5, -5.0],
  },
];

export type CameraMode = ExplorationMode;

// Module-scoped math helpers to avoid per-frame GC allocations
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpTarget = new THREE.Vector3();

/**
 * Free-flying Phase 1 inspection camera with smooth mouse-drag look,
 * WASD + Q/E flight, scroll glide, exponential damping on presets,
 * and automatic terrain clearance clamping.
 */
export class FreeFlyCameraController {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private mode: CameraMode = 'title';

  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;

  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activePointerId: number | null = null;

  private keysHeld = new Set<string>();
  private velocity = new THREE.Vector3();

  // Smooth damped preset transition state
  private transitionActive = false;
  private transitionPos = new THREE.Vector3();
  private transitionYaw = 0;
  private transitionPitch = 0;

  private activePresetId = 'vista';
  private onPresetChange?: (presetId: string) => void;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    onPresetChange?: (presetId: string) => void
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.onPresetChange = onPresetChange;

    this.snapToPreset('vista');
    this.bindEvents();
  }

  public setMode(mode: CameraMode, syncFromCamera = false): void {
    this.mode = mode;
    if (mode === 'freefly') {
      if (syncFromCamera) {
        _lookEuler.setFromQuaternion(this.camera.quaternion, 'YXZ');
        this.yaw = this.targetYaw = _lookEuler.y;
        this.pitch = this.targetPitch = THREE.MathUtils.clamp(
          _lookEuler.x,
          -Math.PI * 0.45,
          Math.PI * 0.45
        );
        this.transitionActive = false;
        this.velocity.set(0, 0, 0);
      } else {
        this.transitionToPreset(this.activePresetId);
      }
    } else {
      this.keysHeld.clear();
      this.velocity.set(0, 0, 0);
      this.isDragging = false;
      this.activePointerId = null;
      this.transitionActive = false;
    }
  }

  public getActivePresetId(): string {
    return this.activePresetId;
  }

  public snapToPreset(presetId: string): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId) ?? CAMERA_PRESETS[0];
    this.activePresetId = preset.id;
    this.camera.position.set(...preset.position);
    const { yaw, pitch } = this.computeYawPitch(
      this.camera.position,
      _tmpTarget.set(...preset.lookAt)
    );
    this.yaw = this.targetYaw = yaw;
    this.pitch = this.targetPitch = pitch;
    this.applyRotation();
    this.transitionActive = false;
    this.onPresetChange?.(preset.id);
  }

  public transitionToPreset(presetId: string): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId) ?? CAMERA_PRESETS[0];
    this.activePresetId = preset.id;
    this.transitionPos.set(...preset.position);
    const { yaw, pitch } = this.computeYawPitch(
      this.transitionPos,
      _tmpTarget.set(...preset.lookAt)
    );
    this.transitionYaw = yaw;
    this.transitionPitch = pitch;
    this.transitionActive = true;
    this.velocity.set(0, 0, 0);
    this.onPresetChange?.(preset.id);
  }

  /** Smoothly glides the inspection camera to a custom vantage point (e.g., a discovered relic). */
  public transitionToView(
    position: [number, number, number],
    lookAt: [number, number, number]
  ): void {
    this.transitionPos.set(...position);
    const { yaw, pitch } = this.computeYawPitch(
      this.transitionPos,
      _tmpTarget.set(...lookAt)
    );
    this.transitionYaw = yaw;
    this.transitionPitch = pitch;
    this.transitionActive = true;
    this.velocity.set(0, 0, 0);
  }

  private computeYawPitch(
    from: THREE.Vector3,
    to: THREE.Vector3
  ): { yaw: number; pitch: number } {
    _lookMat.lookAt(from, to, _up);
    _lookEuler.setFromRotationMatrix(_lookMat, 'YXZ');
    return { yaw: _lookEuler.y, pitch: _lookEuler.x };
  }

  private applyRotation(): void {
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }

  private cancelTransition(): void {
    if (this.transitionActive) {
      this.transitionActive = false;
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
    }
  }

  public update(delta: number, elapsed: number): void {
    if (this.mode === 'player') {
      return;
    }
    if (this.mode === 'title') {
      // Serene atmospheric breathing camera centered on the Shrine Entrance, samurai silhouette & Blood-Red Moon
      const swayX = Math.sin(elapsed * 0.22) * 1.15;
      const swayY = Math.cos(elapsed * 0.17) * 0.24;
      this.camera.position.set(0.2 + swayX, 3.15 + swayY, 22.8 + Math.sin(elapsed * 0.14) * 0.55);
      _tmpTarget.set(0, 4.5, -24.0);
      this.camera.lookAt(_tmpTarget);
      return;
    }

    if (this.transitionActive) {
      const posLambda = 5.5;
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        this.transitionPos.x,
        posLambda,
        delta
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        this.transitionPos.y,
        posLambda,
        delta
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        this.transitionPos.z,
        posLambda,
        delta
      );

      // Shortest-angle yaw interpolation
      let yawDiff = ((this.transitionYaw - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.yaw += yawDiff * (1 - Math.exp(-6.0 * delta));
      this.pitch = THREE.MathUtils.damp(this.pitch, this.transitionPitch, 6.0, delta);
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
      this.applyRotation();

      if (
        this.camera.position.distanceToSquared(this.transitionPos) < 0.002 &&
        Math.abs(yawDiff) < 0.004 &&
        Math.abs(this.transitionPitch - this.pitch) < 0.004
      ) {
        this.transitionActive = false;
      }
      return;
    }

    // Smoothly damp look angles
    this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 14, delta);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 14, delta);
    this.applyRotation();

    // Free-flight keyboard movement
    _move.set(0, 0, 0);
    this.camera.getWorldDirection(_forward).normalize();
    _right.crossVectors(_forward, _up).normalize();

    if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) _move.add(_forward);
    if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) _move.sub(_forward);
    if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) _move.add(_right);
    if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) _move.sub(_right);
    if (this.keysHeld.has('KeyE') || this.keysHeld.has('Space')) _move.y += 1;
    if (this.keysHeld.has('KeyQ') || this.keysHeld.has('KeyC')) _move.y -= 1;

    const boost = this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight') ? 2.25 : 1.0;
    const speed = 11.5 * boost;

    if (_move.lengthSq() > 0.0001) {
      _move.normalize().multiplyScalar(speed);
    }

    // Exponential velocity damping for weighty, silky camera flight
    const accelLambda = _move.lengthSq() > 0.0001 ? 9.5 : 8.0;
    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, _move.x, accelLambda, delta);
    this.velocity.y = THREE.MathUtils.damp(this.velocity.y, _move.y, accelLambda, delta);
    this.velocity.z = THREE.MathUtils.damp(this.velocity.z, _move.z, accelLambda, delta);

    this.camera.position.addScaledVector(this.velocity, delta);

    // Keep camera smoothly within inspectable world volume & above terrain
    const horizDist = Math.hypot(this.camera.position.x, this.camera.position.z);
    if (horizDist > 88) {
      const clampRatio = 88 / horizDist;
      this.camera.position.x *= clampRatio;
      this.camera.position.z *= clampRatio;
    }
    const minY = groundHeightAt(this.camera.position.x, this.camera.position.z) + 0.85;
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, minY, 56);
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (this.mode !== 'freefly') return;
    if (e.button !== 0 && e.button !== 2) return;
    this.cancelTransition();
    this.isDragging = true;
    this.activePointerId = e.pointerId;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.domElement.setPointerCapture?.(e.pointerId);
    this.domElement.style.cursor = 'grabbing';
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.isDragging || this.mode !== 'freefly') return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const sensitivity = 0.0036;
    this.targetYaw -= dx * sensitivity;
    this.targetPitch = THREE.MathUtils.clamp(
      this.targetPitch - dy * sensitivity,
      -Math.PI * 0.45,
      Math.PI * 0.45
    );
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    this.isDragging = false;
    this.activePointerId = null;
    this.domElement.style.cursor = this.mode === 'freefly' ? 'grab' : 'default';
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.mode !== 'freefly') return;
    e.preventDefault();
    this.cancelTransition();
    this.camera.getWorldDirection(_forward).normalize();
    const step = THREE.MathUtils.clamp(-e.deltaY * 0.015, -3.5, 3.5);
    this.camera.position.addScaledVector(_forward, step);
    const minY = groundHeightAt(this.camera.position.x, this.camera.position.z) + 0.85;
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, minY, 56);
  };

  private handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (this.mode !== 'freefly') return;
    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'KeyQ' ||
      e.code === 'KeyE' ||
      e.code === 'KeyC' ||
      e.code === 'Space' ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      this.cancelTransition();
      this.keysHeld.add(e.code);
    }

    // Number keys 1-5 jump cleanly to inspection camera presets
    if (e.code.startsWith('Digit')) {
      const idx = Number(e.code.replace('Digit', '')) - 1;
      if (idx >= 0 && idx < CAMERA_PRESETS.length) {
        this.transitionToPreset(CAMERA_PRESETS[idx].id);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keysHeld.delete(e.code);
  };

  private handleBlur = () => {
    this.keysHeld.clear();
    this.isDragging = false;
    this.activePointerId = null;
    this.domElement.style.cursor = 'grab';
  };

  private bindEvents(): void {
    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.domElement.addEventListener('wheel', this.handleWheel, { passive: false });
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}
