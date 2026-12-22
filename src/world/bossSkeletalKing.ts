import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BladeStrikeDescriptor, EnemyPlayerQuery } from './combatEnemies';
import type { GraphicsQualityProfile } from './graphicsQuality';
import { resolvePlayerCollisions } from './playerController';
import { walkableSurfaceHeightAt } from './terrain';
import type {
  BossEncounterStatus,
  BossPhase,
  BossStateSnapshot,
  CollisionVolume,
  CombatAudioEvent,
  CombatHitInfo,
  EnemyAttackHitInfo,
  LockOnTarget,
} from './types';

export const BOSS_ID = 'boss-skeletal-king';
export const BOSS_NAME = 'THE SKELETAL KING';
export const BOSS_TITLE = 'THE LAST RULER OF THE FORGOTTEN KINGDOM';
export const BOSS_MAX_HP = 520;
const BOSS_PHASE2_HP_THRESHOLD = Math.round(BOSS_MAX_HP * 0.55); // 286 HP

// Iconic spawn atop the elevated North Terrace Altar facing South (+Z) toward the unlocked gate
const BOSS_SPAWN_X = 0;
const BOSS_SPAWN_Z = -27.9;
const BOSS_INTRO_LAND_Z = -17.2;
const BOSS_MOUNTED_RADIUS = 1.18;
const BOSS_FOOT_RADIUS = 0.78;
const BOSS_MOUNTED_HEIGHT = 3.15;
const BOSS_FOOT_HEIGHT = 2.45;
const BOSS_KING_MOUNT_Y = 1.56;

const INTRO_DURATION = 3.65;
const PHASE_TRANSITION_DURATION = 2.35;
const DEFEAT_DISSOLVE_DURATION = 2.6;

type BossInternalState =
  | 'DORMANT'
  | 'INTRO_EMERGE'
  | 'IDLE_CIRCLING'
  | 'APPROACH'
  // Phase 1 — Mounted King
  | 'P1_CHARGE_WINDUP'
  | 'P1_CHARGE'
  | 'P1_CHARGE_RECOVER'
  | 'P1_SWEEP_WINDUP'
  | 'P1_SWEEP'
  | 'P1_SWEEP_RECOVER'
  | 'P1_IMPACT_WINDUP'
  | 'P1_IMPACT'
  | 'P1_IMPACT_RECOVER'
  // Transition
  | 'PHASE_TRANSITION'
  // Phase 2 — The Fallen King (on foot)
  | 'P2_COMBO_1_WINDUP'
  | 'P2_COMBO_1'
  | 'P2_COMBO_2_WINDUP'
  | 'P2_COMBO_2'
  | 'P2_COMBO_3_WINDUP'
  | 'P2_COMBO_3'
  | 'P2_COMBO_RECOVER'
  | 'P2_EXECUTION_WINDUP'
  | 'P2_EXECUTION'
  | 'P2_EXECUTION_RECOVER'
  | 'P2_PURSUIT_WINDUP'
  | 'P2_PURSUIT_DASH'
  | 'P2_PURSUIT_SLASH'
  | 'P2_PURSUIT_RECOVER'
  // Common combat states
  | 'BLOCK'
  | 'BLOCK_RECOVER'
  | 'PARRY_STANCE'
  | 'PARRY_RECOVER'
  | 'EVADE'
  | 'STAGGER'
  | 'DEFEAT_DISSOLVE'
  | 'DEFEATED';

export interface BossSkeletalKingCallbacks {
  onAttackHitPlayer?: (
    hit: EnemyAttackHitInfo
  ) => void | 'hit' | 'blocked' | 'parried' | 'evaded';
  onAudio?: (event: CombatAudioEvent) => void;
  onStateChange?: (snapshot: BossStateSnapshot) => void;
  onIntroComplete?: () => void;
  onPhaseChange?: (phase: BossPhase) => void;
  onDefeated?: () => void;
  onCameraImpulse?: (strength: number) => void;
  onAtmosphereBoost?: (intensity: number) => void;
}

interface BossVfxParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

// Reusable scratch vectors & objects (zero per-frame allocations)
const _dummy = new THREE.Object3D();
const _segDir = new THREE.Vector3();
const _closestSeg = new THREE.Vector3();
const _closestCap = new THREE.Vector3();
const _contactPt = new THREE.Vector3();
const _attackContactPt = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _baseArmorEmissive = new THREE.Color('#12080c');
const _hitEmissive = new THREE.Color('#d93846');
const _telegraphEmissive = new THREE.Color('#a61c2a');
const _baseBladeEmissive = new THREE.Color('#5a0e1a');
const _hotBladeEmissive = new THREE.Color('#e02838');
const _frostArmorEmissive = new THREE.Color('#6ec8f2');
const _burnArmorEmissive = new THREE.Color('#d9481a');
const _blockArmorEmissive = new THREE.Color('#5c8fc4');
const _parryArmorEmissive = new THREE.Color('#e8be5a');
const _blockBladeAura = new THREE.Color('#8dc6ff');
const _parryBladeAura = new THREE.Color('#ffe088');
const _testEvadePos = new THREE.Vector3();
const _segAx = new Float64Array(3);
const _segAy = new Float64Array(3);
const _segAz = new Float64Array(3);
const _segBx = new Float64Array(3);
const _segBy = new Float64Array(3);
const _segBz = new Float64Array(3);

function wrapAngleDiff(target: number, current: number): number {
  const d = target - current;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

/** Keeps the Skeletal King & warhorse safely inside the North Terrace, stairs, gate opening & north plaza. */
function clampBossToArena(pos: THREE.Vector3): void {
  if (pos.z < -29.15) pos.z = -29.15;
  if (pos.z > -4.6) pos.z = -4.6;

  if (pos.z <= -25.4) {
    // Elevated North Terrace — stay cleanly inside statues (±6.4) & twin braziers (±5.05)
    pos.x = THREE.MathUtils.clamp(pos.x, -4.6, 4.6);
  } else if (pos.z <= -20.8) {
    // North Stairs & unlocked Gate opening — stay cleanly inside cheek walls (±5.75) & gate walls (±7.4)
    pos.x = THREE.MathUtils.clamp(pos.x, -3.9, 3.9);
  } else {
    // Open North Boss Approach plaza
    pos.x = THREE.MathUtils.clamp(pos.x, -9.8, 9.8);
  }
}

/** Computes closest points between line segment AB and vertical capsule axis centered at (cx, minY..maxY, cz). */
function closestSegmentToVerticalCapsuleSq(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  minY: number,
  maxY: number,
  cz: number,
  outSeg: THREE.Vector3,
  outCap: THREE.Vector3
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const segLenSq = dx * dx + dy * dy + dz * dz;

  let bestDistSq = Infinity;
  let bestT = 0;
  let bestCy = minY;

  for (let pass = 0; pass < 3; pass++) {
    const cy = pass === 0 ? minY : pass === 1 ? maxY : THREE.MathUtils.clamp(ay + dy * bestT, minY, maxY);
    const t =
      segLenSq > 1e-6
        ? THREE.MathUtils.clamp(((cx - ax) * dx + (cy - ay) * dy + (cz - az) * dz) / segLenSq, 0, 1)
        : 0;
    const sx = ax + dx * t;
    const sy = ay + dy * t;
    const sz = az + dz * t;
    const clampedCy = THREE.MathUtils.clamp(sy, minY, maxY);
    const ex = sx - cx;
    const ey = sy - clampedCy;
    const ez = sz - cz;
    const dSq = ex * ex + ey * ey + ez * ez;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestT = t;
      bestCy = clampedCy;
    }
  }

  // Refine exact midpoint projection
  for (let iter = 0; iter < 2; iter++) {
    const sx = ax + dx * bestT;
    const sy = ay + dy * bestT;
    const sz = az + dz * bestT;
    bestCy = THREE.MathUtils.clamp(sy, minY, maxY);
    if (segLenSq > 1e-6) {
      bestT = THREE.MathUtils.clamp(
        ((cx - ax) * dx + (bestCy - ay) * dy + (cz - az) * dz) / segLenSq,
        0,
        1
      );
    }
    const ex = sx - cx;
    const ey = sy - bestCy;
    const ez = sz - cz;
    bestDistSq = ex * ex + ey * ey + ez * ez;
  }

  outSeg.set(ax + dx * bestT, ay + dy * bestT, az + dz * bestT);
  outCap.set(cx, bestCy, cz);
  return bestDistSq;
}

/**
 * Merges static child meshes of a rigid articulated bone group into 1 BufferGeometry per material.
 * Dramatically cuts draw calls for Intel integrated GPUs while keeping rich multi-part silhouettes.
 */
function mergeBoneSubtree(
  sourceGroup: THREE.Group,
  targetGroup: THREE.Group,
  geometriesOut: THREE.BufferGeometry[],
  castShadowBucket: THREE.Mesh[],
  medShadowMaterials: Set<THREE.Material> | null,
  medShadowBucket: THREE.Mesh[]
): void {
  sourceGroup.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  sourceGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) return;
    const mat = obj.material;
    const g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    g.applyMatrix4(obj.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    let list = buckets.get(mat);
    if (!list) {
      list = [];
      buckets.set(mat, list);
    }
    list.push(g);
  });

  buckets.forEach((geos, mat) => {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    merged.computeBoundingSphere();
    geometriesOut.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    targetGroup.add(mesh);
    castShadowBucket.push(mesh);
    if (medShadowMaterials && medShadowMaterials.has(mat)) {
      medShadowBucket.push(mesh);
    }
  });
}

function addPart(
  parent: THREE.Group,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
  tempGeos?: THREE.BufferGeometry[]
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.scale.set(sx, sy, sz);
  parent.add(m);
  if (tempGeos) tempGeos.push(geo);
  return m;
}

function bossHash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function bossBrushStroke(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
  seed: number
): void {
  const mx = (x1 + x2) * 0.5 + (bossHash(seed) - 0.5) * 5;
  const my = (y1 + y2) * 0.5 + (bossHash(seed + 2.1) - 0.5) * 4;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(mx, my, x2, y2);
  ctx.stroke();
}

function makeBossCanvasTex(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates shared hand-painted sumi-e textures for The Skeletal King & Undead Warhorse
 * (~1.0 MB uncompressed RGBA total across 6 compact procedural textures).
 */
function createBossInkTextures(): {
  boneMap: THREE.CanvasTexture | null;
  armorMap: THREE.CanvasTexture | null;
  goldMap: THREE.CanvasTexture | null;
  crimsonMap: THREE.CanvasTexture | null;
  horseHideMap: THREE.CanvasTexture | null;
  bladeMap: THREE.CanvasTexture | null;
  all: THREE.CanvasTexture[];
} {
  const all: THREE.CanvasTexture[] = [];
  if (typeof document === 'undefined') {
    return {
      boneMap: null,
      armorMap: null,
      goldMap: null,
      crimsonMap: null,
      horseHideMap: null,
      bladeMap: null,
      all,
    };
  }

  // 1. Aged Ivory-Parchment Bone with Charcoal Ink Wash, Marrow Striations & Cracks (256x256)
  let boneMap: THREE.CanvasTexture | null = null;
  {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#a89f8e');
      grad.addColorStop(0.18, '#dcd2bd');
      grad.addColorStop(0.54, '#cdc1a9');
      grad.addColorStop(0.84, '#b8ab92');
      grad.addColorStop(1, '#7a7266');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);

      // Dry-brush bone-marrow grain & ash shading
      for (let i = 0; i < 88; i++) {
        const x = bossHash(i * 3.7) * 256;
        const y = bossHash(i * 7.3) * 256;
        bossBrushStroke(
          ctx,
          x,
          y,
          x + (bossHash(i * 5.1) - 0.5) * 12,
          y + 24 + bossHash(i * 2.9) * 52,
          1.0 + bossHash(i * 4.3) * 2.2,
          i % 3 === 0 ? 'rgba(246, 240, 226, 0.28)' : 'rgba(24, 22, 26, 0.28)',
          i * 8.1
        );
      }
      // Subtle hairline skull/rib ink cracks
      for (let i = 0; i < 20; i++) {
        const cx = bossHash(i * 11.7) * 256;
        const cy = bossHash(i * 9.3) * 256;
        const len = 18 + bossHash(i * 6.1) * 38;
        bossBrushStroke(
          ctx,
          cx,
          cy,
          cx + (bossHash(i * 2.7) - 0.5) * len,
          cy + len * 0.7,
          1.1 + bossHash(i * 1.9) * 0.9,
          'rgba(18, 17, 22, 0.58)',
          i * 19.3
        );
      }
      // Pooled charcoal ink stain pockets for weathered age
      for (let i = 0; i < 14; i++) {
        const px = bossHash(i * 17.9) * 256;
        const py = bossHash(i * 13.1) * 256;
        const pr = 12 + bossHash(i * 4.7) * 26;
        const g = ctx.createRadialGradient(px, py, 2, px, py, pr);
        g.addColorStop(0, 'rgba(26, 24, 30, 0.34)');
        g.addColorStop(1, 'rgba(26, 24, 30, 0.0)');
        ctx.fillStyle = g;
        ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
      }
      boneMap = makeBossCanvasTex(c, 1.15, 1.15);
      all.push(boneMap);
    }
  }

  // 2. Ancient Royal Ō-Yoroi Armor Plates with Ink Outlines, Cracks & Crimson Odoshi Lacing (256x256)
  let armorMap: THREE.CanvasTexture | null = null;
  {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#383e4c';
      ctx.fillRect(0, 0, 256, 256);

      const rows = 6;
      const cols = 8;
      const rh = 256 / rows;
      const cw = 256 / cols;

      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        const grad = ctx.createLinearGradient(0, y, 0, y + rh);
        grad.addColorStop(0, '#727c8f');
        grad.addColorStop(0.2, '#4d5566');
        grad.addColorStop(0.78, '#2b313d');
        grad.addColorStop(1, '#101319');
        ctx.fillStyle = grad;
        ctx.fillRect(0, y, 256, rh);

        // Thick hand-inked horizontal lamellar seam + pale ivory worn edge ridge
        bossBrushStroke(ctx, 0, y + 1.5, 256, y + 1.5, 2.8, 'rgba(9, 10, 14, 0.9)', r * 11.7);
        bossBrushStroke(ctx, 0, y + 4.4, 256, y + 4.4, 1.3, 'rgba(218, 222, 228, 0.36)', r * 15.3);

        for (let col = 0; col < cols; col++) {
          const x = col * cw;
          const seed = r * 29 + col * 17;
          // Subtle per-plate tonal age shift
          const delta = (bossHash(seed) - 0.5) * 20;
          ctx.fillStyle =
            delta > 0
              ? `rgba(200, 206, 218, ${(delta / 255) * 1.4})`
              : `rgba(10, 12, 16, ${(-delta / 255) * 1.9})`;
          ctx.fillRect(x + 1, y + 2, cw - 2, rh - 3);

          // Hand-inked vertical plate joint
          bossBrushStroke(ctx, x, y, x, y + rh, 2.0, 'rgba(9, 10, 14, 0.84)', seed + 4.1);

          // Restrained royal crimson odoshi lacing cords bordered by dark ink
          if ((col + r) % 2 === 0) {
            const lx = x + cw * 0.44;
            const ly = y + rh * 0.42;
            const lh = rh * 0.58;
            ctx.fillStyle = 'rgba(10, 8, 12, 0.82)';
            ctx.fillRect(lx - 1.2, ly - 0.8, 6.2, lh + 1.2);
            ctx.fillStyle = '#9e202d';
            ctx.fillRect(lx, ly, 3.8, lh);
            ctx.fillStyle = 'rgba(230, 126, 124, 0.32)';
            ctx.fillRect(lx + 0.5, ly + 1, 1.2, lh - 3);
          }
        }
      }

      // Battle cracks, gouges & dry-brush iron scuffs
      for (let i = 0; i < 54; i++) {
        const x = bossHash(i * 6.3) * 256;
        const y = bossHash(i * 8.9) * 256;
        bossBrushStroke(
          ctx,
          x,
          y,
          x + (bossHash(i * 3.1) - 0.5) * 42,
          y + (bossHash(i * 5.7) - 0.5) * 28,
          i % 6 === 0 ? 2.1 : 1.1,
          i % 3 === 0 ? 'rgba(218, 222, 228, 0.24)' : 'rgba(8, 9, 13, 0.68)',
          i * 21.3
        );
      }
      armorMap = makeBossCanvasTex(c, 1.25, 1.25);
      all.push(armorMap);
    }
  }

  // 3. Tarnished Ancient Imperial Gold / Aged Bronze Leaf (128x128)
  let goldMap: THREE.CanvasTexture | null = null;
  {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 128, 128);
      grad.addColorStop(0, '#c8b482');
      grad.addColorStop(0.5, '#e2cf9e');
      grad.addColorStop(1, '#98865e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);

      // Dark charcoal tarnish streaks & chipped bronze gouges
      for (let i = 0; i < 58; i++) {
        const x = bossHash(i * 4.9) * 128;
        const y = bossHash(i * 7.7) * 128;
        bossBrushStroke(
          ctx,
          x,
          y,
          x + (bossHash(i * 2.3) - 0.5) * 34,
          y + 12 + bossHash(i * 6.1) * 28,
          1.0 + bossHash(i * 3.7) * 2.2,
          i % 3 === 0 ? 'rgba(255, 246, 220, 0.34)' : 'rgba(28, 24, 18, 0.42)',
          i * 12.1
        );
      }
      // Ancient damage fractures for broken crown & trim
      for (let i = 0; i < 10; i++) {
        const x = bossHash(i * 14.3) * 128;
        const y = bossHash(i * 9.7) * 128;
        bossBrushStroke(ctx, x, y, x + (bossHash(i * 3.9) - 0.5) * 26, y + 18, 1.5, 'rgba(18, 14, 12, 0.68)', i * 29.1);
      }
      goldMap = makeBossCanvasTex(c, 1.2, 1.2);
      all.push(goldMap);
    }
  }

  // 4. Weathered Crimson Royal Brocade & Tattered Mantle Texture (128x128, shared by crimsonMat & capeMat)
  let crimsonMap: THREE.CanvasTexture | null = null;
  {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, '#c03846');
      grad.addColorStop(0.65, '#962230');
      grad.addColorStop(1, '#3e1218');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);

      // Calligraphic vertical ink folds & frayed dry-brush weave
      for (let i = 0; i < 64; i++) {
        const x = bossHash(i * 5.3) * 128;
        const y = bossHash(i * 2.7) * 100;
        bossBrushStroke(
          ctx,
          x,
          y,
          x + (bossHash(i * 4.1) - 0.5) * 8,
          Math.min(128, y + 28 + bossHash(i * 6.9) * 58),
          1.0 + bossHash(i * 8.3) * 2.4,
          i % 4 === 0 ? 'rgba(232, 168, 156, 0.22)' : 'rgba(14, 8, 12, 0.48)',
          i * 11.3
        );
      }
      // Subtle faded ink-gold hem echo
      bossBrushStroke(ctx, 0, 108, 128, 110, 3.0, 'rgba(220, 198, 160, 0.24)', 77.2);
      bossBrushStroke(ctx, 0, 114, 128, 116, 2.2, 'rgba(12, 8, 12, 0.72)', 83.4);
      crimsonMap = makeBossCanvasTex(c, 1.0, 1.0);
      all.push(crimsonMap);
    }
  }

  // 5. Gaunt Undead Warhorse Charcoal Hide with Ink-Wash Rib Shadows & Scrapes (256x256)
  let horseHideMap: THREE.CanvasTexture | null = null;
  {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#44424e');
      grad.addColorStop(0.5, '#2b2934');
      grad.addColorStop(1, '#16141d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);

      // Heavy skeletal dry-brush streaks sweeping across hide
      for (let i = 0; i < 110; i++) {
        const x = bossHash(i * 4.1) * 256;
        const y = bossHash(i * 7.1) * 256;
        bossBrushStroke(
          ctx,
          x,
          y,
          x + (bossHash(i * 5.9) - 0.5) * 18,
          y + 24 + bossHash(i * 3.3) * 68,
          1.2 + bossHash(i * 2.5) * 3.0,
          i % 4 === 0 ? 'rgba(154, 150, 162, 0.22)' : 'rgba(8, 7, 12, 0.58)',
          i * 9.7
        );
      }
      // Subtle dried-crimson sinew corruption smears
      for (let i = 0; i < 16; i++) {
        const sx = bossHash(i * 15.7) * 256;
        const sy = bossHash(i * 10.3) * 256;
        bossBrushStroke(
          ctx,
          sx,
          sy,
          sx + (bossHash(i * 2.9) - 0.5) * 28,
          sy + 14 + bossHash(i * 4.3) * 28,
          2.0 + bossHash(i * 1.7) * 2.2,
          'rgba(128, 28, 38, 0.36)',
          i * 25.1
        );
      }
      horseHideMap = makeBossCanvasTex(c, 1.3, 1.3);
      all.push(horseHideMap);
    }
  }

  // 6. Corrupted Royal Naginata Steel with Inked Spine, Wavy Hamon & Crimson Stain (128x256)
  let bladeMap: THREE.CanvasTexture | null = null;
  {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 128, 0);
      grad.addColorStop(0, '#2a2632');
      grad.addColorStop(0.36, '#5c5868');
      grad.addColorStop(0.7, '#c2c4ce');
      grad.addColorStop(1, '#f0ece4');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 256);

      // Crisp hand-inked dorsal spine & fuller groove
      bossBrushStroke(ctx, 4, 0, 4, 256, 4.0, 'rgba(10, 9, 14, 0.9)', 501.1);
      bossBrushStroke(ctx, 42, 0, 42, 256, 2.4, 'rgba(18, 16, 24, 0.72)', 512.3);
      // Subtle dried crimson corruption wash along fuller edge
      bossBrushStroke(ctx, 50, 0, 52, 256, 8.0, 'rgba(146, 28, 40, 0.36)', 523.7);

      // Wavy hand-brushed hamon temper line
      ctx.beginPath();
      ctx.moveTo(86, 0);
      for (let y = 0; y <= 256; y += 6) {
        ctx.lineTo(82 + Math.sin(y * 0.13) * 8 + Math.cos(y * 0.06) * 4, y);
      }
      ctx.lineTo(128, 256);
      ctx.lineTo(128, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(246, 242, 234, 0.44)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(28, 24, 34, 0.54)';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Battle notches & forged steel dry-brush scratches
      for (let i = 0; i < 32; i++) {
        const y = bossHash(i * 11.9) * 256;
        bossBrushStroke(ctx, 14, y, 88, y + (bossHash(i * 3.1) - 0.5) * 14, 1.0, 'rgba(18, 16, 24, 0.32)', i * 6.3);
      }
      bladeMap = makeBossCanvasTex(c, 1.0, 1.0);
      all.push(bladeMap);
    }
  }

  return { boneMap, armorMap, goldMap, crimsonMap, horseHideMap, bladeMap, all };
}

/**
 * Reuses the EXACT `inkbound-enemy-ink-v1` GLSL hook & cache key from Shadow-Oni so
 * The Skeletal King and undead warhorse share compiled WebGL shader programs (0 new shaders!).
 */
function attachBossInkContour(
  mat: THREE.MeshStandardMaterial,
  edgeGain: number,
  rimLift: number
): void {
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
}

/**
 * INKBOUND Phase 6 Boss: **The Skeletal King**
 * Ancient mounted sovereign wearing dark lacquered Japanese royal armor (*ō-yoroi*),
 * a broken gold crown, glowing crimson eyes, tattered crimson mantle, and a massive
 * corrupted royal naginata atop an armored undead skeletal warhorse.
 *
 * - Phase 1 (Mounted King): Crimson Horse Charge, Royal Naginata Sweep, Ground Impact
 * - Phase 2 (The Fallen King): Dismounts after horse dissolves in black ink & crimson flame;
 *   Royal Three-Strike Combo, Crimson Execution, Shadow Pursuit
 * - Engineered for Intel Mac integrated GPUs: merged per-bone geometry (~24 draws P1, ~14 P2),
 *   opaque Early-Z alive materials, `forceSinglePass: true` on all DoubleSide transparent VFX,
 *   quality-tiered shadows, pooled instanced particles, zero extra PointLights, zero per-frame allocs.
 */
export class BossSkeletalKing {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(BOSS_SPAWN_X, 0, BOSS_SPAWN_Z);
  public yaw = 0; // +Z faces south toward the player entering through North Gate

  private readonly colliders: readonly CollisionVolume[];
  private readonly callbacks?: BossSkeletalKingCallbacks;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly bossTextures: THREE.CanvasTexture[] = [];
  private readonly allMaterials: THREE.Material[] = [];
  private readonly dissolvableStdMats: THREE.MeshStandardMaterial[] = [];
  private readonly dissolvableBasicMats: THREE.MeshBasicMaterial[] = [];
  private readonly medShadowMeshes: THREE.Mesh[] = [];
  private readonly highShadowMeshes: THREE.Mesh[] = [];
  private readonly horseShadowMeshes: THREE.Mesh[] = [];

