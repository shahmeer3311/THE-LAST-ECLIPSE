import * as THREE from 'three';
import { ShrineCombatEnemies } from './combatEnemies';
import { walkableSurfaceHeightAt } from './terrain';
import {
  CollisionVolume,
  CombatAudioEvent,
  EncounterStageStatus,
  LevelAreaId,
  LevelBannerEvent,
  LevelProgressSnapshot,
} from './types';

export const SHRINE_GATE_SEAL_COLLIDER_ID = 'shrine-gate-seal';
export const LEVEL_START_SPAWN = new THREE.Vector3(0, 0, 18.8);

export interface LevelProgressionCallbacks {
  onAudio?: (event: CombatAudioEvent) => void;
  onProgressChange?: (snapshot: LevelProgressSnapshot) => void;
  onBossAtmosphereChange?: (intensity: number) => void;
  onBossApproachEnter?: () => void;
}

interface AreaMetadata {
  index: number;
  title: string;
}

const AREA_META: Record<LevelAreaId, AreaMetadata> = {
  entrance: { index: 1, title: 'Shrine Entrance' },
  first_encounter: { index: 2, title: 'Outer Courtyard' },
  main_courtyard: { index: 3, title: 'Main Courtyard' },
  shrine_gate: { index: 4, title: 'North Shrine Gate' },
  boss_approach: { index: 5, title: 'Boss Approach' },
};

interface GateWispParticle {
  active: boolean;
  ambient: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  phase: number;
}

const _dummy = new THREE.Object3D();
const _sealedTint = new THREE.Color('#c93446');
const _unlockedTint = new THREE.Color('#d2a266');
const _tmpColor = new THREE.Color();

function createGateWardTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  // Subtle smoky obsidian-crimson veil fading softly toward edges
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0.0, 'rgba(12, 8, 14, 0.08)');
  bgGrad.addColorStop(0.22, 'rgba(42, 10, 18, 0.44)');
  bgGrad.addColorStop(0.55, 'rgba(135, 24, 40, 0.52)');
  bgGrad.addColorStop(0.86, 'rgba(44, 10, 18, 0.42)');
  bgGrad.addColorStop(1.0, 'rgba(12, 8, 14, 0.02)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Vertical sumi-e ink brush barrier streaks
  for (let i = 0; i < 16; i++) {
    const x = (i + 0.5) * (w / 16);
    const width = 3 + ((i * 7) % 6);
    const inkGrad = ctx.createLinearGradient(0, 12, 0, h - 12);
    inkGrad.addColorStop(0, 'rgba(10, 7, 12, 0)');
    inkGrad.addColorStop(0.3, i % 3 === 0 ? 'rgba(218, 56, 72, 0.72)' : 'rgba(14, 10, 18, 0.65)');
    inkGrad.addColorStop(0.7, i % 2 === 0 ? 'rgba(182, 34, 52, 0.55)' : 'rgba(10, 8, 14, 0.58)');
    inkGrad.addColorStop(1, 'rgba(10, 7, 12, 0)');
    ctx.fillStyle = inkGrad;
    ctx.fillRect(x - width * 0.5, 10, width, h - 20);
  }

  // Horizontal calligraphic binding bands (shimenawa-inspired ward lines)
  const bands = [h * 0.28, h * 0.5, h * 0.72];
  for (let i = 0; i < bands.length; i++) {
    const by = bands[i];
    ctx.strokeStyle = i === 1 ? 'rgba(246, 112, 118, 0.88)' : 'rgba(196, 48, 66, 0.68)';
    ctx.lineWidth = i === 1 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(6, by);
    ctx.bezierCurveTo(w * 0.33, by - 5, w * 0.66, by + 5, w - 6, by);
    ctx.stroke();
  }

  // Central talisman seal diamond
  ctx.strokeStyle = 'rgba(255, 178, 162, 0.82)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.24);
  ctx.lineTo(w * 0.64, h * 0.5);
  ctx.lineTo(w * 0.5, h * 0.76);
  ctx.lineTo(w * 0.36, h * 0.5);
  ctx.closePath();
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGroundSigilTexture(style: 'seal' | 'path'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Soft ink wash ground halo
  const wash = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.48);
  wash.addColorStop(0, style === 'seal' ? 'rgba(16, 10, 16, 0.52)' : 'rgba(12, 10, 16, 0.36)');
  wash.addColorStop(0.65, style === 'seal' ? 'rgba(110, 22, 34, 0.26)' : 'rgba(65, 18, 28, 0.16)');
  wash.addColorStop(1, 'rgba(10, 8, 14, 0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, size, size);

  // Enso-style broken ink brush outer circle
  ctx.strokeStyle = style === 'seal' ? 'rgba(225, 68, 82, 0.82)' : 'rgba(162, 54, 68, 0.52)';
  ctx.lineWidth = style === 'seal' ? 7 : 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.38, 0.18, Math.PI * 1.88);
  ctx.stroke();

  // Inner concentric brush ring
  ctx.strokeStyle = style === 'seal' ? 'rgba(255, 185, 158, 0.58)' : 'rgba(28, 18, 26, 0.58)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.26, 0.55, Math.PI * 2.3);
  ctx.stroke();

  // Radial sumi-e ink notches (8 compass ticks)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r0 = size * 0.29;
    const r1 = size * 0.44;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(232, 74, 86, 0.72)' : 'rgba(18, 12, 20, 0.72)';
    ctx.lineWidth = i % 2 === 0 ? 4 : 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Structured First Playable Level & Encounter Progression Controller for INKBOUND.
 *
 * Divides the existing Japanese shrine courtyard into 5 sequential dark-fantasy areas
 * (South -> North) while reusing ShrineCombatEnemies as the single source of truth for
 * enemy AI, HP, coordination, and death:
 *   1. Shrine Entrance       (z > 11.5)   — Atmospheric lantern-lit South Avenue arrival
 *   2. Outer Courtyard       (z <= 11.5)  — Encounter 1: 2 Shadow-Oni sentinels
 *   3. Main Courtyard        (inner plaza) — Encounter 2: Ashen Courtyard Oni gate warden
 *   4. North Shrine Gate     (z = -22.2)  — Physical + visual crimson ink ward barrier
 *   5. Boss Approach         (z <= -22.6) — North Steps & Altar of the Inkbound Moon + Level Complete
 */
export class LevelProgressionController {
  public readonly group = new THREE.Group();

  private readonly enemies: ShrineCombatEnemies;
  private readonly colliders: CollisionVolume[];
  private readonly callbacks?: LevelProgressionCallbacks;

  // Watertight barrier collider sealing the gap between wall-n-w1 (x=-7.4) and wall-n-e1 (x=+7.4)
  private readonly gateCollider: CollisionVolume = {
    id: SHRINE_GATE_SEAL_COLLIDER_ID,
    kind: 'box',
    center: new THREE.Vector3(0, 2.2, -22.2),
    halfExtents: new THREE.Vector3(7.4, 2.2, 0.55),
    category: 'boundary',
  };

  // Progression state
  private areaId: LevelAreaId = 'entrance';
  private encounter1Status: EncounterStageStatus = 'pending';
  private encounter2Status: EncounterStageStatus = 'pending';
  private enc1ClearGraceTimer = 0;
  private gateUnlocked = false;
  private gateUnlockAnim = 0; // 0 = sealed, 1 = fully dissolved
  private gateBlockedPulse = 0;
  private bossApproachTriggered = false;
  private bossApproachIntensity = 0;
  private levelCompleted = false;

  // Transient HUD banner toast
  private bannerCounter = 0;
  private activeBanner: LevelBannerEvent | null = null;
  private bannerRemaining = 0;

  // Snapshot change-detection cache
  private lastEmittedSignature = '';

  // Lightweight diegetic visual resources
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly gateVisualGroup = new THREE.Group();
  private readonly veilMat: THREE.MeshBasicMaterial;
  private readonly ringOuterMesh: THREE.Mesh;
  private readonly ringInnerMesh: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly gateDecalMat: THREE.MeshBasicMaterial;
  private readonly altarSealMat: THREE.MeshBasicMaterial;

  // Single pooled InstancedMesh for both gate-shatter bursts and Area 5 Boss Approach dark-ink wisps
  private readonly wispInst: THREE.InstancedMesh;
  private readonly wisps: GateWispParticle[] = [];

  constructor(
    enemies: ShrineCombatEnemies,
    colliders: CollisionVolume[],
    callbacks?: LevelProgressionCallbacks
  ) {
    this.group.name = 'InkboundLevelProgression';
    this.enemies = enemies;
    this.colliders = colliders;
    this.callbacks = callbacks;

    const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    const wardTex = createGateWardTexture();
    const sealTex = createGroundSigilTexture('seal');
    const pathTex = createGroundSigilTexture('path');
    if (wardTex) this.textures.push(wardTex);
    if (sealTex) this.textures.push(sealTex);
    if (pathTex) this.textures.push(pathTex);

    // 1. Sealed North Sanctuary Gate Crimson-Ink Barrier (z = -22.2)
    this.gateVisualGroup.name = 'NorthShrineGateSeal';
    const gateGroundY = walkableSurfaceHeightAt(0, -22.2);

    this.veilMat = new THREE.MeshBasicMaterial({
      ...(wardTex ? { map: wardTex } : {}),
      color: new THREE.Color('#d4364a'),
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    });
    this.materials.push(this.veilMat);

    // Main Torii archway ward veil (spans x = -3.68 .. +3.68 between North Torii pillars)
    const centerVeilGeo = regGeo(new THREE.PlaneGeometry(7.36, 4.75));
    const centerVeil = new THREE.Mesh(centerVeilGeo, this.veilMat);
    centerVeil.position.set(0, gateGroundY + 2.42, -22.2);
    centerVeil.renderOrder = 6;
    this.gateVisualGroup.add(centerVeil);

    // Flanking ward curtains between Torii pillars (x = ±3.8) and North perimeter walls (x = ±7.4)
    const flankVeilGeo = regGeo(new THREE.PlaneGeometry(3.5, 3.05));
    const flankWest = new THREE.Mesh(flankVeilGeo, this.veilMat);
    flankWest.position.set(-5.58, gateGroundY + 1.56, -22.2);
    flankWest.renderOrder = 6;
    const flankEast = new THREE.Mesh(flankVeilGeo, this.veilMat);
    flankEast.position.set(5.58, gateGroundY + 1.56, -22.2);
    flankEast.renderOrder = 6;
    this.gateVisualGroup.add(flankWest, flankEast);

    // Suspended counter-rotating crimson ink-seal rings centered in the Torii gate
    this.ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ee4c5c'),
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    });
    this.materials.push(this.ringMat);

    const outerRingGeo = regGeo(new THREE.RingGeometry(1.18, 1.32, 32));
    this.ringOuterMesh = new THREE.Mesh(outerRingGeo, this.ringMat);
    this.ringOuterMesh.position.set(0, gateGroundY + 2.72, -22.1);
    this.ringOuterMesh.renderOrder = 7;

    const innerRingGeo = regGeo(new THREE.RingGeometry(0.62, 0.72, 6));
    this.ringInnerMesh = new THREE.Mesh(innerRingGeo, this.ringMat);
    this.ringInnerMesh.position.set(0, gateGroundY + 2.72, -22.06);
    this.ringInnerMesh.renderOrder = 7;
    this.gateVisualGroup.add(this.ringOuterMesh, this.ringInnerMesh);
    this.group.add(this.gateVisualGroup);

    // 2. Diegetic Ground Sumi-e Storytelling & Threshold Seals (zero z-fighting via polygonOffset)
    const groundDecalGeo = regGeo(new THREE.PlaneGeometry(5.2, 5.2));
    groundDecalGeo.rotateX(-Math.PI * 0.5);

    this.gateDecalMat = new THREE.MeshBasicMaterial({
      ...(sealTex ? { map: sealTex } : {}),
      color: _sealedTint.clone(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.materials.push(this.gateDecalMat);

    const gateDecal = new THREE.Mesh(groundDecalGeo, this.gateDecalMat);
    gateDecal.position.set(0, walkableSurfaceHeightAt(0, -20.5) + 0.025, -20.5);
    gateDecal.renderOrder = 2;
    this.group.add(gateDecal);

    // Subtle dark-ink guiding threshold rings at Area 1->2 Entrance and Area 3 Plaza
    const pathDecalMat = new THREE.MeshBasicMaterial({
      ...(pathTex ? { map: pathTex } : {}),
      color: new THREE.Color('#9c3b48'),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.materials.push(pathDecalMat);

    const entranceThresholdDecal = new THREE.Mesh(groundDecalGeo, pathDecalMat);
    entranceThresholdDecal.scale.setScalar(0.82);
    entranceThresholdDecal.position.set(0, walkableSurfaceHeightAt(0, 11.4) + 0.024, 11.4);
    entranceThresholdDecal.renderOrder = 2;
    this.group.add(entranceThresholdDecal);

    // Area 5 Boss Approach — Corrupted Crimson-Ink Ritual Seal in front of the North Altar
    this.altarSealMat = new THREE.MeshBasicMaterial({
      ...(sealTex ? { map: sealTex } : {}),
      color: new THREE.Color('#c43448'),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.materials.push(this.altarSealMat);

    const altarDecal = new THREE.Mesh(groundDecalGeo, this.altarSealMat);
    altarDecal.scale.setScalar(1.18);
    altarDecal.position.set(0, walkableSurfaceHeightAt(0, -28.6) + 0.028, -28.6);
    altarDecal.renderOrder = 2;
    this.group.add(altarDecal);

    // 3. Pooled InstancedMesh for Area 5 Boss Approach Dark-Ink Embers & Gate Shatter Wisps (1 draw call)
    const wispGeo = regGeo(new THREE.DodecahedronGeometry(0.115, 0));
    const wispMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#220c14'),
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this.materials.push(wispMat);

    const totalWisps = 36;
    const ambientCount = 14;
    this.wispInst = new THREE.InstancedMesh(wispGeo, wispMat, totalWisps);
    this.wispInst.frustumCulled = false;
    this.wispInst.renderOrder = 11;

    const altarY = walkableSurfaceHeightAt(0, -30.5);
    for (let i = 0; i < totalWisps; i++) {
      const isAmbient = i < ambientCount;
      const angle = (i / Math.max(1, ambientCount)) * Math.PI * 2;
      const radius = 1.6 + (i % 4) * 1.05;
      const ax = Math.cos(angle) * radius;
      const az = -30.4 + Math.sin(angle) * (radius * 0.72);
      const life = 2.6 + (i % 5) * 0.55;
      this.wisps.push({
        active: isAmbient,
        ambient: isAmbient,
        age: isAmbient ? ((i * 0.47) % life) : 0,
        lifetime: life,
        pos: new THREE.Vector3(ax, altarY + 0.25 + (i % 4) * 0.45, az),
        vel: new THREE.Vector3(Math.cos(angle) * 0.14, 0.55 + (i % 3) * 0.18, Math.sin(angle) * 0.14),
        scale: isAmbient ? 0.55 + (i % 3) * 0.24 : 1.0,
        phase: i * 1.37,
      });
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.wispInst.setMatrixAt(i, _dummy.matrix);
    }
    this.wispInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.wispInst);

    // Ensure gate starts sealed with exactly one barrier collider
    this.ensureGateColliderLocked();
  }

  public isGateUnlocked(): boolean {
    return this.gateUnlocked;
  }

  public isLevelCompleted(): boolean {
    return this.levelCompleted;
  }

  public getCurrentAreaId(): LevelAreaId {
    return this.areaId;
  }

  public getBossApproachIntensity(): number {
    return this.bossApproachIntensity;
  }

  /** Resets the entire level cleanly back to Area 1 (Shrine Entrance) with locked gate and dormant encounters. */
  public reset(resetEnemies = true): void {
    this.areaId = 'entrance';
    this.encounter1Status = 'pending';
    this.encounter2Status = 'pending';
    this.enc1ClearGraceTimer = 0;
    this.gateUnlocked = false;
    this.gateUnlockAnim = 0;
    this.gateBlockedPulse = 0;
    this.bossApproachTriggered = false;
    this.bossApproachIntensity = 0;
    this.levelCompleted = false;
    this.activeBanner = null;
    this.bannerRemaining = 0;
    this.lastEmittedSignature = '';

    this.ensureGateColliderLocked();

    // Restore sealed gate visuals cleanly
    this.gateVisualGroup.visible = true;
    this.veilMat.opacity = 0.76;
    this.ringMat.opacity = 0.86;
    this.ringOuterMesh.scale.setScalar(1);
    this.ringInnerMesh.scale.setScalar(1);
    this.gateDecalMat.color.copy(_sealedTint);
    this.gateDecalMat.opacity = 0.72;
    this.altarSealMat.opacity = 0.45;

    // Deactivate transient burst particles while preserving ambient Area 5 wisps
    for (let i = 0; i < this.wisps.length; i++) {
      if (!this.wisps[i].ambient) {
        this.wisps[i].active = false;
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.wispInst.setMatrixAt(i, _dummy.matrix);
      }
    }
    this.wispInst.instanceMatrix.needsUpdate = true;
    this.wispInst.visible = false;

    if (resetEnemies) {
      this.enemies.resetAll(true);
    }
    this.callbacks?.onBossAtmosphereChange?.(0);
    this.emitProgressIfChanged(true);
  }

  /** Cleanly unseals the North Gate when jumping straight into the Skeletal King encounter. */
  public unlockGateForBossEncounter(): void {
    if (!this.gateUnlocked) {
      this.encounter1Status = 'completed';
      this.encounter2Status = 'completed';
      this.gateUnlocked = true;
      this.gateUnlockAnim = 1;
      this.gateVisualGroup.visible = false;
      this.removeGateCollider();
      this.gateDecalMat.color.copy(_unlockedTint);
      this.gateDecalMat.opacity = 0.34;
    }
    this.bossApproachTriggered = true;
    this.levelCompleted = false;
    this.areaId = 'boss_approach';
    this.bossApproachIntensity = 0.85;
    this.callbacks?.onBossAtmosphereChange?.(0.85);
    this.emitProgressIfChanged(true);
  }

  /** Marks the boss encounter and Shrine Courtyard level complete when The Skeletal King falls. */
  public markBossDefeated(): void {
    if (this.levelCompleted) return;
    this.levelCompleted = true;
    this.activeBanner = null;
    this.bannerRemaining = 0;
    this.callbacks?.onAudio?.({ kind: 'level_complete', intensity: 1.0 });
    this.emitProgressIfChanged(true);
  }

  private ensureGateColliderLocked(): void {
    let found = false;
    for (let i = 0; i < this.colliders.length; i++) {
      if (this.colliders[i].id === SHRINE_GATE_SEAL_COLLIDER_ID) {
        found = true;
        break;
      }
    }
    if (!found) {
      this.colliders.push(this.gateCollider);
    }
  }

  private removeGateCollider(): void {
    for (let i = this.colliders.length - 1; i >= 0; i--) {
      if (this.colliders[i].id === SHRINE_GATE_SEAL_COLLIDER_ID) {
        this.colliders.splice(i, 1);
      }
    }
  }

  private triggerBanner(
    eyebrow: string,
    title: string,
    subtitle: string,
    tone: LevelBannerEvent['tone'],
    duration = 3.4
  ): void {
    this.bannerCounter++;
    this.activeBanner = {
      id: this.bannerCounter,
      eyebrow,
      title,
      subtitle,
      tone,
    };
    this.bannerRemaining = duration;
  }

  private spawnGateShatterBurst(): void {
    const baseY = walkableSurfaceHeightAt(0, -22.2);
    let spawned = 0;
    for (let i = 0; i < this.wisps.length && spawned < 22; i++) {
      const w = this.wisps[i];
      if (w.ambient) continue;
      w.active = true;
      w.age = 0;
      w.lifetime = 0.85 + (spawned % 4) * 0.22;
      const spreadX = ((spawned / 21) - 0.5) * 7.6;
      const spreadY = 0.6 + (spawned % 5) * 0.72;
      w.pos.set(spreadX, baseY + spreadY, -22.2 + ((spawned % 3) - 1) * 0.25);
      w.vel.set(
        spreadX * 0.55 + Math.sin(spawned * 1.9) * 0.9,
        1.45 + (spawned % 4) * 0.48,
        ((spawned % 2 === 0 ? 1 : -1) * (1.1 + (spawned % 3) * 0.5))
      );
      w.scale = 0.95 + (spawned % 3) * 0.42;
      spawned++;
    }
  }

  public getSnapshot(): LevelProgressSnapshot {
    const g1 = this.enemies.getEncounterGroupCounts(1);
    const g2 = this.enemies.getEncounterGroupCounts(2);

    let activeEncounterAlive = 0;
    let activeEncounterTotal = 0;
    if (this.encounter1Status === 'active' || this.encounter2Status === 'active') {
      if (this.encounter1Status === 'active') {
        activeEncounterAlive += g1.alive;
        activeEncounterTotal += g1.total;
      }
      if (this.encounter2Status === 'active') {
        activeEncounterAlive += g2.alive;
        activeEncounterTotal += g2.total;
      }
    }

    const meta = AREA_META[this.areaId];
    let objectiveText = 'Advance north along the shrine approach';

    if (this.levelCompleted) {
      objectiveText = 'The Skeletal King has fallen — Level complete';
    } else if (this.areaId === 'boss_approach') {
      objectiveText = 'Defeat The Skeletal King';
    } else if (this.gateUnlocked) {
      objectiveText = 'Pass through the unsealed North Shrine Gate';
    } else if (this.encounter2Status === 'active' && this.encounter1Status === 'active') {
      objectiveText = `Defeat the courtyard Shadow-Oni (${activeEncounterAlive} remaining)`;
    } else if (this.encounter2Status === 'active') {
      objectiveText = 'Defeat the Ashen Courtyard Oni to unseal the gate';
    } else if (this.encounter1Status === 'active') {
      objectiveText = `Defeat the courtyard sentinels (${g1.alive} remaining)`;
    } else if (this.encounter1Status === 'completed' && this.encounter2Status === 'pending') {
      objectiveText = 'Advance north into the Main Courtyard';
    }

    return {
      areaId: this.areaId,
      areaIndex: meta.index,
      areaTitle: meta.title,
      objectiveText,
      encounter1Status: this.encounter1Status,
      encounter2Status: this.encounter2Status,
      activeEncounterAlive,
      activeEncounterTotal,
      gateUnlocked: this.gateUnlocked,
      levelCompleted: this.levelCompleted,
      bossApproachIntensity: this.bossApproachIntensity,
      bannerEvent: this.activeBanner,
    };
  }

  private emitProgressIfChanged(force = false): void {
    const snap = this.getSnapshot();
    const sig = [
      snap.areaId,
      snap.encounter1Status,
      snap.encounter2Status,
      snap.activeEncounterAlive,
      snap.gateUnlocked ? 1 : 0,
      snap.levelCompleted ? 1 : 0,
      snap.bannerEvent ? snap.bannerEvent.id : 0,
    ].join('|');

    if (force || sig !== this.lastEmittedSignature) {
      this.lastEmittedSignature = sig;
      this.callbacks?.onProgressChange?.(snap);
    }
  }

  /** Zero-allocation count of active spirit barrier / unlock wisps. */
  public getActiveParticleCount(): number {
    let count = 0;
    for (let i = 0; i < this.wisps.length; i++) {
      if (this.wisps[i].active) count++;
    }
    return count;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    progressionActive: boolean
  ): void {
    if (dt <= 0) return;

    // 1. Decay transient HUD banner timer
    if (this.bannerRemaining > 0) {
      this.bannerRemaining -= dt;
      if (this.bannerRemaining <= 0) {
        this.bannerRemaining = 0;
        this.activeBanner = null;
      }
    }

    if (this.gateBlockedPulse > 0) {
      this.gateBlockedPulse = Math.max(0, this.gateBlockedPulse - dt * 2.2);
    }

    // 2. Gameplay progression triggers (active only during playable mode)
    if (progressionActive) {
      const pz = playerPos.z;
      const px = playerPos.x;

      // Area 2 Trigger (One-Shot): entering outer courtyard activates 2 Shadow-Oni sentinels
      if (this.encounter1Status === 'pending' && pz <= 11.5) {
        const activated = this.enemies.activateEncounterGroup(1);
        this.encounter1Status = 'active';
        if (activated) {
          this.callbacks?.onAudio?.({ kind: 'encounter_start', intensity: 0.92 });
          this.triggerBanner(
            'Area II · Outer Courtyard',
            'SHADOW SENTINELS AWAKEN',
            'Defeat the two Shadow-Oni guarding the southern approach.',
            'encounter',
            3.2
          );
        }
      }

      // Check Encounter 1 completion directly from ShrineCombatEnemies
      const g1 = this.enemies.getEncounterGroupCounts(1);
      if (this.encounter1Status === 'active' && g1.activated && g1.alive === 0) {
        this.encounter1Status = 'completed';
        this.enc1ClearGraceTimer = 0.85;
        this.callbacks?.onAudio?.({ kind: 'encounter_complete', intensity: 0.85 });
        this.triggerBanner(
          'Encounter Cleared',
          'OUTER COURTYARD SECURED',
          'Advance north into the Main Courtyard.',
          'area',
          3.0
        );
      }

      if (this.enc1ClearGraceTimer > 0) {
        this.enc1ClearGraceTimer = Math.max(0, this.enc1ClearGraceTimer - dt);
      }

      // Area 3 Trigger (One-Shot): entering main courtyard after Area 2 (or rushing deep north)
      if (this.encounter2Status === 'pending') {
        const readyAfterEnc1 =
          this.encounter1Status === 'completed' &&
          (pz <= 3.5 || (pz <= 7.5 && this.enc1ClearGraceTimer <= 0));
        const rushedDeepPlaza = pz <= -4.5;

        if (readyAfterEnc1 || rushedDeepPlaza) {
          const activated = this.enemies.activateEncounterGroup(2);
          this.encounter2Status = 'active';
          if (activated) {
            this.callbacks?.onAudio?.({ kind: 'encounter_start', intensity: 1.0 });
            this.triggerBanner(
              'Area III · Main Courtyard',
              'ASHEN COURTYARD ONI',
              'Vanquish the gate warden to break the northern seal.',
              'encounter',
              3.4
            );
          }
        }
      }

      // Check Encounter 2 completion
      const g2 = this.enemies.getEncounterGroupCounts(2);
      if (this.encounter2Status === 'active' && g2.activated && g2.alive === 0) {
        this.encounter2Status = 'completed';
      }

      // Area 4 Gate Unlock: breaks once all required courtyard encounters are cleared
      if (
        !this.gateUnlocked &&
        this.encounter1Status === 'completed' &&
        this.encounter2Status === 'completed'
      ) {
        this.gateUnlocked = true;
        this.removeGateCollider();
        this.spawnGateShatterBurst();
        this.callbacks?.onAudio?.({ kind: 'gate_unlock', intensity: 1.0 });
        this.triggerBanner(
          'Area IV · North Shrine Gate',
          'SHRINE GATE UNSEALED',
          'The crimson ink ward shatters. Ascend the northern steps.',
          'gate',
          4.0
        );
      }

      // Subtle visual pulse when player presses against the still-sealed North Gate
      if (!this.gateUnlocked && pz <= -19.8 && Math.abs(px) <= 7.8) {
        this.gateBlockedPulse = Math.max(this.gateBlockedPulse, 0.85);
      }

      // Area 5 Boss Approach Trigger & Skeletal King Intro (z <= -22.6 after gate unlock)
      if (this.gateUnlocked && pz <= -22.6) {
        if (!this.bossApproachTriggered) {
          this.bossApproachTriggered = true;
          this.callbacks?.onAudio?.({ kind: 'boss_approach', intensity: 0.95 });
          this.callbacks?.onBossApproachEnter?.();
        }

        const targetAtmosphere = THREE.MathUtils.clamp((-22.4 - pz) / 8.6, 0.35, 1);
        this.bossApproachIntensity = THREE.MathUtils.damp(
          this.bossApproachIntensity,
          targetAtmosphere,
          3.2,
          dt
        );
        this.callbacks?.onBossAtmosphereChange?.(this.bossApproachIntensity);
      } else if (this.bossApproachIntensity > 0.001) {
        this.bossApproachIntensity = THREE.MathUtils.damp(this.bossApproachIntensity, 0, 3.5, dt);
        this.callbacks?.onBossAtmosphereChange?.(this.bossApproachIntensity);
      }

      // Resolve current named area (1..5) from spatial position & progression state
      this.areaId = this.computeCurrentAreaId(pz);
    }

    // 3. Animate Gate Barrier Visuals & Area 5 Boss Approach Ink Wisps
    this.updateVisuals(dt, elapsed, playerPos.z);
    this.emitProgressIfChanged(false);
  }

  private computeCurrentAreaId(pz: number): LevelAreaId {
    if (this.bossApproachTriggered || (this.gateUnlocked && pz <= -22.6)) {
      return 'boss_approach';
    }
    if (pz <= -15.2) {
      return 'shrine_gate';
    }
    if (this.encounter2Status !== 'pending' || (this.encounter1Status === 'completed' && pz <= 4.5)) {
      return 'main_courtyard';
    }
    if (pz <= 11.5 || this.encounter1Status === 'active') {
      return 'first_encounter';
    }
    return 'entrance';
  }

  private updateVisuals(dt: number, elapsed: number, playerZ: number): void {
    // Animate Gate Seal dissolve when unlocked, or ominous breathing pulse while locked
    if (this.gateUnlocked) {
      if (this.gateUnlockAnim < 1) {
        this.gateUnlockAnim = Math.min(1, this.gateUnlockAnim + dt / 1.15);
        const fade = 1 - this.gateUnlockAnim;
        const flare = Math.sin(this.gateUnlockAnim * Math.PI);
        this.veilMat.opacity = Math.max(0, 0.76 * fade * fade);
        this.ringMat.opacity = Math.max(0, 0.92 * fade + flare * 0.25);
        const expand = 1 + this.gateUnlockAnim * 1.45;
        this.ringOuterMesh.scale.setScalar(expand);
        this.ringInnerMesh.scale.setScalar(1 + this.gateUnlockAnim * 2.1);
        this.ringOuterMesh.rotation.z += dt * 2.8;
        this.ringInnerMesh.rotation.z -= dt * 4.2;

        // Soften threshold ground seal from warning crimson to calm pale gold
        _tmpColor.copy(_sealedTint).lerp(_unlockedTint, this.gateUnlockAnim);
        this.gateDecalMat.color.copy(_tmpColor);
        this.gateDecalMat.opacity = THREE.MathUtils.lerp(0.72, 0.34, this.gateUnlockAnim);

        if (this.gateUnlockAnim >= 1) {
          this.gateVisualGroup.visible = false;
        }
      }
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.6);
      const bump = this.gateBlockedPulse * 0.24;
      this.veilMat.opacity = 0.66 + pulse * 0.14 + bump;
      this.ringMat.opacity = 0.72 + pulse * 0.2 + bump;
      this.ringOuterMesh.rotation.z = elapsed * 0.42;
      this.ringInnerMesh.rotation.z = -elapsed * 0.68;
      this.gateDecalMat.opacity = 0.58 + pulse * 0.18 + bump;
    }

    // Subtle Altar seal breath that intensifies as the player enters Boss Approach
    const altarPulse = 0.5 + 0.5 * Math.sin(elapsed * 1.9);
    this.altarSealMat.opacity = 0.36 + altarPulse * 0.14 + this.bossApproachIntensity * 0.32;

    // Gate distant Area 5 ambient wisp updates when sealed and player is still in the outer courtyard
    const altarWispsVisible =
      this.gateUnlocked || this.gateUnlockAnim > 0 || this.bossApproachTriggered || playerZ <= -16.0;
    this.wispInst.visible = altarWispsVisible;
    if (!altarWispsVisible) return;

    // Update pooled dark-ink wisps (Area 5 ambient altar wisps + gate shatter burst)
    const altarY = walkableSurfaceHeightAt(0, -30.5);
    let dirty = false;
    for (let i = 0; i < this.wisps.length; i++) {
      const w = this.wisps[i];
      if (!w.active) continue;
      dirty = true;
      w.age += dt;

      if (w.ambient) {
        if (w.age >= w.lifetime) {
          w.age = 0;
          const ang = w.phase + elapsed * 0.35;
          const r = 1.4 + (i % 4) * 1.1;
          w.pos.set(Math.cos(ang) * r, altarY + 0.15, -30.4 + Math.sin(ang) * r * 0.72);
        } else {
          const liftBoost = 1 + this.bossApproachIntensity * 0.85;
          w.pos.x += Math.sin(elapsed * 1.4 + w.phase) * 0.24 * dt;
          w.pos.y += w.vel.y * liftBoost * dt;
          w.pos.z += Math.cos(elapsed * 1.2 + w.phase) * 0.22 * dt;
        }
        const t = w.age / w.lifetime;
        const env = Math.sin(t * Math.PI);
        const s = w.scale * (0.65 + this.bossApproachIntensity * 0.65) * env;
        _dummy.position.copy(w.pos);
        _dummy.rotation.set(elapsed * 0.9 + w.phase, elapsed * 1.3, 0);
        _dummy.scale.setScalar(Math.max(0.001, s));
        _dummy.updateMatrix();
        this.wispInst.setMatrixAt(i, _dummy.matrix);
      } else {
        if (w.age >= w.lifetime) {
          w.active = false;
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          this.wispInst.setMatrixAt(i, _dummy.matrix);
        } else {
          const t = w.age / w.lifetime;
          w.pos.addScaledVector(w.vel, dt);
          w.vel.multiplyScalar(Math.max(0, 1 - dt * 1.6));
          w.vel.y += 0.9 * dt;
          const s = w.scale * (0.7 + t * 0.75) * (1 - t);
          _dummy.position.copy(w.pos);
          _dummy.rotation.set(t * 2.8, t * 3.4, 0);
          _dummy.scale.setScalar(Math.max(0.001, s));
          _dummy.updateMatrix();
          this.wispInst.setMatrixAt(i, _dummy.matrix);
        }
      }
    }
    if (dirty) {
      this.wispInst.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.removeGateCollider();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }
}
