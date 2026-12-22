import * as THREE from 'three';
import { BossSkeletalKing } from './bossSkeletalKing';
import { ShrineCombatEnemies } from './combatEnemies';
import { GraphicsQualityProfile } from './graphicsQuality';
import { walkableSurfaceHeightAt } from './terrain';
import {
  CollisionVolume,
  CombatAudioEvent,
  MagicAbilityId,
  MagicAbilitySlotSnapshot,
  MagicStateSnapshot,
} from './types';

export interface MagicAbilityDef {
  id: MagicAbilityId;
  name: string;
  keyHint: string;
  cost: number;
  cooldown: number;
  duration: number;
  castWindup: number;
  kind: 'enchant' | 'projectile' | 'area_seal';
}

/**
 * Pluggable Elemental Magic registry.
 * Phase 7 ships the first three abilities; future abilities (Soul Lightning,
 * Shadow Pull, Soul Override, Phantom Blade) can be registered here without
 * rewriting the casting engine or HUD slot renderer.
 */
export const MAGIC_ABILITY_DEFS: readonly MagicAbilityDef[] = [
  {
    id: 'soul_flame',
    name: 'Soul Flame',
    keyHint: '1',
    cost: 25,
    cooldown: 10.0,
    duration: 12.0,
    castWindup: 0.06,
    kind: 'enchant',
  },
  {
    id: 'crimson_fireball',
    name: 'Crimson Fireball',
    keyHint: '2',
    cost: 30,
    cooldown: 6.0,
    duration: 0,
    castWindup: 0.09,
    kind: 'projectile',
  },
  {
    id: 'frost_seal',
    name: 'Frost Seal',
    keyHint: '3',
    cost: 35,
    cooldown: 9.0,
    duration: 5.0,
    castWindup: 0.08,
    kind: 'area_seal',
  },
];

export interface MagicSystemCallbacks {
  onAudio?: (event: CombatAudioEvent) => void;
  onCameraImpulse?: (strength: number) => void;
  onStateChange?: () => void;
  onCastPose?: (kind: MagicAbilityId, duration: number) => void;
}

export interface MagicUpdateContext {
  dt: number;
  elapsed: number;
  playerPos: THREE.Vector3;
  playerYaw: number;
  cameraYaw: number;
  cameraPos: THREE.Vector3;
  weaponDrawn: boolean;
  bladeBase: THREE.Vector3;
  bladeTip: THREE.Vector3;
  lockedTargetPos: THREE.Vector3 | null;
  enemies: ShrineCombatEnemies | null;
  boss: BossSkeletalKing | null;
  colliders: readonly CollisionVolume[];
}

const SOUL_ENERGY_MAX = 100;
const SOUL_ENERGY_PASSIVE_REGEN = 5.5;
const FIREBALL_SPEED = 17.8;
const FIREBALL_MAX_LIFE = 2.4;
const FIREBALL_RADIUS = 0.34;
const FIREBALL_AOE_RADIUS = 3.5;
const FIREBALL_DIRECT_DMG = 48;
const FIREBALL_SPLASH_DMG = 26;
const FROST_SEAL_RADIUS = 3.9;
const FROST_CRYSTAL_COUNT = 18;
const MAX_MAGIC_PARTICLES = 96;

interface MagicParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseScale: number;
  color: THREE.Color;
  kind: 'flame' | 'ember' | 'ink' | 'frost' | 'mist';
}

// Reusable scratch objects (zero per-frame GC allocations)
const _dummy = new THREE.Object3D();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _bossPos = new THREE.Vector3();
const _colCrimson = new THREE.Color('#e02834');
const _colFlameOrange = new THREE.Color('#ff7236');
const _colInk = new THREE.Color('#0c070b');
const _colFrost = new THREE.Color('#9be4ff');
const _colIceWhite = new THREE.Color('#e8faff');
const _colMist = new THREE.Color('#70b8e6');
const _castTargetPos = new THREE.Vector3();
const _castDir = new THREE.Vector3();
const _fireballHitsScratch: { id: string; x: number; z: number; direct: boolean }[] = [];
const _frostHitsScratch: { id: string; dx: number; dz: number }[] = [];

function pointHitsCollider(
  px: number,
  py: number,
  pz: number,
  radius: number,
  colliders: readonly CollisionVolume[]
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind === 'cylinder') {
      const minY = c.center.y - c.height * 0.5;
      const maxY = c.center.y + c.height * 0.5;
      if (py + radius < minY || py - radius > maxY) continue;
      const dx = px - c.center.x;
      const dz = pz - c.center.z;
      const r = c.radius + radius;
      if (dx * dx + dz * dz <= r * r) return true;
    } else if (c.kind === 'box') {
      const minY = c.center.y - c.halfExtents.y;
      const maxY = c.center.y + c.halfExtents.y;
      if (py + radius < minY || py - radius > maxY) continue;
      const dx = px - c.center.x;
      const dz = pz - c.center.z;
      const rotY = c.rotationY ?? 0;
      const cosY = Math.cos(-rotY);
      const sinY = Math.sin(-rotY);
      const lx = dx * cosY - dz * sinY;
      const lz = dx * sinY + dz * cosY;
      const cx = THREE.MathUtils.clamp(lx, -c.halfExtents.x, c.halfExtents.x);
      const cz = THREE.MathUtils.clamp(lz, -c.halfExtents.z, c.halfExtents.z);
      const ex = lx - cx;
      const ez = lz - cz;
      if (ex * ex + ez * ez <= radius * radius) return true;
    }
  }
  return false;
}