  // Shared boss PBR materials (distinct roughness/metalness contrast)
  private readonly royalArmorMat: THREE.MeshStandardMaterial;
  private readonly boneMat: THREE.MeshStandardMaterial;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly crimsonMat: THREE.MeshStandardMaterial;
  private readonly capeMat: THREE.MeshStandardMaterial;
  private readonly horseHideMat: THREE.MeshStandardMaterial;
  private readonly inkBladeMat: THREE.MeshStandardMaterial;
  private readonly eyeGlowMat: THREE.MeshBasicMaterial;
  private readonly bladeAuraMat: THREE.MeshBasicMaterial;

  // Articulated rig nodes
  private readonly bossRoot = new THREE.Group();
  private readonly horseGroup = new THREE.Group();
  private readonly horseBodyPivot = new THREE.Group();
  private readonly horseNeckPivot = new THREE.Group();
  private readonly horseLegFL = new THREE.Group();
  private readonly horseLegFR = new THREE.Group();
  private readonly horseLegBL = new THREE.Group();
  private readonly horseLegBR = new THREE.Group();
  private readonly horseTailPivot = new THREE.Group();

  private readonly kingGroup = new THREE.Group();
  private readonly kingTorsoPivot = new THREE.Group();
  private readonly kingHeadPivot = new THREE.Group();
  private readonly kingCapePivot = new THREE.Group();
  private readonly kingLeftArm = new THREE.Group();
  private readonly kingRightArm = new THREE.Group();
  private readonly kingLeftLeg = new THREE.Group();
  private readonly kingRightLeg = new THREE.Group();
  private readonly naginataGroup = new THREE.Group();
  private readonly naginataAuraMesh: THREE.Mesh;

  // Diegetic ground contact shadow + shockwave ring + attack telegraphs
  private readonly shadowMesh: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shockwaveMesh: THREE.Mesh;
  private readonly shockwaveMat: THREE.MeshBasicMaterial;
  private readonly telegraphLaneMesh: THREE.Mesh;
  private readonly telegraphArcMesh: THREE.Mesh;
  private readonly telegraphCircleMesh: THREE.Mesh;
  private readonly telegraphExecMesh: THREE.Mesh;
  private readonly telegraphMat: THREE.MeshBasicMaterial;

  // Pooled instanced ink wisps / crimson embers (1 draw call)
  private readonly wispCapacity = 72;
  private readonly wispInst: THREE.InstancedMesh;
  private readonly wispMat: THREE.MeshBasicMaterial;
  private readonly wisps: BossVfxParticle[] = [];

  // Pooled instanced crimson/gold sparks (1 draw call)
  private readonly sparkCapacity = 48;
  private readonly sparkInst: THREE.InstancedMesh;
  private readonly sparkMat: THREE.MeshBasicMaterial;
  private readonly sparks: BossVfxParticle[] = [];

  // Lock-on target registered with LockOnSystem (category: 'enemy' guarantees priority over relics!)
  private readonly lockTarget: LockOnTarget;

  // Combat & AI state
  private status: BossEncounterStatus = 'dormant';
  private aiState: BossInternalState = 'DORMANT';
  private phase: BossPhase = 1;
  private hp = BOSS_MAX_HP;
  private mounted = true;
  private stateTimer = 0;
  private stateDuration = 1;
  private actionCooldown = 1.2;
  private strafeDir: -1 | 1 = 1;
  private strafeFlipTimer = 2.4;
  private walkPhase = 0;
  private velX = 0;
  private velZ = 0;
  private poiseDamage = 0;
  private poiseRegenDelay = 0;
  private hitFlashTimer = 0;
  private attackHasHitPlayer = false;
  private attackAudioFired = false;
  private lastAttackId = '';
  private chargeDirX = 0;
  private chargeDirZ = 1;
  // Phase 7: Directional evasion + elemental status effects (freeze-immune boss!)
  private evadeDirX = 1;
  private evadeDirZ = 0;
  private evadeCooldown = 2.8;
  private evadeCount = 0;
  // Phase 13C: Deliberate boss defensive intelligence (blocking, parrying, anti-spam counters)
  private defenseCooldown = 1.6;
  private parryCooldown = 4.5;
  private guardPoise = 85;
  private recentHitsTaken = 0;
  private consecutiveDefenses = 0;
  private lastEvaluatedAttackSerial = -1;
  private pendingDefenseState: 'BLOCK' | 'PARRY_STANCE' | 'EVADE' | null = null;
  private pendingDefenseDelay = 0;
  private pendingCounterAfterDefense = false;
  private blockCount = 0;
  private parryCount = 0;
  private burnTimer = 0;
  private burnDps = 0;
  private burnTickAccum = 0;
  private frostSlowTimer = 0;
  private frostSlowFactor = 1.0;
  private shockwaveActive = false;
  private shockwaveAge = 0;
  private shockwaveDuration = 0.72;
  private shockwaveMaxRadius = 6.2;
  private shockwaveOrigin = new THREE.Vector3();
  private bannerText: string | null = null;
  private bannerSubtext: string | null = null;
  private bannerTimer = 0;
  private prewarmed = false;
  private currentQuality: GraphicsQualityProfile | null = null;
  private dissolveEnabled = false;
  private activeParticleCount = 0;
  private horseCollapseSpawned = 0;
  private defeatSpawned = 0;

  // Cached last snapshot signature for clean React diffing
  private lastEmittedSig = '';
  private lastVisualKey = '';

  constructor(colliders: readonly CollisionVolume[], callbacks?: BossSkeletalKingCallbacks) {
    this.colliders = colliders;
    this.callbacks = callbacks;
    this.group.name = 'BossSkeletalKing';

    // 1. Author hand-painted sumi-e PBR materials (transparent=true + depthWrite=true permanently so
    // death dissolve & boss restart never recompile shaders mid-encounter; reuses inkbound-enemy-ink-v1!)
    const bossTexSet = createBossInkTextures();
    this.bossTextures.push(...bossTexSet.all);

    this.royalArmorMat = new THREE.MeshStandardMaterial({
      color: '#8c96aa',
      ...(bossTexSet.armorMap ? { map: bossTexSet.armorMap } : {}),
      metalness: 0.42,
      roughness: 0.56,
      emissive: '#160b10',
      emissiveIntensity: 0.34,
      transparent: true,
      depthWrite: true,
    });
    attachBossInkContour(this.royalArmorMat, 0.84, 0.24);

    this.boneMat = new THREE.MeshStandardMaterial({
      color: '#dfd3bc',
      ...(bossTexSet.boneMap ? { map: bossTexSet.boneMap } : {}),
      metalness: 0.02,
      roughness: 0.9,
      emissive: '#1e1612',
      emissiveIntensity: 0.24,
      transparent: true,
      depthWrite: true,
    });
    attachBossInkContour(this.boneMat, 0.78, 0.2);

    this.goldMat = new THREE.MeshStandardMaterial({
      color: '#d4aa5a',
      ...(bossTexSet.goldMap ? { map: bossTexSet.goldMap } : {}),
      metalness: 0.62,
      roughness: 0.46,
      emissive: '#34200a',
      emissiveIntensity: 0.28,
      transparent: true,
      depthWrite: true,
    });
    attachBossInkContour(this.goldMat, 0.76, 0.22);

    this.crimsonMat = new THREE.MeshStandardMaterial({
      color: '#c23a48',
      ...(bossTexSet.crimsonMap ? { map: bossTexSet.crimsonMap } : {}),
      metalness: 0.04,
      roughness: 0.88,
      emissive: '#34070e',
      emissiveIntensity: 0.36,
      transparent: true,
      depthWrite: true,
    });
    attachBossInkContour(this.crimsonMat, 0.76, 0.16);

    this.capeMat = new THREE.MeshStandardMaterial({
      color: '#8f2c38',
      ...(bossTexSet.crimsonMap ? { map: bossTexSet.crimsonMap } : {}),
      metalness: 0.02,
      roughness: 0.92,
      emissive: '#260409',
      emissiveIntensity: 0.28,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: true,
    });
    attachBossInkContour(this.capeMat, 0.8, 0.14);

    this.horseHideMat = new THREE.MeshStandardMaterial({
      color: '#646270',
      ...(bossTexSet.horseHideMap ? { map: bossTexSet.horseHideMap } : {}),
      metalness: 0.04,
      roughness: 0.94,
      emissive: '#120910',
      emissiveIntensity: 0.2,
      transparent: true,
      depthWrite: true,
    });
    attachBossInkContour(this.horseHideMat, 0.84, 0.2);

    this.inkBladeMat = new THREE.MeshStandardMaterial({
      color: '#b0a6b8',
      ...(bossTexSet.bladeMap ? { map: bossTexSet.bladeMap } : {}),
      metalness: 0.66,
      roughness: 0.34,
      emissive: _baseBladeEmissive.clone(),
      emissiveIntensity: 1.0,
      transparent: true,
      depthWrite: true,
    });
    attachBossInkContour(this.inkBladeMat, 0.82, 0.32);

    this.eyeGlowMat = new THREE.MeshBasicMaterial({
      color: '#e82436',
      transparent: true,
      depthWrite: true,
    });
    this.bladeAuraMat = new THREE.MeshBasicMaterial({
      color: '#c82234',
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });

    this.dissolvableStdMats.push(
      this.royalArmorMat,
      this.boneMat,
      this.goldMat,
      this.crimsonMat,
      this.capeMat,
      this.horseHideMat,
      this.inkBladeMat
    );
    this.dissolvableBasicMats.push(this.eyeGlowMat);
    this.allMaterials.push(...this.dissolvableStdMats, ...this.dissolvableBasicMats, this.bladeAuraMat);

    // 2. Build articulated Undead Skeletal Warhorse + Royal Armored Skeletal King
    this.buildUndeadWarhorse();
    this.buildSkeletalKing();
    this.naginataAuraMesh = this.naginataGroup.getObjectByName('naginataAura') as THREE.Mesh;

    this.bossRoot.add(this.horseGroup, this.kingGroup);
    this.group.add(this.bossRoot);

    // 3. Soft radial ground contact shadow decal (essential for LOW preset & grounded feel!)
    const shadowGeo = new THREE.CircleGeometry(1.75, 24);
    shadowGeo.rotateX(-Math.PI / 2);
    this.geometries.push(shadowGeo);
    let shadowAlphaMap: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const sc = document.createElement('canvas');
      sc.width = 64;
      sc.height = 64;
      const sctx = sc.getContext('2d');
      if (sctx) {
        const g = sctx.createRadialGradient(32, 32, 4, 32, 32, 31);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.55, 'rgba(255,255,255,0.58)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        sctx.fillStyle = g;
        sctx.fillRect(0, 0, 64, 64);
        shadowAlphaMap = new THREE.CanvasTexture(sc);
      }
    }
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: '#060508',
      alphaMap: shadowAlphaMap ?? undefined,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.allMaterials.push(this.shadowMat);
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
    this.shadowMesh.scale.set(1.0, 1.0, 1.48);
    this.shadowMesh.renderOrder = 2;
    this.group.add(this.shadowMesh);

    // 4. Expanding Crimson Shockwave Ring for Ground Impact & Crimson Execution
    const shockGeo = new THREE.RingGeometry(0.76, 1.0, 36);
    shockGeo.rotateX(-Math.PI / 2);
    this.geometries.push(shockGeo);
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: '#e62e3e',
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.allMaterials.push(this.shockwaveMat);
    this.shockwaveMesh = new THREE.Mesh(shockGeo, this.shockwaveMat);
    this.shockwaveMesh.visible = false;
    this.shockwaveMesh.renderOrder = 10;
    this.group.add(this.shockwaveMesh);