function createSoftGlowTexture(innerHex: string, midHex: string, outerRgba: string): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.35, midHex);
  g.addColorStop(0.72, outerRgba);
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.32)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBladeFlameTexture(): THREE.CanvasTexture {
  const w = 96;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  // Soft vertical tapered flame ribbon hugging the katana spine to tip
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0.0, 'rgba(255, 196, 120, 0.92)');
  g.addColorStop(0.28, 'rgba(245, 74, 38, 0.95)');
  g.addColorStop(0.68, 'rgba(182, 22, 32, 0.78)');
  g.addColorStop(1.0, 'rgba(84, 8, 18, 0.0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.02);
  ctx.bezierCurveTo(w * 0.88, h * 0.25, w * 0.95, h * 0.72, w * 0.58, h * 0.98);
  ctx.lineTo(w * 0.42, h * 0.98);
  ctx.bezierCurveTo(w * 0.05, h * 0.72, w * 0.12, h * 0.25, w * 0.5, h * 0.02);
  ctx.closePath();
  ctx.fill();
  // Soft horizontal feathering via radial core highlight
  const core = ctx.createRadialGradient(w * 0.5, h * 0.56, 2, w * 0.5, h * 0.52, w * 0.42);
  core.addColorStop(0.0, 'rgba(255, 236, 196, 0.95)');
  core.addColorStop(0.45, 'rgba(255, 92, 46, 0.52)');
  core.addColorStop(1.0, 'rgba(255, 32, 24, 0.0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFrostSealTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);
  // Ambient crystalline ground glow
  const bg = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.48);
  bg.addColorStop(0.0, 'rgba(180, 238, 255, 0.42)');
  bg.addColorStop(0.45, 'rgba(105, 195, 248, 0.24)');
  bg.addColorStop(0.84, 'rgba(72, 165, 235, 0.34)');
  bg.addColorStop(1.0, 'rgba(60, 140, 220, 0.0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
  ctx.fill();

  // Concentric arcane rings
  const rings = [size * 0.43, size * 0.39, size * 0.27];
  rings.forEach((r, idx) => {
    ctx.strokeStyle = idx === 1 ? 'rgba(232, 248, 255, 0.92)' : 'rgba(130, 212, 255, 0.78)';
    ctx.lineWidth = idx === 1 ? 5 : 2.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Six-point frost star geometry + radial rune ticks
  ctx.strokeStyle = 'rgba(220, 246, 255, 0.85)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const b = ((i + 2) / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * size * 0.39, cy + Math.sin(a) * size * 0.39);
    ctx.lineTo(cx + Math.cos(b) * size * 0.39, cy + Math.sin(b) * size * 0.39);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(195, 238, 255, 0.65)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const inner = i % 2 === 0 ? size * 0.39 : size * 0.405;
    const outer = size * 0.43;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * INKBOUND Phase 7: Extensible Elemental Magic System
 * Zero extra PointLights, strictly pooled/instanced geometries, forceSinglePass on
 * transparent DoubleSide surfaces, tuned for Intel integrated graphics.
 */
export class ElementalMagicSystem {
  public readonly group = new THREE.Group();
  private readonly callbacks?: MagicSystemCallbacks;

  private energy = SOUL_ENERGY_MAX;
  private cooldowns: Record<MagicAbilityId, number> = {
    soul_flame: 0,
    crimson_fireball: 0,
    frost_seal: 0,
  };
  private insufficientFlashTimer = 0;
  private lastFlashAbility: MagicAbilityId | null = null;
  private qualityScale = 1.0;

  // Pending short cast gather before launching projectile / conjuring seal
  private pendingCast: {
    id: MagicAbilityId;
    timer: number;
    targetPos: THREE.Vector3;
    dir: THREE.Vector3;
  } | null = null;

  // --- Ability 1: Soul Flame (sword enchantment attached live to katana blade!) ---
  private soulFlameRemaining = 0;
  private soulFlameDuration = 12.0;
  private readonly bladeFlameGroup = new THREE.Group();
  private readonly bladeFlamePlanes: THREE.Mesh[] = [];
  private readonly bladeFlameGeo: THREE.BufferGeometry;
  private readonly bladeFlameMat: THREE.MeshBasicMaterial;
  private readonly bladeCoreMat: THREE.MeshBasicMaterial;
  private readonly bladeInkMat: THREE.MeshBasicMaterial;
  private readonly flameGlowTex: THREE.CanvasTexture;
  private readonly bladeFlameTex: THREE.CanvasTexture;
  private readonly particleGlowTex: THREE.CanvasTexture;
  private bladeEmberAccum = 0;

  // --- Ability 2: Crimson Fireball (real moving projectile + wall/enemy collision + AoE burst) ---
  private fireballActive = false;
  private fireballAge = 0;
  private readonly fireballPos = new THREE.Vector3();
  private readonly fireballVel = new THREE.Vector3();
  private readonly fireballGroup = new THREE.Group();
  private readonly fireballCoreGeo: THREE.BufferGeometry;
  private readonly fireballCoreMat: THREE.MeshBasicMaterial;
  private readonly fireballHaloGeo: THREE.BufferGeometry;
  private readonly fireballHaloMat: THREE.MeshBasicMaterial;
  private readonly fireballInkShellGeo: THREE.BufferGeometry;
  private readonly fireballInkShellMat: THREE.MeshBasicMaterial;
  private readonly fireballRingGeo: THREE.BufferGeometry;
  private readonly fireballRingMat: THREE.MeshBasicMaterial;
  private fireballBlastActive = false;
  private fireballBlastAge = 0;
  private readonly fireballBlastMesh: THREE.Mesh;
  private readonly fireballBlastPos = new THREE.Vector3();
  private readonly fireballHaloMesh: THREE.Mesh;

  // --- Ability 3: Frost Seal (frozen circular rune decal + instanced crystal spikes + mist) ---
  private frostActive = false;
  private frostAge = 0;
  private frostDuration = 5.0;
  private frostTickAccum = 0;
  private readonly frostCenter = new THREE.Vector3();
  private readonly frostSealGroup = new THREE.Group();
  private readonly frostDecalGeo: THREE.BufferGeometry;
  private readonly frostDecalTex: THREE.CanvasTexture;
  private readonly frostDecalMat: THREE.MeshBasicMaterial;
  private readonly frostDecalMesh: THREE.Mesh;
  private readonly frostCrystalGeo: THREE.BufferGeometry;
  private readonly frostCrystalMat: THREE.MeshStandardMaterial;
  private readonly frostCrystalInst: THREE.InstancedMesh;
  private readonly frostCrystalMeta: {
    angle: number;
    dist: number;
    height: number;
    radius: number;
    tilt: number;
    yaw: number;
  }[] = [];

  // --- Shared Pooled Particle System (fire embers, black ink wisps, frost flecks, mist) ---
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.MeshBasicMaterial;
  private readonly particleInst: THREE.InstancedMesh;
  private readonly particles: MagicParticle[] = [];
  private nextParticleIdx = 0;
  private activeParticleHint = 0;
  private particleColorsDirty = false;

  // Reusable cast gather sphere shown briefly at samurai's left palm
  private readonly gatherMesh: THREE.Mesh;
  private readonly gatherGeo: THREE.BufferGeometry;
  private readonly gatherMat: THREE.MeshBasicMaterial;

  constructor(callbacks?: MagicSystemCallbacks) {
    this.callbacks = callbacks;
    this.group.name = 'InkboundElementalMagic';

    this.flameGlowTex = createSoftGlowTexture(
      'rgba(255, 224, 178, 0.96)',
      'rgba(235, 58, 38, 0.78)',
      'rgba(128, 12, 24, 0.25)'
    );
    this.bladeFlameTex = createBladeFlameTexture();
    this.particleGlowTex = createSoftParticleTexture();

    // 1. Soul Flame blade-aligned meshes (follows katana base -> tip every frame)
    this.bladeFlameGeo = new THREE.PlaneGeometry(0.28, 1.0);
    // Align pivot at base (y = 0) to tip (y = 1)
    this.bladeFlameGeo.translate(0, 0.5, 0);
    this.bladeFlameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff4530'),
      map: this.bladeFlameTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.bladeCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffc478'),
      map: this.bladeFlameTex,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.bladeInkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#12070c'),
      map: this.bladeFlameTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(
        this.bladeFlameGeo,
        i === 0 ? this.bladeFlameMat : i === 1 ? this.bladeCoreMat : this.bladeInkMat
      );
      m.rotation.y = (i * Math.PI) / 3;
      m.scale.set(i === 1 ? 0.62 : i === 2 ? 1.55 : 1.28, 1.0, 1);
      m.renderOrder = 12;
      m.frustumCulled = false;
      this.bladeFlamePlanes.push(m);
      this.bladeFlameGroup.add(m);
    }
    this.bladeFlameGroup.visible = false;
    this.group.add(this.bladeFlameGroup);

    // 2. Crimson Fireball projectile + expanding blast ring
    this.fireballCoreGeo = new THREE.SphereGeometry(0.24, 10, 8);
    this.fireballCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff5230'),
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const coreMesh = new THREE.Mesh(this.fireballCoreGeo, this.fireballCoreMat);
    coreMesh.renderOrder = 14;
    this.fireballGroup.add(coreMesh);

    this.fireballInkShellGeo = new THREE.SphereGeometry(0.36, 10, 8);
    this.fireballInkShellMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#1a060b'),
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const shellMesh = new THREE.Mesh(this.fireballInkShellGeo, this.fireballInkShellMat);
    shellMesh.renderOrder = 13;
    this.fireballGroup.add(shellMesh);

    this.fireballHaloGeo = new THREE.PlaneGeometry(1.15, 1.15);
    this.fireballHaloMat = new THREE.MeshBasicMaterial({
      map: this.flameGlowTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const haloMesh = new THREE.Mesh(this.fireballHaloGeo, this.fireballHaloMat);
    haloMesh.name = 'fireballHalo';
    haloMesh.renderOrder = 15;
    this.fireballHaloMesh = haloMesh;
    this.fireballGroup.add(haloMesh);
    this.fireballGroup.visible = false;
    this.group.add(this.fireballGroup);

    this.fireballRingGeo = new THREE.RingGeometry(0.45, 0.95, 24);
    this.fireballRingGeo.rotateX(-Math.PI / 2);
    this.fireballRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff3628'),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.fireballBlastMesh = new THREE.Mesh(this.fireballRingGeo, this.fireballRingMat);
    this.fireballBlastMesh.visible = false;
    this.fireballBlastMesh.renderOrder = 11;
    this.group.add(this.fireballBlastMesh);

    // 3. Frost Seal ground decal + instanced pale blue-white crystal spikes
    this.frostDecalTex = createFrostSealTexture();
    this.frostDecalGeo = new THREE.PlaneGeometry(FROST_SEAL_RADIUS * 2.05, FROST_SEAL_RADIUS * 2.05);
    this.frostDecalGeo.rotateX(-Math.PI / 2);
    this.frostDecalMat = new THREE.MeshBasicMaterial({
      map: this.frostDecalTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.frostDecalMesh = new THREE.Mesh(this.frostDecalGeo, this.frostDecalMat);
    this.frostDecalMesh.renderOrder = 6;
    this.frostSealGroup.add(this.frostDecalMesh);

    this.frostCrystalGeo = new THREE.ConeGeometry(0.18, 1.0, 5);
    this.frostCrystalGeo.translate(0, 0.5, 0);
    this.frostCrystalMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#b8ecff'),
      emissive: new THREE.Color('#5ec8ff'),
      emissiveIntensity: 1.15,
      roughness: 0.22,
      metalness: 0.18,
      transparent: true,
      opacity: 0.9,
      depthWrite: true,
    });
    this.frostCrystalInst = new THREE.InstancedMesh(
      this.frostCrystalGeo,
      this.frostCrystalMat,
      FROST_CRYSTAL_COUNT
    );
    this.frostCrystalInst.frustumCulled = false;
    this.frostCrystalInst.renderOrder = 8;
    for (let i = 0; i < FROST_CRYSTAL_COUNT; i++) {
      const ring = i < 10 ? 0 : 1;
      const countInRing = ring === 0 ? 10 : FROST_CRYSTAL_COUNT - 10;
      const idxInRing = ring === 0 ? i : i - 10;
      const angle = (idxInRing / countInRing) * Math.PI * 2 + ring * 0.34;
      const dist = ring === 0 ? 1.55 + (i % 3) * 0.48 : 2.95 + (i % 2) * 0.52;
      this.frostCrystalMeta.push({
        angle,
        dist,
        height: ring === 0 ? 1.15 + (i % 3) * 0.38 : 0.72 + (i % 3) * 0.26,
        radius: ring === 0 ? 0.95 + (i % 2) * 0.32 : 0.78 + (i % 2) * 0.22,
        tilt: 0.22 + (i % 3) * 0.14,
        yaw: angle + (i % 2 === 0 ? 0.25 : -0.25),
      });
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.frostCrystalInst.setMatrixAt(i, _dummy.matrix);
    }
    this.frostCrystalInst.instanceMatrix.needsUpdate = true;
    this.frostSealGroup.add(this.frostCrystalInst);
    this.frostSealGroup.visible = false;
    this.group.add(this.frostSealGroup);

    // 4. Shared Pooled Magic Particle InstancedMesh (soft radial billboards: ember / flame / ink / frost / mist)
    this.particleGeo = new THREE.PlaneGeometry(0.32, 0.32);
    this.particleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffffff'),
      map: this.particleGlowTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.particleInst = new THREE.InstancedMesh(
      this.particleGeo,
      this.particleMat,
      MAX_MAGIC_PARTICLES
    );
    this.particleInst.frustumCulled = false;
    this.particleInst.renderOrder = 13;
    this.particleInst.visible = false;
    for (let i = 0; i < MAX_MAGIC_PARTICLES; i++) {
      this.particles.push({
        active: false,
        age: 0,
        lifetime: 0.5,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        baseScale: 1,
        color: new THREE.Color('#ffffff'),
        kind: 'ember',
      });
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.particleInst.setMatrixAt(i, _dummy.matrix);
      this.particleInst.setColorAt(i, _colCrimson);
    }
    this.particleInst.instanceMatrix.needsUpdate = true;
    if (this.particleInst.instanceColor) this.particleInst.instanceColor.needsUpdate = true;
    this.group.add(this.particleInst);

    // 5. Compact hand-gather orb shown briefly during cast windup
    this.gatherGeo = new THREE.SphereGeometry(0.18, 8, 6);
    this.gatherMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff3428'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.gatherMesh = new THREE.Mesh(this.gatherGeo, this.gatherMat);
    this.gatherMesh.visible = false;
    this.gatherMesh.renderOrder = 14;
    this.group.add(this.gatherMesh);
  }

  public applyQuality(profile: GraphicsQualityProfile): void {
    this.qualityScale = profile.id === 'low' ? 0.55 : profile.id === 'medium' ? 0.85 : 1.0;
  }

  public setPrewarmVisible(prewarm: boolean): void {
    if (prewarm) {
      this.bladeFlameGroup.visible = true;
      this.fireballGroup.visible = true;
      this.fireballBlastMesh.visible = true;
      this.frostSealGroup.visible = true;
      this.particleInst.visible = true;
      this.gatherMesh.visible = true;
    } else {
      this.bladeFlameGroup.visible = this.soulFlameRemaining > 0;
      this.fireballGroup.visible = this.fireballActive;
      this.fireballBlastMesh.visible = this.fireballBlastActive;
      this.frostSealGroup.visible = this.frostActive;
      this.gatherMesh.visible = this.pendingCast !== null;
      this.particleInst.visible = this.getActiveParticleCount() > 0;
    }
  }

  public isSoulFlameActive(): boolean {
    return this.soulFlameRemaining > 0;
  }

  public getSoulFlameIntensity(): number {
    if (this.soulFlameRemaining <= 0) return 0;
    return Math.min(1, this.soulFlameRemaining / 1.5);
  }

  public getSoulFlameDamageMultiplier(): number {
    return this.soulFlameRemaining > 0 ? 1.3 : 1.0;
  }

  /** Called on landed sword hits / perfect parries to fuel elemental magic via aggressive play. */
  public gainEnergy(amount: number): void {
    const prev = Math.round(this.energy);
    this.energy = Math.min(SOUL_ENERGY_MAX, this.energy + amount);
    if (Math.round(this.energy) !== prev) {
      this.callbacks?.onStateChange?.();
    }
  }

  /** Attempts to cast one of the registered Elemental Magic abilities. */
  public castAbility(
    id: MagicAbilityId,
    playerPos: THREE.Vector3,
    playerYaw: number,
    cameraYaw: number,
    lockedTargetPos: THREE.Vector3 | null
  ): boolean {
    const def = MAGIC_ABILITY_DEFS.find((d) => d.id === id);
    if (!def) return false;
    if (this.pendingCast) return false;
    if (this.cooldowns[id] > 0) return false;
    if (this.energy < def.cost) {
      this.insufficientFlashTimer = 0.55;
      this.lastFlashAbility = id;
      this.callbacks?.onAudio?.({ kind: 'magic_no_energy', intensity: 0.7 });
      this.callbacks?.onStateChange?.();
      return false;
    }

    this.energy = Math.max(0, this.energy - def.cost);
    this.cooldowns[id] = def.cooldown;
    this.insufficientFlashTimer = 0;
    this.lastFlashAbility = null;

    // Direction toward locked target or samurai facing / camera forward
    _vDir.set(Math.sin(playerYaw), 0, Math.cos(playerYaw));
    if (lockedTargetPos) {
      _vDir.set(lockedTargetPos.x - playerPos.x, 0, lockedTargetPos.z - playerPos.z);
      if (_vDir.lengthSq() > 0.04) _vDir.normalize();
      else _vDir.set(Math.sin(playerYaw), 0, Math.cos(playerYaw));
    } else if (def.kind === 'projectile') {
      // Favor character facing when standing still or camera aim when aiming forward
      const camFwdX = -Math.sin(cameraYaw);
      const camFwdZ = -Math.cos(cameraYaw);
      const dot = camFwdX * _vDir.x + camFwdZ * _vDir.z;
      if (dot > -0.15) {
        _vDir.set(camFwdX, 0, camFwdZ).normalize();
      }
    }

    const targetPos = _castTargetPos;
    if (def.id === 'frost_seal') {
      if (lockedTargetPos) {
        const d = Math.hypot(lockedTargetPos.x - playerPos.x, lockedTargetPos.z - playerPos.z);
        const clamped = Math.min(d, 10.5);
        targetPos.set(playerPos.x + _vDir.x * clamped, 0, playerPos.z + _vDir.z * clamped);
      } else {
        targetPos.set(playerPos.x + _vDir.x * 4.8, 0, playerPos.z + _vDir.z * 4.8);
      }
      targetPos.y = walkableSurfaceHeightAt(targetPos.x, targetPos.z);
    } else {
      targetPos.copy(playerPos).addScaledVector(_vDir, 8);
      targetPos.y = playerPos.y + 1.25;
    }

    _castDir.copy(_vDir);
    this.callbacks?.onCastPose?.(id, def.castWindup + 0.24);
    this.gatherMat.color.set(def.id === 'frost_seal' ? '#8de0ff' : '#ff3c2c');
    this.pendingCast = {
      id,
      timer: def.castWindup,
      targetPos,
      dir: _castDir,
    };
    this.callbacks?.onStateChange?.();
    return true;
  }

  public reset(): void {
    this.energy = SOUL_ENERGY_MAX;
    this.cooldowns.soul_flame = 0;
    this.cooldowns.crimson_fireball = 0;
    this.cooldowns.frost_seal = 0;
    this.insufficientFlashTimer = 0;
    this.lastFlashAbility = null;
    this.pendingCast = null;
    this.soulFlameRemaining = 0;
    this.bladeFlameGroup.visible = false;
    this.fireballActive = false;
    this.fireballGroup.visible = false;
    this.fireballBlastActive = false;
    this.fireballBlastMesh.visible = false;
    this.frostActive = false;
    this.frostSealGroup.visible = false;
    this.gatherMesh.visible = false;
    for (let i = 0; i < MAX_MAGIC_PARTICLES; i++) {
      this.particles[i].active = false;
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.particleInst.setMatrixAt(i, _dummy.matrix);
    }
    this.particleInst.instanceMatrix.needsUpdate = true;
    this.particleInst.visible = false;
    this.activeParticleHint = 0;
    this.particleColorsDirty = false;
    this.callbacks?.onStateChange?.();
  }

  public getActiveParticleCount(): number {
    let count = 0;
    for (let i = 0; i < MAX_MAGIC_PARTICLES; i++) if (this.particles[i].active) count++;
    if (this.soulFlameRemaining > 0) count += 3;
    if (this.fireballActive) count += 2;
    if (this.frostActive) count += FROST_CRYSTAL_COUNT;
    return count;
  }

  public getSnapshot(): MagicStateSnapshot {
    const slots: MagicAbilitySlotSnapshot[] = MAGIC_ABILITY_DEFS.map((def) => {
      const cd = this.cooldowns[def.id];
      const activeRem = def.id === 'soul_flame' ? this.soulFlameRemaining : 0;
      return {
        id: def.id,
        name: def.name,
        keyHint: def.keyHint,
        cost: def.cost,
        cooldownRemaining: Math.max(0, cd),
        cooldownDuration: def.cooldown,
        activeRemaining: activeRem,
        activeDuration: def.duration,
        canCast: cd <= 0 && this.energy >= def.cost,
        insufficientEnergyFlash: this.insufficientFlashTimer > 0 && this.lastFlashAbility === def.id,
      };
    });
    return {
      energy: Math.round(this.energy),
      maxEnergy: SOUL_ENERGY_MAX,
      soulFlameActive: this.soulFlameRemaining > 0,
      soulFlameRemaining: this.soulFlameRemaining,
      soulFlameDuration: this.soulFlameDuration,
      insufficientFlashTimer: this.insufficientFlashTimer,
      slots,
    };
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    lifetime: number,
    baseScale: number,
    color: THREE.Color,
    kind: MagicParticle['kind']
  ): void {
    const slot = this.nextParticleIdx;
    const p = this.particles[slot];
    this.nextParticleIdx = (slot + 1) % MAX_MAGIC_PARTICLES;
    if (!p.active) this.activeParticleHint++;
    p.active = true;
    p.age = 0;
    p.lifetime = lifetime;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.baseScale = baseScale;
    p.color.copy(color);
    p.kind = kind;
    this.particleInst.setColorAt(slot, p.color);
    this.particleColorsDirty = true;
  }

  private emitPendingAbility(ctx: MagicUpdateContext): void {
    if (!this.pendingCast) return;
    const cast = this.pendingCast;
    this.pendingCast = null;
    this.gatherMesh.visible = false;

    if (cast.id === 'soul_flame') {
      const def = MAGIC_ABILITY_DEFS[0];
      this.soulFlameDuration = def.duration;
      this.soulFlameRemaining = def.duration;
      this.bladeFlameGroup.visible = true;
      this.callbacks?.onAudio?.({ kind: 'magic_soul_flame', intensity: 1.0 });
      this.callbacks?.onCameraImpulse?.(0.018);
      // Dramatic ignition burst along the katana blade
      const burstCount = Math.max(8, Math.round(16 * this.qualityScale));
      for (let i = 0; i < burstCount; i++) {
        const f = i / burstCount;
        _vA.lerpVectors(ctx.bladeBase, ctx.bladeTip, f);
        this.spawnParticle(
          _vA.x,
          _vA.y,
          _vA.z,
          (Math.random() - 0.5) * 2.2,
          0.9 + Math.random() * 1.9,
          (Math.random() - 0.5) * 2.2,
          0.38 + Math.random() * 0.25,
          1.05 + Math.random() * 0.6,
          i % 3 === 0 ? _colInk : i % 2 === 0 ? _colFlameOrange : _colCrimson,
          i % 3 === 0 ? 'ink' : 'ember'
        );
      }
      this.callbacks?.onStateChange?.();
    } else if (cast.id === 'crimson_fireball') {
      this.fireballActive = true;
      this.fireballAge = 0;
      const startX = ctx.playerPos.x + cast.dir.x * 0.85;
      const startY = ctx.playerPos.y + 1.32;
      const startZ = ctx.playerPos.z + cast.dir.z * 0.85;
      this.fireballPos.set(startX, startY, startZ);
      let vy = 0;
      if (ctx.lockedTargetPos) {
        const horizDist = Math.max(1, Math.hypot(ctx.lockedTargetPos.x - startX, ctx.lockedTargetPos.z - startZ));
        const targetY = ctx.lockedTargetPos.y + 1.25;
        vy = THREE.MathUtils.clamp(((targetY - startY) / horizDist) * FIREBALL_SPEED, -4.5, 4.5);
      }
      this.fireballVel.set(cast.dir.x * FIREBALL_SPEED, vy, cast.dir.z * FIREBALL_SPEED);
      this.fireballGroup.position.copy(this.fireballPos);
      this.fireballGroup.visible = true;
      this.callbacks?.onAudio?.({ kind: 'magic_fireball_cast', intensity: 1.0 });
      this.callbacks?.onCameraImpulse?.(0.016);
    } else if (cast.id === 'frost_seal') {
      this.frostActive = true;
      this.frostAge = 0;
      this.frostDuration = 5.0;
      this.frostTickAccum = 0;
      this.frostCenter.copy(cast.targetPos);
      this.frostSealGroup.position.set(this.frostCenter.x, this.frostCenter.y + 0.04, this.frostCenter.z);
      this.frostSealGroup.visible = true;
      this.callbacks?.onAudio?.({ kind: 'magic_frost_seal', intensity: 1.0 });
      this.callbacks?.onCameraImpulse?.(0.024);
      this.applyFrostPulse(ctx, true);

      const mistCount = Math.max(10, Math.round(22 * this.qualityScale));
      for (let i = 0; i < mistCount; i++) {
        const a = (i / mistCount) * Math.PI * 2;
        const r = 0.6 + Math.random() * (FROST_SEAL_RADIUS - 0.5);
        this.spawnParticle(
          this.frostCenter.x + Math.cos(a) * r,
          this.frostCenter.y + 0.15 + Math.random() * 0.4,
          this.frostCenter.z + Math.sin(a) * r,
          Math.cos(a) * 1.1,
          0.9 + Math.random() * 1.6,
          Math.sin(a) * 1.1,
          0.65 + Math.random() * 0.35,
          1.25 + Math.random() * 0.75,
          i % 2 === 0 ? _colFrost : _colIceWhite,
          'frost'
        );
      }
    }
  }

  private detonateFireball(ctx: MagicUpdateContext, hitEnemyId: string | null, hitBoss: boolean): void {
    this.fireballActive = false;
    this.fireballGroup.visible = false;
    this.fireballBlastActive = true;
    this.fireballBlastAge = 0;
    this.fireballBlastPos.copy(this.fireballPos);
    const groundY = walkableSurfaceHeightAt(this.fireballPos.x, this.fireballPos.z);
    this.fireballBlastMesh.position.set(this.fireballPos.x, Math.max(groundY + 0.08, this.fireballPos.y - 0.6), this.fireballPos.z);
    this.fireballBlastMesh.scale.setScalar(0.5);
    this.fireballBlastMesh.visible = true;

    this.callbacks?.onAudio?.({ kind: 'magic_fireball_hit', intensity: 1.0 });
    this.callbacks?.onCameraImpulse?.(0.044);

    // Controlled crimson fire + ink + ember explosion burst
    const count = Math.max(14, Math.round(28 * this.qualityScale));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.6 + Math.random() * 5.8;
      this.spawnParticle(
        this.fireballPos.x,
        this.fireballPos.y,
        this.fireballPos.z,
        Math.cos(a) * spd,
        1.2 + Math.random() * 4.2,
        Math.sin(a) * spd,
        0.34 + Math.random() * 0.32,
        1.45 + Math.random() * 1.15,
        i % 4 === 0 ? _colInk : i % 2 === 0 ? _colFlameOrange : _colCrimson,
        i % 4 === 0 ? 'ink' : 'flame'
      );
    }

    // Apply direct + AoE damage to Shadow-Oni enemies
    if (ctx.enemies) {
      _fireballHitsScratch.length = 0;
      ctx.enemies.forEachActiveAlive((e) => {
        const dx = e.position.x - this.fireballPos.x;
        const dz = e.position.z - this.fireballPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= FIREBALL_AOE_RADIUS + e.radius) {
          _fireballHitsScratch.push({ id: e.id, x: dx, z: dz, direct: e.id === hitEnemyId });
        }
      });
      for (let i = 0; i < _fireballHitsScratch.length; i++) {
        const t = _fireballHitsScratch[i];
        const dmg = t.direct ? FIREBALL_DIRECT_DMG : FIREBALL_SPLASH_DMG;
        ctx.enemies.applyMagicDamage(t.id, dmg, t.direct, this.fireballPos, t.x, t.z);
        ctx.enemies.applyBurn(t.id, 8, 2.5);
      }
    }

    // Apply direct + AoE damage to Skeletal King boss
    if (ctx.boss && ctx.boss.isActiveOrIntro()) {
      ctx.boss.getWorldPosition(_bossPos);
      const dist = Math.hypot(_bossPos.x - this.fireballPos.x, _bossPos.z - this.fireballPos.z);
      if (hitBoss || dist <= FIREBALL_AOE_RADIUS + ctx.boss.getHitRadius()) {
        const dmg = hitBoss ? FIREBALL_DIRECT_DMG : FIREBALL_SPLASH_DMG;
        if (ctx.boss.applyMagicDamage(dmg, hitBoss, this.fireballPos)) {
          ctx.boss.applyBurn(8, 2.5);
        }
      }
    }
  }

  private applyFrostPulse(ctx: MagicUpdateContext, isInitial: boolean): void {
    if (ctx.enemies) {
      _frostHitsScratch.length = 0;
      ctx.enemies.forEachActiveAlive((e) => {
        const dx = e.position.x - this.frostCenter.x;
        const dz = e.position.z - this.frostCenter.z;
        if (Math.hypot(dx, dz) <= FROST_SEAL_RADIUS + e.radius) {
          _frostHitsScratch.push({ id: e.id, dx, dz });
        }
      });
      for (let i = 0; i < _frostHitsScratch.length; i++) {
        const t = _frostHitsScratch[i];
        if (isInitial) {
          ctx.enemies.applyMagicDamage(t.id, 16, false, this.frostCenter, t.dx, t.dz);
        }
        ctx.enemies.applyFrost(t.id, 0.42, 4.2, isInitial ? 1.8 : 0);
      }
    }
    if (ctx.boss && ctx.boss.isActiveOrIntro()) {
      ctx.boss.getWorldPosition(_bossPos);
      const dist = Math.hypot(_bossPos.x - this.frostCenter.x, _bossPos.z - this.frostCenter.z);
      if (dist <= FROST_SEAL_RADIUS + ctx.boss.getHitRadius()) {
        if (isInitial) {
          ctx.boss.applyMagicDamage(18, false, this.frostCenter);
        }
        // Boss resists full freeze — shorter partial slow only
        ctx.boss.applyFrost(0.68, 2.6);
      }
    }
  }

  public update(ctx: MagicUpdateContext): void {
    const dt = ctx.dt;
    let stateChanged = false;

    // 1. Soul Energy passive regen & cooldown ticking
    const prevEnergy = Math.round(this.energy);
    if (this.energy < SOUL_ENERGY_MAX) {
      this.energy = Math.min(SOUL_ENERGY_MAX, this.energy + SOUL_ENERGY_PASSIVE_REGEN * dt);
      if (Math.round(this.energy) !== prevEnergy) stateChanged = true;
    }

    for (let i = 0; i < MAGIC_ABILITY_DEFS.length; i++) {
      const id = MAGIC_ABILITY_DEFS[i].id;
      if (this.cooldowns[id] > 0) {
        const prev = Math.ceil(this.cooldowns[id] * 10);
        this.cooldowns[id] = Math.max(0, this.cooldowns[id] - dt);
        if (Math.ceil(this.cooldowns[id] * 10) !== prev) stateChanged = true;
      }
    }

    if (this.insufficientFlashTimer > 0) {
      this.insufficientFlashTimer = Math.max(0, this.insufficientFlashTimer - dt);
      if (this.insufficientFlashTimer <= 0) {
        this.lastFlashAbility = null;
        stateChanged = true;
      }
    }

    // 2. Short cast windup gather sphere at left hand
    if (this.pendingCast) {
      this.pendingCast.timer -= dt;
      const fwdX = Math.sin(ctx.playerYaw);
      const fwdZ = Math.cos(ctx.playerYaw);
      const leftX = Math.cos(ctx.playerYaw);
      const leftZ = -Math.sin(ctx.playerYaw);
      this.gatherMesh.position.set(
        ctx.playerPos.x + fwdX * 0.55 + leftX * 0.34,
        ctx.playerPos.y + 1.32,
        ctx.playerPos.z + fwdZ * 0.55 + leftZ * 0.34
      );
      this.gatherMesh.scale.setScalar(0.6 + Math.sin(ctx.elapsed * 32) * 0.25);
      this.gatherMesh.visible = true;
      if (this.pendingCast.timer <= 0) {
        this.emitPendingAbility(ctx);
      }
    }

    // 3. Soul Flame active sword enchantment (tracks animated katana blade every frame!)
    if (this.soulFlameRemaining > 0) {
      const prevTenth = Math.ceil(this.soulFlameRemaining * 10);
      this.soulFlameRemaining = Math.max(0, this.soulFlameRemaining - dt);
      if (Math.ceil(this.soulFlameRemaining * 10) !== prevTenth) stateChanged = true;

      if (this.soulFlameRemaining <= 0) {
        this.bladeFlameGroup.visible = false;
      } else {
        this.bladeFlameGroup.visible = ctx.weaponDrawn;
        _vDir.subVectors(ctx.bladeTip, ctx.bladeBase);
        const bladeLen = Math.max(0.2, _vDir.length());
        _vDir.divideScalar(bladeLen);
        _quat.setFromUnitVectors(_up, _vDir);
        this.bladeFlameGroup.position.copy(ctx.bladeBase);
        this.bladeFlameGroup.quaternion.copy(_quat);

        const fadeTail = Math.min(1, this.soulFlameRemaining / 1.2);
        const flicker = 0.88 + Math.sin(ctx.elapsed * 26) * 0.14;
        for (let i = 0; i < this.bladeFlamePlanes.length; i++) {
          const p = this.bladeFlamePlanes[i];
          const wBase = i === 1 ? 0.68 : i === 2 ? 1.58 : 1.32;
          p.scale.set(
            wBase * (0.92 + Math.sin(ctx.elapsed * 21 + i * 1.9) * 0.2),
            bladeLen * (1.02 + flicker * 0.14),
            1
          );
        }
        this.bladeFlameMat.opacity = 0.94 * fadeTail;
        this.bladeCoreMat.opacity = 0.86 * fadeTail;
        this.bladeInkMat.opacity = 0.56 * fadeTail;

        // Rising embers & black ink wisps drifting off the enchanted katana
        this.bladeEmberAccum += dt * (14 * this.qualityScale);
        while (this.bladeEmberAccum >= 1) {
          this.bladeEmberAccum -= 1;
          const frac = Math.random();
          _vA.lerpVectors(ctx.bladeBase, ctx.bladeTip, frac);
          const isInk = Math.random() < 0.34;
          this.spawnParticle(
            _vA.x + (Math.random() - 0.5) * 0.08,
            _vA.y + (Math.random() - 0.5) * 0.08,
            _vA.z + (Math.random() - 0.5) * 0.08,
            (Math.random() - 0.5) * 0.6,
            0.85 + Math.random() * 1.1,
            (Math.random() - 0.5) * 0.6,
            0.34 + Math.random() * 0.24,
            isInk ? 0.95 : 0.68,
            isInk ? _colInk : Math.random() < 0.5 ? _colFlameOrange : _colCrimson,
            isInk ? 'ink' : 'ember'
          );
        }
      }
    }

    // 4. Crimson Fireball projectile sub-stepped flight & wall/enemy/boss collision
    if (this.fireballActive) {
      this.fireballAge += dt;
      const steps = 3;
      const subDt = dt / steps;
      let hitWall = false;
      let hitEnemyId: string | null = null;
      let hitBoss = false;

      for (let s = 0; s < steps && this.fireballActive; s++) {
        this.fireballPos.addScaledVector(this.fireballVel, subDt);
        const groundY = walkableSurfaceHeightAt(this.fireballPos.x, this.fireballPos.z);
        if (
          this.fireballPos.y <= groundY + 0.22 ||
          pointHitsCollider(
            this.fireballPos.x,
            this.fireballPos.y,
            this.fireballPos.z,
            FIREBALL_RADIUS,
            ctx.colliders
          )
        ) {
          hitWall = true;
          break;
        }
        if (ctx.enemies) {
          ctx.enemies.forEachActiveAlive((e) => {
            if (hitEnemyId) return;
            const dx = this.fireballPos.x - e.position.x;
            const dz = this.fireballPos.z - e.position.z;
            const dy = this.fireballPos.y - (e.position.y + 1.15);
            const r = e.radius + FIREBALL_RADIUS + 0.18;
            if (dx * dx + dz * dz <= r * r && Math.abs(dy) <= 1.25) {
              hitEnemyId = e.id;
            }
          });
          if (hitEnemyId) break;
        }
        if (ctx.boss && ctx.boss.isActiveOrIntro()) {
          ctx.boss.getWorldPosition(_bossPos);
          const dx = this.fireballPos.x - _bossPos.x;
          const dz = this.fireballPos.z - _bossPos.z;
          const dy = this.fireballPos.y - (_bossPos.y + 1.65);
          const r = ctx.boss.getHitRadius() + FIREBALL_RADIUS + 0.25;
          if (dx * dx + dz * dz <= r * r && Math.abs(dy) <= 1.85) {
            hitBoss = true;
            break;
          }
        }
      }

      if (hitWall || hitEnemyId || hitBoss || this.fireballAge >= FIREBALL_MAX_LIFE) {
        this.detonateFireball(ctx, hitEnemyId, hitBoss);
      } else {
        this.fireballGroup.position.copy(this.fireballPos);
        this.fireballHaloMesh.lookAt(ctx.cameraPos);
        // Trailing crimson flame & black ink tail
        if (Math.random() < this.qualityScale * 0.95) {
          this.spawnParticle(
            this.fireballPos.x + (Math.random() - 0.5) * 0.2,
            this.fireballPos.y + (Math.random() - 0.5) * 0.2,
            this.fireballPos.z + (Math.random() - 0.5) * 0.2,
            -this.fireballVel.x * 0.08 + (Math.random() - 0.5) * 0.8,
            0.35 + Math.random() * 0.7,
            -this.fireballVel.z * 0.08 + (Math.random() - 0.5) * 0.8,
            0.28 + Math.random() * 0.2,
            1.15,
            Math.random() < 0.35 ? _colInk : Math.random() < 0.5 ? _colFlameOrange : _colCrimson,
            'flame'
          );
        }
      }
    }

    // Fireball impact shock ring fade
    if (this.fireballBlastActive) {
      this.fireballBlastAge += dt;
      const t = this.fireballBlastAge / 0.45;
      if (t >= 1) {
        this.fireballBlastActive = false;
        this.fireballBlastMesh.visible = false;
      } else {
        const ease = 1 - Math.pow(1 - t, 3);
        this.fireballBlastMesh.scale.setScalar(0.6 + ease * (FIREBALL_AOE_RADIUS * 1.05));
        this.fireballRingMat.opacity = (1 - t) * 0.88;
      }
    }

    // 5. Frost Seal crystal eruption, pulsing slow zone & ambient frost mist
    if (this.frostActive) {
      this.frostAge += dt;
      this.frostTickAccum += dt;
      if (this.frostTickAccum >= 0.7) {
        this.frostTickAccum -= 0.7;
        this.applyFrostPulse(ctx, false);
      }

      if (this.frostAge >= this.frostDuration) {
        this.frostActive = false;
        this.frostSealGroup.visible = false;
      } else {
        const erupt = THREE.MathUtils.clamp(this.frostAge / 0.22, 0, 1);
        const melt = this.frostAge > this.frostDuration - 0.9
          ? THREE.MathUtils.clamp((this.frostDuration - this.frostAge) / 0.9, 0, 1)
          : 1;
        this.frostDecalMesh.rotation.y = ctx.elapsed * 0.28;
        this.frostDecalMat.opacity = 0.9 * Math.min(1, erupt * 2.2) * melt;
        this.frostCrystalMat.opacity = 0.92 * melt;

        for (let i = 0; i < FROST_CRYSTAL_COUNT; i++) {
          const m = this.frostCrystalMeta[i];
          const tC = THREE.MathUtils.clamp((erupt - i * 0.01) / 0.48, 0, 1);
          const s = (1 - Math.pow(1 - tC, 3)) * melt;
          _dummy.position.set(Math.cos(m.angle) * m.dist, -0.02, Math.sin(m.angle) * m.dist);
          _dummy.rotation.set(Math.cos(m.yaw) * m.tilt, m.yaw, Math.sin(m.yaw) * m.tilt);
          _dummy.scale.set(
            Math.max(0.001, m.radius * s),
            Math.max(0.001, m.height * s),
            Math.max(0.001, m.radius * s)
          );
          _dummy.updateMatrix();
          this.frostCrystalInst.setMatrixAt(i, _dummy.matrix);
        }
        this.frostCrystalInst.instanceMatrix.needsUpdate = true;

        if (Math.random() < dt * 10 * this.qualityScale) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * (FROST_SEAL_RADIUS - 0.4);
          this.spawnParticle(
            this.frostCenter.x + Math.cos(a) * r,
            this.frostCenter.y + 0.14,
            this.frostCenter.z + Math.sin(a) * r,
            (Math.random() - 0.5) * 0.35,
            0.45 + Math.random() * 0.65,
            (Math.random() - 0.5) * 0.35,
            0.75 + Math.random() * 0.35,
            1.1,
            Math.random() < 0.5 ? _colMist : _colFrost,
            'mist'
          );
        }
      }
    }

    // 6. Update Pooled Magic Particles (early-out when pool is empty; color buffer uploads only on spawn)
    if (this.activeParticleHint > 0) {
      let anyDirty = false;
      let activeCount = 0;
      for (let i = 0; i < MAX_MAGIC_PARTICLES; i++) {
        const p = this.particles[i];
        if (!p.active) continue;
        anyDirty = true;
        p.age += dt;
        if (p.age >= p.lifetime) {
          p.active = false;
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          this.particleInst.setMatrixAt(i, _dummy.matrix);
        } else {
          activeCount++;
          const t = p.age / p.lifetime;
          if (p.kind === 'ember' || p.kind === 'flame') {
            p.vel.y += 0.6 * dt;
            p.vel.multiplyScalar(Math.max(0, 1 - dt * 2.1));
          } else if (p.kind === 'frost' || p.kind === 'mist') {
            p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.8));
          } else {
            p.vel.y -= 1.2 * dt;
            p.vel.multiplyScalar(Math.max(0, 1 - dt * 2.4));
          }
          p.pos.addScaledVector(p.vel, dt);
          const sc = Math.max(0.001, p.baseScale * (p.kind === 'mist' ? 0.85 + t * 0.75 : 1 - t * t));
          _dummy.position.copy(p.pos);
          _dummy.lookAt(ctx.cameraPos);
          _dummy.rotateZ(ctx.elapsed * 1.8 + i * 0.7);
          _dummy.scale.setScalar(sc);
          _dummy.updateMatrix();
          this.particleInst.setMatrixAt(i, _dummy.matrix);
        }
      }
      this.activeParticleHint = activeCount;
      this.particleInst.visible = activeCount > 0;
      if (anyDirty) {
        this.particleInst.instanceMatrix.needsUpdate = true;
      }
      if (this.particleColorsDirty && this.particleInst.instanceColor) {
        this.particleInst.instanceColor.needsUpdate = true;
        this.particleColorsDirty = false;
      }
    } else if (this.particleInst.visible) {
      this.particleInst.visible = false;
    }

    if (stateChanged) {
      this.callbacks?.onStateChange?.();
    }
  }

  public dispose(): void {
    this.flameGlowTex.dispose();
    this.bladeFlameTex.dispose();
    this.particleGlowTex.dispose();
    this.bladeFlameGeo.dispose();
    this.bladeFlameMat.dispose();
    this.bladeCoreMat.dispose();
    this.bladeInkMat.dispose();
    this.fireballCoreGeo.dispose();
    this.fireballCoreMat.dispose();
    this.fireballHaloGeo.dispose();
    this.fireballHaloMat.dispose();
    this.fireballInkShellGeo.dispose();
    this.fireballInkShellMat.dispose();
    this.fireballRingGeo.dispose();
    this.fireballRingMat.dispose();
    this.frostDecalTex.dispose();
    this.frostDecalGeo.dispose();
    this.frostDecalMat.dispose();
    this.frostCrystalGeo.dispose();
    this.frostCrystalMat.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.gatherGeo.dispose();
    this.gatherMat.dispose();
  }
}