    // 5. Crisp Diegetic Attack Telegraphs (single shared DoubleSide transparent material, forceSinglePass!)
    this.telegraphMat = new THREE.MeshBasicMaterial({
      color: '#d92638',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.allMaterials.push(this.telegraphMat);

    // Charge lane (rectangular path extending forward along +Z)
    const laneGeo = new THREE.PlaneGeometry(2.8, 12.0);
    laneGeo.rotateX(-Math.PI / 2);
    laneGeo.translate(0, 0.055, 6.2);
    this.geometries.push(laneGeo);
    this.telegraphLaneMesh = new THREE.Mesh(laneGeo, this.telegraphMat);
    this.telegraphLaneMesh.visible = false;
    this.telegraphLaneMesh.renderOrder = 4;

    // Wide naginata sweep arc (~160 deg)
    const arcGeo = new THREE.CircleGeometry(4.5, 22, Math.PI * 0.5 - 1.38, 2.76);
    arcGeo.rotateX(-Math.PI / 2);
    arcGeo.rotateY(Math.PI);
    arcGeo.translate(0, 0.055, 0);
    this.geometries.push(arcGeo);
    this.telegraphArcMesh = new THREE.Mesh(arcGeo, this.telegraphMat);
    this.telegraphArcMesh.visible = false;
    this.telegraphArcMesh.renderOrder = 4;

    // Ground impact circle
    const circGeo = new THREE.CircleGeometry(5.35, 32);
    circGeo.rotateX(-Math.PI / 2);
    circGeo.translate(0, 0.058, 0.6);
    this.geometries.push(circGeo);
    this.telegraphCircleMesh = new THREE.Mesh(circGeo, this.telegraphMat);
    this.telegraphCircleMesh.visible = false;
    this.telegraphCircleMesh.renderOrder = 4;

    // Crimson Execution focused narrow cleave band
    const execGeo = new THREE.PlaneGeometry(2.15, 5.4);
    execGeo.rotateX(-Math.PI / 2);
    execGeo.translate(0, 0.06, 2.8);
    this.geometries.push(execGeo);
    this.telegraphExecMesh = new THREE.Mesh(execGeo, this.telegraphMat);
    this.telegraphExecMesh.visible = false;
    this.telegraphExecMesh.renderOrder = 4;

    this.bossRoot.add(
      this.telegraphLaneMesh,
      this.telegraphArcMesh,
      this.telegraphCircleMesh,
      this.telegraphExecMesh
    );

    // 6. Pooled Instanced VFX: Black-Ink / Crimson Wisps (1 draw call)
    const wispGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.geometries.push(wispGeo);
    this.wispMat = new THREE.MeshBasicMaterial({
      color: '#1b0d16',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.allMaterials.push(this.wispMat);
    this.wispInst = new THREE.InstancedMesh(wispGeo, this.wispMat, this.wispCapacity);
    this.wispInst.frustumCulled = false;
    this.wispInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wispInst.renderOrder = 9;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < this.wispCapacity; i++) {
      this.wisps.push({
        active: false,
        age: 0,
        lifetime: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.wispInst.setMatrixAt(i, _dummy.matrix);
      // Alternating obsidian ink & deep crimson spirit wisps via instance color
      tmpCol.set(i % 3 === 0 ? '#cc2032' : i % 3 === 1 ? '#120810' : '#4a0d19');
      this.wispInst.setColorAt(i, tmpCol);
    }
    this.wispInst.instanceMatrix.needsUpdate = true;
    if (this.wispInst.instanceColor) this.wispInst.instanceColor.needsUpdate = true;
    this.group.add(this.wispInst);

    // 7. Pooled Instanced VFX: Crimson-Gold Impact Sparks (1 draw call)
    const sparkGeo = new THREE.BoxGeometry(0.045, 0.045, 0.34);
    this.geometries.push(sparkGeo);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: '#ff5244',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.allMaterials.push(this.sparkMat);
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, this.sparkMat, this.sparkCapacity);
    this.sparkInst.frustumCulled = false;
    this.sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInst.renderOrder = 11;
    for (let i = 0; i < this.sparkCapacity; i++) {
      this.sparks.push({
        active: false,
        age: 0,
        lifetime: 0.45,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, _dummy.matrix);
      tmpCol.set(i % 2 === 0 ? '#ff4048' : '#e8b054');
      this.sparkInst.setColorAt(i, tmpCol);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
    this.group.add(this.sparkInst);

    // 8. Lock-on target (category 'enemy' ensures combat lock-on always prioritizes Boss over Relics!)
    this.lockTarget = {
      id: BOSS_ID,
      label: 'The Skeletal King',
      position: new THREE.Vector3(),
      heightOffset: 2.35,
      category: 'enemy',
      active: false,
    };

    // Start hidden & dormant until player enters Boss Approach (or triggers quick Boss test)
    this.group.visible = false;
    this.syncTransforms();
  }

  private buildUndeadWarhorse(): void {
    const tempGeos: THREE.BufferGeometry[] = [];
    const medMats = new Set<THREE.Material>([this.royalArmorMat, this.horseHideMat]);

    // --- Horse Torso, Tapered Barrel, Ribcage, Spine, Armored Barding & Royal Saddle ---
    const bodySrc = new THREE.Group();

    // Sculpted emaciated equine torso (deep broad chest -> tucked gaunt loin -> flared pelvis)
    const barrelProfile = [
      new THREE.Vector2(0.02, -1.24),
      new THREE.Vector2(0.26, -1.16),
      new THREE.Vector2(0.44, -0.88), // pelvic haunches
      new THREE.Vector2(0.41, -0.52),
      new THREE.Vector2(0.32, -0.22), // gaunt tucked flank/loin
      new THREE.Vector2(0.42, 0.24),  // deep thoracic barrel
      new THREE.Vector2(0.48, 0.68),  // powerful chest
      new THREE.Vector2(0.39, 1.00),
      new THREE.Vector2(0.18, 1.12),
      new THREE.Vector2(0.02, 1.15),
    ];
    const barrelGeo = new THREE.LatheGeometry(barrelProfile, 10);
    barrelGeo.rotateX(Math.PI / 2); // +Y lathe -> +Z forward
    barrelGeo.scale(0.84, 1.04, 1.0);
    barrelGeo.computeVertexNormals();
    addPart(bodySrc, barrelGeo, this.horseHideMat, 0, 1.30, 0.0, 0, 0, 0, 1, 1, 1, tempGeos);

    // Sternum keel beneath chest
    addPart(bodySrc, new THREE.CylinderGeometry(0.065, 0.045, 0.86, 5), this.boneMat, 0, 0.88, 0.28, Math.PI / 2 + 0.14, 0, 0, 1.1, 1, 0.72, tempGeos);

    // Exposed curved anatomical bone ribs (7 pairs sweeping back from dorsal spine toward sternum)
    for (let r = 0; r < 7; r++) {
      const rz = -0.34 + r * 0.145;
      const ribSpan = 0.42 + Math.sin((r / 6) * Math.PI) * 0.08;
      const ribDrop = 0.44 + Math.sin((r / 6) * Math.PI) * 0.09;
      for (const side of [-1, 1]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.05, 1.66, rz - 0.05),
          new THREE.Vector3(side * (ribSpan * 0.88), 1.48, rz),
          new THREE.Vector3(side * (ribSpan * 0.96), 1.24, rz + 0.04),
          new THREE.Vector3(side * (ribSpan * 0.48), 1.30 - ribDrop, rz + 0.07),
          new THREE.Vector3(side * 0.05, 1.26 - ribDrop, rz + 0.09),
        ]);
        const ribGeo = new THREE.TubeGeometry(curve, 6, 0.032 - r * 0.0012, 4, false);
        addPart(bodySrc, ribGeo, this.boneMat, 0, 0, 0, 0, 0, 0, 1, 1, 1, tempGeos);
      }
    }

    // Flared scapulae (shoulder blades) & pelvic iliac crests
    for (const side of [-1, 1]) {
      addPart(bodySrc, new THREE.BoxGeometry(0.08, 0.48, 0.28), this.boneMat, side * 0.36, 1.44, 0.66, -0.32, side * 0.12, side * 0.18, 1, 1, 1, tempGeos);
      addPart(bodySrc, new THREE.BoxGeometry(0.08, 0.24, 0.42), this.boneMat, side * 0.34, 1.54, -0.82, 0.22, side * -0.18, side * -0.25, 1, 1, 1, tempGeos);
      // Exposed hip sockets
      addPart(bodySrc, new THREE.SphereGeometry(0.11, 6, 5), this.boneMat, side * 0.38, 1.22, -0.82, 0, 0, 0, 0.72, 1.0, 1.0, tempGeos);
    }

    // Articulated dorsal spine vertebrae with tall slanted spinous processes at the withers
    for (let v = 0; v < 10; v++) {
      const t = v / 9;
      const vz = -1.08 + t * 2.02;
      const withersArch = Math.sin(Math.pow(t, 1.15) * Math.PI) * 0.12;
      const spineH = v >= 5 && v <= 8 ? 0.27 : 0.17;
      const vy = 1.68 + (v >= 5 ? (v - 5) * 0.032 : 0) + withersArch * 0.48;
      addPart(bodySrc, new THREE.CylinderGeometry(0.052, 0.072, spineH, 5), this.boneMat, 0, vy, vz, -0.34, 0, 0, 0.78, 1, 1.28, tempGeos);
      // Neural arch knuckle base
      addPart(bodySrc, new THREE.BoxGeometry(0.12, 0.065, 0.13), this.boneMat, 0, vy - spineH * 0.45, vz + 0.02, 0, 0, 0, 1, 1, 1, tempGeos);
    }

    // Layered Japanese horse chest barding (muna-ate) — curved faceted lamellar plates
    const chestPlateShape = new THREE.Shape();
    chestPlateShape.moveTo(-0.44, 0.28);
    chestPlateShape.lineTo(0.44, 0.28);
    chestPlateShape.lineTo(0.50, -0.02);
    chestPlateShape.lineTo(0.36, -0.32);
    chestPlateShape.lineTo(0, -0.42);
    chestPlateShape.lineTo(-0.36, -0.32);
    chestPlateShape.lineTo(-0.50, -0.02);
    chestPlateShape.closePath();
    const chestPlateGeo = new THREE.ExtrudeGeometry(chestPlateShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 1,
    });
    chestPlateGeo.translate(0, 0, -0.03);
    addPart(bodySrc, chestPlateGeo, this.royalArmorMat, 0, 1.26, 1.12, 0.22, 0, 0, 1, 1, 1, tempGeos);
    // Secondary upper chest gorget band & gold edging
    addPart(bodySrc, new THREE.BoxGeometry(0.84, 0.09, 0.12), this.goldMat, 0, 1.50, 1.10, 0.22, 0, 0, 1, 1, 1, tempGeos);
    addPart(bodySrc, new THREE.BoxGeometry(0.76, 0.07, 0.11), this.crimsonMat, 0, 1.38, 1.14, 0.22, 0, 0, 1, 1, 1, tempGeos);
    // Gold diamond royal mon emblem on breastplate
    addPart(bodySrc, new THREE.OctahedronGeometry(0.11, 0), this.crimsonMat, 0, 1.24, 1.18, 0.22, 0, 0, 1.15, 1.15, 0.35, tempGeos);
    addPart(bodySrc, new THREE.OctahedronGeometry(0.08, 0), this.goldMat, 0, 1.24, 1.205, 0.22, 0, 0, 1.0, 1.0, 0.32, tempGeos);
    // Angled antique gold V-trim along the lower chest apron bevel edges
    for (const side of [-1, 1]) {
      addPart(bodySrc, new THREE.BoxGeometry(0.42, 0.042, 0.09), this.goldMat, side * 0.19, 0.90, 1.07, 0.22, 0, side * 0.28, 1, 1, 1, tempGeos);
    }
    // Angled side shoulder barding cheeks wrapping chest to ribcage
    for (const side of [-1, 1]) {
      addPart(bodySrc, new THREE.BoxGeometry(0.10, 0.50, 0.44), this.royalArmorMat, side * 0.46, 1.26, 0.88, 0.12, side * -0.34, side * 0.14, 1, 1, 1, tempGeos);
      addPart(bodySrc, new THREE.BoxGeometry(0.12, 0.055, 0.46), this.goldMat, side * 0.48, 1.02, 0.88, 0.12, side * -0.34, side * 0.14, 1, 1, 1, tempGeos);
      // Crimson chest-to-saddle leather straps
      addPart(bodySrc, new THREE.BoxGeometry(0.05, 0.08, 0.72), this.crimsonMat, side * 0.46, 1.48, 0.46, -0.08, 0, side * 0.08, 1, 1, 1, tempGeos);
      // Layered scalloped flank skirts over tattered crimson brocade drape
      for (let l = 0; l < 3; l++) {
        const yOff = 1.40 - l * 0.20;
        const flare = 0.43 + l * 0.045;
        addPart(bodySrc, new THREE.BoxGeometry(0.065, 0.22, 0.84 - l * 0.05), this.royalArmorMat, side * flare, yOff, -0.76, -0.04, side * 0.08, side * (0.14 + l * 0.05), 1, 1, 1, tempGeos);
        addPart(bodySrc, new THREE.BoxGeometry(0.075, 0.038, 0.86 - l * 0.05), l === 2 ? this.goldMat : this.crimsonMat, side * (flare + 0.008), yOff - 0.10, -0.76, -0.04, side * 0.08, side * (0.14 + l * 0.05), 1, 1, 1, tempGeos);
      }
      // Mid-flank royal crimson saddle blanket drape (leaves middle ribs partially visible!)
      addPart(bodySrc, new THREE.BoxGeometry(0.055, 0.42, 0.76), this.crimsonMat, side * 0.44, 1.50, -0.02, 0, 0, side * 0.14, 1, 1, 1, tempGeos);
      addPart(bodySrc, new THREE.BoxGeometry(0.065, 0.045, 0.78), this.goldMat, side * 0.47, 1.29, -0.02, 0, 0, side * 0.14, 1, 1, 1, tempGeos);
      // Decorative gold rivet studs on blanket corners
      addPart(bodySrc, new THREE.BoxGeometry(0.08, 0.07, 0.07), this.goldMat, side * 0.475, 1.35, 0.30, 0, 0, side * 0.14, 1, 1, 1, tempGeos);
      addPart(bodySrc, new THREE.BoxGeometry(0.08, 0.07, 0.07), this.goldMat, side * 0.475, 1.35, -0.34, 0, 0, side * 0.14, 1, 1, 1, tempGeos);
      // Hanging stirrup strap & curved iron warhorse stirrup (abumi)
      addPart(bodySrc, new THREE.BoxGeometry(0.032, 0.46, 0.06), this.crimsonMat, side * 0.50, 1.34, 0.04, 0.05, 0, side * 0.14, 1, 1, 1, tempGeos);
      addPart(bodySrc, new THREE.TorusGeometry(0.085, 0.018, 4, 8, Math.PI * 1.45), this.goldMat, side * 0.53, 1.08, 0.06, 0, Math.PI / 2, Math.PI * 0.78, 1, 1.15, 0.75, tempGeos);
    }

    // Rear crupper armor plate over rump
    addPart(bodySrc, new THREE.BoxGeometry(0.68, 0.24, 0.34), this.royalArmorMat, 0, 1.50, -1.16, 0.62, 0, 0, 1, 1, 1, tempGeos);
    addPart(bodySrc, new THREE.BoxGeometry(0.72, 0.055, 0.09), this.goldMat, 0, 1.36, -1.26, 0.62, 0, 0, 1, 1, 1, tempGeos);

    // Ornate samurai saddle (kura): curved seat, arched cantle (shizuwa) & pommel (maewa)
    const archShape = new THREE.Shape();
    archShape.moveTo(-0.38, 0);
    archShape.lineTo(-0.36, 0.24);
    archShape.quadraticCurveTo(0, 0.44, 0.36, 0.24);
    archShape.lineTo(0.38, 0);
    archShape.quadraticCurveTo(0, 0.16, -0.38, 0);
    const archGeo = new THREE.ExtrudeGeometry(archShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 1,
    });
    archGeo.translate(0, 0, -0.04);
    addPart(bodySrc, new THREE.BoxGeometry(0.66, 0.12, 0.80), this.royalArmorMat, 0, 1.72, -0.04, 0, 0, 0, 1, 1, 1, tempGeos);
    addPart(bodySrc, new THREE.BoxGeometry(0.58, 0.08, 0.66), this.crimsonMat, 0, 1.76, -0.04, 0, 0, 0, 1, 1, 1, tempGeos);
    addPart(bodySrc, archGeo, this.royalArmorMat, 0, 1.72, -0.44, -0.26, 0, 0, 1.0, 1.12, 1.0, tempGeos);
    addPart(bodySrc, archGeo, this.goldMat, 0, 1.74, -0.46, -0.26, 0, 0, 0.94, 0.96, 0.55, tempGeos);
    addPart(bodySrc, archGeo, this.royalArmorMat, 0, 1.70, 0.36, 0.24, 0, 0, 0.92, 0.82, 1.0, tempGeos);
    addPart(bodySrc, archGeo, this.goldMat, 0, 1.72, 0.38, 0.24, 0, 0, 0.86, 0.68, 0.55, tempGeos);

    mergeBoneSubtree(bodySrc, this.horseBodyPivot, this.geometries, this.horseShadowMeshes, medMats, this.medShadowMeshes);

    // --- Articulated Arched Horse Neck & Detailed Skeletal Equine Skull ---
    this.horseNeckPivot.position.set(0, 1.48, 0.94);
    const neckSrc = new THREE.Group();

    // Gently arched muscular-emaciated neck core (2 angled tapered segments)
    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.02, -0.04),
      new THREE.Vector3(0, 0.32, 0.20),
      new THREE.Vector3(0, 0.66, 0.38),
      new THREE.Vector3(0, 0.88, 0.52),
    ]);
    const neckGeo = new THREE.TubeGeometry(neckCurve, 7, 0.25, 7, false);
    const nPos = neckGeo.attributes.position;
    for (let i = 0; i < nPos.count; i++) {
      const py = nPos.getY(i);
      const t = THREE.MathUtils.clamp((py + 0.02) / 0.90, 0, 1);
      const narrow = 1.18 - t * 0.44;
      nPos.setX(i, nPos.getX(i) * narrow * 0.82);
    }
    neckGeo.computeVertexNormals();
    addPart(neckSrc, neckGeo, this.horseHideMat, 0, 0, 0, 0, 0, 0, 1, 1, 1, tempGeos);

    // Curved cervical vertebrae & scalloped iron mane armor plates with crimson streamers
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const ny = 0.14 + t * 0.68;
      const nz = 0.08 + t * 0.35;
      const width = 0.38 - t * 0.11;
      addPart(neckSrc, new THREE.BoxGeometry(width, 0.13, 0.24), this.royalArmorMat, 0, ny, nz, -0.58 + t * 0.15, 0, 0, 1, 1, 1, tempGeos);
      addPart(neckSrc, new THREE.BoxGeometry(width + 0.02, 0.032, 0.25), this.goldMat, 0, ny + 0.055, nz + 0.01, -0.58 + t * 0.15, 0, 0, 1, 1, 1, tempGeos);
      // Exposed cervical bone ridge peeking beneath crest
      addPart(neckSrc, new THREE.BoxGeometry(0.08, 0.12, 0.14), this.boneMat, 0, ny + 0.06, nz - 0.13, -0.58, 0, 0, 1, 1, 1, tempGeos);
      // Swept-back tattered crimson mane tuft
      addPart(neckSrc, new THREE.ConeGeometry(0.065, 0.30, 4), this.crimsonMat, 0, ny + 0.09, nz - 0.26, -1.25 - t * 0.1, 0, 0, 0.55, 1.0, 1.1, tempGeos);
    }

    // Detailed Skeletal Equine Skull (tapered cranium, orbits, zygomatic ridge, nasal cavity, teeth, open jaw)
    addPart(neckSrc, new THREE.SphereGeometry(0.185, 8, 7), this.boneMat, 0, 0.90, 0.56, 0.22, 0, 0, 0.92, 0.90, 1.28, tempGeos);
    // Tapered upper muzzle / maxilla
    addPart(neckSrc, new THREE.CylinderGeometry(0.095, 0.145, 0.48, 6), this.boneMat, 0, 0.72, 0.94, Math.PI / 2 + 0.36, 0, 0, 0.88, 1.0, 0.82, tempGeos);
    // Cheekbone / zygomatic ridges flanking nasal bridge
    for (const side of [-1, 1]) {
      addPart(neckSrc, new THREE.BoxGeometry(0.065, 0.09, 0.38), this.boneMat, side * 0.135, 0.79, 0.76, 0.36, side * 0.16, 0, 1, 1, 1, tempGeos);
      // Deep dark orbital socket recess + brow ridge
      addPart(neckSrc, new THREE.BoxGeometry(0.055, 0.095, 0.14), this.royalArmorMat, side * 0.148, 0.87, 0.66, 0.24, side * 0.12, 0, 1, 1, 1, tempGeos);
      addPart(neckSrc, new THREE.BoxGeometry(0.06, 0.036, 0.16), this.boneMat, side * 0.15, 0.94, 0.66, 0.22, side * 0.14, side * -0.25, 1, 1, 1, tempGeos);
      // Recessed glowing crimson eye slit
      addPart(neckSrc, new THREE.SphereGeometry(0.05, 6, 5), this.eyeGlowMat, side * 0.165, 0.87, 0.69, 0.24, side * 0.12, 0, 0.58, 0.68, 1.32, tempGeos);
      // Swept-back pointed iron ear guards (mimimaki)
      addPart(neckSrc, new THREE.ConeGeometry(0.052, 0.28, 5), this.royalArmorMat, side * 0.12, 1.15, 0.44, -0.34, 0, side * -0.22, 0.85, 1, 1.15, tempGeos);
      addPart(neckSrc, new THREE.ConeGeometry(0.032, 0.20, 4), this.goldMat, side * 0.125, 1.13, 0.46, -0.34, 0, side * -0.22, 0.85, 1, 1.0, tempGeos);
    }
    // Hollow dark nostril recess at tip of muzzle
    addPart(neckSrc, new THREE.BoxGeometry(0.09, 0.065, 0.08), this.horseHideMat, 0, 0.70, 1.15, 0.36, 0, 0, 1, 1, 1, tempGeos);
    // Articulated open lower mandible angled fiercely open
    addPart(neckSrc, new THREE.BoxGeometry(0.18, 0.07, 0.42), this.boneMat, 0, 0.54, 0.88, 0.64, 0, 0, 0.92, 1, 1, tempGeos);
    // Upper & lower skeletal teeth rows (sharper tapered fangs)
    for (let ti = -1; ti <= 1; ti++) {
      addPart(neckSrc, new THREE.ConeGeometry(0.015, 0.056, 4), this.boneMat, ti * 0.036, 0.63, 1.12, Math.PI + 0.36, 0, 0, 1, 1, 1, tempGeos);
      addPart(neckSrc, new THREE.ConeGeometry(0.014, 0.046, 4), this.boneMat, ti * 0.034, 0.50, 1.03, 0.64, 0, 0, 1, 1, 1, tempGeos);
    }
    for (const side of [-1, 1]) {
      for (let m = 0; m < 3; m++) {
        addPart(neckSrc, new THREE.BoxGeometry(0.024, 0.042, 0.034), this.boneMat, side * 0.068, 0.68 - m * 0.022, 0.86 + m * 0.075, 0.36, 0, 0, 1, 1, 1, tempGeos);
      }
      // Bridle bit rings & crimson reins trailing cleanly back to saddle
      addPart(neckSrc, new THREE.TorusGeometry(0.045, 0.011, 4, 8), this.goldMat, side * 0.125, 0.60, 0.94, 0, Math.PI / 2, 0, 1, 1, 1, tempGeos);
      addPart(neckSrc, new THREE.BoxGeometry(0.02, 0.03, 0.56), this.crimsonMat, side * 0.16, 0.68, 0.66, -0.26, side * -0.14, 0, 1, 1, 1, tempGeos);
    }

    // Ornate curved iron-and-gold chamfron (bamen) hugging forehead & nasal bridge + jagged broken war-horn
    addPart(neckSrc, new THREE.BoxGeometry(0.28, 0.055, 0.30), this.royalArmorMat, 0, 1.03, 0.64, 0.24, 0, 0, 1, 1, 1, tempGeos);
    addPart(neckSrc, new THREE.BoxGeometry(0.19, 0.05, 0.44), this.royalArmorMat, 0, 0.87, 0.94, 0.42, 0, 0, 1, 1, 1, tempGeos);
    // Fluted gold central nasal ridge & forehead boss
    addPart(neckSrc, new THREE.BoxGeometry(0.044, 0.046, 0.58), this.goldMat, 0, 0.95, 0.82, 0.36, 0, 0, 1, 1, 1, tempGeos);
    addPart(neckSrc, new THREE.OctahedronGeometry(0.058, 0), this.goldMat, 0, 1.06, 0.66, 0.30, 0, 0, 0.9, 1.0, 0.55, tempGeos);
    // Curved jagged demon war-horn crest
    const hornCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.06, 0.66),
      new THREE.Vector3(0, 1.24, 0.84),
      new THREE.Vector3(0, 1.38, 1.06),
    ]);
    const hornGeo = new THREE.TubeGeometry(hornCurve, 5, 0.036, 5, false);
    const hPos = hornGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const t = THREE.MathUtils.clamp((hPos.getY(i) - 1.06) / 0.32, 0, 1);
      hPos.setX(i, hPos.getX(i) * (1.15 - t * 0.92));
    }
    hornGeo.computeVertexNormals();
    addPart(neckSrc, hornGeo, this.goldMat, 0, 0, 0, 0, 0, 0, 1, 1, 1, tempGeos);

    mergeBoneSubtree(neckSrc, this.horseNeckPivot, this.geometries, this.horseShadowMeshes, medMats, this.medShadowMeshes);
    this.horseBodyPivot.add(this.horseNeckPivot);

    // --- Tattered Bony Tail with Crimson War-Banner Hair Strands ---
    this.horseTailPivot.position.set(0, 1.48, -1.24);
    const tailSrc = new THREE.Group();
    for (let v = 0; v < 4; v++) {
      addPart(tailSrc, new THREE.CylinderGeometry(0.042 - v * 0.008, 0.032 - v * 0.006, 0.16, 5), this.boneMat, 0, -0.06 - v * 0.13, -0.06 - v * 0.09, 0.56 + v * 0.08, 0, 0, 1, 1, 1, tempGeos);
    }
    const tailStrands: Array<[number, number, number, number]> = [
      [0, -0.44, -0.26, 0.98],
      [-0.08, -0.40, -0.23, 0.80],
      [0.08, -0.42, -0.24, 0.86],
      [-0.14, -0.34, -0.18, 0.64],
      [0.14, -0.36, -0.19, 0.68],
    ];
    for (const [tx, ty, tz, len] of tailStrands) {
      addPart(tailSrc, new THREE.ConeGeometry(0.075, len, 4), this.crimsonMat, tx, ty, tz, 0.42, 0, tx * -1.4, 0.85, 1, 0.38, tempGeos);
    }
    mergeBoneSubtree(tailSrc, this.horseTailPivot, this.geometries, this.horseShadowMeshes, null, this.medShadowMeshes);
    this.horseBodyPivot.add(this.horseTailPivot);

    // --- 4 Articulated Anatomical Skeletal Warhorse Legs (Z-bent hind hock!) ---
    const buildHorseLeg = (pivot: THREE.Group, x: number, z: number, isBack: boolean) => {
      pivot.position.set(x, isBack ? 1.18 : 1.16, z);
      const legSrc = new THREE.Group();
      if (isBack) {
        // Upper femur angled forward-down to stifle (0, -0.40, 0.11)
        addPart(legSrc, new THREE.CylinderGeometry(0.115, 0.078, 0.44, 6), this.boneMat, 0, -0.19, 0.055, -0.256, 0, 0, 0.92, 1, 1.08, tempGeos);
        // Tibia sweeping sharply backward to pronounced hock joint (0, -0.64, -0.12)
        addPart(legSrc, new THREE.CylinderGeometry(0.074, 0.056, 0.34, 6), this.boneMat, 0, -0.52, -0.005, 0.764, 0, 0, 0.9, 1, 1.0, tempGeos);
        // Prominent hock joint cap & iron armor guard
        addPart(legSrc, new THREE.SphereGeometry(0.088, 6, 5), this.royalArmorMat, 0, -0.64, -0.12, 0, 0, 0, 0.92, 1.0, 1.18, tempGeos);
        addPart(legSrc, new THREE.ConeGeometry(0.045, 0.14, 4), this.goldMat, 0, -0.64, -0.19, -Math.PI * 0.5, 0, 0, 0.8, 1, 0.8, tempGeos);
        // Slender metatarsal cannon bone angled forward-down to fetlock (0, -0.99, 0.02)
        addPart(legSrc, new THREE.CylinderGeometry(0.056, 0.046, 0.39, 6), this.boneMat, 0, -0.815, -0.05, -0.38, 0, 0, 0.92, 1, 1, tempGeos);
        // Curved iron front shin greave plate with gold ridge
        addPart(legSrc, new THREE.BoxGeometry(0.12, 0.28, 0.075), this.royalArmorMat, 0, -0.80, -0.005, -0.38, 0, 0, 1, 1, 1, tempGeos);
        addPart(legSrc, new THREE.BoxGeometry(0.032, 0.26, 0.09), this.goldMat, 0, -0.80, 0.01, -0.38, 0, 0, 1, 1, 1, tempGeos);
        // Fetlock knob + pastern + heavy iron-rimmed hoof flush at y = -1.18
        addPart(legSrc, new THREE.SphereGeometry(0.068, 6, 5), this.boneMat, 0, -0.99, 0.02, 0, 0, 0, 0.95, 0.95, 1.05, tempGeos);
        addPart(legSrc, new THREE.CylinderGeometry(0.058, 0.078, 0.13, 6), this.boneMat, 0, -1.045, 0.045, -0.426, 0, 0, 0.96, 1, 1, tempGeos);
        addPart(legSrc, new THREE.CylinderGeometry(0.095, 0.132, 0.12, 7), this.royalArmorMat, 0, -1.12, 0.07, 0, 0, 0, 1, 1, 1.15, tempGeos);
        addPart(legSrc, new THREE.CylinderGeometry(0.134, 0.140, 0.028, 7), this.goldMat, 0, -1.166, 0.07, 0, 0, 0, 1, 1, 1.15, tempGeos);
      } else {
        // Foreleg humerus/radius with bony condyle + iron knee guard (poleyn)
        addPart(legSrc, new THREE.CylinderGeometry(0.112, 0.072, 0.50, 6), this.boneMat, 0, -0.24, 0.01, 0.08, 0, 0, 0.94, 1, 1.05, tempGeos);
        addPart(legSrc, new THREE.SphereGeometry(0.088, 6, 5), this.royalArmorMat, 0, -0.50, 0.04, 0, 0, 0, 0.95, 1.0, 1.05, tempGeos);
        addPart(legSrc, new THREE.OctahedronGeometry(0.052, 0), this.goldMat, 0, -0.50, 0.11, 0, 0, 0, 0.9, 1.1, 0.5, tempGeos);
        // Cannon bone + iron shin greave plate with gold ridge
        addPart(legSrc, new THREE.CylinderGeometry(0.058, 0.048, 0.48, 6), this.boneMat, 0, -0.76, 0.025, -0.06, 0, 0, 0.94, 1, 1, tempGeos);
        addPart(legSrc, new THREE.BoxGeometry(0.125, 0.34, 0.08), this.royalArmorMat, 0, -0.75, 0.068, -0.06, 0, 0, 1, 1, 1, tempGeos);
        addPart(legSrc, new THREE.BoxGeometry(0.032, 0.32, 0.095), this.goldMat, 0, -0.75, 0.085, -0.06, 0, 0, 1, 1, 1, tempGeos);
        // Fetlock + angled pastern + heavy iron-rimmed hoof flush at y = -1.16
        addPart(legSrc, new THREE.SphereGeometry(0.068, 6, 5), this.boneMat, 0, -0.98, 0.02, 0, 0, 0, 0.95, 0.95, 1.05, tempGeos);
        addPart(legSrc, new THREE.CylinderGeometry(0.058, 0.078, 0.14, 6), this.boneMat, 0, -1.045, 0.055, -0.42, 0, 0, 0.96, 1, 1, tempGeos);
        addPart(legSrc, new THREE.CylinderGeometry(0.096, 0.135, 0.12, 7), this.royalArmorMat, 0, -1.10, 0.07, 0, 0, 0, 1, 1, 1.15, tempGeos);
        addPart(legSrc, new THREE.CylinderGeometry(0.136, 0.142, 0.028, 7), this.goldMat, 0, -1.145, 0.07, 0, 0, 0, 1, 1, 1.15, tempGeos);
      }
      mergeBoneSubtree(legSrc, pivot, this.geometries, this.horseShadowMeshes, null, this.medShadowMeshes);
      this.horseBodyPivot.add(pivot);
    };
    buildHorseLeg(this.horseLegFL, -0.36, 0.72, false);
    buildHorseLeg(this.horseLegFR, 0.36, 0.72, false);
    buildHorseLeg(this.horseLegBL, -0.38, -0.78, true);
    buildHorseLeg(this.horseLegBR, 0.38, -0.78, true);

    this.horseGroup.add(this.horseBodyPivot);
    this.highShadowMeshes.push(...this.horseShadowMeshes);
    tempGeos.forEach((g) => g.dispose());
  }

  private buildSkeletalKing(): void {
    const tempGeos: THREE.BufferGeometry[] = [];
    const medMats = new Set<THREE.Material>([this.royalArmorMat, this.goldMat, this.inkBladeMat]);

    this.kingGroup.position.set(0, BOSS_KING_MOUNT_Y, -0.06);

    // --- Pelvis, Exposed Ribcage, Spine, Layered Ō-Yoroi Cuirass, Kusazuri Tassets & Sode Pauldrons ---
    this.kingTorsoPivot.position.set(0, 1.0, 0);
    const torsoSrc = new THREE.Group();

    // Skeletal pelvis & iliac crest + exposed lumbar vertebrae
    addPart(torsoSrc, new THREE.CylinderGeometry(0.24, 0.18, 0.24, 7), this.boneMat, 0, -0.02, 0, 0, 0, 0, 1.18, 1, 0.78, tempGeos);
    for (let v = 0; v < 5; v++) {
      addPart(torsoSrc, new THREE.CylinderGeometry(0.062, 0.068, 0.095, 6), this.boneMat, 0, 0.14 + v * 0.16, -0.06, -0.08, 0, 0, 0.95, 1, 1.0, tempGeos);
      // Dorsal spine ridge fin visible from behind
      addPart(torsoSrc, new THREE.BoxGeometry(0.045, 0.09, 0.11), this.boneMat, 0, 0.20 + v * 0.16, -0.22, 0.32, 0, 0, 1, 1, 1, tempGeos);
    }

    // Hollow dark chest backing housing the recessed glowing crimson soul-heart!
    addPart(torsoSrc, new THREE.CylinderGeometry(0.27, 0.22, 0.62, 8), this.horseHideMat, 0, 0.48, -0.02, 0, 0, 0, 1.12, 1, 0.78, tempGeos);
    // Glowing crimson spirit core recessed behind cracked armor & ribs
    addPart(torsoSrc, new THREE.OctahedronGeometry(0.115, 0), this.eyeGlowMat, 0, 0.54, 0.14, 0, Math.PI * 0.25, 0, 0.9, 1.28, 0.68, tempGeos);

    // 4 pairs of exposed curved ivory ribs sweeping over the crimson soul-core
    for (let r = 0; r < 4; r++) {
      const ry = 0.38 + r * 0.105;
      const rw = 0.22 + Math.sin((r / 3) * Math.PI) * 0.045;
      for (const side of [-1, 1]) {
        const ribCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.04, ry + 0.02, -0.14),
          new THREE.Vector3(side * rw, ry + 0.01, -0.01),
          new THREE.Vector3(side * (rw * 0.85), ry - 0.02, 0.17),
          new THREE.Vector3(side * 0.03, ry - 0.025, 0.21),
        ]);
        addPart(torsoSrc, new THREE.TubeGeometry(ribCurve, 5, 0.022, 4, false), this.boneMat, 0, 0, 0, 0, 0, 0, 1, 1, 1, tempGeos);
      }
    }
    // Central sternum ridge & sculpted clavicle bones
    addPart(torsoSrc, new THREE.BoxGeometry(0.068, 0.40, 0.048), this.boneMat, 0, 0.54, 0.215, -0.06, 0, 0, 1, 1, 1, tempGeos);
    for (const side of [-1, 1]) {
      addPart(torsoSrc, new THREE.CylinderGeometry(0.028, 0.036, 0.32, 5), this.boneMat, side * 0.18, 0.78, 0.13, 0, side * -0.22, side * 1.42, 1, 1, 1, tempGeos);
    }

    // Royal crimson obi sash + knot at back + ornate gold crest buckle + hanging sash ribbons
    addPart(torsoSrc, new THREE.CylinderGeometry(0.30, 0.32, 0.20, 8), this.crimsonMat, 0, 0.10, 0, 0, 0, 0, 1.12, 1, 0.84, tempGeos);
    addPart(torsoSrc, new THREE.BoxGeometry(0.22, 0.15, 0.09), this.goldMat, 0, 0.11, 0.265, 0, 0, 0, 1, 1, 1, tempGeos);
    addPart(torsoSrc, new THREE.OctahedronGeometry(0.055, 0), this.crimsonMat, 0, 0.11, 0.315, 0, 0, 0, 1.0, 1.0, 0.4, tempGeos);
    // Tattered front crimson war sash ribbons draping down between tassets
    addPart(torsoSrc, new THREE.BoxGeometry(0.11, 0.58, 0.035), this.crimsonMat, -0.045, -0.22, 0.28, 0.18, 0.06, -0.08, 1, 1, 1, tempGeos);
    addPart(torsoSrc, new THREE.BoxGeometry(0.095, 0.46, 0.032), this.crimsonMat, 0.05, -0.18, 0.29, 0.22, -0.08, 0.10, 1, 1, 1, tempGeos);
    // Back obi bow knot
    addPart(torsoSrc, new THREE.BoxGeometry(0.28, 0.16, 0.10), this.crimsonMat, 0, 0.12, -0.27, 0, 0, 0, 1, 1, 1, tempGeos);

    // Sculpted cracked/split Royal Ō-Yoroi Cuirass (dō) — curved lamellar shells exposing the ribs!
    for (let band = 0; band < 3; band++) {
      const by = 0.28 + band * 0.16;
      const br = 0.31 + band * 0.028;
      // Back curved armor shell
      addPart(torsoSrc, new THREE.CylinderGeometry(br + 0.015, br, 0.155, 8, 1, false, Math.PI * 0.52, Math.PI * 0.96), this.royalArmorMat, 0, by, -0.02, 0, 0, 0, 1.14, 1, 0.86, tempGeos);
      // Crimson odoshi lacing ridge on each lamellar tier
      addPart(torsoSrc, new THREE.CylinderGeometry(br + 0.022, br + 0.02, 0.026, 8, 1, false, Math.PI * 0.52, Math.PI * 0.96), band === 2 ? this.goldMat : this.crimsonMat, 0, by - 0.062, -0.02, 0, 0, 0, 1.14, 1, 0.86, tempGeos);
      // Split front-left and front-right breastplates framing the exposed ribcage!
      for (const side of [-1, 1]) {
        const gap = band === 0 ? 0.07 : band === 1 ? 0.15 : 0.18;
        addPart(torsoSrc, new THREE.BoxGeometry(0.22, 0.15, 0.11), this.royalArmorMat, side * (gap + 0.095), by, 0.21, -0.08, side * -0.44, side * 0.06, 1, 1, 1, tempGeos);
        addPart(torsoSrc, new THREE.BoxGeometry(0.23, 0.032, 0.12), band === 2 ? this.goldMat : this.crimsonMat, side * (gap + 0.095), by - 0.06, 0.215, -0.08, side * -0.44, side * 0.06, 1, 1, 1, tempGeos);
      }
    }
    // High curved royal upper chest plate trim (munaita)
    addPart(torsoSrc, new THREE.BoxGeometry(0.68, 0.08, 0.14), this.royalArmorMat, 0, 0.78, 0.17, -0.18, 0, 0, 1, 1, 1, tempGeos);
    addPart(torsoSrc, new THREE.BoxGeometry(0.70, 0.038, 0.15), this.goldMat, 0, 0.82, 0.17, -0.18, 0, 0, 1, 1, 1, tempGeos);
    // Shoulder bridge straps (watagami)
    for (const side of [-1, 1]) {
      addPart(torsoSrc, new THREE.BoxGeometry(0.14, 0.07, 0.44), this.royalArmorMat, side * 0.26, 0.86, -0.02, 0, 0, side * -0.1, 1, 1, 1, tempGeos);
      addPart(torsoSrc, new THREE.BoxGeometry(0.15, 0.032, 0.46), this.goldMat, side * 0.26, 0.895, -0.02, 0, 0, side * -0.1, 1, 1, 1, tempGeos);
    }

    // High armored gorget collar (nodowa) flanking cervical vertebrae
    addPart(torsoSrc, new THREE.CylinderGeometry(0.21, 0.26, 0.18, 8, 1, true, Math.PI * 0.2, Math.PI * 1.6), this.royalArmorMat, 0, 0.90, -0.02, 0, Math.PI, 0, 1.05, 1, 0.94, tempGeos);
    addPart(torsoSrc, new THREE.CylinderGeometry(0.216, 0.222, 0.038, 8, 1, true, Math.PI * 0.2, Math.PI * 1.6), this.goldMat, 0, 0.97, -0.02, 0, Math.PI, 0, 1.05, 1, 0.94, tempGeos);
    addPart(torsoSrc, new THREE.CylinderGeometry(0.068, 0.076, 0.26, 6), this.boneMat, 0, 0.96, 0, 0, 0, 0, 1, 1, 1, tempGeos);

    // 6 Tiered Flared Curved Kusazuri Tassets (3 overlapping lames per skirt!)
    const tassetAngles = [-0.58, 0.58, -1.52, 1.52, -2.55, 2.55];
    tassetAngles.forEach((ang, idx) => {
      const rxBase = Math.sin(ang) * 0.30;
      const rzBase = Math.cos(ang) * 0.24;
      const tiltMag = idx === 2 || idx === 3 ? 0.34 : 0.26;
      for (let lame = 0; lame < 3; lame++) {
        const yL = -0.02 - lame * 0.165;
        const flareOut = lame * 0.048;
        const w = 0.26 + lame * 0.045;
        const sx = rxBase + Math.sin(ang) * flareOut;
        const sz = rzBase + Math.cos(ang) * flareOut;
        // Slight battle-damage skew on one rear-side lame
        const dmgRoll = idx === 4 && lame === 2 ? 0.18 : 0;
        addPart(torsoSrc, new THREE.BoxGeometry(w, 0.175, 0.068), this.royalArmorMat, sx, yL, sz, Math.cos(ang) * tiltMag, ang, dmgRoll, 1, 1, 1, tempGeos);
        addPart(torsoSrc, new THREE.BoxGeometry(w + 0.015, 0.036, 0.082), lame === 2 ? this.goldMat : this.crimsonMat, sx, yL - 0.072, sz, Math.cos(ang) * tiltMag, ang, dmgRoll, 1, 1, 1, tempGeos);
        // Gold vertical lacing ribs
        if (lame === 1) {
          addPart(torsoSrc, new THREE.BoxGeometry(0.032, 0.16, 0.084), this.goldMat, sx, yL, sz, Math.cos(ang) * tiltMag, ang, 0, 1, 1, 1, tempGeos);
        }
      }
    });

    // Imposing Multi-Lame Asymmetric Sode Shoulder Pauldrons (4 curved overlapping stepped plates!)
    for (const side of [-1, 1]) {
      for (let l = 0; l < 4; l++) {
        const py = 0.90 - l * 0.145;
        const px = side * (0.43 + l * 0.068);
        const pz = l === 0 ? 0 : 0.01;
        const sW = 0.20 + l * 0.025;
        const sD = 0.50 - l * 0.025;
        // Slight cracked asymmetry on left bottom lame for ancient battle-worn look
        const crackTilt = side === -1 && l === 3 ? 0.16 : 0;
        addPart(torsoSrc, new THREE.BoxGeometry(sW, 0.155, sD), this.royalArmorMat, px, py, pz, crackTilt, 0, side * -(0.34 + l * 0.04), 1, 1, 1, tempGeos);
        addPart(torsoSrc, new THREE.BoxGeometry(sW + 0.02, 0.036, sD + 0.02), l === 0 || l === 3 ? this.goldMat : this.crimsonMat, px + side * 0.018, py - 0.065, pz, crackTilt, 0, side * -(0.34 + l * 0.04), 1, 1, 1, tempGeos);
      }
      // Flared royal shoulder rim ridge & boss crest
      addPart(torsoSrc, new THREE.BoxGeometry(0.32, 0.065, 0.52), this.goldMat, side * 0.44, 0.99, 0, 0, 0, side * -0.22, 1, 1, 1, tempGeos);
      addPart(torsoSrc, new THREE.OctahedronGeometry(0.068, 0), this.crimsonMat, side * 0.54, 0.80, 0.24, 0, 0, 0, 0.9, 1.0, 0.45, tempGeos);
      addPart(torsoSrc, new THREE.OctahedronGeometry(0.045, 0), this.goldMat, side * 0.54, 0.80, 0.26, 0, 0, 0, 0.85, 0.9, 0.4, tempGeos);
    }

    mergeBoneSubtree(torsoSrc, this.kingTorsoPivot, this.geometries, this.highShadowMeshes, medMats, this.medShadowMeshes);

    // --- Tattered Royal Crimson War Mantle / Cape with Pleated Drape & Gold Clasp ---
    this.kingCapePivot.position.set(0, 0.84, -0.24);
    const capeSrc = new THREE.Group();
    const capeGeo = new THREE.PlaneGeometry(1.12, 1.94, 6, 8);
    capeGeo.translate(0, -0.97, 0);
    const cPos = capeGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const vx = cPos.getX(i);
      const vy = cPos.getY(i);
      const t = Math.abs(vy) / 1.94;
      const nx = vx / 0.56; // -1..1
      // Dramatic swallow-tail flare + vertical fabric folds + ragged battle-ripped hem
      cPos.setX(i, vx * (0.94 + t * 0.48));
      const fold = Math.cos(nx * Math.PI * 2.5) * 0.055 * (0.25 + t * 0.85);
      cPos.setZ(i, -t * 0.28 + fold);
      if (t > 0.78) {
        const rip = Math.sin(nx * 5.8 + 0.4) * 0.16 + Math.abs(nx) * -0.14;
        cPos.setY(i, vy + rip * ((t - 0.78) / 0.22));
      }
    }
    capeGeo.computeVertexNormals();
    addPart(capeSrc, capeGeo, this.capeMat, 0, 0, 0, 0.16, 0, 0, 1, 1, 1, tempGeos);
    // Royal mantle shoulder collar yoke & gold clasp chain bar
    addPart(capeSrc, new THREE.BoxGeometry(0.96, 0.14, 0.12), this.royalArmorMat, 0, -0.02, 0.01, 0.16, 0, 0, 1, 1, 1, tempGeos);
    addPart(capeSrc, new THREE.BoxGeometry(1.00, 0.036, 0.14), this.goldMat, 0, 0.04, 0.015, 0.16, 0, 0, 1, 1, 1, tempGeos);
    for (const side of [-1, 1]) {
      addPart(capeSrc, new THREE.OctahedronGeometry(0.062, 0), this.goldMat, side * 0.36, -0.02, 0.06, 0, 0, 0, 1, 1, 0.5, tempGeos);
    }
    mergeBoneSubtree(capeSrc, this.kingCapePivot, this.geometries, this.highShadowMeshes, null, this.medShadowMeshes);
    this.kingTorsoPivot.add(this.kingCapePivot);

    // --- Sculpted Skeletal Skull, Jaw, Teeth, Eye Sockets, Half-Kabuto & Broken Royal Crown ---
    this.kingHeadPivot.position.set(0, 1.04, 0.02);
    const headSrc = new THREE.Group();

    // Sculpted tapered cranium (higher vault, flattened temples, slight brow projection)
    const craniumGeo = new THREE.SphereGeometry(0.215, 10, 8);
    const crPos = craniumGeo.attributes.position;
    for (let i = 0; i < crPos.count; i++) {
      const px = crPos.getX(i);
      const py = crPos.getY(i);
      const pz = crPos.getZ(i);
      const templePinch = Math.abs(py) < 0.09 && pz > 0.02 ? 0.88 : 1.0;
      const browBump = py > 0.02 && py < 0.10 && pz > 0.12 ? 1.12 : 1.0;
      crPos.setXYZ(i, px * 0.90 * templePinch, py * 1.10, pz * 1.06 * browBump);
    }
    craniumGeo.computeVertexNormals();
    addPart(headSrc, craniumGeo, this.boneMat, 0, 0.17, -0.01, 0, 0, 0, 1, 1, 1, tempGeos);

    // Pronounced brow ridge overhanging recessed sockets
    addPart(headSrc, new THREE.BoxGeometry(0.27, 0.048, 0.09), this.boneMat, 0, 0.195, 0.185, 0.18, 0, 0, 1, 1, 1, tempGeos);
    // Flared cheekbones / zygomatic arches
    for (const side of [-1, 1]) {
      addPart(headSrc, new THREE.BoxGeometry(0.085, 0.068, 0.18), this.boneMat, side * 0.13, 0.085, 0.12, 0.1, side * -0.28, side * 0.12, 1, 1, 1, tempGeos);
      // Deep dark recessed orbital eye sockets
      addPart(headSrc, new THREE.BoxGeometry(0.09, 0.078, 0.072), this.horseHideMat, side * 0.072, 0.135, 0.175, 0, 0, side * -0.16, 1, 1, 1, tempGeos);
      // Piercing slanted glowing crimson eyes recessed inside sockets
      addPart(headSrc, new THREE.BoxGeometry(0.064, 0.028, 0.028), this.eyeGlowMat, side * 0.072, 0.136, 0.214, 0, 0, side * -0.2, 1, 1, 1, tempGeos);
      addPart(headSrc, new THREE.SphereGeometry(0.022, 5, 4), this.eyeGlowMat, side * 0.068, 0.136, 0.224, 0, 0, 0, 1.05, 0.92, 0.82, tempGeos);
    }

    // Hollow triangular nasal cavity recess
    addPart(headSrc, new THREE.ConeGeometry(0.036, 0.078, 3), this.horseHideMat, 0, 0.082, 0.205, 0, Math.PI, 0, 1, 1, 0.65, tempGeos);
    // Curved upper maxilla + row of exposed ivory teeth
    addPart(headSrc, new THREE.BoxGeometry(0.185, 0.082, 0.17), this.boneMat, 0, 0.018, 0.11, 0.06, 0, 0, 1, 1, 1, tempGeos);
    for (let ti = -2; ti <= 2; ti++) {
      addPart(headSrc, new THREE.BoxGeometry(0.022, 0.042, 0.024), this.boneMat, ti * 0.029, -0.028, 0.186 - Math.abs(ti) * 0.012, 0.08, 0, 0, 1, 1, 1, tempGeos);
    }
    // Articulated lower mandible tilted menacingly open + chin + lower teeth
    addPart(headSrc, new THREE.BoxGeometry(0.175, 0.074, 0.18), this.boneMat, 0, -0.095, 0.085, 0.28, 0, 0, 0.96, 1, 1, tempGeos);
    addPart(headSrc, new THREE.BoxGeometry(0.11, 0.048, 0.065), this.boneMat, 0, -0.125, 0.165, 0.28, 0, 0, 1, 1, 1, tempGeos);
    for (let ti = -1; ti <= 1; ti++) {
      addPart(headSrc, new THREE.BoxGeometry(0.022, 0.034, 0.022), this.boneMat, ti * 0.032, -0.064, 0.170, 0.28, 0, 0, 1, 1, 1, tempGeos);
    }

    // Broken Half-Kabuto (suji-bachi) iron brow peak + flared fukigaeshi ear-wings + 3-tier shikoro neck guard
    addPart(headSrc, new THREE.CylinderGeometry(0.228, 0.242, 0.055, 10, 1, true, Math.PI * 0.25, Math.PI * 1.5), this.royalArmorMat, 0, 0.24, -0.01, 0, Math.PI, 0, 1.02, 1, 1.06, tempGeos);
    addPart(headSrc, new THREE.BoxGeometry(0.26, 0.035, 0.095), this.royalArmorMat, 0, 0.245, 0.215, 0.34, 0, 0, 1, 1, 1, tempGeos);
    addPart(headSrc, new THREE.BoxGeometry(0.275, 0.018, 0.10), this.goldMat, 0, 0.238, 0.23, 0.34, 0, 0, 1, 1, 1, tempGeos);
    for (const side of [-1, 1]) {
      addPart(headSrc, new THREE.BoxGeometry(0.038, 0.18, 0.14), this.royalArmorMat, side * 0.245, 0.12, 0.06, 0.1, side * 0.42, side * -0.18, 1, 1, 1, tempGeos);
      addPart(headSrc, new THREE.BoxGeometry(0.044, 0.185, 0.028), this.goldMat, side * 0.265, 0.12, 0.12, 0.1, side * 0.42, side * -0.18, 1, 1, 1, tempGeos);
    }
    for (let tier = 0; tier < 3; tier++) {
      const tr = 0.24 + tier * 0.042;
      const ty = 0.16 - tier * 0.088;
      addPart(headSrc, new THREE.CylinderGeometry(tr - 0.02, tr + 0.022, 0.088, 9, 1, true, Math.PI * 0.30, Math.PI * 1.40), this.royalArmorMat, 0, ty, -0.04, 0, Math.PI, 0, 1.02, 1, 1.02, tempGeos);
      addPart(headSrc, new THREE.CylinderGeometry(tr + 0.02, tr + 0.026, 0.022, 9, 1, true, Math.PI * 0.30, Math.PI * 1.40), tier === 2 ? this.goldMat : this.crimsonMat, 0, ty - 0.036, -0.04, 0, Math.PI, 0, 1.02, 1, 1.02, tempGeos);
    }

    // Ornate Broken Ancient Gold Royal Crown (crooked battle-damaged band, crimson jewel studs, jagged snapped spires)
    addPart(headSrc, new THREE.TorusGeometry(0.228, 0.038, 6, 14), this.goldMat, 0, 0.30, -0.01, Math.PI / 2 + 0.04, 0, -0.06, 0.98, 1.08, 1, tempGeos);
    addPart(headSrc, new THREE.TorusGeometry(0.236, 0.015, 5, 14), this.crimsonMat, 0, 0.292, -0.01, Math.PI / 2 + 0.04, 0, -0.06, 0.98, 1.08, 1, tempGeos);
    const spireSpecs: Array<[number, number, number, boolean]> = [
      [0, 0.50, 0.050, false],      // Tall center sovereign spire
      [0.58, 0.18, 0.044, true],    // Snapped jagged right-front stub
      [-0.58, 0.39, 0.045, false],  // Tall left-front spire
      [1.24, 0.33, 0.042, false],   // Right-side spire
      [-1.24, 0.15, 0.040, true],   // Snapped stub left-side spire
      [2.05, 0.24, 0.038, true],    // Cracked right-rear spire
      [-2.05, 0.25, 0.038, false],  // Left-rear spire
    ];
    for (const [ang, h, rad, snapped] of spireSpecs) {
      const sx = Math.sin(ang) * 0.218;
      const sz = Math.cos(ang) * 0.232 - 0.01;
      const tiltX = Math.cos(ang) * (snapped ? 0.24 : 0.15);
      const tiltZ = -Math.sin(ang) * (snapped ? 0.22 : 0.15) - 0.05;
      const geo = snapped
        ? new THREE.CylinderGeometry(rad * 0.42, rad, h, 4)
        : new THREE.ConeGeometry(rad, h, 4);
      addPart(headSrc, geo, this.goldMat, sx, 0.312 + h * 0.44, sz, tiltX, ang, tiltZ, 1, 1, 0.72, tempGeos);
      if (!snapped && ang === 0) {
        // Finial diamond atop center spire
        addPart(headSrc, new THREE.OctahedronGeometry(0.038, 0), this.crimsonMat, 0, 0.312 + h * 0.94, sz + 0.055, 0, 0, 0, 0.9, 1.35, 0.7, tempGeos);
      }
      // Small crimson jewel rivet at base of each spire
      addPart(headSrc, new THREE.OctahedronGeometry(0.022, 0), this.crimsonMat, sx * 1.07, 0.302, sz * 1.07, 0, ang, 0, 1, 1, 0.6, tempGeos);
    }

    // Sweeping beveled samurai crescent maedate horns + central gold sun-disc boss
    const hornShape = new THREE.Shape();
    hornShape.moveTo(0, 0);
    hornShape.quadraticCurveTo(0.24, 0.05, 0.38, 0.28);
    hornShape.quadraticCurveTo(0.41, 0.42, 0.34, 0.56);
    hornShape.quadraticCurveTo(0.32, 0.36, 0.20, 0.18);
    hornShape.quadraticCurveTo(0.08, 0.08, 0, 0.06);
    hornShape.closePath();
    const maedateGeo = new THREE.ExtrudeGeometry(hornShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.005,
      bevelSegments: 1,
    });
    maedateGeo.translate(0, 0, -0.011);
    addPart(headSrc, maedateGeo, this.goldMat, 0, 0.34, 0.23, -0.18, 0, 0, 1.0, 0.92, 1, tempGeos);
    addPart(headSrc, maedateGeo, this.goldMat, 0, 0.34, 0.23, 0.18, Math.PI, 0, 1.0, 0.92, 1, tempGeos);
    addPart(headSrc, new THREE.CylinderGeometry(0.058, 0.058, 0.032, 8), this.crimsonMat, 0, 0.38, 0.245, Math.PI / 2 - 0.18, 0, 0, 1, 1, 1, tempGeos);
    addPart(headSrc, new THREE.OctahedronGeometry(0.035, 0), this.goldMat, 0, 0.38, 0.268, 0, 0, 0, 1, 1, 0.5, tempGeos);

    mergeBoneSubtree(headSrc, this.kingHeadPivot, this.geometries, this.highShadowMeshes, medMats, this.medShadowMeshes);
    this.kingTorsoPivot.add(this.kingHeadPivot);

    // --- Left Arm (Rein / Guard Arm): Bony Humerus, Kote Vambrace & Clawed Gauntlet ---
    this.kingLeftArm.position.set(-0.48, 0.74, 0.02);
    const leftArmSrc = new THREE.Group();
    addPart(leftArmSrc, new THREE.CylinderGeometry(0.068, 0.056, 0.42, 6), this.boneMat, -0.04, -0.18, 0.04, -0.25, 0, -0.12, 1, 1, 1, tempGeos);
    // Elbow condyle & iron cop (hijigane)
    addPart(leftArmSrc, new THREE.SphereGeometry(0.072, 6, 5), this.boneMat, -0.07, -0.34, 0.08, 0, 0, 0, 1, 1, 1, tempGeos);
    addPart(leftArmSrc, new THREE.BoxGeometry(0.16, 0.11, 0.14), this.royalArmorMat, -0.085, -0.33, 0.06, -0.45, 0, -0.12, 1, 1, 1, tempGeos);
    addPart(leftArmSrc, new THREE.BoxGeometry(0.175, 0.038, 0.155), this.goldMat, -0.085, -0.30, 0.075, -0.45, 0, -0.12, 1, 1, 1, tempGeos);
    // Crimson sleeve core & tapered curved kote forearm plates
    addPart(leftArmSrc, new THREE.CylinderGeometry(0.078, 0.068, 0.34, 6), this.crimsonMat, -0.08, -0.46, 0.17, -0.58, 0, -0.1, 1, 1, 1, tempGeos);
    addPart(leftArmSrc, new THREE.BoxGeometry(0.145, 0.30, 0.11), this.royalArmorMat, -0.10, -0.46, 0.21, -0.58, 0, -0.1, 1, 1, 1, tempGeos);
    addPart(leftArmSrc, new THREE.BoxGeometry(0.155, 0.042, 0.13), this.goldMat, -0.10, -0.57, 0.27, -0.58, 0, -0.1, 1, 1, 1, tempGeos);
    // Armored tekko gauntlet & curled skeletal claws
    addPart(leftArmSrc, new THREE.BoxGeometry(0.135, 0.095, 0.15), this.royalArmorMat, -0.10, -0.62, 0.30, -0.45, 0, -0.08, 1, 1, 1, tempGeos);
    for (let f = -1.5; f <= 1.5; f += 1) {
      addPart(leftArmSrc, new THREE.BoxGeometry(0.024, 0.09, 0.032), this.boneMat, -0.10 + f * 0.028, -0.675, 0.35, 0.45, 0, 0, 1, 1, 1, tempGeos);
    }
    addPart(leftArmSrc, new THREE.BoxGeometry(0.028, 0.075, 0.032), this.boneMat, -0.025, -0.65, 0.32, 0.2, 0, 0.55, 1, 1, 1, tempGeos);
    mergeBoneSubtree(leftArmSrc, this.kingLeftArm, this.geometries, this.highShadowMeshes, null, this.medShadowMeshes);
    this.kingTorsoPivot.add(this.kingLeftArm);

    // --- Right Arm + Massive Ornate Corrupted Royal Naginata ---
    this.kingRightArm.position.set(0.48, 0.74, 0.02);
    const rightArmSrc = new THREE.Group();
    addPart(rightArmSrc, new THREE.CylinderGeometry(0.072, 0.058, 0.42, 6), this.boneMat, 0.04, -0.18, 0.04, -0.2, 0, 0.12, 1, 1, 1, tempGeos);
    addPart(rightArmSrc, new THREE.SphereGeometry(0.074, 6, 5), this.boneMat, 0.07, -0.33, 0.08, 0, 0, 0, 1, 1, 1, tempGeos);
    addPart(rightArmSrc, new THREE.BoxGeometry(0.165, 0.11, 0.145), this.royalArmorMat, 0.085, -0.31, 0.06, -0.45, 0, 0.12, 1, 1, 1, tempGeos);
    addPart(rightArmSrc, new THREE.BoxGeometry(0.18, 0.038, 0.16), this.goldMat, 0.085, -0.28, 0.075, -0.45, 0, 0.12, 1, 1, 1, tempGeos);
    addPart(rightArmSrc, new THREE.CylinderGeometry(0.082, 0.07, 0.34, 6), this.crimsonMat, 0.08, -0.44, 0.17, -0.62, 0, 0.1, 1, 1, 1, tempGeos);
    addPart(rightArmSrc, new THREE.BoxGeometry(0.15, 0.30, 0.115), this.royalArmorMat, 0.10, -0.44, 0.21, -0.62, 0, 0.1, 1, 1, 1, tempGeos);
    addPart(rightArmSrc, new THREE.BoxGeometry(0.16, 0.042, 0.135), this.goldMat, 0.10, -0.55, 0.27, -0.62, 0, 0.1, 1, 1, 1, tempGeos);
    addPart(rightArmSrc, new THREE.BoxGeometry(0.14, 0.10, 0.155), this.royalArmorMat, 0.10, -0.60, 0.30, -0.42, 0, 0.08, 1, 1, 1, tempGeos);
    for (let f = -1.5; f <= 1.5; f += 1) {
      addPart(rightArmSrc, new THREE.BoxGeometry(0.025, 0.095, 0.032), this.boneMat, 0.10 + f * 0.029, -0.65, 0.355, 0.55, 0, 0, 1, 1, 1, tempGeos);
    }
    addPart(rightArmSrc, new THREE.BoxGeometry(0.028, 0.075, 0.032), this.boneMat, 0.025, -0.63, 0.32, 0.2, 0, -0.55, 1, 1, 1, tempGeos);
    mergeBoneSubtree(rightArmSrc, this.kingRightArm, this.geometries, this.highShadowMeshes, medMats, this.medShadowMeshes);

    // Corrupted Royal Naginata mounted in right hand
    this.naginataGroup.position.set(0.1, -0.58, 0.3);
    this.naginataGroup.rotation.set(0.95, 0, 0.08);
    const nagSrc = new THREE.Group();
    // Octagonal dark lacquered pole shaft
    addPart(nagSrc, new THREE.CylinderGeometry(0.038, 0.045, 2.40, 8), this.royalArmorMat, 0, 0.52, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    // Crimson silk grip wraps (tsuka-ito) & gold binding collars along shaft
    for (const wy of [-0.14, 0.18, 0.52, 0.88, 1.24, 1.48]) {
      addPart(nagSrc, new THREE.CylinderGeometry(0.048, 0.048, 0.042, 8), wy === 0.52 || wy === 1.48 ? this.crimsonMat : this.goldMat, 0, wy, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    }
    addPart(nagSrc, new THREE.CylinderGeometry(0.049, 0.052, 0.24, 8), this.crimsonMat, 0, 1.38, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    // Spiked armored bottom ferrule (ishizuki)
    addPart(nagSrc, new THREE.CylinderGeometry(0.058, 0.050, 0.12, 8), this.goldMat, 0, -0.68, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    addPart(nagSrc, new THREE.ConeGeometry(0.050, 0.28, 6), this.royalArmorMat, 0, -0.88, 0, Math.PI, 0, 0, 1, 1, 1, tempGeos);
    // Flared ornate habaki blade collar with crimson inlay
    addPart(nagSrc, new THREE.CylinderGeometry(0.072, 0.056, 0.15, 8), this.goldMat, 0, 1.72, 0, 0, 0, 0, 0.85, 1, 1.25, tempGeos);
    addPart(nagSrc, new THREE.BoxGeometry(0.076, 0.08, 0.15), this.crimsonMat, 0, 1.73, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    // Sharp twin-pronged crescent guard (tsuba)
    const tsubaShape = new THREE.Shape();
    tsubaShape.moveTo(-0.18, 0.08);
    tsubaShape.quadraticCurveTo(0, -0.05, 0.18, 0.08);
    tsubaShape.lineTo(0.24, 0.19);
    tsubaShape.quadraticCurveTo(0.11, 0.06, 0, 0.04);
    tsubaShape.quadraticCurveTo(-0.11, 0.06, -0.24, 0.19);
    tsubaShape.closePath();
    const tsubaGeo = new THREE.ExtrudeGeometry(tsubaShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 1,
    });
    tsubaGeo.translate(0, 0, -0.016);
    tsubaGeo.rotateY(Math.PI / 2);
    addPart(nagSrc, tsubaGeo, this.goldMat, 0, 1.72, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    // Hanging crimson silk battle tassel (fusahimo) beneath the guard
    addPart(nagSrc, new THREE.CylinderGeometry(0.022, 0.068, 0.42, 5), this.crimsonMat, 0, 1.44, -0.085, 0.28, 0, 0, 0.72, 1, 0.82, tempGeos);
    addPart(nagSrc, new THREE.SphereGeometry(0.035, 5, 4), this.goldMat, 0, 1.63, -0.04, 0, 0, 0, 1, 1, 1, tempGeos);

    // Sleek, wickedly curved corrupted naginata blade with hooked back-barb & dorsal spine ridge!
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, 0);
    bladeShape.lineTo(0.115, 0.04);
    bladeShape.quadraticCurveTo(0.165, 0.56, 0.34, 1.18);
    bladeShape.lineTo(0.14, 1.40);
    // Wicked hooked back-barb & jagged spine notch
    bladeShape.lineTo(0.08, 1.24);
    bladeShape.lineTo(-0.02, 1.16);
    bladeShape.lineTo(0.03, 1.04);
    bladeShape.quadraticCurveTo(-0.01, 0.56, -0.025, 0);
    bladeShape.closePath();
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.010,
      bevelSize: 0.008,
      bevelSegments: 1,
    });
    bladeGeo.translate(0, 0, -0.014);
    bladeGeo.rotateY(Math.PI / 2);
    addPart(nagSrc, bladeGeo, this.inkBladeMat, 0, 1.76, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    // Raised gold dorsal spine rib tracing the blade back edge (blade -X rotated +PI/2 around Y -> +Z ≈ 0.015)
    const spineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.76, 0.016),
      new THREE.Vector3(0, 2.12, 0.008),
      new THREE.Vector3(0, 2.48, -0.004),
      new THREE.Vector3(0, 2.79, -0.016),
    ]);
    const spineGeo = new THREE.TubeGeometry(spineCurve, 5, 0.018, 4, false);
    addPart(nagSrc, spineGeo, this.goldMat, 0, 0, 0, 0, 0, 0, 1, 1, 1, tempGeos);
    // Subtle restrained crimson fuller inlay hugging the lower blade (merged into naginata crimsonMat -> 0 extra draws)
    addPart(nagSrc, new THREE.BoxGeometry(0.034, 0.52, 0.036), this.crimsonMat, 0, 2.08, -0.02, -0.06, 0, 0, 1, 1, 1, tempGeos);
    mergeBoneSubtree(nagSrc, this.naginataGroup, this.geometries, this.highShadowMeshes, medMats, this.medShadowMeshes);

    // Curved crimson-ink blade aura ribbon matching the sweeping naginata blade silhouette (DoubleSide + forceSinglePass!)
    const auraShape = new THREE.Shape();
    auraShape.moveTo(-0.04, 0.02);
    auraShape.lineTo(0.18, 0.04);
    auraShape.quadraticCurveTo(0.24, 0.58, 0.42, 1.24);
    auraShape.lineTo(0.13, 1.48);
    auraShape.quadraticCurveTo(-0.06, 0.68, -0.04, 0.02);
    const auraGeo = new THREE.ShapeGeometry(auraShape, 6);
    auraGeo.rotateY(Math.PI / 2);
    auraGeo.translate(0, 1.76, 0);
    this.geometries.push(auraGeo);
    const auraMesh = new THREE.Mesh(auraGeo, this.bladeAuraMat);
    auraMesh.name = 'naginataAura';
    this.naginataGroup.add(auraMesh);

    this.kingRightArm.add(this.naginataGroup);
    this.kingTorsoPivot.add(this.kingRightArm);

    // --- Greaved Skeletal Legs: Femur, Haidate Thigh Lames, Knee Poleyn, Suneate Greaves & Sabatons ---
    const buildKingLeg = (pivot: THREE.Group, x: number) => {
      pivot.position.set(x, 0.94, 0);
      const legSrc = new THREE.Group();
      // Tapered femur bone & knee condyle
      addPart(legSrc, new THREE.CylinderGeometry(0.088, 0.068, 0.48, 6), this.boneMat, 0, -0.24, 0, 0, 0, 0, 1, 1, 1, tempGeos);
      // Small thigh armor lame (haidate)
      addPart(legSrc, new THREE.BoxGeometry(0.17, 0.24, 0.14), this.royalArmorMat, 0, -0.26, 0.035, 0.06, 0, 0, 1, 1, 1, tempGeos);
      addPart(legSrc, new THREE.BoxGeometry(0.18, 0.036, 0.15), this.crimsonMat, 0, -0.36, 0.04, 0.06, 0, 0, 1, 1, 1, tempGeos);
      // Faceted knee guard (tateage poleyn) with gold center boss
      addPart(legSrc, new THREE.BoxGeometry(0.185, 0.14, 0.17), this.royalArmorMat, 0, -0.47, 0.045, 0.1, 0, 0, 1, 1, 1, tempGeos);
      addPart(legSrc, new THREE.OctahedronGeometry(0.062, 0), this.goldMat, 0, -0.47, 0.135, 0, 0, 0, 0.95, 1.15, 0.45, tempGeos);
      // Curved shin greave (suneate) with central gold spine
      addPart(legSrc, new THREE.CylinderGeometry(0.085, 0.068, 0.42, 7), this.royalArmorMat, 0, -0.68, 0.015, 0, 0, 0, 1.05, 1, 1.12, tempGeos);
      addPart(legSrc, new THREE.BoxGeometry(0.042, 0.40, 0.055), this.goldMat, 0, -0.68, 0.105, 0, 0, 0, 1, 1, 1, tempGeos);
      // Armored tabi sabaton foot with raised toe guard & gold ankle ring
      addPart(legSrc, new THREE.BoxGeometry(0.17, 0.11, 0.28), this.royalArmorMat, 0, -0.92, 0.07, 0, 0, 0, 1, 1, 1, tempGeos);
      addPart(legSrc, new THREE.BoxGeometry(0.145, 0.07, 0.14), this.goldMat, 0, -0.925, 0.17, 0.22, 0, 0, 1, 1, 1, tempGeos);
      addPart(legSrc, new THREE.BoxGeometry(0.185, 0.04, 0.18), this.goldMat, 0, -0.86, 0.02, 0, 0, 0, 1, 1, 1, tempGeos);
      mergeBoneSubtree(legSrc, pivot, this.geometries, this.highShadowMeshes, null, this.medShadowMeshes);
      this.kingGroup.add(pivot);
    };
    buildKingLeg(this.kingLeftLeg, -0.22);
    buildKingLeg(this.kingRightLeg, 0.22);

    this.kingGroup.add(this.kingTorsoPivot);
    tempGeos.forEach((g) => g.dispose());
  }

  public getLockOnTarget(): LockOnTarget {
    return this.lockTarget;
  }

  public isActiveOrIntro(): boolean {
    return (
      this.status === 'intro' ||
      this.status === 'active' ||
      this.status === 'transition' ||
      this.status === 'defeating'
    );
  }

  public isDefeated(): boolean {
    return this.status === 'defeated';
  }

  public getStatus(): BossEncounterStatus {
    return this.status;
  }

  public getActiveParticleCount(): number {
    return this.activeParticleCount;
  }

  public getEvadeCount(): number {
    return this.evadeCount;
  }

  public getFrostSlowFactor(): number {
    return this.frostSlowTimer > 0 ? this.frostSlowFactor : 1.0;
  }

  public isBurning(): boolean {
    return this.burnTimer > 0;
  }

  public getWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.position);
  }

  public getHitRadius(): number {
    return this.mounted ? BOSS_MOUNTED_RADIUS : BOSS_FOOT_RADIUS;
  }

  /** Applies brief Soul Flame burn DoT to the Skeletal King. */
  public applyBurn(dps: number, duration: number): void {
    if (this.status !== 'active') return;
    this.burnDps = Math.max(this.burnDps, dps);
    this.burnTimer = Math.max(this.burnTimer, duration);
  }

  /** Skeletal King resists full freeze — takes a shorter, partial frost slow instead. */
  public applyFrost(slowFactor: number, slowDuration: number): void {
    if (this.status !== 'active') return;
    this.frostSlowFactor = Math.min(this.frostSlowFactor, Math.max(0.68, slowFactor));
    this.frostSlowTimer = Math.max(this.frostSlowTimer, Math.min(2.6, slowDuration));
    this.spawnInkBurst(this.position.x, this.position.y + (this.mounted ? 1.6 : 1.2), this.position.z, 6, 2.2);
  }

  /** Direct magic projectile / AoE damage (respects active-state gate, evade i-frames, and phase transition). */
  public applyMagicDamage(damage: number, heavy: boolean, contactPoint?: THREE.Vector3): boolean {
    if (this.status !== 'active') return false;
    return this.applyDamage(damage, heavy, contactPoint);
  }

  public getSnapshot(): BossStateSnapshot {
    let phaseLabel = 'PHASE I · MOUNTED KING';
    if (this.phase === 2) {
      phaseLabel = 'PHASE II · THE FALLEN KING';
    }
    let activeAttackLabel: string | null = null;
    if (this.aiState.startsWith('P1_CHARGE')) activeAttackLabel = 'Crimson Horse Charge';
    else if (this.aiState.startsWith('P1_SWEEP')) activeAttackLabel = 'Royal Naginata Sweep';
    else if (this.aiState.startsWith('P1_IMPACT')) activeAttackLabel = 'Ground Impact';
    else if (this.aiState.startsWith('P2_COMBO')) activeAttackLabel = 'Royal Three-Strike Combo';
    else if (this.aiState.startsWith('P2_EXECUTION')) activeAttackLabel = 'Crimson Execution';
    else if (this.aiState.startsWith('P2_PURSUIT')) activeAttackLabel = 'Shadow Pursuit';

    return {
      status: this.status,
      name: BOSS_NAME,
      title: BOSS_TITLE,
      phase: this.phase,
      phaseLabel,
      hp: Math.max(0, Math.ceil(this.hp)),
      maxHp: BOSS_MAX_HP,
      mounted: this.mounted,
      isStaggered: this.aiState === 'STAGGER',
      activeAttackLabel,
      bannerText: this.bannerTimer > 0 ? this.bannerText : null,
      bannerSubtext: this.bannerTimer > 0 ? this.bannerSubtext : null,
    };
  }

  public getDebugState() {
    return {
      status: this.status,
      phase: this.phase,
      aiState: this.aiState,
      hp: Math.max(0, Math.ceil(this.hp)),
      maxHp: BOSS_MAX_HP,
      guardPoise: Math.round(this.guardPoise),
      recentHitsTaken: Number(this.recentHitsTaken.toFixed(2)),
      consecutiveDefenses: this.consecutiveDefenses,
      blockCount: this.blockCount,
      parryCount: this.parryCount,
      evadeCount: this.evadeCount,
      x: Number(this.position.x.toFixed(2)),
      z: Number(this.position.z.toFixed(2)),
    };
  }

  public applyQuality(profile: GraphicsQualityProfile): void {
    this.currentQuality = profile;
    const isLow = profile.id === 'low';
    const isMed = profile.id === 'medium';

    for (let i = 0; i < this.highShadowMeshes.length; i++) {
      this.highShadowMeshes[i].castShadow = false;
    }
    if (!isLow) {
      const target = isMed ? this.medShadowMeshes : this.highShadowMeshes;
      for (let i = 0; i < target.length; i++) {
        target[i].castShadow = true;
      }
    }
  }

  public setPrewarmVisible(visible: boolean): void {
    this.prewarmed = visible;
    if (visible) {
      this.group.visible = true;
      this.horseGroup.visible = true;
      this.kingGroup.visible = true;
      this.shockwaveMesh.visible = true;
      this.telegraphLaneMesh.visible = true;
      this.telegraphArcMesh.visible = true;
      this.telegraphCircleMesh.visible = true;
      this.telegraphExecMesh.visible = true;
    } else if (this.status === 'dormant' || this.status === 'defeated') {
      this.group.visible = false;
      this.hideTelegraphs();
      this.shockwaveMesh.visible = false;
    } else {
      this.hideTelegraphs();
      this.shockwaveMesh.visible = this.shockwaveActive;
    }
  }

  /**
   * Computes smooth intro camera framing looking toward the Skeletal King atop the Moonlit Altar.
   * Returns false when intro is not active.
   */
  public getIntroCameraPose(outEye: THREE.Vector3, outLook: THREE.Vector3): boolean {
    if (this.status !== 'intro') return false;
    const t = THREE.MathUtils.clamp(this.stateTimer / INTRO_DURATION, 0, 1);

    if (t < 0.52) {
      // Low heroic angle framing Skeletal King + Warhorse against twin braziers & giant Blood-Red Moon
      const k = THREE.MathUtils.smootherstep(t, 0, 0.52);
      outEye.set(THREE.MathUtils.lerp(1.9, 1.1, k), THREE.MathUtils.lerp(2.45, 2.75, k), THREE.MathUtils.lerp(-20.4, -21.8, k));
      outLook.set(0, THREE.MathUtils.lerp(3.05, 3.3, k), -27.9);
    } else {
      // Pull back smoothly as horse charges down the North Terrace steps into the Boss Approach plaza
      const k = THREE.MathUtils.smootherstep(t, 0.52, 1.0);
      outEye.set(THREE.MathUtils.lerp(1.1, 0.8, k), THREE.MathUtils.lerp(2.75, 3.4, k), THREE.MathUtils.lerp(-21.8, -10.8, k));
      outLook.set(0, THREE.MathUtils.lerp(3.3, 2.2, k), THREE.MathUtils.lerp(-27.9, this.position.z, k));
    }
    return true;
  }

  /** Begins the brief dramatic intro emergence atop the North Terrace Altar. */
  public startIntro(): void {
    if (this.status !== 'dormant') return;
    this.resetBoss(false);
    this.status = 'intro';
    this.aiState = 'INTRO_EMERGE';
    this.stateTimer = 0;
    this.stateDuration = INTRO_DURATION;
    this.group.visible = true;
    this.horseGroup.visible = true;
    this.kingGroup.visible = true;
    this.position.set(BOSS_SPAWN_X, walkableSurfaceHeightAt(BOSS_SPAWN_X, BOSS_SPAWN_Z), BOSS_SPAWN_Z);
    this.yaw = 0;
    this.bannerText = BOSS_NAME;
    this.bannerSubtext = BOSS_TITLE;
    this.bannerTimer = INTRO_DURATION + 0.5;
    this.lockTarget.active = false;
    this.spawnInkBurst(this.position.x, this.position.y + 1.4, this.position.z, 26, 4.2);
    this.callbacks?.onAudio?.({ kind: 'boss_intro', intensity: 1.0 });
    this.callbacks?.onAtmosphereBoost?.(0.85);
    this.syncTransforms();
    this.emitState(true);
  }

  /** Immediately skips the intro and places the mounted Skeletal King ready for battle! */
  public skipIntro(): boolean {
    if (this.status !== 'intro') return false;
    this.position.set(0, walkableSurfaceHeightAt(0, BOSS_INTRO_LAND_Z), BOSS_INTRO_LAND_Z);
    this.yaw = 0;
    this.horseBodyPivot.position.y = 0;
    this.horseBodyPivot.rotation.x = 0;
    this.status = 'active';
    this.aiState = 'IDLE_CIRCLING';
    this.stateTimer = 0;
    this.actionCooldown = 0.85;
    this.bannerTimer = 0;
    this.bannerText = null;
    this.bannerSubtext = null;
    this.lockTarget.active = true;
    this.lockTarget.position.copy(this.position);
    this.syncTransforms();
    this.callbacks?.onIntroComplete?.();
    this.emitState(true);
    return true;
  }

  /** Forces an immediate boss fight (skipping intro if desired) for direct Boss testing or quick retry. */
  public startImmediateBattle(): void {
    this.resetBoss(false);
    this.group.visible = true;
    this.horseGroup.visible = true;
    this.kingGroup.visible = true;
    this.position.set(0, walkableSurfaceHeightAt(0, BOSS_INTRO_LAND_Z), BOSS_INTRO_LAND_Z);
    this.yaw = 0;
    this.status = 'active';
    this.aiState = 'IDLE_CIRCLING';
    this.stateTimer = 0;
    this.actionCooldown = 0.9;
    this.lockTarget.active = true;
    this.lockTarget.position.copy(this.position);
    this.callbacks?.onAtmosphereBoost?.(0.85);
    this.syncTransforms();
    this.emitState(true);
  }

  /** Forces an immediate Phase 2 (on foot) boss fight for reproducible benchmark Scenarios E & F. */
  public startImmediatePhase2(): void {
    this.resetBoss(false);
    this.group.visible = true;
    this.phase = 2;
    this.hp = BOSS_PHASE2_HP_THRESHOLD;
    this.mounted = false;
    this.horseGroup.visible = false;
    this.kingGroup.visible = true;
    this.kingGroup.position.set(0, 0, -0.06);
    this.kingGroup.rotation.set(0, 0, 0);
    this.position.set(0, walkableSurfaceHeightAt(0, BOSS_INTRO_LAND_Z), BOSS_INTRO_LAND_Z);
    this.yaw = 0;
    this.status = 'active';
    this.aiState = 'IDLE_CIRCLING';
    this.stateTimer = 0;
    this.actionCooldown = 0.75;
    this.lockTarget.active = true;
    this.lockTarget.heightOffset = 1.95;
    this.lockTarget.position.copy(this.position);
    this.callbacks?.onAtmosphereBoost?.(1.0);
    this.syncTransforms();
    this.emitState(true);
  }

  /** Cleanly resets boss back to full HP, Phase 1 Mounted, dormant or ready. */
  public resetBoss(emit = true): void {
    this.status = 'dormant';
    this.aiState = 'DORMANT';
    this.phase = 1;
    this.hp = BOSS_MAX_HP;
    this.mounted = true;
    this.stateTimer = 0;
    this.stateDuration = 1;
    this.actionCooldown = 1.2;
    this.poiseDamage = 0;
    this.poiseRegenDelay = 0;
    this.hitFlashTimer = 0;
    this.evadeCooldown = 2.8;
    this.evadeCount = 0;
    this.defenseCooldown = 1.6;
    this.parryCooldown = 4.5;
    this.guardPoise = 85;
    this.recentHitsTaken = 0;
    this.consecutiveDefenses = 0;
    this.lastEvaluatedAttackSerial = -1;
    this.pendingDefenseState = null;
    this.pendingDefenseDelay = 0;
    this.pendingCounterAfterDefense = false;
    this.blockCount = 0;
    this.parryCount = 0;
    this.burnTimer = 0;
    this.burnDps = 0;
    this.burnTickAccum = 0;
    this.frostSlowTimer = 0;
    this.frostSlowFactor = 1.0;
    this.attackHasHitPlayer = false;
    this.attackAudioFired = false;
    this.lastAttackId = '';
    this.velX = 0;
    this.velZ = 0;
    this.bannerText = null;
    this.bannerSubtext = null;
    this.bannerTimer = 0;
    this.horseCollapseSpawned = 0;
    this.defeatSpawned = 0;
    this.shockwaveActive = false;
    this.shockwaveAge = 0;
    this.shockwaveMesh.visible = false;
    this.lockTarget.active = false;
    this.lockTarget.heightOffset = 2.45;
    this.position.set(BOSS_SPAWN_X, walkableSurfaceHeightAt(BOSS_SPAWN_X, BOSS_SPAWN_Z), BOSS_SPAWN_Z);
    this.yaw = 0;

    this.setDissolveMode(false, 1.0);
    this.horseGroup.visible = true;
    this.horseGroup.scale.setScalar(1);
    this.horseGroup.position.set(0, 0, 0);
    this.horseBodyPivot.position.set(0, 0, 0);
    this.horseBodyPivot.rotation.set(0, 0, 0);
    this.kingGroup.visible = true;
    this.kingGroup.position.set(0, BOSS_KING_MOUNT_Y, -0.06);
    this.kingGroup.rotation.set(0, 0, 0);
    this.royalArmorMat.emissive.copy(_baseArmorEmissive);
    this.inkBladeMat.emissive.copy(_baseBladeEmissive);
    this.bladeAuraMat.opacity = 0.42;
    this.lastVisualKey = '';
    this.hideTelegraphs();
    this.clearParticles();
    this.group.visible = false;
    this.callbacks?.onAtmosphereBoost?.(0);
    if (this.currentQuality) this.applyQuality(this.currentQuality);
    this.syncTransforms();
    if (emit) this.emitState(true);
  }

  private setDissolveMode(enabled: boolean, opacity: number): void {
    const needsStateChange = this.dissolveEnabled !== enabled;
    this.dissolveEnabled = enabled;
    for (let i = 0; i < this.dissolvableStdMats.length; i++) {
      const m = this.dissolvableStdMats[i];
      if (needsStateChange) {
        m.depthWrite = !enabled;
      }
      m.opacity = opacity;
    }
    for (let i = 0; i < this.dissolvableBasicMats.length; i++) {
      const m = this.dissolvableBasicMats[i];
      if (needsStateChange) {
        m.depthWrite = !enabled;
      }
      m.opacity = opacity;
    }
  }

  private hideTelegraphs(): void {
    this.telegraphLaneMesh.visible = false;
    this.telegraphArcMesh.visible = false;
    this.telegraphCircleMesh.visible = false;
    this.telegraphExecMesh.visible = false;
    this.telegraphMat.opacity = 0;
  }

  private clearParticles(): void {
    for (let i = 0; i < this.wisps.length; i++) {
      this.wisps[i].active = false;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.wispInst.setMatrixAt(i, _dummy.matrix);
    }
    this.wispInst.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.sparks.length; i++) {
      this.sparks[i].active = false;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    this.activeParticleCount = 0;
  }

  private spawnInkBurst(x: number, y: number, z: number, count: number, speed: number): void {
    let spawned = 0;
    for (let i = 0; i < this.wisps.length && spawned < count; i++) {
      const w = this.wisps[i];
      if (w.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.65) * speed;
      w.active = true;
      w.age = 0;
      w.lifetime = 0.7 + Math.random() * 0.8;
      w.pos.set(x + (Math.random() - 0.5) * 0.9, y + (Math.random() - 0.5) * 0.6, z + (Math.random() - 0.5) * 0.9);
      w.vel.set(Math.cos(ang) * spd, 0.9 + Math.random() * 2.1, Math.sin(ang) * spd);
      w.scale = 0.8 + Math.random() * 1.45;
      spawned++;
    }
  }

  private spawnSparks(x: number, y: number, z: number, count: number, speed: number): void {
    let spawned = 0;
    for (let i = 0; i < this.sparks.length && spawned < count; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.5 + Math.random() * 0.7) * speed;
      s.active = true;
      s.age = 0;
      s.lifetime = 0.25 + Math.random() * 0.28;
      s.pos.set(x, y, z);
      s.vel.set(Math.cos(ang) * spd, 1.4 + Math.random() * 3.4, Math.sin(ang) * spd);
      s.scale = 0.7 + Math.random() * 0.8;
      spawned++;
    }
  }

  private triggerShockwave(x: number, y: number, z: number, maxRadius: number, duration = 0.68): void {
    this.shockwaveOrigin.set(x, y + 0.08, z);
    this.shockwaveMaxRadius = maxRadius;
    this.shockwaveDuration = duration;
    this.shockwaveAge = 0;
    this.shockwaveActive = true;
    this.shockwaveMesh.position.copy(this.shockwaveOrigin);
    this.shockwaveMesh.scale.setScalar(0.5);
    this.shockwaveMesh.visible = true;
  }

  /** Pushes player gently out of the massive warhorse / boss body collider. */
  public resolvePlayerOverlap(playerPos: THREE.Vector3, playerRadius: number): boolean {
    if (this.status !== 'active' && this.status !== 'transition') return false;
    const bossRadius = this.mounted ? BOSS_MOUNTED_RADIUS : BOSS_FOOT_RADIUS;
    const dx = playerPos.x - this.position.x;
    const dz = playerPos.z - this.position.z;
    const minDist = bossRadius + playerRadius;
    const distSq = dx * dx + dz * dz;
    if (distSq >= minDist * minDist) return false;
    const dist = Math.sqrt(distSq);
    if (dist > 0.001) {
      const push = minDist - dist;
      playerPos.x += (dx / dist) * push;
      playerPos.z += (dz / dist) * push;
    } else {
      playerPos.z += minDist;
    }
    return true;
  }

  /** Finds boss target if within soft-assist range for player attacks. */
  public findTargetInRange(
    playerPos: THREE.Vector3,
    fwdX: number,
    fwdZ: number,
    maxRange: number
  ): { position: THREE.Vector3 } | null {
    if (this.status !== 'active') return null;
    const dx = this.position.x - playerPos.x;
    const dz = this.position.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxRange + (this.mounted ? 0.85 : 0.4) || dist < 0.05) return null;
    const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
    return dot >= -0.25 ? { position: this.position } : null;
  }

  private readonly hitPoolSlot: CombatHitInfo = {
    targetId: BOSS_ID,
    targetLabel: 'The Skeletal King',
    contactPoint: new THREE.Vector3(),
    damage: 0,
    heavy: false,
    remainingHp: BOSS_MAX_HP,
    maxHp: BOSS_MAX_HP,
    defeated: false,
  };

  /** Swept-blade segment-vs-capsule hit detection matching Shadow-Oni exact contract! */
  public testBladeSweep(
    prevBase: THREE.Vector3,
    prevTip: THREE.Vector3,
    currBase: THREE.Vector3,
    currTip: THREE.Vector3,
    strike: BladeStrikeDescriptor,
    alreadyHitIds: Set<string>,
    outHits: CombatHitInfo[]
  ): number {
    if (this.status !== 'active' || alreadyHitIds.has(BOSS_ID)) return 0;

    const radius = this.mounted ? BOSS_MOUNTED_RADIUS + 0.22 : BOSS_FOOT_RADIUS + 0.22;
    const minY = this.position.y + 0.25;
    const maxY = this.position.y + (this.mounted ? BOSS_MOUNTED_HEIGHT : BOSS_FOOT_HEIGHT);
    const bladeThick = strike.heavy ? 0.22 : 0.16;
    const threshSq = (radius + bladeThick) * (radius + bladeThick);

    _segAx[0] = prevBase.x;
    _segAy[0] = prevBase.y;
    _segAz[0] = prevBase.z;
    _segBx[0] = prevTip.x;
    _segBy[0] = prevTip.y;
    _segBz[0] = prevTip.z;
    _segAx[1] = currBase.x;
    _segAy[1] = currBase.y;
    _segAz[1] = currBase.z;
    _segBx[1] = currTip.x;
    _segBy[1] = currTip.y;
    _segBz[1] = currTip.z;
    _segAx[2] = (prevBase.x + currBase.x) * 0.5;
    _segAy[2] = (prevBase.y + currBase.y) * 0.5;
    _segAz[2] = (prevBase.z + currBase.z) * 0.5;
    _segBx[2] = (prevTip.x + currTip.x) * 0.5;
    _segBy[2] = (prevTip.y + currTip.y) * 0.5;
    _segBz[2] = (prevTip.z + currTip.z) * 0.5;

    let hitFound = false;
    let bestSq = Infinity;
    for (let s = 0; s < 3; s++) {
      const dSq = closestSegmentToVerticalCapsuleSq(
        _segAx[s],
        _segAy[s],
        _segAz[s],
        _segBx[s],
        _segBy[s],
        _segBz[s],
        this.position.x,
        minY,
        maxY,
        this.position.z,
        _closestSeg,
        _closestCap
      );
      if (dSq <= threshSq && dSq < bestSq) {
        bestSq = dSq;
        hitFound = true;
        _segDir.subVectors(_closestSeg, _closestCap);
        const len = _segDir.length();
        if (len > 0.001) {
          _contactPt.copy(_closestCap).addScaledVector(_segDir, (radius * 0.72) / len);
        } else {
          _contactPt.copy(_closestSeg);
        }
      }
    }

    if (!hitFound) return 0;

    alreadyHitIds.add(BOSS_ID);

    // Phase 13C: Check active boss defense (EVADE i-frames, PARRY_STANCE, frontal BLOCK)
    const defOutcome = this.resolvePlayerStrikeAgainstDefense(
      strike.damage,
      strike.heavy,
      _contactPt,
      prevBase
    );
    if (defOutcome === 'evaded') {
      return 0;
    }
    if (defOutcome === 'parried') {
      this.hitPoolSlot.contactPoint.copy(_contactPt);
      this.hitPoolSlot.damage = 0;
      this.hitPoolSlot.heavy = strike.heavy;
      this.hitPoolSlot.remainingHp = Math.max(0, Math.ceil(this.hp));
      this.hitPoolSlot.defeated = false;
      this.hitPoolSlot.outcome = 'parried';
      outHits.push(this.hitPoolSlot);
      return 1;
    }
    if (defOutcome === 'blocked') {
      const chipScale = strike.heavy ? 0.45 : 0.25;
      const chipDmg = Math.max(1, Math.round(strike.damage * chipScale));
      this.hp = Math.max(1, this.hp - chipDmg);
      this.hitPoolSlot.contactPoint.copy(_contactPt);
      this.hitPoolSlot.damage = chipDmg;
      this.hitPoolSlot.heavy = strike.heavy;
      this.hitPoolSlot.remainingHp = Math.max(0, Math.ceil(this.hp));
      this.hitPoolSlot.defeated = false;
      this.hitPoolSlot.outcome = 'blocked';
      outHits.push(this.hitPoolSlot);
      this.emitState(true);
      return 1;
    }

    const staggerBonus = this.aiState === 'STAGGER' ? 1.25 : 1.0;
    const dmg = Math.round(strike.damage * staggerBonus);
    const landed = this.applyDamage(dmg, strike.heavy, _contactPt);
    if (!landed) return 0;

    this.hitPoolSlot.contactPoint.copy(_contactPt);
    this.hitPoolSlot.damage = dmg;
    this.hitPoolSlot.heavy = strike.heavy;
    this.hitPoolSlot.remainingHp = Math.max(0, Math.ceil(this.hp));
    this.hitPoolSlot.defeated = this.hp <= 0;
    this.hitPoolSlot.outcome = 'hit';
    outHits.push(this.hitPoolSlot);
    return 1;
  }

  /**
   * Resolves an incoming blade sweep against the boss's active defensive window.
   * Back attacks bypass block and parry completely.
   */
  private resolvePlayerStrikeAgainstDefense(
    _damage: number,
    heavy: boolean,
    contactPoint: THREE.Vector3,
    attackerHint: THREE.Vector3
  ): 'hit' | 'evaded' | 'blocked' | 'parried' {
    if (this.status !== 'active') return 'hit';

    if (this.aiState === 'EVADE') {
      const evadeT = this.stateTimer / Math.max(0.05, this.stateDuration);
      if (evadeT >= 0.1 && evadeT <= 0.54) {
        this.spawnInkBurst(
          this.position.x,
          this.position.y + (this.mounted ? 1.7 : 1.3),
          this.position.z,
          8,
          3.0
        );
        const counterChance = this.phase === 1 ? 0.5 : 0.65;
        if (Math.random() < counterChance) {
          this.pendingCounterAfterDefense = true;
        }
        return 'evaded';
      }
      return 'hit';
    }

    if (this.aiState !== 'BLOCK' && this.aiState !== 'PARRY_STANCE') {
      return 'hit';
    }

    // Check frontal defensive arc (flank/back strikes bypass guard and parry)
    const toAttackerX = attackerHint.x - this.position.x;
    const toAttackerZ = attackerHint.z - this.position.z;
    const len = Math.hypot(toAttackerX, toAttackerZ);
    if (len > 0.05) {
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const facingHitDot = (toAttackerX / len) * fwdX + (toAttackerZ / len) * fwdZ;
      if (facingHitDot < -0.35) {
        return 'hit';
      }
    }

    if (this.aiState === 'PARRY_STANCE') {
      this.parryCount++;
      this.recentHitsTaken = Math.max(0, this.recentHitsTaken - 1.4);
      this.consecutiveDefenses++;
      this.pendingDefenseState = null;
      this.pendingDefenseDelay = 0;
      this.callbacks?.onAudio?.({ kind: 'parry', intensity: 1.0 });
      this.callbacks?.onCameraImpulse?.(0.036);
      this.spawnSparks(contactPoint.x, contactPoint.y, contactPoint.z, 18, 7.2);
      // Launch readable, telegraphed royal counterattack
      if (this.phase === 1) {
        this.startState('P1_SWEEP_WINDUP', 0.56);
        this.lastAttackId = 'p1_sweep';
      } else if (Math.random() < 0.45) {
        this.startState('P2_EXECUTION_WINDUP', 0.72);
        this.lastAttackId = 'p2_exec';
      } else {
        this.startState('P2_COMBO_1_WINDUP', 0.36);
        this.lastAttackId = 'p2_combo';
      }
      this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 1.0 });
      return 'parried';
    }

    // Active BLOCK
    this.blockCount++;
    this.consecutiveDefenses++;
    this.guardPoise -= heavy ? 38 : 20;
    this.callbacks?.onAudio?.({ kind: 'block', intensity: heavy ? 0.95 : 0.78 });
    this.spawnSparks(contactPoint.x, contactPoint.y, contactPoint.z, heavy ? 12 : 8, heavy ? 6.0 : 4.8);
    if (this.guardPoise <= 0) {
      this.guardPoise = this.phase === 1 ? 85 : 68;
      this.callbacks?.onAudio?.({ kind: 'guard_break', intensity: 1.0 });
      this.pendingCounterAfterDefense = false;
      this.enterStagger(1.25);
      return 'blocked';
    }
    const counterChance = this.phase === 1 ? 0.55 : 0.62;
    if (Math.random() < counterChance) {
      this.pendingCounterAfterDefense = true;
    }
    return 'blocked';
  }

  /** Direct programmatic damage entry (used by combat & QA testing). Returns true if damage connected. */
  public applyDamage(damage: number, heavy: boolean, contactPoint?: THREE.Vector3): boolean {
    if (this.status !== 'active') return false;
    // Deliberate brief mid-evade dodge window during peak leap/sidestep
    if (this.aiState === 'EVADE') {
      const evadeT = this.stateTimer / Math.max(0.05, this.stateDuration);
      if (evadeT >= 0.1 && evadeT <= 0.54) {
        this.spawnInkBurst(this.position.x, this.position.y + (this.mounted ? 1.7 : 1.3), this.position.z, 6, 2.8);
        return false;
      }
    }
    this.hp = Math.max(0, this.hp - damage);
    this.hitFlashTimer = heavy ? 0.19 : 0.12;
    const cx = contactPoint ? contactPoint.x : this.position.x;
    const cy = contactPoint ? contactPoint.y : this.position.y + 1.8;
    const cz = contactPoint ? contactPoint.z : this.position.z;
    this.spawnSparks(cx, cy, cz, heavy ? 12 : 7, heavy ? 6.2 : 4.4);
    this.spawnInkBurst(cx, cy, cz, heavy ? 6 : 3, 2.5);

    if (this.hp <= 0) {
      this.enterDefeatSequence();
      return true;
    }

    // Trigger Phase 2 transition once HP drops to or below 55%!
    if (this.phase === 1 && this.hp <= BOSS_PHASE2_HP_THRESHOLD) {
      this.enterPhaseTransition();
      return true;
    }

    // Accumulate recent hit pressure for anti-spam defensive intelligence & reset defense streak
    this.recentHitsTaken = Math.min(5, this.recentHitsTaken + (heavy ? 1.5 : 1.0));
    this.consecutiveDefenses = 0;
    this.pendingDefenseState = null;
    this.pendingDefenseDelay = 0;

    // Accumulate poise damage — heavy strikes break posture cleanly during recovery/idle
    this.poiseDamage += heavy ? 28 : 12;
    this.poiseRegenDelay = 2.4;
    const threshold = this.phase === 1 ? 100 : 85;
    if (
      this.poiseDamage >= threshold &&
      (this.aiState === 'IDLE_CIRCLING' ||
        this.aiState === 'APPROACH' ||
        this.aiState.endsWith('_RECOVER'))
    ) {
      this.enterStagger(1.35);
      return true;
    }

    // Selective reactive evade after eating a heavy blow during open neutral/recovery (never spammed!)
    if (
      heavy &&
      this.evadeCooldown <= 0 &&
      (this.aiState === 'IDLE_CIRCLING' || this.aiState === 'APPROACH' || this.aiState.endsWith('_RECOVER')) &&
      Math.random() < 0.34
    ) {
      this.enterEvade(cx, cz);
      return true;
    }
    this.emitState(true);
    return true;
  }

  /** Triggers a selective arena-aware directional evade (mounted lateral/back gallop or on-foot shadow-step). */
  public enterEvade(threatX: number, threatZ: number): void {
    const awayX = this.position.x - threatX;
    const awayZ = this.position.z - threatZ;
    const awayLen = Math.hypot(awayX, awayZ) || 1;
    const bx = awayX / awayLen;
    const bz = awayZ / awayLen;
    const rx = -bz;
    const rz = bx;

    // Score 4 candidate directions by clearance inside arena walls so King never dodges face-first into a wall
    const probeDist = this.mounted ? 4.4 : 3.9;
    const cands = [
      { dx: bx * 0.45 + rx * 0.89, dz: bz * 0.45 + rz * 0.89 },
      { dx: bx * 0.45 - rx * 0.89, dz: bz * 0.45 - rz * 0.89 },
      { dx: bx, dz: bz },
      { dx: rx, dz: rz },
      { dx: -rx, dz: -rz },
    ];
    let bestDx = cands[0].dx;
    let bestDz = cands[0].dz;
    let bestScore = -1;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      const len = Math.hypot(c.dx, c.dz) || 1;
      const ndx = c.dx / len;
      const ndz = c.dz / len;
      _testEvadePos.set(this.position.x + ndx * probeDist, this.position.y, this.position.z + ndz * probeDist);
      clampBossToArena(_testEvadePos);
      const actualDist = Math.hypot(_testEvadePos.x - this.position.x, _testEvadePos.z - this.position.z);
      const score = actualDist + (i < 2 ? 0.45 : 0) + Math.random() * 0.35;
      if (score > bestScore) {
        bestScore = score;
        bestDx = ndx;
        bestDz = ndz;
      }
    }

    this.evadeDirX = bestDx;
    this.evadeDirZ = bestDz;
    this.evadeCooldown = this.phase === 1 ? 4.8 + Math.random() * 1.4 : 3.9 + Math.random() * 1.3;
    this.evadeCount++;
    const dur = this.phase === 1 ? 0.56 : 0.44;
    this.callbacks?.onAudio?.({ kind: 'shadow_dash', intensity: 0.78 });
    this.spawnInkBurst(this.position.x, this.position.y + (this.mounted ? 1.5 : 1.1), this.position.z, 12, 3.6);
    this.startState('EVADE', dur);
  }

  /**
   * Deliberate Phase 13C boss threat reader:
   * - Runs once per attackSerial (never spammed)
   * - Ignores frame 0 (normT < 0.06) and late frames (normT > 0.52)
   * - Applies human reaction delay (0.06-0.11s) and streak dampening (1.0 / 0.58 / 0.28)
   * - Scales with recentHitsTaken so repeated spam provokes deliberate guards, parries, or evades
   */
  private evaluateIncomingPlayerThreat(player: EnemyPlayerQuery, distToP: number, dt: number): boolean {
    if (player.isDead || !player.combatActive) {
      this.pendingDefenseState = null;
      this.pendingDefenseDelay = 0;
      return false;
    }

    // Execute queued defensive reaction once its brief human reaction delay completes
    if (this.pendingDefenseState !== null) {
      this.pendingDefenseDelay -= dt;
      if (this.pendingDefenseDelay <= 0) {
        const chosen = this.pendingDefenseState;
        this.pendingDefenseState = null;
        this.pendingDefenseDelay = 0;
        if (chosen === 'EVADE') {
          this.enterEvade(player.position.x, player.position.z);
          return true;
        }
        if (chosen === 'PARRY_STANCE') {
          this.enterParryStance();
          return true;
        }
        this.enterBlock();
        return true;
      }
      return false;
    }

    if (!player.attackActive || player.attackThreatKind === 'none') return false;
    if (player.attackSerial === this.lastEvaluatedAttackSerial) return false;
    if (player.attackNormTime < 0.06 || player.attackNormTime > 0.52) return false;

    const maxRange =
      player.attackThreatKind === 'dash'
        ? this.phase === 1
          ? 6.6
          : 6.0
        : this.phase === 1
          ? 5.4
          : 4.8;
    if (distToP > maxRange) return false;

    // Confirm player's swing is aimed generally toward the King
    const toBossX = this.position.x - player.position.x;
    const toBossZ = this.position.z - player.position.z;
    const dist = Math.hypot(toBossX, toBossZ) || 1;
    const pFwdX = Math.sin(player.yaw);
    const pFwdZ = Math.cos(player.yaw);
    const aimDot = (toBossX / dist) * pFwdX + (toBossZ / dist) * pFwdZ;
    if (aimDot < 0.32) return false;

    // Mark evaluated so we never re-roll every frame on the same swing
    this.lastEvaluatedAttackSerial = player.attackSerial;

    const streakDamp =
      this.consecutiveDefenses <= 0 ? 1.0 : this.consecutiveDefenses === 1 ? 0.58 : 0.28;
    const isHeavy = player.attackHeavy || player.attackThreatKind === 'heavy';
    const pressureStacks = Math.min(3, Math.max(0, this.recentHitsTaken));

    let blockChance = 0;
    let evadeChance = 0;
    let parryChance = 0;

    if (this.phase === 1) {
      const pressureBonus = Math.min(0.2, pressureStacks * 0.07);
      blockChance = isHeavy ? 0.12 : 0.22 + pressureBonus * 0.55;
      evadeChance = isHeavy ? 0.22 + pressureBonus * 0.5 : 0.12 + pressureBonus * 0.45;
      parryChance = isHeavy ? 0 : 0.06 + (player.attackThreatKind === 'combo' ? 0.04 : 0);
    } else {
      const pressureBonus = Math.min(0.26, pressureStacks * 0.09);
      blockChance = isHeavy ? 0.1 : 0.2 + pressureBonus * 0.4;
      evadeChance = isHeavy ? 0.28 + pressureBonus * 0.5 : 0.22 + pressureBonus * 0.45;
      parryChance = isHeavy ? 0.06 : 0.14 + (player.attackThreatKind === 'combo' ? 0.06 : 0);
    }

    if (this.defenseCooldown > 0) blockChance = 0;
    if (this.evadeCooldown > 0) evadeChance = 0;
    if (this.parryCooldown > 0) parryChance = 0;

    blockChance *= streakDamp;
    evadeChance *= streakDamp;
    parryChance *= streakDamp;

    const total = blockChance + evadeChance + parryChance;
    if (total <= 0.001) return false;

    const roll = Math.random();
    if (roll < parryChance) {
      this.pendingDefenseState = 'PARRY_STANCE';
    } else if (roll < parryChance + evadeChance) {
      this.pendingDefenseState = 'EVADE';
    } else if (roll < total) {
      this.pendingDefenseState = 'BLOCK';
    } else {
      return false;
    }

    this.pendingDefenseDelay = 0.06 + Math.random() * 0.05;
    return false;
  }

  private enterBlock(): void {
    this.defenseCooldown = this.phase === 1 ? 2.4 : 1.9;
    this.pendingCounterAfterDefense = false;
    this.velX *= 0.2;
    this.velZ *= 0.2;
    this.startState('BLOCK', this.phase === 1 ? 0.58 : 0.48);
  }

  private enterParryStance(): void {
    this.parryCooldown = this.phase === 1 ? 6.8 : 5.4;
    this.defenseCooldown = this.phase === 1 ? 2.4 : 1.9;
    this.pendingCounterAfterDefense = false;
    this.velX = 0;
    this.velZ = 0;
    this.callbacks?.onAudio?.({ kind: 'draw', intensity: 0.72 });
    this.startState('PARRY_STANCE', this.phase === 1 ? 0.42 : 0.38);
  }

  private launchCounterAttack(): void {
    this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 1.0 });
    if (this.phase === 1) {
      this.startState('P1_SWEEP_WINDUP', 0.56);
      this.lastAttackId = 'p1_sweep';
    } else if (Math.random() < 0.42) {
      this.startState('P2_EXECUTION_WINDUP', 0.74);
      this.lastAttackId = 'p2_exec';
    } else {
      this.startState('P2_COMBO_1_WINDUP', 0.36);
      this.lastAttackId = 'p2_combo';
    }
  }

  private enterStagger(duration: number): void {
    this.aiState = 'STAGGER';
    this.stateTimer = 0;
    this.stateDuration = duration;
    this.poiseDamage = 0;
    this.pendingDefenseState = null;
    this.pendingDefenseDelay = 0;
    this.pendingCounterAfterDefense = false;
    this.velX = 0;
    this.velZ = 0;
    this.hideTelegraphs();
    this.spawnSparks(this.position.x, this.position.y + (this.mounted ? 2.1 : 1.5), this.position.z, 14, 5.2);
    this.emitState(true);
  }

  private enterPhaseTransition(): void {
    this.status = 'transition';
    this.aiState = 'PHASE_TRANSITION';
    this.phase = 2;
    this.stateTimer = 0;
    this.stateDuration = PHASE_TRANSITION_DURATION;
    this.velX = 0;
    this.velZ = 0;
    this.poiseDamage = 0;
    this.guardPoise = 68;
    this.recentHitsTaken = 0;
    this.consecutiveDefenses = 0;
    this.pendingDefenseState = null;
    this.pendingDefenseDelay = 0;
    this.pendingCounterAfterDefense = false;
    this.defenseCooldown = 1.4;
    this.parryCooldown = 3.8;
    this.horseCollapseSpawned = 0;
    this.hideTelegraphs();
    this.bannerText = 'THE FALLEN KING';
    this.bannerSubtext = 'Phase II · Unbound Sovereign';
    this.bannerTimer = 3.4;
    this.callbacks?.onAudio?.({ kind: 'boss_phase2', intensity: 1.0 });
    this.callbacks?.onCameraImpulse?.(0.068);
    this.callbacks?.onPhaseChange?.(2);
    this.callbacks?.onAtmosphereBoost?.(1.0);
    this.triggerShockwave(this.position.x, this.position.y, this.position.z, 7.4, 0.92);
    this.spawnInkBurst(this.position.x, this.position.y + 1.4, this.position.z, 28, 5.5);
    this.spawnSparks(this.position.x, this.position.y + 1.8, this.position.z, 18, 6.0);
    this.emitState(true);
  }

  private enterDefeatSequence(): void {
    this.status = 'defeating';
    this.aiState = 'DEFEAT_DISSOLVE';
    this.stateTimer = 0;
    this.stateDuration = DEFEAT_DISSOLVE_DURATION;
    this.velX = 0;
    this.velZ = 0;
    this.defeatSpawned = 0;
    this.lockTarget.active = false;
    this.hideTelegraphs();
    this.setDissolveMode(true, 1.0);
    this.bannerText = 'THE SKELETAL KING FALLEN';
    this.bannerSubtext = 'The Forgotten Kingdom lies silent once more.';
    this.bannerTimer = 5.0;
    this.callbacks?.onAudio?.({ kind: 'boss_defeat', intensity: 1.0 });
    this.callbacks?.onCameraImpulse?.(0.055);
    this.spawnInkBurst(this.position.x, this.position.y + 1.5, this.position.z, 34, 4.6);
    this.spawnSparks(this.position.x, this.position.y + 1.7, this.position.z, 20, 5.2);
    this.emitState(true);
  }

  private pickNextAttack(dist: number): void {
    if (this.phase === 1) {
      // Mounted King: Crimson Horse Charge, Royal Naginata Sweep, Ground Impact
      const roll = Math.random();
      if (dist >= 4.8 && (this.lastAttackId !== 'p1_charge' || roll < 0.72)) {
        this.startState('P1_CHARGE_WINDUP', 0.78);
        this.lastAttackId = 'p1_charge';
      } else if (dist <= 5.6 && roll < 0.56 && this.lastAttackId !== 'p1_sweep') {
        this.startState('P1_SWEEP_WINDUP', 0.66);
        this.lastAttackId = 'p1_sweep';
      } else if (dist <= 6.8 && this.lastAttackId !== 'p1_impact') {
        this.startState('P1_IMPACT_WINDUP', 0.92);
        this.lastAttackId = 'p1_impact';
      } else if (dist >= 4.2) {
        this.startState('P1_CHARGE_WINDUP', 0.78);
        this.lastAttackId = 'p1_charge';
      } else {
        this.startState('P1_SWEEP_WINDUP', 0.66);
        this.lastAttackId = 'p1_sweep';
      }
      this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 1.0 });
      return;
    }

    // Phase 2 — The Fallen King: Three-Strike Combo, Crimson Execution, Shadow Pursuit
    const roll = Math.random();
    if (dist >= 5.2 && (this.lastAttackId !== 'p2_pursuit' || roll < 0.65)) {
      this.startState('P2_PURSUIT_WINDUP', 0.42);
      this.lastAttackId = 'p2_pursuit';
    } else if (roll < 0.45 && this.lastAttackId !== 'p2_combo') {
      this.startState('P2_COMBO_1_WINDUP', 0.44);
      this.lastAttackId = 'p2_combo';
    } else if (this.lastAttackId !== 'p2_exec') {
      this.startState('P2_EXECUTION_WINDUP', 0.88);
      this.lastAttackId = 'p2_exec';
    } else {
      this.startState('P2_COMBO_1_WINDUP', 0.44);
      this.lastAttackId = 'p2_combo';
    }
    this.callbacks?.onAudio?.({ kind: 'enemy_telegraph', intensity: 1.0 });
  }

  private startState(next: BossInternalState, duration: number): void {
    this.aiState = next;
    this.stateTimer = 0;
    this.stateDuration = duration;
    this.attackHasHitPlayer = false;
    this.attackAudioFired = false;
    this.hideTelegraphs();
    this.emitState(false);
  }

  private checkBossAttackHitPlayer(
    player: EnemyPlayerQuery,
    params: {
      attackKind: 'horizontal_slash' | 'heavy_overhead' | 'forward_lunge';
      damage: number;
      heavy: boolean;
      knockbackSpeed: number;
      reach: number;
      minForwardDot: number;
      lateralHalfWidth?: number;
      unblockable?: boolean;
      parryStaggerDuration?: number;
    }
  ): void {
    if (this.attackHasHitPlayer || player.isDead || !player.combatActive) return;

    const dx = player.position.x - this.position.x;
    const dz = player.position.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > params.reach + player.radius) return;

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    if (dist > 0.05) {
      const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
      if (dot < params.minForwardDot) return;
      if (params.lateralHalfWidth && params.lateralHalfWidth > 0) {
        const rightX = Math.cos(this.yaw);
        const rightZ = -Math.sin(this.yaw);
        const lat = Math.abs(dx * rightX + dz * rightZ);
        if (lat > params.lateralHalfWidth + player.radius) return;
      }
    }

    this.attackHasHitPlayer = true;
    const dirLen = dist > 0.001 ? dist : 1;
    const hitDirX = dist > 0.001 ? dx / dirLen : fwdX;
    const hitDirZ = dist > 0.001 ? dz / dirLen : fwdZ;
    _attackContactPt.set(
      player.position.x - hitDirX * 0.25,
      player.position.y + 1.15,
      player.position.z - hitDirZ * 0.25
    );

    const res = this.callbacks?.onAttackHitPlayer?.({
      attackerId: BOSS_ID,
      attackerLabel: 'The Skeletal King',
      attackKind: params.attackKind,
      damage: params.damage,
      heavy: params.heavy,
      knockbackSpeed: params.knockbackSpeed,
      hitDirX,
      hitDirZ,
      contactPoint: _attackContactPt,
      unblockable: params.unblockable,
    });

    if (res === 'parried') {
      this.enterStagger(params.parryStaggerDuration ?? 1.55);
    }
  }

  public update(dt: number, elapsed: number, player: EnemyPlayerQuery): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) {
        this.bannerText = null;
        this.bannerSubtext = null;
        this.emitState(true);
      }
    }

    // Early-out cleanly when dormant/defeated with zero active shockwave or pooled particles
    if (
      (this.status === 'dormant' || this.status === 'defeated') &&
      this.activeParticleCount === 0 &&
      !this.shockwaveActive
    ) {
      if (!this.prewarmed && this.group.visible) {
        this.group.visible = false;
      }
      return;
    }

    // Update shockwave & particle pools even during defeat tail
    this.updateShockwave(dt);
    this.updateParticles(dt);

    if (this.status === 'dormant' || this.status === 'defeated') {
      if (!this.prewarmed && this.group.visible) {
        this.group.visible = false;
      }
      return;
    }

    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.evadeCooldown > 0 && this.status === 'active') {
      this.evadeCooldown = Math.max(0, this.evadeCooldown - dt);
    }
    if (this.status === 'active') {
      if (this.defenseCooldown > 0) this.defenseCooldown = Math.max(0, this.defenseCooldown - dt);
      if (this.parryCooldown > 0) this.parryCooldown = Math.max(0, this.parryCooldown - dt);
      if (this.recentHitsTaken > 0) {
        this.recentHitsTaken = Math.max(0, this.recentHitsTaken - dt * 0.38);
      }
      const maxPoise = this.phase === 1 ? 85 : 68;
      if (this.aiState !== 'BLOCK' && this.guardPoise < maxPoise) {
        this.guardPoise = Math.min(maxPoise, this.guardPoise + dt * 10);
      }
    }
    if (this.frostSlowTimer > 0) {
      this.frostSlowTimer = Math.max(0, this.frostSlowTimer - dt);
      if (this.frostSlowTimer <= 0) this.frostSlowFactor = 1.0;
    }
    if (this.burnTimer > 0 && this.status === 'active') {
      this.burnTimer = Math.max(0, this.burnTimer - dt);
      this.burnTickAccum += dt;
      if (this.burnTickAccum >= 0.5) {
        this.burnTickAccum -= 0.5;
        const tickDmg = Math.max(2, Math.round(this.burnDps * 0.5));
        this.hp = Math.max(0, this.hp - tickDmg);
        this.spawnSparks(this.position.x, this.position.y + (this.mounted ? 1.7 : 1.3), this.position.z, 4, 2.8);
        if (this.hp <= 0) {
          this.enterDefeatSequence();
          return;
        }
        if (this.phase === 1 && this.hp <= BOSS_PHASE2_HP_THRESHOLD) {
          this.enterPhaseTransition();
          return;
        }
        this.emitState(true);
      }
      if (this.burnTimer <= 0) {
        this.burnDps = 0;
        this.burnTickAccum = 0;
      }
    }
    if (this.poiseRegenDelay > 0) {
      this.poiseRegenDelay = Math.max(0, this.poiseRegenDelay - dt);
    } else if (this.poiseDamage > 0) {
      this.poiseDamage = Math.max(0, this.poiseDamage - dt * 14);
    }

    const effDt = this.frostSlowTimer > 0 && this.status === 'active' ? dt * this.frostSlowFactor : dt;
    this.stateTimer += effDt;
    const tNorm = THREE.MathUtils.clamp(this.stateTimer / Math.max(0.05, this.stateDuration), 0, 1);

    const dxToP = player.position.x - this.position.x;
    const dzToP = player.position.z - this.position.z;
    const distToP = Math.hypot(dxToP, dzToP);
    const yawToP = distToP > 0.05 ? Math.atan2(dxToP, dzToP) : this.yaw;

    // Subtle idle ambient ink wisps drifting from crown & hooves
    if (Math.random() < dt * (this.phase === 2 ? 9.5 : 5.5)) {
      this.spawnInkBurst(
        this.position.x + (Math.random() - 0.5) * 0.9,
        this.position.y + (this.mounted ? 2.6 : 1.9),
        this.position.z + (Math.random() - 0.5) * 0.9,
        1,
        0.55
      );
    }

    // =========================================================================
    // STATE MACHINE
    // =========================================================================
    switch (this.aiState) {
      case 'INTRO_EMERGE': {
        if (tNorm < 0.42) {
          // Rise majestically from swirling ink on North Terrace Altar
          const k = THREE.MathUtils.smootherstep(tNorm, 0, 0.42);
          this.position.set(BOSS_SPAWN_X, walkableSurfaceHeightAt(BOSS_SPAWN_X, BOSS_SPAWN_Z), BOSS_SPAWN_Z);
          this.horseBodyPivot.position.y = THREE.MathUtils.lerp(-0.9, 0, k);
          this.horseBodyPivot.rotation.x = THREE.MathUtils.lerp(0.18, 0, k);
        } else if (tNorm < 0.72) {
          // Heroic rearing silhouette against the Blood-Red Moon!
          const k = (tNorm - 0.42) / 0.3;
          const rear = Math.sin(k * Math.PI);
          this.horseBodyPivot.position.y = rear * 0.25;
          this.horseBodyPivot.rotation.x = -rear * 0.52;
        } else {
          // Thunder down the North Terrace steps onto the Boss Approach arena!
          const k = THREE.MathUtils.smootherstep(tNorm, 0.72, 1.0);
          const z = THREE.MathUtils.lerp(BOSS_SPAWN_Z, BOSS_INTRO_LAND_Z, k);
          this.position.set(0, walkableSurfaceHeightAt(0, z), z);
          this.horseBodyPivot.rotation.x = (1 - k) * 0.14;
          this.horseBodyPivot.position.y = Math.abs(Math.sin(k * Math.PI * 3)) * 0.14;
          this.walkPhase += dt * 16;
        }
        if (tNorm >= 1) {
          this.skipIntro();
        }
        break;
      }

      case 'PHASE_TRANSITION': {
        // Warhorse collapses & dissolves in dark ink; Skeletal King leaps onto foot!
        const collapseT = THREE.MathUtils.clamp(tNorm / 0.62, 0, 1);
        this.horseBodyPivot.position.y = -collapseT * 1.1;
        this.horseBodyPivot.rotation.z = collapseT * 0.45;
        this.horseGroup.scale.setScalar(Math.max(0.01, 1 - collapseT * 0.96));
        if (collapseT >= 1 && this.mounted) {
          this.mounted = false;
          this.horseGroup.visible = false;
          this.lockTarget.heightOffset = 1.95;
        }
        const kingDropT = THREE.MathUtils.smootherstep(tNorm, 0.25, 0.72);
        this.kingGroup.position.y = THREE.MathUtils.lerp(BOSS_KING_MOUNT_Y, 0, kingDropT);
        if (this.horseCollapseSpawned < 3 && tNorm > 0.2 + this.horseCollapseSpawned * 0.18) {
          this.horseCollapseSpawned++;
          this.spawnInkBurst(this.position.x, this.position.y + 1.0, this.position.z, 18, 4.4);
          this.spawnSparks(this.position.x, this.position.y + 1.2, this.position.z, 10, 5.0);
        }
        if (tNorm >= 1) {
          this.status = 'active';
          this.aiState = 'IDLE_CIRCLING';
          this.stateTimer = 0;
          this.actionCooldown = 0.65;
          this.emitState(true);
        }
        break;
      }

      case 'DEFEAT_DISSOLVE': {
        // Drop to knee, fade opacity smoothly into swirling ink & embers
        const kneelT = THREE.MathUtils.smootherstep(tNorm, 0, 0.45);
        this.kingGroup.position.y = (this.mounted ? BOSS_KING_MOUNT_Y : 0) - kneelT * 0.42;
        this.kingTorsoPivot.rotation.x = kneelT * 0.45;
        const opacity = Math.max(0, 1 - THREE.MathUtils.smootherstep(tNorm, 0.18, 1.0));
        this.setDissolveMode(true, opacity);
        if (this.defeatSpawned < 4 && tNorm > this.defeatSpawned * 0.22) {
          this.defeatSpawned++;
          this.spawnInkBurst(this.position.x, this.position.y + 1.3, this.position.z, 16, 3.6);
          this.spawnSparks(this.position.x, this.position.y + 1.5, this.position.z, 8, 3.8);
        }
        if (tNorm >= 1) {
          this.status = 'defeated';
          this.aiState = 'DEFEATED';
          this.group.visible = false;
          this.callbacks?.onAtmosphereBoost?.(0.15);
          this.callbacks?.onDefeated?.();
          this.emitState(true);
        }
        break;
      }

      case 'IDLE_CIRCLING':
      case 'APPROACH': {
        this.actionCooldown = Math.max(0, this.actionCooldown - dt);
        this.strafeFlipTimer -= dt;
        if (this.strafeFlipTimer <= 0) {
          this.strafeFlipTimer = 2.0 + Math.random() * 1.6;
          this.strafeDir = this.strafeDir === 1 ? -1 : 1;
        }
        const diff = wrapAngleDiff(yawToP, this.yaw);
        this.yaw += diff * (1 - Math.exp(-(this.phase === 1 ? 5.2 : 7.5) * dt));

        const preferred = this.phase === 1 ? 4.4 : 2.9;
        const speed = this.phase === 1 ? 4.2 : 5.4;
        if (distToP > preferred + 1.1) {
          this.velX = Math.sin(yawToP) * speed;
          this.velZ = Math.cos(yawToP) * speed;
          this.walkPhase += dt * (this.phase === 1 ? 9.5 : 11.0);
        } else {
          // Menacing sideways orbit
          const rightX = Math.cos(yawToP) * this.strafeDir;
          const rightZ = -Math.sin(yawToP) * this.strafeDir;
          const pull = distToP < preferred - 1.2 ? -1.4 : 0.4;
          this.velX = rightX * (this.phase === 1 ? 2.6 : 3.4) + Math.sin(yawToP) * pull;
          this.velZ = rightZ * (this.phase === 1 ? 2.6 : 3.4) + Math.cos(yawToP) * pull;
          this.walkPhase += dt * 7.0;
        }

        if (this.evaluateIncomingPlayerThreat(player, distToP, dt)) {
          break;
        }

        if (this.actionCooldown <= 0 && !player.isDead && player.combatActive) {
          // Selectively reposition via directional evade instead of attacking relentlessly
          if (this.evadeCooldown <= 0 && distToP < 4.6 && Math.random() < 0.28) {
            this.enterEvade(player.position.x, player.position.z);
          } else {
            this.pickNextAttack(distToP);
          }
        }
        break;
      }

      // -----------------------------------------------------------------------
      // PHASE 1: MOUNTED KING ATTACKS
      // -----------------------------------------------------------------------
      case 'P1_CHARGE_WINDUP': {
        this.velX = 0;
        this.velZ = 0;
        const diff = wrapAngleDiff(yawToP, this.yaw);
        this.yaw += diff * (1 - Math.exp(-8.0 * dt));
        this.chargeDirX = Math.sin(this.yaw);
        this.chargeDirZ = Math.cos(this.yaw);
        this.telegraphLaneMesh.visible = true;
        this.telegraphMat.opacity = 0.16 + 0.34 * tNorm;
        if (tNorm >= 1) {
          this.callbacks?.onAudio?.({ kind: 'boss_charge', intensity: 1.0 });
          this.startState('P1_CHARGE', 0.68);
        }
        break;
      }

      case 'P1_CHARGE': {
        this.telegraphLaneMesh.visible = false;
        const chargeSpeed = 15.8;
        this.velX = this.chargeDirX * chargeSpeed;
        this.velZ = this.chargeDirZ * chargeSpeed;
        this.walkPhase += dt * 22;
        if (Math.random() < dt * 24) {
          this.spawnInkBurst(this.position.x, this.position.y + 0.4, this.position.z, 1, 1.4);
        }
        if (tNorm >= 0.08 && tNorm <= 0.92) {
          this.checkBossAttackHitPlayer(player, {
            attackKind: 'forward_lunge',
            damage: 26,
            heavy: true,
            knockbackSpeed: 7.2,
            reach: 2.35,
            minForwardDot: -0.25,
            lateralHalfWidth: 1.25,
            parryStaggerDuration: 1.25,
          });
        }
        if (tNorm >= 1) {
          this.velX *= 0.25;
          this.velZ *= 0.25;
          this.startState('P1_CHARGE_RECOVER', 0.98);
        }
        break;
      }

      case 'P1_CHARGE_RECOVER': {
        this.velX *= Math.max(0, 1 - dt * 6);
        this.velZ *= Math.max(0, 1 - dt * 6);
        if (tNorm >= 1) {
          this.actionCooldown = 0.9;
          this.startState('IDLE_CIRCLING', 1.2);
        }
        break;
      }

      case 'P1_SWEEP_WINDUP': {
        this.velX = 0;
        this.velZ = 0;
        const diff = wrapAngleDiff(yawToP, this.yaw);
        this.yaw += diff * (1 - Math.exp(-6.5 * dt));
        this.telegraphArcMesh.visible = true;
        this.telegraphMat.opacity = 0.16 + 0.34 * tNorm;
        if (tNorm >= 1) {
          this.callbacks?.onAudio?.({ kind: 'enemy_attack', intensity: 1.0 });
          this.startState('P1_SWEEP', 0.32);
        }
        break;
      }

      case 'P1_SWEEP': {
        this.velX = Math.sin(this.yaw) * 3.8;
        this.velZ = Math.cos(this.yaw) * 3.8;
        if (tNorm >= 0.16 && tNorm <= 0.74) {
          this.checkBossAttackHitPlayer(player, {
            attackKind: 'horizontal_slash',
            damage: 22,
            heavy: true,
            knockbackSpeed: 5.8,
            reach: 4.35,
            minForwardDot: 0.16,
            parryStaggerDuration: 1.5,
          });
        }
        if (tNorm >= 1) {
          this.velX = 0;
          this.velZ = 0;
          this.startState('P1_SWEEP_RECOVER', 0.82);
        }
        break;
      }

      case 'P1_SWEEP_RECOVER': {
        this.velX = 0;
        this.velZ = 0;
        if (tNorm >= 1) {
          this.actionCooldown = 0.85;
          this.startState('IDLE_CIRCLING', 1.2);
        }
        break;
      }

      case 'P1_IMPACT_WINDUP': {
        this.velX = 0;
        this.velZ = 0;
        const diff = wrapAngleDiff(yawToP, this.yaw);
        this.yaw += diff * (1 - Math.exp(-4.0 * dt));
        this.telegraphCircleMesh.visible = true;
        this.telegraphCircleMesh.scale.setScalar(0.65 + 0.35 * tNorm);
        this.telegraphMat.opacity = 0.14 + 0.36 * tNorm;
        if (tNorm >= 1) {
          this.callbacks?.onAudio?.({ kind: 'boss_slam', intensity: 1.0 });
          this.callbacks?.onCameraImpulse?.(0.068);
          this.triggerShockwave(
            this.position.x + Math.sin(this.yaw) * 0.6,
            this.position.y,
            this.position.z + Math.cos(this.yaw) * 0.6,
            5.6,
            0.72
          );
          this.spawnInkBurst(this.position.x, this.position.y + 0.35, this.position.z, 18, 4.2);
          this.spawnSparks(this.position.x, this.position.y + 0.5, this.position.z, 12, 5.2);
          this.startState('P1_IMPACT', 0.32);
        }
        break;
      }

      case 'P1_IMPACT': {
        this.velX = 0;
        this.velZ = 0;
        if (tNorm <= 0.55) {
          this.checkBossAttackHitPlayer(player, {
            attackKind: 'heavy_overhead',
            damage: 28,
            heavy: true,
            knockbackSpeed: 7.8,
            reach: 5.35,
            minForwardDot: -1.0, // Full expanding ground shockwave around impact!
            unblockable: true,
          });
        }
        if (tNorm >= 1) {
          this.startState('P1_IMPACT_RECOVER', 1.1);
        }
        break;
      }

      case 'P1_IMPACT_RECOVER': {
        this.velX = 0;
        this.velZ = 0;
        if (tNorm >= 1) {
          this.actionCooldown = 0.95;
          this.startState('IDLE_CIRCLING', 1.2);
        }
        break;
      }

      // -----------------------------------------------------------------------
      // PHASE 2: THE FALLEN KING ATTACKS
      // -----------------------------------------------------------------------
      case 'P2_COMBO_1_WINDUP':
      case 'P2_COMBO_2_WINDUP':
      case 'P2_COMBO_3_WINDUP': {
        this.velX = 0;
        this.velZ = 0;
        const diff = wrapAngleDiff(yawToP, this.yaw);
        this.yaw += diff * (1 - Math.exp(-8.5 * dt));
        this.telegraphArcMesh.visible = true;
        this.telegraphMat.opacity = 0.16 + 0.34 * tNorm;
        if (tNorm >= 1) {
          this.callbacks?.onAudio?.({ kind: 'enemy_attack', intensity: 1.0 });
          const next =
            this.aiState === 'P2_COMBO_1_WINDUP'
              ? 'P2_COMBO_1'
              : this.aiState === 'P2_COMBO_2_WINDUP'
                ? 'P2_COMBO_2'
                : 'P2_COMBO_3';
          this.startState(next, next === 'P2_COMBO_3' ? 0.3 : 0.24);
        }
        break;
      }

      case 'P2_COMBO_1':
      case 'P2_COMBO_2':
      case 'P2_COMBO_3': {
        const isFinal = this.aiState === 'P2_COMBO_3';
        this.velX = Math.sin(this.yaw) * (isFinal ? 6.4 : 4.8);
        this.velZ = Math.cos(this.yaw) * (isFinal ? 6.4 : 4.8);
        if (tNorm >= 0.14 && tNorm <= 0.78) {
          this.checkBossAttackHitPlayer(player, {
            attackKind: isFinal ? 'heavy_overhead' : 'horizontal_slash',
            damage: isFinal ? 24 : this.aiState === 'P2_COMBO_2' ? 18 : 16,
            heavy: isFinal,
            knockbackSpeed: isFinal ? 6.2 : 3.8,
            reach: isFinal ? 4.1 : 3.65,
            minForwardDot: isFinal ? 0.3 : 0.2,
            parryStaggerDuration: isFinal ? 1.65 : 1.35,
          });
        }
        if (tNorm >= 1) {
          if (this.aiState === 'P2_COMBO_1') {
            this.startState('P2_COMBO_2_WINDUP', 0.34);
          } else if (this.aiState === 'P2_COMBO_2') {
            this.startState('P2_COMBO_3_WINDUP', 0.5);
          } else {
            this.callbacks?.onCameraImpulse?.(0.036);
            this.spawnSparks(
              this.position.x + Math.sin(this.yaw) * 1.4,
              this.position.y + 0.3,
              this.position.z + Math.cos(this.yaw) * 1.4,
              10,
              4.4
            );
            this.startState('P2_COMBO_RECOVER', 0.96);
          }
        }
        break;
      }

      case 'P2_COMBO_RECOVER': {
        this.velX = 0;
        this.velZ = 0;
        if (tNorm >= 1) {
          this.actionCooldown = 0.72;
          this.startState('IDLE_CIRCLING', 1.0);
        }
        break;
      }

      case 'P2_EXECUTION_WINDUP': {
        this.velX = 0;
        this.velZ = 0;
        const diff = wrapAngleDiff(yawToP, this.yaw);
        this.yaw += diff * (1 - Math.exp(-5.0 * dt));
        this.telegraphExecMesh.visible = true;
        this.telegraphMat.opacity = 0.2 + 0.42 * tNorm;
        if (tNorm >= 1) {
          this.callbacks?.onAudio?.({ kind: 'boss_slam', intensity: 1.0 });
          this.startState('P2_EXECUTION', 0.28);
        }
        break;
      }

      case 'P2_EXECUTION': {
        this.velX = Math.sin(this.yaw) * 8.4;
        this.velZ = Math.cos(this.yaw) * 8.4;
        if (!this.attackAudioFired && tNorm >= 0.45) {
          this.attackAudioFired = true;
          this.callbacks?.onCameraImpulse?.(0.072);
          this.triggerShockwave(
            this.position.x + Math.sin(this.yaw) * 2.1,
            this.position.y,
            this.position.z + Math.cos(this.yaw) * 2.1,
            4.2,
            0.62
          );
          this.spawnInkBurst(
            this.position.x + Math.sin(this.yaw) * 2.1,
            this.position.y + 0.4,
            this.position.z + Math.cos(this.yaw) * 2.1,
            16,
            4.8
          );
        }
        if (tNorm >= 0.16 && tNorm <= 0.78) {
          this.checkBossAttackHitPlayer(player, {
            attackKind: 'heavy_overhead',
            damage: 34,
            heavy: true,
            knockbackSpeed: 8.2,
            reach: 4.55,
            minForwardDot: 0.42,
            lateralHalfWidth: 1.25,
            parryStaggerDuration: 1.75,
          });
        }
        if (tNorm >= 1) {
          this.velX = 0;
          this.velZ = 0;
          this.startState('P2_EXECUTION_RECOVER', 1.28);
        }
        break;
      }

      case 'P2_EXECUTION_RECOVER': {
        this.velX = 0;
        this.velZ = 0;
        if (tNorm >= 1) {
          this.actionCooldown = 0.8;
          this.startState('IDLE_CIRCLING', 1.0);
        }
        break;
      }

      case 'P2_PURSUIT_WINDUP': {
        this.velX = 0;
        this.velZ = 0;
        this.yaw += wrapAngleDiff(yawToP, this.yaw) * (1 - Math.exp(-10 * dt));
        if (!this.attackAudioFired) {
          this.attackAudioFired = true;
          this.spawnInkBurst(this.position.x, this.position.y + 1.2, this.position.z, 12, 3.0);
        }
        if (tNorm >= 1) {
          this.callbacks?.onAudio?.({ kind: 'shadow_dash', intensity: 1.0 });
          this.chargeDirX = Math.sin(this.yaw);
          this.chargeDirZ = Math.cos(this.yaw);
          this.startState('P2_PURSUIT_DASH', 0.34);
        }
        break;
      }

      case 'P2_PURSUIT_DASH': {
        // Stop cleanly 2.6m ahead of player so follow-up slash stays readable & fair
        if (distToP > 2.6) {
          this.velX = this.chargeDirX * 18.0;
          this.velZ = this.chargeDirZ * 18.0;
        } else {
          this.velX = 0;
          this.velZ = 0;
        }
        if (Math.random() < dt * 28) {
          this.spawnInkBurst(this.position.x, this.position.y + 1.1, this.position.z, 1, 1.5);
        }
        if (tNorm >= 1) {
          this.velX = 0;
          this.velZ = 0;
          this.startState('P2_COMBO_1_WINDUP', 0.36);
        }
        break;
      }

      case 'BLOCK': {
        this.velX *= Math.max(0, 1 - dt * 10);
        this.velZ *= Math.max(0, 1 - dt * 10);
        this.yaw += wrapAngleDiff(yawToP, this.yaw) * (1 - Math.exp(-10 * dt));
        if (tNorm >= 1) {
          if (this.pendingCounterAfterDefense) {
            this.pendingCounterAfterDefense = false;
            this.launchCounterAttack();
          } else {
            this.startState('BLOCK_RECOVER', 0.26);
          }
        }
        break;
      }

      case 'BLOCK_RECOVER': {
        this.velX *= Math.max(0, 1 - dt * 8);
        this.velZ *= Math.max(0, 1 - dt * 8);
        if (tNorm >= 1) {
          this.actionCooldown = this.phase === 1 ? 0.52 : 0.4;
          this.startState('IDLE_CIRCLING', 0.75);
        }
        break;
      }

      case 'PARRY_STANCE': {
        this.velX = 0;
        this.velZ = 0;
        this.yaw += wrapAngleDiff(yawToP, this.yaw) * (1 - Math.exp(-11 * dt));
        if (tNorm >= 1) {
          // Missed parry enters a deliberate, fair punish window
          this.startState('PARRY_RECOVER', 0.55);
        }
        break;
      }

      case 'PARRY_RECOVER': {
        this.velX = 0;
        this.velZ = 0;
        if (tNorm >= 1) {
          this.actionCooldown = this.phase === 1 ? 0.58 : 0.44;
          this.startState('IDLE_CIRCLING', 0.8);
        }
        break;
      }

      case 'EVADE': {
        // Smooth accel/decel bell curve producing meaningful ~3.8-4.8m (mounted) / ~3.4-4.2m (on-foot) escape
        const env = Math.pow(Math.sin(tNorm * Math.PI), 0.72);
        const peakSpeed = this.phase === 1 ? 13.8 : 14.8;
        this.velX = this.evadeDirX * peakSpeed * env;
        this.velZ = this.evadeDirZ * peakSpeed * env;
        // Keep facing toward the player so the King stays threatening & readable during sidestep
        this.yaw += wrapAngleDiff(yawToP, this.yaw) * (1 - Math.exp(-9.5 * dt));
        this.walkPhase += dt * (this.phase === 1 ? 20 : 18);
        if (Math.random() < dt * 26) {
          this.spawnInkBurst(this.position.x, this.position.y + (this.mounted ? 1.1 : 0.9), this.position.z, 1, 1.8);
        }
        if (tNorm >= 1) {
          this.velX = 0;
          this.velZ = 0;
          if (this.pendingCounterAfterDefense) {
            this.pendingCounterAfterDefense = false;
            this.launchCounterAttack();
          } else {
            this.actionCooldown = this.phase === 1 ? 0.65 : 0.5;
            this.startState('IDLE_CIRCLING', 0.85);
          }
        }
        break;
      }

      case 'STAGGER': {
        this.velX = 0;
        this.velZ = 0;
        if (tNorm >= 1) {
          // Smart anti-spam response after recovering from heavy combo pressure
          if (this.recentHitsTaken >= 2.2 && !player.isDead && player.combatActive) {
            if (this.evadeCooldown <= 0 && Math.random() < 0.48) {
              this.enterEvade(player.position.x, player.position.z);
              break;
            }
            if (this.defenseCooldown <= 0 && Math.random() < 0.42) {
              this.enterBlock();
              break;
            }
          }
          this.actionCooldown = 0.5;
          this.startState('IDLE_CIRCLING', 0.9);
        }
        break;
      }
    }

    // Move boss & strictly clamp inside arena + resolve architectural collisions
    if (this.status === 'active') {
      const moveScale = this.frostSlowTimer > 0 && this.aiState !== 'EVADE' ? this.frostSlowFactor : 1.0;
      this.position.x += this.velX * moveScale * dt;
      this.position.z += this.velZ * moveScale * dt;
      const bossRadius = this.mounted ? BOSS_MOUNTED_RADIUS : BOSS_FOOT_RADIUS;
      resolvePlayerCollisions(this.position, bossRadius, BOSS_FOOT_HEIGHT, this.colliders);
      clampBossToArena(this.position);
      this.position.y = walkableSurfaceHeightAt(this.position.x, this.position.z);
    }

    // Emissive visual feedback: hit flash / frost slow / burn / crimson telegraph / glowing blade
    const isWindup =
      this.aiState === 'P1_CHARGE_WINDUP' ||
      this.aiState === 'P1_SWEEP_WINDUP' ||
      this.aiState === 'P1_IMPACT_WINDUP' ||
      this.aiState === 'P2_COMBO_1_WINDUP' ||
      this.aiState === 'P2_COMBO_2_WINDUP' ||
      this.aiState === 'P2_COMBO_3_WINDUP' ||
      this.aiState === 'P2_EXECUTION_WINDUP';
    if (this.hitFlashTimer > 0) {
      if (this.lastVisualKey !== 'hit') {
        this.royalArmorMat.emissive.copy(_hitEmissive);
        this.royalArmorMat.emissiveIntensity = 1.4;
        this.lastVisualKey = 'hit';
      }
    } else if (isWindup) {
      this.royalArmorMat.emissive.copy(_telegraphEmissive);
      this.royalArmorMat.emissiveIntensity = 0.45 + 0.55 * tNorm;
      if (this.lastVisualKey !== 'windup') {
        this.inkBladeMat.emissive.copy(_hotBladeEmissive);
        this.inkBladeMat.emissiveIntensity = 1.65;
        this.bladeAuraMat.opacity = 0.78;
        this.lastVisualKey = 'windup';
      }
    } else if (this.aiState === 'PARRY_STANCE') {
      this.royalArmorMat.emissive.copy(_parryArmorEmissive);
      this.royalArmorMat.emissiveIntensity = 0.72 + 0.35 * Math.sin(elapsed * 26);
      if (this.lastVisualKey !== 'parry') {
        this.inkBladeMat.emissive.copy(_parryBladeAura);
        this.inkBladeMat.emissiveIntensity = 1.85;
        this.bladeAuraMat.opacity = 0.88;
        this.lastVisualKey = 'parry';
      }
    } else if (this.aiState === 'BLOCK') {
      if (this.lastVisualKey !== 'block') {
        this.royalArmorMat.emissive.copy(_blockArmorEmissive);
        this.royalArmorMat.emissiveIntensity = 0.65;
        this.inkBladeMat.emissive.copy(_blockBladeAura);
        this.inkBladeMat.emissiveIntensity = 1.45;
        this.bladeAuraMat.opacity = 0.72;
        this.lastVisualKey = 'block';
      }
    } else if (this.frostSlowTimer > 0) {
      if (this.lastVisualKey !== 'frost') {
        this.royalArmorMat.emissive.copy(_frostArmorEmissive);
        this.royalArmorMat.emissiveIntensity = 0.62;
        this.lastVisualKey = 'frost';
      }
    } else if (this.burnTimer > 0) {
      this.royalArmorMat.emissive.copy(_burnArmorEmissive);
      this.royalArmorMat.emissiveIntensity = 0.48 + Math.sin(elapsed * 16) * 0.16;
      this.lastVisualKey = 'burn';
    } else {
      const baseKey = this.phase === 2 ? 'base2' : 'base1';
      if (this.lastVisualKey !== baseKey) {
        this.royalArmorMat.emissive.copy(_baseArmorEmissive);
        this.royalArmorMat.emissiveIntensity = this.phase === 2 ? 0.55 : 0.32;
        this.inkBladeMat.emissive.copy(this.phase === 2 ? _hotBladeEmissive : _baseBladeEmissive);
        this.inkBladeMat.emissiveIntensity = this.phase === 2 ? 1.3 : 0.88;
        this.bladeAuraMat.opacity = this.phase === 2 ? 0.62 : 0.38;
        this.lastVisualKey = baseKey;
      }
    }

    // Procedural animation update for warhorse + Skeletal King + cape + naginata
    this.updatePoseAnimation(dt, elapsed, tNorm);
    this.syncTransforms();
  }

  private updatePoseAnimation(_dt: number, elapsed: number, tNorm: number): void {
    const breath = Math.sin(elapsed * 2.2) * 0.035;
    const speedMag = Math.hypot(this.velX, this.velZ);

    // Tattered royal mantle organic wind wave
    this.kingCapePivot.rotation.x = 0.14 + Math.min(0.68, speedMag * 0.055) + Math.sin(elapsed * 4.2) * 0.09;
    this.kingCapePivot.rotation.z = Math.sin(elapsed * 2.9) * 0.06;

    if (this.mounted && this.horseGroup.visible) {
      // Warhorse gallop / trot leg articulation
      const strideAmp = THREE.MathUtils.clamp(speedMag / 7.0, 0.06, 0.68);
      const p = this.walkPhase;
      this.horseLegFL.rotation.x = Math.sin(p) * strideAmp;
      this.horseLegFR.rotation.x = Math.sin(p + 0.65) * strideAmp;
      this.horseLegBL.rotation.x = Math.sin(p + Math.PI) * strideAmp;
      this.horseLegBR.rotation.x = Math.sin(p + Math.PI + 0.65) * strideAmp;
      this.horseTailPivot.rotation.x = 0.18 + Math.sin(elapsed * 4.8) * 0.14;

      if (this.aiState === 'P1_CHARGE_WINDUP') {
        this.horseNeckPivot.rotation.x = 0.56 * tNorm; // Lowers horned skull ominously!
        this.horseBodyPivot.rotation.x = 0.12 * tNorm;
      } else if (this.aiState === 'P1_CHARGE') {
        this.horseNeckPivot.rotation.x = 0.62;
        this.horseBodyPivot.rotation.x = 0.16;
      } else if (this.aiState === 'P1_IMPACT_WINDUP') {
        const rear = THREE.MathUtils.smootherstep(tNorm, 0, 0.85);
        this.horseBodyPivot.rotation.x = -rear * 0.6;
        this.horseBodyPivot.position.y = rear * 0.34;
        this.horseNeckPivot.rotation.x = -rear * 0.25;
      } else if (this.aiState === 'P1_IMPACT') {
        this.horseBodyPivot.rotation.x = (1 - tNorm) * 0.22;
        this.horseBodyPivot.position.y = 0;
        this.horseNeckPivot.rotation.x = 0.25;
      } else if (this.aiState === 'EVADE') {
        // Dynamic lateral leap & lean during mounted evasion
        const leapArc = Math.sin(tNorm * Math.PI);
        const sideDot = this.evadeDirX * Math.cos(this.yaw) - this.evadeDirZ * Math.sin(this.yaw);
        this.horseBodyPivot.rotation.z = THREE.MathUtils.lerp(this.horseBodyPivot.rotation.z, -sideDot * 0.28 * leapArc, 0.32);
        this.horseBodyPivot.rotation.x = THREE.MathUtils.lerp(this.horseBodyPivot.rotation.x, -0.14 * leapArc, 0.25);
        this.horseBodyPivot.position.y = leapArc * 0.38;
        this.horseNeckPivot.rotation.x = 0.32 * leapArc;
      } else if (this.aiState !== 'INTRO_EMERGE' && this.aiState !== 'PHASE_TRANSITION') {
        this.horseBodyPivot.rotation.x = THREE.MathUtils.lerp(this.horseBodyPivot.rotation.x, 0, 0.18);
        this.horseBodyPivot.rotation.z = THREE.MathUtils.lerp(this.horseBodyPivot.rotation.z, 0, 0.2);
        this.horseBodyPivot.position.y = Math.abs(Math.sin(p)) * strideAmp * 0.14;
        this.horseNeckPivot.rotation.x = Math.sin(elapsed * 2.1) * 0.08 + (speedMag > 2 ? 0.22 : 0);
      }

      // Seated riding pose for king legs
      this.kingLeftLeg.rotation.set(-0.42, 0, -0.45);
      this.kingRightLeg.rotation.set(-0.42, 0, 0.45);
      this.kingGroup.position.set(0, BOSS_KING_MOUNT_Y + this.horseBodyPivot.position.y * 0.9, -0.06);
      this.kingGroup.rotation.x = this.horseBodyPivot.rotation.x * 0.65;
    } else if (this.status !== 'defeating' && this.status !== 'transition') {
      // Phase 2 grounded regal stride (with shadow-step lean & leap arc during EVADE!)
      let evadeLiftY = 0;
      if (this.aiState === 'EVADE') {
        const leapArc = Math.sin(tNorm * Math.PI);
        const sideDot = this.evadeDirX * Math.cos(this.yaw) - this.evadeDirZ * Math.sin(this.yaw);
        this.kingTorsoPivot.rotation.z = -sideDot * 0.34 * leapArc;
        evadeLiftY = leapArc * 0.22;
      } else {
        this.kingTorsoPivot.rotation.z = THREE.MathUtils.lerp(this.kingTorsoPivot.rotation.z, 0, 0.2);
      }
      const stride = THREE.MathUtils.clamp(speedMag / 5.2, 0.0, 0.58);
      this.kingLeftLeg.rotation.set(Math.sin(this.walkPhase) * stride, 0, -0.06);
      this.kingRightLeg.rotation.set(-Math.sin(this.walkPhase) * stride, 0, 0.06);
      this.kingGroup.position.set(0, evadeLiftY + Math.abs(Math.sin(this.walkPhase)) * stride * 0.08, 0);
      this.kingGroup.rotation.x = 0;
    }

    // Upper body & naginata weapon combat choreography
    if (this.aiState === 'STAGGER') {
      this.kingTorsoPivot.rotation.set(-0.28, 0, 0.12);
      this.kingRightArm.rotation.set(-0.35, -0.35, 0.42);
      this.kingLeftArm.rotation.set(-0.4, 0.25, -0.35);
      this.kingHeadPivot.rotation.set(-0.2, 0.15, 0);
    } else if (this.aiState === 'BLOCK') {
      // High horizontal naginata cross-guard stance
      this.kingTorsoPivot.rotation.set(0.14, -0.38, 0);
      this.kingRightArm.rotation.set(-1.18, 0.62, 0.32);
      this.kingLeftArm.rotation.set(-1.02, -0.58, -0.34);
      this.kingHeadPivot.rotation.set(0.08, 0.28, 0);
    } else if (this.aiState === 'PARRY_STANCE') {
      // Sharp diagonal deflect stance with golden aura glint
      this.kingTorsoPivot.rotation.set(0.08, 0.48, -0.06);
      this.kingRightArm.rotation.set(-1.55, -0.78, -0.24);
      this.kingLeftArm.rotation.set(-0.85, 0.52, -0.28);
      this.kingHeadPivot.rotation.set(-0.04, -0.34, 0);
    } else if (this.aiState === 'BLOCK_RECOVER' || this.aiState === 'PARRY_RECOVER') {
      // Wide open punish window silhouette
      this.kingTorsoPivot.rotation.set(0.18, 0.22, 0.08);
      this.kingRightArm.rotation.set(-0.28, 0.26, 0.52);
      this.kingLeftArm.rotation.set(-0.25, -0.22, -0.45);
      this.kingHeadPivot.rotation.set(0.12, -0.1, 0);
    } else if (this.aiState === 'P1_SWEEP_WINDUP' || this.aiState === 'P2_COMBO_1_WINDUP') {
      this.kingTorsoPivot.rotation.set(0.08, -0.78 * tNorm, 0);
      this.kingRightArm.rotation.set(-1.35 * tNorm, -0.55 * tNorm, 0.28);
      this.kingLeftArm.rotation.set(-0.45, 0.35, -0.2);
    } else if (this.aiState === 'P1_SWEEP' || this.aiState === 'P2_COMBO_1') {
      this.kingTorsoPivot.rotation.set(0.16, THREE.MathUtils.lerp(-0.78, 0.92, tNorm), 0);
      this.kingRightArm.rotation.set(THREE.MathUtils.lerp(-1.35, 0.2, tNorm), THREE.MathUtils.lerp(-0.55, 0.85, tNorm), 0.18);
    } else if (this.aiState === 'P2_COMBO_2_WINDUP') {
      this.kingTorsoPivot.rotation.set(0.06, 0.8 * tNorm, 0);
      this.kingRightArm.rotation.set(-0.85 * tNorm, 0.72 * tNorm, 0.2);
    } else if (this.aiState === 'P2_COMBO_2') {
      this.kingTorsoPivot.rotation.set(0.12, THREE.MathUtils.lerp(0.8, -0.85, tNorm), 0);
      this.kingRightArm.rotation.set(THREE.MathUtils.lerp(-0.85, -0.2, tNorm), THREE.MathUtils.lerp(0.72, -0.8, tNorm), 0.18);
    } else if (
      this.aiState === 'P1_IMPACT_WINDUP' ||
      this.aiState === 'P2_COMBO_3_WINDUP' ||
      this.aiState === 'P2_EXECUTION_WINDUP'
    ) {
      this.kingTorsoPivot.rotation.set(-0.22 * tNorm, 0.12, 0);
      this.kingRightArm.rotation.set(-2.35 * tNorm, 0.1, 0.14);
      this.kingLeftArm.rotation.set(-1.9 * tNorm, -0.2, -0.15);
    } else if (this.aiState === 'P2_COMBO_3' || this.aiState === 'P2_EXECUTION') {
      const slam = THREE.MathUtils.smootherstep(tNorm, 0, 0.55);
      this.kingTorsoPivot.rotation.set(0.38 * slam, 0, 0);
      this.kingRightArm.rotation.set(THREE.MathUtils.lerp(-2.35, 0.48, slam), 0.05, 0.06);
      this.kingLeftArm.rotation.set(THREE.MathUtils.lerp(-1.9, 0.3, slam), 0, -0.1);
    } else if (this.aiState !== 'DEFEAT_DISSOLVE') {
      // Regal idle poise
      this.kingTorsoPivot.rotation.set(0.06 + breath, Math.sin(elapsed * 1.1) * 0.05, 0);
      this.kingRightArm.rotation.set(-0.62 + breath * 1.4, -0.16, 0.14);
      this.kingLeftArm.rotation.set(-0.55 + breath, 0.18, -0.14);
      this.kingHeadPivot.rotation.set(breath * 0.8, Math.sin(elapsed * 0.9) * 0.08, 0);
    }
  }

  private updateShockwave(dt: number): void {
    if (!this.shockwaveActive) return;
    this.shockwaveAge += dt;
    const t = this.shockwaveAge / Math.max(0.05, this.shockwaveDuration);
    if (t >= 1) {
      this.shockwaveActive = false;
      this.shockwaveMesh.visible = false;
      return;
    }
    const radius = THREE.MathUtils.lerp(0.6, this.shockwaveMaxRadius, Math.pow(t, 0.62));
    this.shockwaveMesh.scale.setScalar(radius);
    this.shockwaveMat.opacity = (1 - t) * 0.86;
  }

  private updateParticles(dt: number): void {
    let activeCount = 0;
    let dirtyWisps = false;
    for (let i = 0; i < this.wisps.length; i++) {
      const w = this.wisps[i];
      if (!w.active) continue;
      dirtyWisps = true;
      w.age += dt;
      if (w.age >= w.lifetime) {
        w.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.wispInst.setMatrixAt(i, _dummy.matrix);
      } else {
        activeCount++;
        const t = w.age / w.lifetime;
        w.pos.addScaledVector(w.vel, dt);
        w.vel.multiplyScalar(Math.max(0, 1 - dt * 1.4));
        const s = w.scale * (0.7 + t * 0.9) * (1 - t);
        _dummy.position.copy(w.pos);
        _dummy.rotation.set(w.age * 1.8, w.age * 2.4, 0);
        _dummy.scale.setScalar(Math.max(0.001, s));
        _dummy.updateMatrix();
        this.wispInst.setMatrixAt(i, _dummy.matrix);
      }
    }
    if (dirtyWisps) this.wispInst.instanceMatrix.needsUpdate = true;

    let dirtySparks = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      dirtySparks = true;
      s.age += dt;
      if (s.age >= s.lifetime) {
        s.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.sparkInst.setMatrixAt(i, _dummy.matrix);
      } else {
        activeCount++;
        const t = s.age / s.lifetime;
        s.pos.addScaledVector(s.vel, dt);
        s.vel.y -= 9.8 * dt;
        _tmpPos.copy(s.pos).add(s.vel);
        _dummy.position.copy(s.pos);
        _dummy.lookAt(_tmpPos);
        _dummy.scale.set(s.scale * (1 - t * 0.7), s.scale * (1 - t * 0.7), s.scale * (1.2 - t * 0.5));
        _dummy.updateMatrix();
        this.sparkInst.setMatrixAt(i, _dummy.matrix);
      }
    }
    if (dirtySparks) this.sparkInst.instanceMatrix.needsUpdate = true;
    this.activeParticleCount = activeCount;
  }

  private syncTransforms(): void {
    this.bossRoot.position.copy(this.position);
    this.bossRoot.rotation.y = this.yaw;

    this.shadowMesh.position.set(this.position.x, this.position.y + 0.036, this.position.z);
    this.shadowMesh.rotation.y = this.yaw;
    this.shadowMesh.scale.set(this.mounted ? 1.0 : 0.72, 1.0, this.mounted ? 1.48 : 0.72);

    this.lockTarget.position.copy(this.position);
  }

  private emitState(force: boolean): void {
    const snap = this.getSnapshot();
    const sig = `${snap.status}|${snap.phase}|${snap.hp}|${snap.mounted ? 1 : 0}|${snap.isStaggered ? 1 : 0}|${snap.bannerText ?? ''}`;
    if (!force && sig === this.lastEmittedSig) return;
    this.lastEmittedSig = sig;
    this.callbacks?.onStateChange?.(snap);
  }

  public dispose(): void {
    this.shadowMat.alphaMap?.dispose();
    this.bossTextures.forEach((t) => t.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.allMaterials.forEach((m) => m.dispose());
  }
}
