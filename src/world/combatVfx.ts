import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type InkTrailStyle = 'normal' | 'heavy' | 'dash';

interface TrailSample {
  base: THREE.Vector3;
  tip: THREE.Vector3;
  age: number;
  lifetime: number;
  widthScale: number;
  crimsonMix: number;
  styleCode: number;
  speedNorm: number;
  strokeId: number;
}

interface InkBlobParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseScale: number;
  rotZ: number;
  spin: number;
}

interface InkFragmentParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseScale: number;
  rotZ: number;
  spin: number;
  driftPhase: number;
}

interface CrimsonSpikeParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

interface DashAfterimage {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  crimsonBoost: number;
  scaleY: number;
}

interface ClashSparkParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

interface ClashFlashBillboard {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  maxScale: number;
  rotZ: number;
}

interface ShadowStreakParticle {
  active: boolean;
  age: number;
  lifetime: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

interface GroundInkDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  lifetime: number;
  maxScale: number;
}

export interface CombatVfxMetrics {
  primaryTrailSamples: number;
  secondaryTrailSamples: number;
  activeInkBlobs: number;
  activeInkFragments: number;
  activeCrimsonSpikes: number;
  activeAfterimages: number;
  activeGroundDecals: number;
  activeClashSparks: number;
  activeClashFlashes: number;
  activeShadowStreaks: number;
}

const MAX_TRAIL_SLICES = 56;
const MAX_SECONDARY_SLICES = 44;
const DEFAULT_TRAIL_LIFETIME = 0.34;
const MAX_INK_BLOBS = 56;
const MAX_INK_FRAGMENTS = 56;
const MAX_CRIMSON_SPIKES = 32;
const MAX_AFTERIMAGES = 6;
const MAX_GROUND_DECALS = 8;
const MAX_CLASH_SPARKS = 28;
const MAX_CLASH_FLASHES = 4;
const MAX_SHADOW_STREAKS = 24;
const MAX_EVASION_SWEEPS = 4;

// Reusable scratch math (zero per-frame GC allocations)
const _dir = new THREE.Vector3();
const _midBase = new THREE.Vector3();
const _midTip = new THREE.Vector3();
const _extTip = new THREE.Vector3();
const _extBase = new THREE.Vector3();
const _secBase = new THREE.Vector3();
const _secTip = new THREE.Vector3();
const _bladeVec = new THREE.Vector3();
const _prevTip = new THREE.Vector3();
const _sweepVel = new THREE.Vector3();
const _sweepNormal = new THREE.Vector3();
const _groundPos = new THREE.Vector3();
const _taperBase = new THREE.Vector3();
const _taperTip = new THREE.Vector3();
const _sideAxis = new THREE.Vector3();
const _upAxis = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _camQuat = new THREE.Quaternion();
const _rotZQuat = new THREE.Quaternion();
const _axisZ = new THREE.Vector3(0, 0, 1);

function styleToCode(style: InkTrailStyle): number {
  if (style === 'heavy') return 1.0;
  if (style === 'dash') return 2.0;
  return 0.0;
}

/**
 * Generates a tileable 128x128 periodic sumi-e fude bristle & kasure DataTexture:
 * - R: anisotropic lengthwise fine bristle striations
 * - G: medium dry-brush kasure hair splits
 * - B: organic low-frequency ink-wash density ripple
 * Replaces 5 per-pixel 2D procedural noise evaluations in the ribbon fragment shader
 * with 2 fast hardware-filtered texture fetches (much faster on integrated GPUs).
 */
function createSumiBrushNoiseTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);

  const hash2 = (ix: number, iy: number, px: number, py: number, seed: number): number => {
    const wx = ((ix % px) + px) % px;
    const wy = ((iy % py) + py) % py;
    let h = Math.sin(wx * 127.1 + wy * 311.7 + seed * 74.7) * 43758.5453123;
    h = h - Math.floor(h);
    return h;
  };

  const tileNoise = (u: number, v: number, px: number, py: number, seed: number): number => {
    const fx = u * px;
    const fy = v * py;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = hash2(ix, iy, px, py, seed);
    const b = hash2(ix + 1, iy, px, py, seed);
    const c = hash2(ix, iy + 1, px, py, seed);
    const d = hash2(ix + 1, iy + 1, px, py, seed);
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // R: fine lengthwise fude bristles (high frequency across u, stretched along v)
      const fine =
        0.58 * tileNoise(u, v, 32, 4, 1.3) +
        0.42 * tileNoise(u, v, 64, 8, 5.7);
      // G: medium kasure split bands
      const kasure =
        0.62 * tileNoise(u, v, 14, 3, 11.1) +
        0.38 * tileNoise(u, v, 28, 6, 19.4);
      // B: macro ink wash ripple
      const macro =
        0.7 * tileNoise(u, v, 6, 4, 29.2) +
        0.3 * tileNoise(u, v, 12, 8, 41.8);

      const idx = (y * size + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round(fine * 255)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(kasure * 255)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(macro * 255)));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an authentic ragged matte sumi-e ink droplet texture with delicate smoky ink-wash
 * feathering and tiny satellite splatters (no glowing white halo or neon ring).
 */
function createInkBlotTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  // Subtle diluted smoky ash wash so matte black droplets separate cleanly against dark stone
  const washGrad = ctx.createRadialGradient(cx, cy, size * 0.14, cx, cy, size * 0.42);
  washGrad.addColorStop(0, 'rgba(26, 28, 34, 0.34)');
  washGrad.addColorStop(0.55, 'rgba(68, 70, 76, 0.16)');
  washGrad.addColorStop(1, 'rgba(68, 70, 76, 0.0)');
  ctx.fillStyle = washGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
  ctx.fill();

  // Organic multi-lobe matte sumi-e ink body
  ctx.fillStyle = '#050609';
  ctx.beginPath();
  const lobes = 18;
  for (let i = 0; i <= lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    const wobble = 0.64 + 0.36 * Math.sin(i * 2.9 + 0.4) * Math.cos(i * 1.7 + 0.9);
    const r = size * 0.25 * wobble;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // Delicate flying brush flick tendrils & micro-droplets
  const streaks: Array<[number, number, number]> = [
    [0.24, 46, 5.5],
    [1.18, 42, 4.8],
    [2.12, 49, 6.0],
    [3.16, 40, 4.5],
    [4.28, 47, 5.6],
    [5.35, 43, 4.8],
  ];
  for (const [ang, dist, rad] of streaks) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang - 0.12) * 14, cy + Math.sin(ang - 0.12) * 14);
    ctx.lineTo(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist);
    ctx.lineTo(cx + Math.cos(ang + 0.12) * 14, cy + Math.sin(ang + 0.12) * 14);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.arc(
      cx + Math.cos(ang + 0.06) * (dist + 5),
      cy + Math.sin(ang + 0.06) * (dist + 5),
      rad * 0.44,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an angular sumi-e calligraphy ink fleck texture for fine dispersing dry-brush flecks.
 */
function createInkFragmentTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  // Subtle smoky ash edge for crisp silhouette readability without glowing white
  ctx.fillStyle = 'rgba(84, 86, 94, 0.24)';
  ctx.beginPath();
  ctx.moveTo(cx - 20, cy + 3);
  ctx.lineTo(cx - 2, cy - 13);
  ctx.lineTo(cx + 21, cy - 3);
  ctx.lineTo(cx + 7, cy + 12);
  ctx.lineTo(cx - 11, cy + 11);
  ctx.closePath();
  ctx.fill();

  // Sharp elongated sumi-e ink brush shard
  ctx.fillStyle = '#06070b';
  ctx.beginPath();
  ctx.moveTo(cx - 17, cy + 2);
  ctx.lineTo(cx - 2, cy - 10);
  ctx.lineTo(cx + 18, cy - 2);
  ctx.lineTo(cx + 5, cy + 9);
  ctx.lineTo(cx - 9, cy + 8);
  ctx.closePath();
  ctx.fill();

  // Tiny restrained vermilion ink pinprick
  ctx.fillStyle = 'rgba(178, 32, 40, 0.42)';
  ctx.beginPath();
  ctx.arc(cx + 5, cy - 2, 1.8, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an elongated directional calligraphic ground brush-slash scar oriented along canvas
 * vertical axis (mapped to world +Z when the ground decal lies flat), so rotating by `slashYaw`
 * aligns the ink cleave directly with the sword's strike vector.
 */
function createGroundInkSplatterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  // Subtle diluted smoky ink-wash stain underneath the cleave (matte charcoal, zero bright halo)
  const washGrad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 112);
  washGrad.addColorStop(0, 'rgba(14, 16, 22, 0.62)');
  washGrad.addColorStop(0.55, 'rgba(54, 56, 62, 0.22)');
  washGrad.addColorStop(1, 'rgba(54, 56, 62, 0.0)');
  ctx.fillStyle = washGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, 64, 112, 0, 0, Math.PI * 2);
  ctx.fill();

  // Primary sweeping calligraphic brush cleave along the strike axis (+Z / vertical in canvas)
  ctx.fillStyle = 'rgba(4, 5, 8, 0.96)';
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy - 114);
  ctx.quadraticCurveTo(cx - 34, cy - 26, cx - 22, cy + 32);
  ctx.quadraticCurveTo(cx - 10, cy + 88, cx + 2, cy + 116);
  ctx.quadraticCurveTo(cx + 18, cy + 72, cx + 28, cy + 14);
  ctx.quadraticCurveTo(cx + 32, cy - 46, cx + 4, cy - 114);
  ctx.closePath();
  ctx.fill();

  // Split dry-brush parallel strokes flanking the cleave
  ctx.strokeStyle = 'rgba(5, 6, 10, 0.88)';
  ctx.lineCap = 'round';
  const bristleOffsets = [
    [-26, -72, -16, 68, 4.2],
    [24, -64, 18, 78, 3.8],
    [-34, -36, -24, 48, 2.4],
    [33, -44, 24, 52, 2.2],
  ];
  for (const [x1, y1, x2, y2, lw] of bristleOffsets) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(cx + x1, cy + y1);
    ctx.quadraticCurveTo(cx + (x1 + x2) * 0.55, cy, cx + x2, cy + y2);
    ctx.stroke();
  }

  // Directional side splatter flecks flung outward from the cleave impact center
  ctx.fillStyle = 'rgba(4, 5, 9, 0.92)';
  for (let i = 0; i < 18; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const t = ((i / 17) - 0.5) * 1.85;
    const a = Math.PI * 0.5 + side * (0.28 + ((i * 23) % 10) * 0.085);
    const baseY = cy + t * 44;
    const len = 34 + ((i * 31) % 52);
    const ex = cx + Math.cos(a) * len;
    const ey = baseY + Math.sin(a) * len * 0.55;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 3.0 + (i % 3) * 1.4, 1.8 + (i % 2) * 0.9, a, 0, Math.PI * 2);
    ctx.fill();
  }

  // Restrained deep vermilion-crimson inner fracture vein along the cleave core
  ctx.strokeStyle = 'rgba(176, 28, 36, 0.70)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx - 2, cy - 72);
  ctx.quadraticCurveTo(cx + 6, cy - 8, cx - 3, cy + 68);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 22, 30, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx + 8, cy - 42);
  ctx.quadraticCurveTo(cx - 4, cy + 8, cx + 10, cy + 46);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a lean, forward-leaning samurai shadow silhouette geometry (kabuto + horns + slender
 * armored torso + swept cloak tail) for crisp, non-bulky dash & dodge ink afterimages.
 */
function createSamuraiAfterimageGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Slender swept hakama & cloak base leaning forward into motion
  const cloak = new THREE.CylinderGeometry(0.18, 0.34, 0.98, 8, 1);
  cloak.rotateX(0.14);
  cloak.translate(0, 0.52, -0.04);
  parts.push(cloak);

  // Lean armored chest & shoulders
  const torso = new THREE.CylinderGeometry(0.26, 0.19, 0.52, 8, 1);
  torso.scale(1.12, 1.0, 0.66);
  torso.rotateX(0.16);
  torso.translate(0, 1.18, 0.06);
  parts.push(torso);

  // Kabuto dome helmet pitched into dash
  const helmet = new THREE.SphereGeometry(0.155, 8, 6);
  helmet.scale(1.02, 0.9, 1.06);
  helmet.translate(0, 1.55, 0.11);
  parts.push(helmet);

  // Twin kuwagata crescent horns
  const hornL = new THREE.ConeGeometry(0.025, 0.21, 4);
  hornL.rotateZ(0.46);
  hornL.rotateX(0.24);
  hornL.translate(-0.095, 1.69, 0.18);
  parts.push(hornL);

  const hornR = new THREE.ConeGeometry(0.025, 0.21, 4);
  hornR.rotateZ(-0.46);
  hornR.rotateX(0.24);
  hornR.translate(0.095, 1.69, 0.18);
  parts.push(hornR);

  // Trailing tattered cloak ribbon behind shoulders
  const cloakTail = new THREE.ConeGeometry(0.22, 0.92, 5);
  cloakTail.rotateX(-0.56);
  cloakTail.translate(0, 0.88, -0.36);
  parts.push(cloakTail);

  const normalized = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(normalized, false);
  parts.forEach((g) => g.dispose());
  normalized.forEach((g) => g.dispose());
  if (!merged) {
    return new THREE.CylinderGeometry(0.2, 0.34, 1.64, 8);
  }
  merged.computeVertexNormals();
  return merged;
}

/**
 * Generates a crisp, restrained blue-white/cyan steel clash star-flash texture for Katana Guard
 * blocks and Perfect Parries (tight radial core + thin diagonal cross-glint, zero full-screen bloom).
 */
function createClashFlashTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;

  ctx.clearRect(0, 0, size, size);

  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.44);
  glow.addColorStop(0, 'rgba(236, 250, 255, 0.96)');
  glow.addColorStop(0.28, 'rgba(135, 214, 255, 0.65)');
  glow.addColorStop(0.62, 'rgba(56, 130, 218, 0.18)');
  glow.addColorStop(1, 'rgba(30, 80, 160, 0.0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  ctx.fill();

  // Sharp blade-deflect cross glint
  ctx.fillStyle = 'rgba(235, 248, 255, 0.88)';
  ctx.beginPath();
  ctx.moveTo(cx - 54, cy);
  ctx.lineTo(cx - 6, cy - 3.2);
  ctx.lineTo(cx, cy - 42);
  ctx.lineTo(cx + 6, cy - 3.2);
  ctx.lineTo(cx + 54, cy);
  ctx.lineTo(cx + 6, cy + 3.2);
  ctx.lineTo(cx, cy + 42);
  ctx.lineTo(cx - 6, cy + 3.2);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Authentic Japanese Sumi-e Ink Combat VFX System (~7 draw calls total, zero per-frame GC):
 * 1. Primary Tapered Calligraphy Brush-Stroke Ribbon — matte pitch-black sumi-e ink arc with
 *    anisotropic 2D value-noise lengthwise bristles (`kasure` dry-brush splits), subtle smoky
 *    ash edge separation, and restrained deep vermilion inner filament synced tightly to the katana.
 * 2. Secondary Dry-Brush Split-Bristle Echo Ribbon — subtle trailing ink strands activated strictly
 *    on heavy attacks and dash attacks (0 on light attacks).
 * 3. Pooled Dissolving Sumi-e Samurai Dash/Dodge Afterimages (1 InstancedMesh draw call).
 * 4. Pooled Matte Black Sumi-Ink Splash Droplets (1 InstancedMesh draw call).
 * 5. Pooled Fine Dispersing Ink Flecks drifting off strokes & impacts (1 InstancedMesh draw call).
 * 6. Pooled Directional Crimson Impact Shards emitted on blade-enemy contact (1 InstancedMesh draw call).
 * 7. Pooled Slash-Aligned Ground Ink Brush Scars stamped beneath heavy cleaves & heavy hits.
 */
export class CombatVfxSystem {
  public readonly group = new THREE.Group();

  // Shared pre-baked seamless 128x128 sumi-e fude bristle texture
  private readonly brushNoiseTex: THREE.DataTexture;

  // 1. Primary Tapered Sumi-e Calligraphy Slash Ribbon
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailMat: THREE.ShaderMaterial;
  private readonly trailMesh: THREE.Mesh;
  private readonly trailPositions: Float32Array;
  private readonly trailUvs: Float32Array;
  private readonly trailLife: Float32Array;
  private readonly trailCrimson: Float32Array;
  private readonly trailStyle: Float32Array;
  private readonly trailIndices: Uint16Array;
  private readonly samples: TrailSample[] = [];
  private activeSampleCount = 0;
  private currentStrokeId = 0;
  private hasPrevEmit = false;
  private inkShedAccum = 0;
  private fragShedAccum = 0;

  // 2. Secondary Split-Bristle Dry-Brush Echo Ribbon (Heavy & Dash attacks only)
  private readonly secTrailGeo: THREE.BufferGeometry;
  private readonly secTrailMat: THREE.ShaderMaterial;
  private readonly secTrailMesh: THREE.Mesh;
  private readonly secTrailPositions: Float32Array;
  private readonly secTrailUvs: Float32Array;
  private readonly secTrailLife: Float32Array;
  private readonly secTrailCrimson: Float32Array;
  private readonly secTrailStyle: Float32Array;
  private readonly secTrailIndices: Uint16Array;
  private readonly secSamples: TrailSample[] = [];
  private activeSecSampleCount = 0;
  private currentSecStrokeId = 0;
  private hasPrevSecEmit = false;

  // 3. Pooled Dissolving Sumi-e Samurai Afterimages (1 InstancedMesh draw call)
  private readonly afterimageGeo: THREE.BufferGeometry;
  private readonly afterimageMat: THREE.ShaderMaterial;
  private readonly afterimageInst: THREE.InstancedMesh;
  private readonly afterimageLifeAttr: THREE.InstancedBufferAttribute;
  private readonly afterimageCrimsonAttr: THREE.InstancedBufferAttribute;
  private readonly afterimages: DashAfterimage[] = [];
  private readonly afterimageDummy = new THREE.Object3D();
  private nextAfterimageIdx = 0;

  // 4. Pooled Matte Sumi-Ink Splash Droplets
  private readonly inkBlobGeo: THREE.BufferGeometry;
  private readonly inkBlobTex: THREE.CanvasTexture;
  private readonly inkBlobMat: THREE.MeshBasicMaterial;
  private readonly inkBlobInst: THREE.InstancedMesh;
  private readonly inkBlobs: InkBlobParticle[] = [];
  private readonly blobDummy = new THREE.Object3D();

  // 5. Pooled Fine Dispersing Ink Flecks
  private readonly inkFragGeo: THREE.BufferGeometry;
  private readonly inkFragTex: THREE.CanvasTexture;
  private readonly inkFragMat: THREE.MeshBasicMaterial;
  private readonly inkFragInst: THREE.InstancedMesh;
  private readonly inkFrags: InkFragmentParticle[] = [];
  private readonly fragDummy = new THREE.Object3D();

  // 6. Pooled Directional Crimson Impact Shards (enemy contact only)
  private readonly spikeGeo: THREE.BufferGeometry;
  private readonly spikeMat: THREE.MeshBasicMaterial;
  private readonly spikeInst: THREE.InstancedMesh;
  private readonly spikes: CrimsonSpikeParticle[] = [];
  private readonly spikeDummy = new THREE.Object3D();

  // 7. Pooled Slash-Aligned Ground Ink Brush Marks
  private readonly decalGeo: THREE.BufferGeometry;
  private readonly decalTex: THREE.CanvasTexture;
  private readonly groundDecals: GroundInkDecal[] = [];
  private nextDecalIdx = 0;

  // 8. Pooled Steel/Blue-White Guard & Parry Clash Sparks
  private readonly clashSparkGeo: THREE.BufferGeometry;
  private readonly clashSparkMat: THREE.MeshBasicMaterial;
  private readonly clashSparkInst: THREE.InstancedMesh;
  private readonly clashSparks: ClashSparkParticle[] = [];
  private readonly clashSparkDummy = new THREE.Object3D();

  // 9. Pooled Blue-White Block & Parry Weapon Clash Flashes
  private readonly clashFlashGeo: THREE.BufferGeometry;
  private readonly clashFlashTex: THREE.CanvasTexture;
  private readonly clashFlashMat: THREE.MeshBasicMaterial;
  private readonly clashFlashInst: THREE.InstancedMesh;
  private readonly clashFlashes: ClashFlashBillboard[] = [];
  private readonly clashFlashDummy = new THREE.Object3D();
  private nextClashFlashIdx = 0;

  // 10. Pooled Shadow Dash Crimson-Black Energy Streaks
  private readonly shadowStreakGeo: THREE.BufferGeometry;
  private readonly shadowStreakMat: THREE.MeshBasicMaterial;
  private readonly shadowStreakInst: THREE.InstancedMesh;
  private readonly shadowStreaks: ShadowStreakParticle[] = [];
  private readonly shadowStreakDummy = new THREE.Object3D();

  // 11. Pooled Shadow Ink Evasion Sumi-e Brushstroke Sweeps (directional ragged ink + crimson filament)
  private readonly evasionSweepGeo: THREE.BufferGeometry;
  private readonly evasionSweepTex: THREE.CanvasTexture;
  private readonly evasionSweeps: {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    active: boolean;
    age: number;
    lifetime: number;
    originX: number;
    originY: number;
    originZ: number;
    dirX: number;
    dirZ: number;
    length: number;
    height: number;
  }[] = [];
  private nextEvasionSweepIdx = 0;
  private soulFlameBoost = 0;

  constructor() {
    this.group.name = 'InkboundCombatVfx';

    this.brushNoiseTex = createSumiBrushNoiseTexture();

    // --- 1. Primary Tapered Sumi-e Calligraphy Slash Ribbon ---
    const vertCount = MAX_TRAIL_SLICES * 2;
    this.trailPositions = new Float32Array(vertCount * 3);
    this.trailUvs = new Float32Array(vertCount * 2);
    this.trailLife = new Float32Array(vertCount);
    this.trailCrimson = new Float32Array(vertCount);
    this.trailStyle = new Float32Array(vertCount);
    this.trailIndices = new Uint16Array((MAX_TRAIL_SLICES - 1) * 6);

    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.trailGeo.setAttribute('uv', new THREE.BufferAttribute(this.trailUvs, 2));
    this.trailGeo.setAttribute('aLife', new THREE.BufferAttribute(this.trailLife, 1));
    this.trailGeo.setAttribute('aCrimson', new THREE.BufferAttribute(this.trailCrimson, 1));
    this.trailGeo.setAttribute('aStyle', new THREE.BufferAttribute(this.trailStyle, 1));
    this.trailGeo.setIndex(new THREE.BufferAttribute(this.trailIndices, 1));
    this.trailGeo.setDrawRange(0, 0);

    this.trailMat = this.createBrushRibbonMaterial(false);
    this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 9;
    this.trailMesh.visible = false;
    this.group.add(this.trailMesh);

    for (let i = 0; i < MAX_TRAIL_SLICES; i++) {
      this.samples.push({
        base: new THREE.Vector3(),
        tip: new THREE.Vector3(),
        age: DEFAULT_TRAIL_LIFETIME + 1,
        lifetime: DEFAULT_TRAIL_LIFETIME,
        widthScale: 1.25,
        crimsonMix: 0.2,
        styleCode: 0,
        speedNorm: 0.5,
        strokeId: -1,
      });
    }

    // --- 2. Secondary Split-Bristle Dry-Brush Echo Ribbon (Heavy & Dash Strikes) ---
    const secVertCount = MAX_SECONDARY_SLICES * 2;
    this.secTrailPositions = new Float32Array(secVertCount * 3);
    this.secTrailUvs = new Float32Array(secVertCount * 2);
    this.secTrailLife = new Float32Array(secVertCount);
    this.secTrailCrimson = new Float32Array(secVertCount);
    this.secTrailStyle = new Float32Array(secVertCount);
    this.secTrailIndices = new Uint16Array((MAX_SECONDARY_SLICES - 1) * 6);

    this.secTrailGeo = new THREE.BufferGeometry();
    this.secTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.secTrailPositions, 3));
    this.secTrailGeo.setAttribute('uv', new THREE.BufferAttribute(this.secTrailUvs, 2));
    this.secTrailGeo.setAttribute('aLife', new THREE.BufferAttribute(this.secTrailLife, 1));
    this.secTrailGeo.setAttribute('aCrimson', new THREE.BufferAttribute(this.secTrailCrimson, 1));
    this.secTrailGeo.setAttribute('aStyle', new THREE.BufferAttribute(this.secTrailStyle, 1));
    this.secTrailGeo.setIndex(new THREE.BufferAttribute(this.secTrailIndices, 1));
    this.secTrailGeo.setDrawRange(0, 0);

    this.secTrailMat = this.createBrushRibbonMaterial(true);
    this.secTrailMesh = new THREE.Mesh(this.secTrailGeo, this.secTrailMat);
    this.secTrailMesh.frustumCulled = false;
    this.secTrailMesh.renderOrder = 10;
    this.secTrailMesh.visible = false;
    this.group.add(this.secTrailMesh);

    for (let i = 0; i < MAX_SECONDARY_SLICES; i++) {
      this.secSamples.push({
        base: new THREE.Vector3(),
        tip: new THREE.Vector3(),
        age: DEFAULT_TRAIL_LIFETIME + 1,
        lifetime: DEFAULT_TRAIL_LIFETIME,
        widthScale: 1.5,
        crimsonMix: 0.55,
        styleCode: 1,
        speedNorm: 0.6,
        strokeId: -1,
      });
    }

    // --- 3. Pooled Dissolving Sumi-e Samurai Dash/Dodge Afterimages ---
    this.afterimageGeo = createSamuraiAfterimageGeometry();
    const ghostLifeArr = new Float32Array(MAX_AFTERIMAGES);
    const ghostCrimsonArr = new Float32Array(MAX_AFTERIMAGES);
    this.afterimageLifeAttr = new THREE.InstancedBufferAttribute(ghostLifeArr, 1);
    this.afterimageCrimsonAttr = new THREE.InstancedBufferAttribute(ghostCrimsonArr, 1);
    this.afterimageGeo.setAttribute('aGhostLife', this.afterimageLifeAttr);
    this.afterimageGeo.setAttribute('aGhostCrimson', this.afterimageCrimsonAttr);

    this.afterimageMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {},
      vertexShader: /* glsl */ `
        attribute float aGhostLife;
        attribute float aGhostCrimson;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        varying float vLife;
        varying float vCrimson;
        void main() {
          vLife = aGhostLife;
          vCrimson = aGhostCrimson;
          vLocalPos = position;
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        varying float vLife;
        varying float vCrimson;

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main() {
          if (vLife <= 0.01) discard;
          float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.2);

          // Vertical dry-brush calligraphy evaporation streaks
          float brushGrain =
            vnoise(vec2((vLocalPos.x + vLocalPos.z) * 14.0, vLocalPos.y * 4.5)) * 0.65 +
            vnoise(vec2((vLocalPos.x - vLocalPos.z) * 28.0, vLocalPos.y * 9.0)) * 0.35;

          float dissolve = smoothstep(1.0 - vLife * 1.18, 1.0 - vLife * 0.38 + 0.16, brushGrain);
          float mask = clamp(dissolve * 0.85 + fresnel * 0.42 * vLife, 0.0, 1.0);
          if (mask < 0.1) discard;

          vec3 sumiInk = vec3(0.010, 0.011, 0.016);
          vec3 mutedAsh = vec3(0.24, 0.25, 0.28);
          vec3 darkCrimson = vec3(0.68, 0.10, 0.14);

          vec3 col = mix(sumiInk, mutedAsh, fresnel * 0.32);
          col = mix(col, darkCrimson, clamp(fresnel * (0.45 + vCrimson * 0.40), 0.0, 0.82));

          float alpha = clamp(mask * vLife * 0.62, 0.0, 0.58);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.afterimageInst = new THREE.InstancedMesh(
      this.afterimageGeo,
      this.afterimageMat,
      MAX_AFTERIMAGES
    );
    this.afterimageInst.frustumCulled = false;
    this.afterimageInst.renderOrder = 8;
    this.afterimageInst.visible = false;
    for (let i = 0; i < MAX_AFTERIMAGES; i++) {
      this.afterimages.push({
        active: false,
        age: 0,
        lifetime: 0.32,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        yaw: 0,
        crimsonBoost: 0.5,
        scaleY: 1,
      });
      this.afterimageDummy.scale.setScalar(0.0001);
      this.afterimageDummy.updateMatrix();
      this.afterimageInst.setMatrixAt(i, this.afterimageDummy.matrix);
      this.afterimageLifeAttr.setX(i, 0);
      this.afterimageCrimsonAttr.setX(i, 0);
    }
    this.afterimageInst.instanceMatrix.needsUpdate = true;
    this.afterimageLifeAttr.needsUpdate = true;
    this.group.add(this.afterimageInst);

    // --- 4. Pooled Matte Black Sumi-Ink Splash Droplets ---
    this.inkBlobGeo = new THREE.PlaneGeometry(0.42, 0.42);
    this.inkBlobTex = createInkBlotTexture();
    this.inkBlobMat = new THREE.MeshBasicMaterial({
      map: this.inkBlobTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.inkBlobInst = new THREE.InstancedMesh(this.inkBlobGeo, this.inkBlobMat, MAX_INK_BLOBS);
    this.inkBlobInst.frustumCulled = false;
    this.inkBlobInst.renderOrder = 11;
    this.inkBlobInst.visible = false;
    for (let i = 0; i < MAX_INK_BLOBS; i++) {
      this.inkBlobs.push({
        active: false,
        age: 0,
        lifetime: 0.44,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        baseScale: 0.55,
        rotZ: 0,
        spin: 0,
      });
      this.blobDummy.scale.setScalar(0.0001);
      this.blobDummy.updateMatrix();
      this.inkBlobInst.setMatrixAt(i, this.blobDummy.matrix);
    }
    this.inkBlobInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.inkBlobInst);

    // --- 5. Pooled Fine Dispersing Ink Flecks ---
    this.inkFragGeo = new THREE.PlaneGeometry(0.18, 0.18);
    this.inkFragTex = createInkFragmentTexture();
    this.inkFragMat = new THREE.MeshBasicMaterial({
      map: this.inkFragTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.inkFragInst = new THREE.InstancedMesh(this.inkFragGeo, this.inkFragMat, MAX_INK_FRAGMENTS);
    this.inkFragInst.frustumCulled = false;
    this.inkFragInst.renderOrder = 11;
    this.inkFragInst.visible = false;
    for (let i = 0; i < MAX_INK_FRAGMENTS; i++) {
      this.inkFrags.push({
        active: false,
        age: 0,
        lifetime: 0.62,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        baseScale: 0.45,
        rotZ: 0,
        spin: 0,
        driftPhase: i * 1.13,
      });
      this.fragDummy.scale.setScalar(0.0001);
      this.fragDummy.updateMatrix();
      this.inkFragInst.setMatrixAt(i, this.fragDummy.matrix);
    }
    this.inkFragInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.inkFragInst);

    // --- 6. Pooled Directional Crimson Impact Shards (painterly NormalBlending, enemy blade contact only) ---
    this.spikeGeo = new THREE.ConeGeometry(0.02, 0.34, 4);
    this.spikeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d82434'),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.spikeInst = new THREE.InstancedMesh(this.spikeGeo, this.spikeMat, MAX_CRIMSON_SPIKES);
    this.spikeInst.frustumCulled = false;
    this.spikeInst.renderOrder = 12;
    this.spikeInst.visible = false;
    for (let i = 0; i < MAX_CRIMSON_SPIKES; i++) {
      this.spikes.push({
        active: false,
        age: 0,
        lifetime: 0.24,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this.spikeDummy.scale.setScalar(0.0001);
      this.spikeDummy.updateMatrix();
      this.spikeInst.setMatrixAt(i, this.spikeDummy.matrix);
    }
    this.spikeInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.spikeInst);

    // --- 7. Pooled Slash-Aligned Ground Ink Brush Scars ---
    this.decalGeo = new THREE.PlaneGeometry(2.35, 2.35);
    this.decalGeo.rotateX(-Math.PI / 2);
    this.decalTex = createGroundInkSplatterTexture();

    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.decalTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const mesh = new THREE.Mesh(this.decalGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.groundDecals.push({
        mesh,
        mat,
        active: false,
        age: 0,
        lifetime: 2.6,
        maxScale: 1.0,
      });
    }

    // --- 8. Pooled Steel/Cyan-White Guard & Parry Clash Sparks ---
    this.clashSparkGeo = new THREE.ConeGeometry(0.015, 0.24, 4);
    this.clashSparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#cbefff'),
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.clashSparkInst = new THREE.InstancedMesh(
      this.clashSparkGeo,
      this.clashSparkMat,
      MAX_CLASH_SPARKS
    );
    this.clashSparkInst.frustumCulled = false;
    this.clashSparkInst.renderOrder = 13;
    this.clashSparkInst.visible = false;
    for (let i = 0; i < MAX_CLASH_SPARKS; i++) {
      this.clashSparks.push({
        active: false,
        age: 0,
        lifetime: 0.2,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this.clashSparkDummy.scale.setScalar(0.0001);
      this.clashSparkDummy.updateMatrix();
      this.clashSparkInst.setMatrixAt(i, this.clashSparkDummy.matrix);
    }
    this.clashSparkInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.clashSparkInst);

    // --- 9. Pooled Blue-White Block & Parry Weapon Clash Flashes ---
    this.clashFlashGeo = new THREE.PlaneGeometry(1.0, 1.0);
    this.clashFlashTex = createClashFlashTexture();
    this.clashFlashMat = new THREE.MeshBasicMaterial({
      map: this.clashFlashTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.clashFlashInst = new THREE.InstancedMesh(
      this.clashFlashGeo,
      this.clashFlashMat,
      MAX_CLASH_FLASHES
    );
    this.clashFlashInst.frustumCulled = false;
    this.clashFlashInst.renderOrder = 14;
    this.clashFlashInst.visible = false;
    for (let i = 0; i < MAX_CLASH_FLASHES; i++) {
      this.clashFlashes.push({
        active: false,
        age: 0,
        lifetime: 0.14,
        pos: new THREE.Vector3(),
        maxScale: 0.72,
        rotZ: 0,
      });
      this.clashFlashDummy.scale.setScalar(0.0001);
      this.clashFlashDummy.updateMatrix();
      this.clashFlashInst.setMatrixAt(i, this.clashFlashDummy.matrix);
    }
    this.clashFlashInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.clashFlashInst);

    // --- 10. Pooled Shadow Dash Crimson-Black Energy Streaks ---
    this.shadowStreakGeo = new THREE.ConeGeometry(0.025, 0.54, 4);
    this.shadowStreakMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#75131f'),
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.shadowStreakInst = new THREE.InstancedMesh(
      this.shadowStreakGeo,
      this.shadowStreakMat,
      MAX_SHADOW_STREAKS
    );
    this.shadowStreakInst.frustumCulled = false;
    this.shadowStreakInst.renderOrder = 10;
    this.shadowStreakInst.visible = false;
    for (let i = 0; i < MAX_SHADOW_STREAKS; i++) {
      this.shadowStreaks.push({
        active: false,
        age: 0,
        lifetime: 0.24,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        scale: 1,
      });
      this.shadowStreakDummy.scale.setScalar(0.0001);
      this.shadowStreakDummy.updateMatrix();
      this.shadowStreakInst.setMatrixAt(i, this.shadowStreakDummy.matrix);
    }
    this.shadowStreakInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.shadowStreakInst);

    // --- 11. Pooled Shadow Ink Evasion Sumi-e Brushstroke Sweeps ---
    this.evasionSweepTex = createEvasionBrushTexture();
    this.evasionSweepGeo = new THREE.PlaneGeometry(1.0, 1.0);
    // Pivot at trailing tail (x = 0) so plane stretches forward cleanly along movement vector (+X before yaw)
    this.evasionSweepGeo.translate(0.5, 0, 0);
    for (let i = 0; i < MAX_EVASION_SWEEPS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.evasionSweepTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        forceSinglePass: true,
      });
      const mesh = new THREE.Mesh(this.evasionSweepGeo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 11;
      mesh.visible = false;
      this.group.add(mesh);
      this.evasionSweeps.push({
        mesh,
        mat,
        active: false,
        age: 0,
        lifetime: 0.52,
        originX: 0,
        originY: 0,
        originZ: 0,
        dirX: 0,
        dirZ: 1,
        length: 4.4,
        height: 1.55,
      });
    }
  }

  private createBrushRibbonMaterial(isSecondary: boolean): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uSecondary: { value: isSecondary ? 1.0 : 0.0 },
        uBrushTex: { value: this.brushNoiseTex },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aCrimson;
        attribute float aStyle;
        varying vec2 vUv;
        varying float vLife;
        varying float vCrimson;
        varying float vStyle;
        void main() {
          vUv = uv;
          vLife = aLife;
          vCrimson = aCrimson;
          vStyle = aStyle;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSecondary;
        uniform sampler2D uBrushTex;
        varying vec2 vUv;
        varying float vLife;
        varying float vCrimson;
        varying float vStyle;

        void main() {
          // vUv.x: 0 = inner margin near blade guard -> 1 = sweeping outer brush edge
          // vUv.y: 0 = fresh leading sword edge -> 1 = tapering dry-brush tail (per-stroke!)
          float life = clamp(vLife, 0.0, 1.0);
          float isHeavy = smoothstep(0.5, 1.0, vStyle) * (1.0 - smoothstep(1.5, 2.0, vStyle));
          float isDash = smoothstep(1.5, 2.0, vStyle);

          // 2 fast pre-baked seamless bristle texture fetches (replaces 5 procedural fBM octaves)
          vec3 brushA = texture2D(uBrushTex, vec2(vUv.x * (1.0 + uSecondary * 0.45), vUv.y * 0.62 + uSecondary * 0.31)).rgb;
          vec3 brushB = texture2D(uBrushTex, vec2(vUv.x * 1.95 + 0.37, vUv.y * 1.15 + 0.19)).rgb;
          float coarseBristle = brushA.g * 0.68 + brushB.g * 0.32;
          float fineBristle = brushA.r * 0.62 + brushB.r * 0.38;
          float macroWave = brushA.b;

          // Crisp calligraphic brush entry at leading tip, natural kasure dry-brush tail
          float leadEntry = smoothstep(0.0, 0.075, vUv.y + (1.0 - vUv.x) * 0.045);
          float tailDry = 1.0 - smoothstep(0.64, 1.0, vUv.y + (coarseBristle - 0.5) * 0.28);

          // Ragged hand-painted inner & outer margins (secondary ribbon is narrower & more split)
          float innerStart = mix(0.08, 0.26, uSecondary) + (1.0 - life) * 0.24;
          float innerEdge = smoothstep(innerStart, innerStart + 0.22, vUv.x + (coarseBristle - 0.5) * 0.26);
          float outerEdge = 1.0 - smoothstep(0.88, 1.0, vUv.x + (coarseBristle - 0.5) * 0.15);

          // Kasure (dry-brush split hair gaps) intensify along the tail, outer fringes, and as ink dries
          float dryness = clamp(
            uSecondary * 0.58 +
            smoothstep(0.44, 0.96, vUv.y) * 0.56 +
            (1.0 - smoothstep(0.0, 0.62, life)) * 0.52,
            0.0,
            1.0
          );
          float bristleStrands = smoothstep(
            mix(0.14, 0.52, dryness),
            mix(0.38, 0.78, dryness),
            coarseBristle * 0.66 + fineBristle * 0.34
          );

          // Organic drying evaporation along ink grain
          float lifeMask = smoothstep(0.03, 0.36, life + (coarseBristle - 0.5) * 0.34);
          float inkShape = innerEdge * outerEdge * tailDry * lifeMask * bristleStrands * mix(0.72, 1.0, leadEntry);
          if (inkShape < 0.05) discard;

          // Authentic matte Japanese sumi-e palette
          vec3 sumiBlack = vec3(0.008, 0.009, 0.014);
          vec3 smokyWash = vec3(0.11, 0.12, 0.15);
          // Delicate muted ash rim ONLY for dark-courtyard silhouette separation (no bright white stripe!)
          vec3 mutedAsh = vec3(0.46, 0.44, 0.44);
          // Restrained painterly vermilion-crimson filament woven into bristle grain
          vec3 vermilionInk = mix(vec3(0.66, 0.09, 0.12), vec3(0.84, 0.11, 0.14), clamp(isHeavy + isDash * 0.6, 0.0, 1.0));

          // Feathered charcoal ink-wash along the softer inner margin and dry-brush splits
          float washMix = (1.0 - smoothstep(0.18, 0.52, vUv.x)) * 0.55 + (1.0 - coarseBristle) * 0.25;
          vec3 col = mix(sumiBlack, smokyWash, clamp(washMix, 0.0, 0.62));

          // Subtle crimson calligraphic vein inside the outer cutting channel (stronger on heavy/dash)
          float crimsonChannel = smoothstep(0.56, 0.80, vUv.x) * (1.0 - smoothstep(0.86, 0.96, vUv.x));
          float crimsonGrain = smoothstep(0.48, 0.78, coarseBristle * 0.7 + fineBristle * 0.3);
          float crimsonWeight = mix(0.42, 0.86, clamp(isHeavy * 0.72 + isDash * 0.85, 0.0, 1.0));
          float crimsonFactor = clamp(crimsonChannel * (0.45 + crimsonGrain * 0.55) * vCrimson * crimsonWeight * smoothstep(0.12, 0.85, life), 0.0, 0.82);
          col = mix(col, vermilionInk, crimsonFactor);

          // Razor-thin muted ash edge along the outer cutting tip for dark-night legibility
          float outerAsh = smoothstep(0.86, 0.96, vUv.x) * smoothstep(0.22, 0.88, life) * (0.65 + macroWave * 0.35);
          float ashStrength = mix(0.22, 0.34, clamp(isHeavy * 0.5 + isDash * 0.6, 0.0, 1.0)) * (1.0 - uSecondary * 0.45);
          col = mix(col, mutedAsh, clamp(outerAsh * ashStrength, 0.0, 0.36));

          float baseOpacity = mix(0.94, 0.74, uSecondary);
          float alpha = clamp(inkShape * baseOpacity * (0.76 + 0.24 * smoothstep(0.0, 0.55, life)), 0.0, 0.95);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  }

  /** Spawns a pooled dissolving sumi-e samurai silhouette afterimage during dashes and dodges. */
  public spawnDashAfterimage(
    worldPos: THREE.Vector3,
    yaw: number,
    isAttackDash = false,
    velocity?: THREE.Vector3
  ): void {
    const slot = this.afterimages[this.nextAfterimageIdx];
    this.nextAfterimageIdx = (this.nextAfterimageIdx + 1) % MAX_AFTERIMAGES;
    slot.active = true;
    slot.age = 0;
    slot.lifetime = isAttackDash ? 0.36 : 0.3;
    slot.pos.copy(worldPos);
    slot.yaw = yaw;
    slot.crimsonBoost = isAttackDash ? 0.72 : 0.38;
    slot.scaleY = isAttackDash ? 1.01 : 0.96;
    if (velocity) {
      slot.vel.copy(velocity).multiplyScalar(-0.1);
    } else {
      slot.vel.set(-Math.sin(yaw) * 0.5, 0.08, -Math.cos(yaw) * 0.5);
    }
    // Restrained drifting ink flecks trailing behind the departing shadow
    this.spawnInkFragments(
      _groundPos.set(worldPos.x, worldPos.y + 0.92, worldPos.z),
      slot.vel,
      isAttackDash ? 4 : 2,
      isAttackDash ? 2.1 : 1.5,
      isAttackDash ? 0.88 : 0.72
    );
  }

  /** Spawns organic matte black sumi-ink droplets flying along a directional slash vector. */
  public spawnInkSplash(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    count = 6,
    speed = 3.8,
    scaleMultiplier = 1.0
  ): void {
    let spawned = 0;
    _dir.copy(direction);
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 1, 0);
    else _dir.normalize();

    // Build orthonormal basis around slash direction for directional cone spread
    if (Math.abs(_dir.y) < 0.92) {
      _sideAxis.crossVectors(_dir, _up).normalize();
    } else {
      _sideAxis.set(1, 0, 0);
    }
    _upAxis.crossVectors(_sideAxis, _dir).normalize();

    for (let i = 0; i < MAX_INK_BLOBS && spawned < count; i++) {
      const b = this.inkBlobs[i];
      if (!b.active) {
        b.active = true;
        b.age = 0;
        b.lifetime = 0.36 + (spawned % 4) * 0.07;
        const frac = count > 1 ? spawned / (count - 1) - 0.5 : 0;
        const jitter = Math.sin(spawned * 3.7 + origin.x * 2.3 + origin.z * 1.9);

        b.pos.copy(origin);
        b.pos.addScaledVector(_sideAxis, frac * 0.14);
        b.pos.addScaledVector(_upAxis, jitter * 0.08);

        b.vel.copy(_dir).multiplyScalar(speed * (0.62 + (spawned % 3) * 0.24));
        b.vel.addScaledVector(_sideAxis, frac * speed * 0.42);
        b.vel.addScaledVector(_upAxis, (0.25 + jitter * 0.35) * speed * 0.38);
        b.vel.y += 0.65;

        b.baseScale = (0.46 + (spawned % 4) * 0.16) * scaleMultiplier;
        b.rotZ = (spawned * 1.43) % (Math.PI * 2);
        b.spin = (spawned % 2 === 0 ? 1 : -1) * (1.8 + (spawned % 3) * 1.1);
        spawned++;
      }
    }
  }

  /** Spawns fine dispersing sumi-e ink flecks drifting naturally off strokes and impacts. */
  public spawnInkFragments(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    count = 5,
    speed = 2.3,
    scaleMultiplier = 1.0
  ): void {
    let spawned = 0;
    _dir.copy(direction);
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 1, 0);
    else _dir.normalize();

    for (let i = 0; i < MAX_INK_FRAGMENTS && spawned < count; i++) {
      const f = this.inkFrags[i];
      if (!f.active) {
        f.active = true;
        f.age = 0;
        f.lifetime = 0.5 + (spawned % 5) * 0.09;
        const ang = (spawned / Math.max(1, count)) * Math.PI * 2 + origin.z * 2.9;
        f.pos.copy(origin);
        f.pos.x += Math.cos(ang) * 0.12;
        f.pos.y += ((spawned % 3) - 1) * 0.11;
        f.pos.z += Math.sin(ang) * 0.12;

        f.vel.copy(_dir).multiplyScalar(speed * (0.42 + (spawned % 3) * 0.25));
        f.vel.x += Math.cos(ang * 1.7) * 0.95;
        f.vel.y += 0.55 + (spawned % 3) * 0.32;
        f.vel.z += Math.sin(ang * 1.7) * 0.95;
        f.baseScale = (0.36 + (spawned % 4) * 0.14) * scaleMultiplier;
        f.rotZ = (spawned * 2.1) % (Math.PI * 2);
        f.spin = (spawned % 2 === 0 ? 1 : -1) * (2.6 + (spawned % 4) * 1.1);
        f.driftPhase = ang;
        spawned++;
      }
    }
  }

  /**
   * Restrained calligraphic brush flick released at the peak of an empty-air slash:
   * emits only a few crisp directional ink droplets and flecks (zero additive crimson spikes in air).
   */
  public spawnAirBrushFlick(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    heavy = false
  ): void {
    this.spawnInkSplash(
      origin,
      direction,
      heavy ? 4 : 2,
      heavy ? 4.4 : 3.2,
      heavy ? 0.96 : 0.72
    );
    this.spawnInkFragments(
      origin,
      direction,
      heavy ? 5 : 3,
      heavy ? 2.5 : 1.9,
      heavy ? 0.95 : 0.75
    );
  }

  /** Emits a crisp directional burst of crimson shards + matte sumi-ink splashes on enemy contact. */
  public spawnImpactBurst(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    spikeCount = 6,
    speed = 5.4,
    heavy = false,
    secondaryBurst = false
  ): void {
    let spawned = 0;
    _dir.copy(direction);
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 0.3, 1);
    else _dir.normalize();

    if (Math.abs(_dir.y) < 0.92) {
      _sideAxis.crossVectors(_dir, _up).normalize();
    } else {
      _sideAxis.set(1, 0, 0);
    }
    _upAxis.crossVectors(_sideAxis, _dir).normalize();

    for (let i = 0; i < MAX_CRIMSON_SPIKES && spawned < spikeCount; i++) {
      const s = this.spikes[i];
      if (!s.active) {
        s.active = true;
        s.age = 0;
        s.lifetime = (heavy ? 0.25 : 0.18) + (spawned % 3) * 0.035;
        s.pos.copy(origin);

        const frac = spikeCount > 1 ? spawned / (spikeCount - 1) - 0.5 : 0;
        const elev = ((spawned % 3) - 1) * 0.42;
        const coneSpread = heavy ? 0.48 : 0.34;

        s.vel.copy(_dir).multiplyScalar(speed * (0.65 + (spawned % 3) * 0.22));
        s.vel.addScaledVector(_sideAxis, frac * speed * coneSpread * 2.0);
        s.vel.addScaledVector(_upAxis, elev * speed * coneSpread);
        s.vel.y += heavy ? 0.95 : 0.55;
        s.scale = (heavy ? 1.05 : 0.76) + (spawned % 3) * 0.2;
        spawned++;
      }
    }

    const blobCount = secondaryBurst ? (heavy ? 4 : 3) : heavy ? 10 : 6;
    const fragCount = secondaryBurst ? (heavy ? 4 : 2) : heavy ? 9 : 5;
    this.spawnInkSplash(
      origin,
      direction,
      blobCount,
      heavy ? 4.8 : 3.6,
      heavy ? 1.18 : 0.88
    );
    this.spawnInkFragments(
      origin,
      direction,
      fragCount,
      heavy ? 3.1 : 2.2,
      heavy ? 1.05 : 0.82
    );
  }

  /**
   * Synchronized blade-enemy contact burst: fires directional sumi-ink splashes, dispersing
   * flecks, restrained crimson impact shards, and stamps a slash-aligned ground brush scar on heavy hits.
   * When a single swing cleaves multiple surrounding enemies simultaneously (`simultaneousIndex > 0`),
   * secondary contacts keep crisp directional splash feedback without stacking duplicate ground decals
   * or flooding transparent overdraw on integrated GPUs.
   */
  public spawnContactInkBurst(
    contactPos: THREE.Vector3,
    slashDir: THREE.Vector3,
    groundY: number,
    terrainNormal: THREE.Vector3,
    heavy: boolean,
    simultaneousIndex = 0
  ): void {
    const isSecondary = simultaneousIndex > 0;
    this.spawnImpactBurst(
      contactPos,
      slashDir,
      isSecondary ? (heavy ? 4 : 2) : heavy ? 9 : 4,
      heavy ? 6.0 : 4.6,
      heavy,
      isSecondary
    );
    // Keep light combos clean; reserve ground ink scars for primary heavy impact per swing
    if (heavy && !isSecondary) {
      _groundPos.set(contactPos.x, groundY, contactPos.z);
      const slashYaw = Math.atan2(slashDir.x, slashDir.z);
      this.spawnGroundInkSplatter(_groundPos, terrainNormal, 1.38, slashYaw);
    }
  }

  /** Stamps a transient slash-aligned sumi-e ink brush scar on the stone floor. */
  public spawnGroundInkSplatter(
    worldPos: THREE.Vector3,
    terrainNormal: THREE.Vector3,
    scale = 1.25,
    slashYaw?: number
  ): void {
    const decal = this.groundDecals[this.nextDecalIdx];
    this.nextDecalIdx = (this.nextDecalIdx + 1) % MAX_GROUND_DECALS;
    decal.active = true;
    decal.age = 0;
    decal.lifetime = 2.6;
    decal.maxScale = scale;
    decal.mesh.visible = true;
    decal.mesh.position.set(worldPos.x, worldPos.y + 0.022, worldPos.z);
    _quat.setFromUnitVectors(_up, terrainNormal);
    const yaw =
      slashYaw !== undefined
        ? slashYaw
        : (worldPos.x * 3.1 + worldPos.z * 1.9) % (Math.PI * 2);
    _rotZQuat.setFromAxisAngle(_up, yaw);
    decal.mesh.quaternion.copy(_quat).multiply(_rotZQuat);
    decal.mesh.scale.setScalar(0.28 * scale);
    decal.mat.opacity = 0.92;
  }

  /**
   * Restrained weapon-contact feedback on Katana Guard: emits crisp steel/blue-white sparks,
   * a compact clash flash billboard, and scattered matte black ink flecks.
   */
  public spawnBlockClash(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    heavy = false,
    isGuardBreak = false
  ): void {
    _dir.copy(direction);
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 0.35, 1);
    else _dir.normalize();

    if (Math.abs(_dir.y) < 0.92) {
      _sideAxis.crossVectors(_dir, _up).normalize();
    } else {
      _sideAxis.set(1, 0, 0);
    }
    _upAxis.crossVectors(_sideAxis, _dir).normalize();

    // 1. Compact blue-white steel clash flash
    const flashCount = isGuardBreak ? 2 : 1;
    for (let fIdx = 0; fIdx < flashCount; fIdx++) {
      const f = this.clashFlashes[this.nextClashFlashIdx];
      this.nextClashFlashIdx = (this.nextClashFlashIdx + 1) % MAX_CLASH_FLASHES;
      f.active = true;
      f.age = 0;
      f.lifetime = isGuardBreak ? 0.2 : heavy ? 0.14 : 0.11;
      f.pos.copy(origin);
      if (fIdx > 0) {
        f.pos.addScaledVector(_sideAxis, 0.09).addScaledVector(_upAxis, 0.06);
      }
      f.maxScale = isGuardBreak ? 0.95 : heavy ? 0.72 : 0.56;
      f.rotZ = (origin.x * 3.7 + fIdx * 1.1) % (Math.PI * 2);
    }
    this.clashFlashInst.visible = true;

    // 2. Crisp steel/cyan-white spark burst
    const sparkCount = isGuardBreak ? 14 : heavy ? 10 : 6;
    const sparkSpeed = isGuardBreak ? 6.6 : heavy ? 5.6 : 4.4;
    let spawnedSparks = 0;
    for (let i = 0; i < MAX_CLASH_SPARKS && spawnedSparks < sparkCount; i++) {
      const s = this.clashSparks[i];
      if (!s.active) {
        s.active = true;
        s.age = 0;
        s.lifetime = (heavy ? 0.22 : 0.17) + (spawnedSparks % 3) * 0.03;
        s.pos.copy(origin);
        const frac = sparkCount > 1 ? spawnedSparks / (sparkCount - 1) - 0.5 : 0;
        const elev = ((spawnedSparks % 3) - 1) * 0.52;
        s.vel.copy(_dir).multiplyScalar(sparkSpeed * (0.45 + (spawnedSparks % 3) * 0.22));
        s.vel.addScaledVector(_sideAxis, frac * sparkSpeed * 1.35);
        s.vel.addScaledVector(_upAxis, elev * sparkSpeed * 0.85);
        s.vel.y += 1.35;
        s.scale = (isGuardBreak ? 1.1 : heavy ? 0.9 : 0.72) + (spawnedSparks % 3) * 0.14;
        spawnedSparks++;
      }
    }
    if (spawnedSparks > 0) this.clashSparkInst.visible = true;

    // 3. Restrained black ink flecks knocked loose from blade impact
    this.spawnInkFragments(
      origin,
      _dir,
      isGuardBreak ? 7 : heavy ? 5 : 3,
      isGuardBreak ? 3.2 : 2.3,
      isGuardBreak ? 1.0 : 0.78
    );
    if (isGuardBreak) {
      this.spawnInkSplash(origin, _dir, 6, 4.0, 0.96);
    }
  }

  /**
   * Bright, unmistakable steel-cyan clash flash + radial spark ring on Perfect Parry.
   */
  public spawnParryFlash(origin: THREE.Vector3, direction: THREE.Vector3): void {
    _dir.copy(direction);
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 0.3, 1);
    else _dir.normalize();

    if (Math.abs(_dir.y) < 0.92) {
      _sideAxis.crossVectors(_dir, _up).normalize();
    } else {
      _sideAxis.set(1, 0, 0);
    }
    _upAxis.crossVectors(_sideAxis, _dir).normalize();

    for (let fIdx = 0; fIdx < 2; fIdx++) {
      const f = this.clashFlashes[this.nextClashFlashIdx];
      this.nextClashFlashIdx = (this.nextClashFlashIdx + 1) % MAX_CLASH_FLASHES;
      f.active = true;
      f.age = 0;
      f.lifetime = fIdx === 0 ? 0.19 : 0.13;
      f.pos.copy(origin);
      f.maxScale = fIdx === 0 ? 1.16 : 0.72;
      f.rotZ = fIdx * 0.78 + (origin.z * 2.1) % (Math.PI * 2);
    }
    this.clashFlashInst.visible = true;

    let spawnedSparks = 0;
    const sparkCount = 14;
    for (let i = 0; i < MAX_CLASH_SPARKS && spawnedSparks < sparkCount; i++) {
      const s = this.clashSparks[i];
      if (!s.active) {
        s.active = true;
        s.age = 0;
        s.lifetime = 0.21 + (spawnedSparks % 3) * 0.035;
        s.pos.copy(origin);
        const ang = (spawnedSparks / sparkCount) * Math.PI * 2;
        s.vel.copy(_dir).multiplyScalar(3.2);
        s.vel.addScaledVector(_sideAxis, Math.cos(ang) * 5.8);
        s.vel.addScaledVector(_upAxis, Math.sin(ang) * 4.4);
        s.vel.y += 1.4;
        s.scale = 0.98 + (spawnedSparks % 3) * 0.18;
        spawnedSparks++;
      }
    }
    if (spawnedSparks > 0) this.clashSparkInst.visible = true;

    this.spawnInkFragments(origin, _dir, 4, 2.8, 0.85);
  }

  /**
   * Directional crimson-black shadow streaks and ink dispersion for Shadow Dash.
   */
  public spawnShadowDashBurst(origin: THREE.Vector3, moveDir: THREE.Vector3): void {
    _dir.copy(moveDir);
    _dir.y = 0;
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 0, -1);
    else _dir.normalize();

    _sideAxis.crossVectors(_dir, _up).normalize();

    const streakCount = 10;
    let spawned = 0;
    for (let i = 0; i < MAX_SHADOW_STREAKS && spawned < streakCount; i++) {
      const s = this.shadowStreaks[i];
      if (!s.active) {
        s.active = true;
        s.age = 0;
        s.lifetime = 0.27 + (spawned % 3) * 0.045;
        const sideOffset = ((spawned % 5) - 2) * 0.21;
        const heightOffset = 0.45 + (spawned % 4) * 0.28;
        s.pos.set(origin.x, origin.y + heightOffset, origin.z).addScaledVector(_sideAxis, sideOffset);
        // Streak shoots backward opposite the dash velocity so silhouette reads sleek & fast
        s.vel.copy(_dir).multiplyScalar(-(4.4 + (spawned % 3) * 1.4));
        s.vel.addScaledVector(_sideAxis, sideOffset * 2.2);
        s.vel.y += 0.28 + (spawned % 3) * 0.22;
        s.scale = 1.06 + (spawned % 3) * 0.2;
        spawned++;
      }
    }
    if (spawned > 0) this.shadowStreakInst.visible = true;

    _groundPos.set(origin.x, origin.y + 0.72, origin.z);
    _sweepVel.copy(_dir).multiplyScalar(-1);
    this.spawnInkSplash(_groundPos, _sweepVel, 5, 3.6, 0.82);
    this.spawnInkFragments(_groundPos, _sweepVel, 6, 2.5, 0.86);
  }

  /**
   * Shadow Ink Evasion launch burst: crimson-rimmed origin afterimage, sweeping sumi-e
   * brushstroke corridor along travel vector, dark-red lightning shards, ink fragments & streaks.
   */
  public spawnShadowInkEvasionStart(
    origin: THREE.Vector3,
    moveDir: THREE.Vector3,
    yaw: number,
    qualityScale = 1.0
  ): void {
    _dir.copy(moveDir);
    _dir.y = 0;
    if (_dir.lengthSq() < 0.0001) {
      _dir.set(Math.sin(yaw), 0, Math.cos(yaw));
    } else {
      _dir.normalize();
    }
    _sideAxis.crossVectors(_dir, _up).normalize();

    // 1. Departing crimson-rimmed silhouette afterimage anchored at start position
    const slot = this.afterimages[this.nextAfterimageIdx];
    this.nextAfterimageIdx = (this.nextAfterimageIdx + 1) % MAX_AFTERIMAGES;
    slot.active = true;
    slot.age = 0;
    slot.lifetime = 0.44;
    slot.pos.copy(origin);
    slot.yaw = yaw;
    slot.crimsonBoost = 0.96;
    slot.scaleY = 1.02;
    slot.vel.copy(_dir).multiplyScalar(-0.4);
    this.afterimageInst.visible = true;

    // 2. Pair of sweeping ragged sumi-e brushstroke ribbons (one upright-tilted, one ground-skimming)
    const sweepYaw = Math.atan2(-_dir.z, _dir.x);
    for (let k = 0; k < 2; k++) {
      const sw = this.evasionSweeps[this.nextEvasionSweepIdx];
      this.nextEvasionSweepIdx = (this.nextEvasionSweepIdx + 1) % MAX_EVASION_SWEEPS;
      sw.active = true;
      sw.age = 0;
      sw.lifetime = k === 0 ? 0.56 : 0.48;
      sw.originX = origin.x - _dir.x * 0.4;
      sw.originY = origin.y + (k === 0 ? 0.92 : 0.34);
      sw.originZ = origin.z - _dir.z * 0.4;
      sw.dirX = _dir.x;
      sw.dirZ = _dir.z;
      sw.length = k === 0 ? 4.85 : 4.25;
      sw.height = k === 0 ? 1.52 : 0.95;
      sw.mesh.position.set(sw.originX, sw.originY, sw.originZ);
      sw.mesh.rotation.order = 'YXZ';
      sw.mesh.rotation.set(k === 0 ? 0.24 : -1.24, sweepYaw, 0);
      sw.mesh.scale.set(0.35, sw.height, 1);
      sw.mat.opacity = k === 0 ? 0.94 : 0.72;
      sw.mesh.visible = true;
    }

    // 3. Directional crimson-black velocity streaks
    const streakCount = Math.max(6, Math.round(12 * qualityScale));
    let spawnedStreaks = 0;
    for (let i = 0; i < MAX_SHADOW_STREAKS && spawnedStreaks < streakCount; i++) {
      const s = this.shadowStreaks[i];
      if (!s.active) {
        s.active = true;
        s.age = 0;
        s.lifetime = 0.28 + (spawnedStreaks % 3) * 0.05;
        const sideOffset = ((spawnedStreaks % 5) - 2) * 0.22;
        const heightOffset = 0.32 + (spawnedStreaks % 4) * 0.32;
        s.pos.set(origin.x, origin.y + heightOffset, origin.z).addScaledVector(_sideAxis, sideOffset);
        s.vel.copy(_dir).multiplyScalar(-(4.8 + (spawnedStreaks % 3) * 1.6));
        s.vel.addScaledVector(_sideAxis, sideOffset * 2.0);
        s.vel.y += 0.24 + (spawnedStreaks % 3) * 0.26;
        s.scale = 1.15 + (spawnedStreaks % 3) * 0.22;
        spawnedStreaks++;
      }
    }
    if (spawnedStreaks > 0) this.shadowStreakInst.visible = true;

    // 4. Ink fragments + crimson ember shards along evasion wake
    _groundPos.set(origin.x, origin.y + 0.86, origin.z);
    _sweepVel.copy(_dir).multiplyScalar(-1);
    this.spawnInkSplash(_groundPos, _sweepVel, Math.max(3, Math.round(6 * qualityScale)), 3.4, 0.88);
    this.spawnInkFragments(_groundPos, _sweepVel, Math.max(4, Math.round(8 * qualityScale)), 2.8, 0.92);

    // 5. Subtle dark-red lightning / ember shards erupting from start point
    const shardCount = Math.max(3, Math.round(6 * qualityScale));
    let spawnedSpikes = 0;
    for (let i = 0; i < MAX_CRIMSON_SPIKES && spawnedSpikes < shardCount; i++) {
      const sp = this.spikes[i];
      if (!sp.active) {
        sp.active = true;
        sp.age = 0;
        sp.lifetime = 0.24 + (spawnedSpikes % 3) * 0.05;
        sp.pos.set(origin.x, origin.y + 0.65 + (spawnedSpikes % 3) * 0.28, origin.z);
        sp.vel.copy(_dir).multiplyScalar(-(2.2 + (spawnedSpikes % 3) * 1.8));
        sp.vel.addScaledVector(_sideAxis, ((spawnedSpikes % 3) - 1) * 1.9);
        sp.vel.y += 1.4 + (spawnedSpikes % 2) * 1.1;
        sp.scale = 0.85 + (spawnedSpikes % 2) * 0.35;
        spawnedSpikes++;
      }
    }
    if (spawnedSpikes > 0) this.spikeInst.visible = true;
  }

  /** Subtle crimson energy reform flash & ink wisps when materializing out of Shadow Ink Evasion. */
  public spawnShadowInkEvasionReform(
    origin: THREE.Vector3,
    moveDir: THREE.Vector3,
    qualityScale = 1.0
  ): void {
    _dir.copy(moveDir);
    _dir.y = 0;
    if (_dir.lengthSq() < 0.0001) _dir.set(0, 0, 1);
    else _dir.normalize();
    _groundPos.set(origin.x, origin.y + 0.88, origin.z);

    // Crisp red-white reform flash
    const f = this.clashFlashes[this.nextClashFlashIdx];
    this.nextClashFlashIdx = (this.nextClashFlashIdx + 1) % MAX_CLASH_FLASHES;
    f.active = true;
    f.age = 0;
    f.lifetime = 0.16;
    f.pos.copy(_groundPos);
    f.maxScale = 0.78;
    f.rotZ = (origin.x * 2.3 + origin.z * 1.7) % (Math.PI * 2);
    this.clashFlashInst.visible = true;

    // Crimson reform shards
    const shardCount = Math.max(2, Math.round(5 * qualityScale));
    let spawned = 0;
    for (let i = 0; i < MAX_CRIMSON_SPIKES && spawned < shardCount; i++) {
      const sp = this.spikes[i];
      if (!sp.active) {
        sp.active = true;
        sp.age = 0;
        sp.lifetime = 0.22 + (spawned % 2) * 0.05;
        const ang = (spawned / shardCount) * Math.PI * 2;
        sp.pos.copy(_groundPos);
        sp.vel.set(Math.cos(ang) * 2.8, 1.3 + (spawned % 2) * 0.9, Math.sin(ang) * 2.8);
        sp.scale = 0.78;
        spawned++;
      }
    }
    if (spawned > 0) this.spikeInst.visible = true;

    this.spawnInkFragments(_groundPos, _dir, Math.max(2, Math.round(5 * qualityScale)), 2.2, 0.82);
  }

  /** Elevates sword ribbon crimson blaze while Soul Flame enchantment is active. */
  public setSoulFlameBoost(intensity: number): void {
    this.soulFlameBoost = THREE.MathUtils.clamp(intensity, 0, 1);
  }

  /** Clears active blade trails immediately (e.g., mode switch or teleport). */
  public clearTrail(): void {
    this.activeSampleCount = 0;
    this.activeSecSampleCount = 0;
    this.hasPrevEmit = false;
    this.hasPrevSecEmit = false;
    this.trailGeo.setDrawRange(0, 0);
    this.secTrailGeo.setDrawRange(0, 0);
    this.trailMesh.visible = false;
    this.secTrailMesh.visible = false;
  }

  /** Zero-allocation count of active ink particles, shards, afterimages, and ground scars. */
  public getActiveParticleCount(): number {
    let count = 0;
    for (let i = 0; i < MAX_INK_BLOBS; i++) if (this.inkBlobs[i].active) count++;
    for (let i = 0; i < MAX_INK_FRAGMENTS; i++) if (this.inkFrags[i].active) count++;
    for (let i = 0; i < MAX_CRIMSON_SPIKES; i++) if (this.spikes[i].active) count++;
    for (let i = 0; i < MAX_AFTERIMAGES; i++) if (this.afterimages[i].active) count++;
    for (let i = 0; i < MAX_GROUND_DECALS; i++) if (this.groundDecals[i].active) count++;
    for (let i = 0; i < MAX_CLASH_SPARKS; i++) if (this.clashSparks[i].active) count++;
    for (let i = 0; i < MAX_CLASH_FLASHES; i++) if (this.clashFlashes[i].active) count++;
    for (let i = 0; i < MAX_SHADOW_STREAKS; i++) if (this.shadowStreaks[i].active) count++;
    for (let i = 0; i < MAX_EVASION_SWEEPS; i++) if (this.evasionSweeps[i].active) count++;
    return count;
  }

  /** Temporarily reveals pooled ground decals & clash/dash pools during startup renderer.compile() so shaders never stall on first use. */
  public setPrewarmVisible(prewarm: boolean): void {
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const d = this.groundDecals[i];
      if (!d.active) {
        d.mesh.visible = prewarm;
      }
    }
    const m = prewarm ? null : this.getMetrics();
    this.clashSparkInst.visible = prewarm || (m ? m.activeClashSparks > 0 : false);
    this.clashFlashInst.visible = prewarm || (m ? m.activeClashFlashes > 0 : false);
    this.shadowStreakInst.visible = prewarm || (m ? m.activeShadowStreaks > 0 : false);
    this.trailMesh.visible = prewarm || (m ? m.primaryTrailSamples >= 2 : false);
    this.secTrailMesh.visible = prewarm || (m ? m.secondaryTrailSamples >= 2 : false);
    this.afterimageInst.visible = prewarm || (m ? m.activeAfterimages > 0 : false);
    this.inkBlobInst.visible = prewarm || (m ? m.activeInkBlobs > 0 : false);
    for (let i = 0; i < MAX_EVASION_SWEEPS; i++) {
      const sw = this.evasionSweeps[i];
      if (!sw.active) sw.mesh.visible = prewarm;
    }
    this.inkFragInst.visible = prewarm || (m ? m.activeInkFragments > 0 : false);
    this.spikeInst.visible = prewarm || (m ? m.activeCrimsonSpikes > 0 : false);
  }

  /** Returns live active counts across all pooled ink subsystems for automated verification. */
  public getMetrics(): CombatVfxMetrics {
    let activeInkBlobs = 0;
    for (let i = 0; i < MAX_INK_BLOBS; i++) if (this.inkBlobs[i].active) activeInkBlobs++;
    let activeInkFragments = 0;
    for (let i = 0; i < MAX_INK_FRAGMENTS; i++) if (this.inkFrags[i].active) activeInkFragments++;
    let activeCrimsonSpikes = 0;
    for (let i = 0; i < MAX_CRIMSON_SPIKES; i++) if (this.spikes[i].active) activeCrimsonSpikes++;
    let activeAfterimages = 0;
    for (let i = 0; i < MAX_AFTERIMAGES; i++) if (this.afterimages[i].active) activeAfterimages++;
    let activeGroundDecals = 0;
    for (let i = 0; i < MAX_GROUND_DECALS; i++) if (this.groundDecals[i].active) activeGroundDecals++;
    let activeClashSparks = 0;
    for (let i = 0; i < MAX_CLASH_SPARKS; i++) if (this.clashSparks[i].active) activeClashSparks++;
    let activeClashFlashes = 0;
    for (let i = 0; i < MAX_CLASH_FLASHES; i++) if (this.clashFlashes[i].active) activeClashFlashes++;
    let activeShadowStreaks = 0;
    for (let i = 0; i < MAX_SHADOW_STREAKS; i++) if (this.shadowStreaks[i].active) activeShadowStreaks++;
    return {
      primaryTrailSamples: this.activeSampleCount,
      secondaryTrailSamples: this.activeSecSampleCount,
      activeInkBlobs,
      activeInkFragments,
      activeCrimsonSpikes,
      activeAfterimages,
      activeGroundDecals,
      activeClashSparks,
      activeClashFlashes,
      activeShadowStreaks,
    };
  }

  /** Checks whether any currently drawn primary/secondary ribbon quad bridges two distinct strokes (for QA tests). */
  public getRibbonStrokeDiagnostics(): {
    distinctPrimaryStrokes: number;
    primaryDrawIndices: number;
    crossStrokeBridgeCount: number;
  } {
    const strokeIds = new Set<number>();
    for (let i = 0; i < this.activeSampleCount; i++) {
      strokeIds.add(this.samples[i].strokeId);
    }
    const drawCount = this.trailGeo.drawRange.count;
    let crossStrokeBridgeCount = 0;
    for (let k = 0; k < drawCount; k += 6) {
      const a = this.trailIndices[k];
      const c = this.trailIndices[k + 1];
      const sliceA = a >> 1;
      const sliceC = c >> 1;
      if (
        sliceA < this.activeSampleCount &&
        sliceC < this.activeSampleCount &&
        this.samples[sliceA].strokeId !== this.samples[sliceC].strokeId
      ) {
        crossStrokeBridgeCount++;
      }
    }
    return {
      distinctPrimaryStrokes: strokeIds.size,
      primaryDrawIndices: drawCount,
      crossStrokeBridgeCount,
    };
  }

  private pushSliceToList(
    list: TrailSample[],
    activeCount: number,
    maxSlices: number,
    base: THREE.Vector3,
    tip: THREE.Vector3,
    lifetime: number,
    widthScale: number,
    crimsonMix: number,
    styleCode: number,
    speedNorm: number,
    strokeId: number
  ): number {
    const moveCount = Math.min(activeCount, maxSlices - 1);
    for (let i = moveCount; i > 0; i--) {
      list[i].base.copy(list[i - 1].base);
      list[i].tip.copy(list[i - 1].tip);
      list[i].age = list[i - 1].age;
      list[i].lifetime = list[i - 1].lifetime;
      list[i].widthScale = list[i - 1].widthScale;
      list[i].crimsonMix = list[i - 1].crimsonMix;
      list[i].styleCode = list[i - 1].styleCode;
      list[i].speedNorm = list[i - 1].speedNorm;
      list[i].strokeId = list[i - 1].strokeId;
    }
    list[0].base.copy(base);
    list[0].tip.copy(tip);
    list[0].age = 0;
    list[0].lifetime = lifetime;
    list[0].widthScale = widthScale;
    list[0].crimsonMix = crimsonMix;
    list[0].styleCode = styleCode;
    list[0].speedNorm = speedNorm;
    list[0].strokeId = strokeId;
    return Math.min(maxSlices, activeCount + 1);
  }

  /**
   * Writes calligraphic tapered ribbon buffers with strict per-stroke isolation:
   * - Computes `vCoord` independently per `strokeId` so consecutive combo slashes and
   *   Double Slash twin cuts each receive their own sharp entry & crescent dry-brush tail.
   * - Emits triangle indices ONLY between adjacent slices sharing the same `strokeId`,
   *   completely eliminating degenerate bridge polygons stretching across the hero.
   */
  private writeRibbonBuffers(
    list: TrailSample[],
    activeCount: number,
    geo: THREE.BufferGeometry,
    positions: Float32Array,
    uvs: Float32Array,
    lifes: Float32Array,
    crimsons: Float32Array,
    styles: Float32Array,
    indices: Uint16Array
  ): void {
    if (activeCount < 2) {
      geo.setDrawRange(0, 0);
      return;
    }

    let indexCursor = 0;
    let runStart = 0;
    while (runStart < activeCount) {
      const sid = list[runStart].strokeId;
      let runEnd = runStart;
      while (runEnd + 1 < activeCount && list[runEnd + 1].strokeId === sid) {
        runEnd++;
      }
      const runLen = runEnd - runStart + 1;
      const denom = Math.max(1, runLen - 1);

      for (let i = runStart; i <= runEnd; i++) {
        const s = list[i];
        const life = THREE.MathUtils.clamp(1 - s.age / Math.max(0.06, s.lifetime), 0, 1);
        const vCoord = (i - runStart) / denom;
        const vIdx = i * 2;

        // Genuine calligraphy stroke profile: tapered entry -> speed-reactive belly -> sharp crescent tail
        const entryFactor = THREE.MathUtils.lerp(
          0.56,
          1.0,
          THREE.MathUtils.smoothstep(vCoord, 0.0, 0.14)
        );
        const tailPinch = THREE.MathUtils.smoothstep(vCoord, 0.56, 1.0);
        const speedBelly = 0.86 + s.speedNorm * 0.24;
        const widthFactor = THREE.MathUtils.clamp(
          entryFactor * speedBelly * (1.0 - tailPinch * 0.66),
          0.22,
          1.12
        );

        // Slide base vertex toward tip as stroke tapers so the outer cutting edge stays crisp & curved
        const innerShift = THREE.MathUtils.clamp(1.0 - widthFactor, 0.0, 0.72);
        const outerPull = tailPinch * 0.12;
        _taperBase.lerpVectors(s.base, s.tip, innerShift);
        _taperTip.lerpVectors(s.tip, s.base, outerPull);

        positions[vIdx * 3] = _taperBase.x;
        positions[vIdx * 3 + 1] = _taperBase.y;
        positions[vIdx * 3 + 2] = _taperBase.z;
        uvs[vIdx * 2] = 0;
        uvs[vIdx * 2 + 1] = vCoord;
        lifes[vIdx] = life;
        crimsons[vIdx] = s.crimsonMix;
        styles[vIdx] = s.styleCode;

        positions[(vIdx + 1) * 3] = _taperTip.x;
        positions[(vIdx + 1) * 3 + 1] = _taperTip.y;
        positions[(vIdx + 1) * 3 + 2] = _taperTip.z;
        uvs[(vIdx + 1) * 2] = 1;
        uvs[(vIdx + 1) * 2 + 1] = vCoord;
        lifes[vIdx + 1] = life;
        crimsons[vIdx + 1] = s.crimsonMix;
        styles[vIdx + 1] = s.styleCode;

        if (i < runEnd) {
          const a = vIdx;
          const b = vIdx + 1;
          const c = vIdx + 2;
          const d = vIdx + 3;
          indices[indexCursor++] = a;
          indices[indexCursor++] = c;
          indices[indexCursor++] = b;
          indices[indexCursor++] = b;
          indices[indexCursor++] = c;
          indices[indexCursor++] = d;
        }
      }

      runStart = runEnd + 1;
    }

    if (indexCursor > 0) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.uv.needsUpdate = true;
      geo.attributes.aLife.needsUpdate = true;
      geo.attributes.aCrimson.needsUpdate = true;
      geo.attributes.aStyle.needsUpdate = true;
      if (geo.index) geo.index.needsUpdate = true;
      geo.setDrawRange(0, indexCursor);
    } else {
      geo.setDrawRange(0, 0);
    }
  }

  public update(
    dt: number,
    emitTrail: boolean,
    bladeBaseWorld: THREE.Vector3,
    bladeTipWorld: THREE.Vector3,
    cameraPos: THREE.Vector3,
    widthScale = 1.25,
    crimsonMix = 0.22,
    trailStyle: InkTrailStyle = 'normal',
    trailLifetime = DEFAULT_TRAIL_LIFETIME
  ): void {
    const effectiveCrimson = this.soulFlameBoost > 0
      ? Math.max(crimsonMix, 0.72 + this.soulFlameBoost * 0.24)
      : crimsonMix;
    const styleCode = styleToCode(trailStyle);

    // 1. Age existing primary & secondary trail slices and drop expired tails
    for (let i = 0; i < this.activeSampleCount; i++) {
      this.samples[i].age += dt;
    }
    while (
      this.activeSampleCount > 0 &&
      this.samples[this.activeSampleCount - 1].age >= this.samples[this.activeSampleCount - 1].lifetime
    ) {
      this.activeSampleCount--;
    }

    for (let i = 0; i < this.activeSecSampleCount; i++) {
      this.secSamples[i].age += dt;
    }
    while (
      this.activeSecSampleCount > 0 &&
      this.secSamples[this.activeSecSampleCount - 1].age >=
        this.secSamples[this.activeSecSampleCount - 1].lifetime
    ) {
      this.activeSecSampleCount--;
    }

    // 2. Emit sweeping tapered sumi-e ink brush slices (+ subtle split-bristle echo on heavy/dash)
    if (emitTrail) {
      if (!this.hasPrevEmit) {
        this.currentStrokeId++;
      }
      _bladeVec.subVectors(bladeTipWorld, bladeBaseWorld);
      const bladeLen = _bladeVec.length();
      if (bladeLen > 0.01) {
        // Start cleanly past the tsuba guard (0.14) and keep extension grounded so katana & hero read clearly
        const extFactor = THREE.MathUtils.clamp(widthScale, 1.08, 1.72);
        _extBase.copy(bladeBaseWorld).addScaledVector(_bladeVec, 0.14);
        _extTip.copy(bladeBaseWorld).addScaledVector(_bladeVec, extFactor);

        let speedNorm = 0.55;
        if (this.hasPrevEmit && this.activeSampleCount > 0) {
          const prev = this.samples[0];
          const tipDist = prev.tip.distanceTo(_extTip);
          _sweepVel.subVectors(_extTip, prev.tip).divideScalar(Math.max(dt, 0.008));
          const tipSpeed = _sweepVel.length();
          speedNorm = THREE.MathUtils.clamp((tipSpeed - 4.0) / 18.0, 0.12, 1.0);

          if (tipDist > 0.11) {
            const steps = Math.min(5, Math.ceil(tipDist / 0.11));
            _prevTip.copy(prev.tip);
            const origBaseX = prev.base.x;
            const origBaseY = prev.base.y;
            const origBaseZ = prev.base.z;
            for (let s = 1; s < steps; s++) {
              const f = s / steps;
              _midTip.lerpVectors(_prevTip, _extTip, f);
              const bx = THREE.MathUtils.lerp(origBaseX, _extBase.x, f);
              const by = THREE.MathUtils.lerp(origBaseY, _extBase.y, f);
              const bz = THREE.MathUtils.lerp(origBaseZ, _extBase.z, f);
              // Gentle radial arc preservation so circular sword sweeps never flatten into chords
              const bow = Math.sin(f * Math.PI) * Math.min(0.14, tipDist * 0.1);
              _dir.set(_midTip.x - bx, _midTip.y - by, _midTip.z - bz);
              const dLen = _dir.length();
              if (dLen > 0.001) {
                _midTip.addScaledVector(_dir, bow / dLen);
              }
              this.activeSampleCount = this.pushSliceToList(
                this.samples,
                this.activeSampleCount,
                MAX_TRAIL_SLICES,
                _midBase.set(bx, by, bz),
                _midTip,
                trailLifetime,
                widthScale,
                effectiveCrimson,
                styleCode,
                speedNorm,
                this.currentStrokeId
              );
            }
          }

          // Restrained organic ink shedding strictly when blade moves briskly (no noisy air clutter)
          if (tipSpeed > 6.5) {
            this.inkShedAccum += tipDist;
            const shedSpacing = trailStyle === 'heavy' ? 0.62 : 0.78;
            if (this.inkShedAccum > shedSpacing) {
              this.inkShedAccum = 0;
              const dropSpeed = THREE.MathUtils.clamp(tipSpeed * 0.22, 1.8, 4.4);
              _midTip.lerpVectors(_extBase, _extTip, 0.84);
              this.spawnInkSplash(
                _midTip,
                _sweepVel,
                1,
                dropSpeed,
                trailStyle === 'heavy' ? 0.92 : 0.7
              );
            }

            this.fragShedAccum += tipDist;
            const fragSpacing = trailStyle === 'heavy' ? 0.48 : 0.64;
            if (this.fragShedAccum > fragSpacing) {
              this.fragShedAccum = 0;
              _midTip.lerpVectors(_extBase, _extTip, 0.72);
              this.spawnInkFragments(
                _midTip,
                _sweepVel,
                1,
                1.9,
                trailStyle === 'heavy' ? 0.96 : 0.76
              );
            }
          }
        }

        this.activeSampleCount = this.pushSliceToList(
          this.samples,
          this.activeSampleCount,
          MAX_TRAIL_SLICES,
          _extBase,
          _extTip,
          trailLifetime,
          widthScale,
          effectiveCrimson,
          styleCode,
          speedNorm,
          this.currentStrokeId
        );
        this.hasPrevEmit = true;

        // Secondary subtle split-bristle dry-brush echo strictly on Heavy & Dash attacks
        if (trailStyle === 'heavy' || trailStyle === 'dash') {
          if (!this.hasPrevSecEmit) {
            this.currentSecStrokeId++;
          }
          _sweepNormal.crossVectors(_bladeVec, _sweepVel);
          if (_sweepNormal.lengthSq() > 0.0001) {
            _sweepNormal.normalize();
          } else {
            _sweepNormal.set(0, 1, 0);
          }
          const offsetScale = trailStyle === 'heavy' ? 0.09 : 0.06;
          _secBase
            .copy(bladeBaseWorld)
            .addScaledVector(_bladeVec, 0.44)
            .addScaledVector(_sweepNormal, offsetScale);
          _secTip
            .copy(bladeBaseWorld)
            .addScaledVector(_bladeVec, extFactor + (trailStyle === 'heavy' ? 0.34 : 0.24))
            .addScaledVector(_sweepNormal, -offsetScale * 0.55);

          if (this.hasPrevSecEmit && this.activeSecSampleCount > 0) {
            const prevSec = this.secSamples[0];
            const secDist = prevSec.tip.distanceTo(_secTip);
            if (secDist > 0.14) {
              const steps = Math.min(4, Math.ceil(secDist / 0.14));
              _prevTip.copy(prevSec.tip);
              const obx = prevSec.base.x;
              const oby = prevSec.base.y;
              const obz = prevSec.base.z;
              for (let s = 1; s < steps; s++) {
                const f = s / steps;
                _midTip.lerpVectors(_prevTip, _secTip, f);
                const bx = THREE.MathUtils.lerp(obx, _secBase.x, f);
                const by = THREE.MathUtils.lerp(oby, _secBase.y, f);
                const bz = THREE.MathUtils.lerp(obz, _secBase.z, f);
                this.activeSecSampleCount = this.pushSliceToList(
                  this.secSamples,
                  this.activeSecSampleCount,
                  MAX_SECONDARY_SLICES,
                  _midBase.set(bx, by, bz),
                  _midTip,
                  trailLifetime * 1.08,
                  widthScale,
                  Math.min(0.85, crimsonMix + 0.08),
                  styleCode,
                  speedNorm,
                  this.currentSecStrokeId
                );
              }
            }
          }

          this.activeSecSampleCount = this.pushSliceToList(
            this.secSamples,
            this.activeSecSampleCount,
            MAX_SECONDARY_SLICES,
            _secBase,
            _secTip,
            trailLifetime * 1.08,
            widthScale,
            Math.min(0.85, crimsonMix + 0.08),
            styleCode,
            speedNorm,
            this.currentSecStrokeId
          );
          this.hasPrevSecEmit = true;
        } else {
          this.hasPrevSecEmit = false;
        }
      }
    } else {
      this.hasPrevEmit = false;
      this.hasPrevSecEmit = false;
      this.inkShedAccum = 0;
      this.fragShedAccum = 0;
    }

    // Write live vertex attributes & per-stroke indices for primary & secondary ribbons
    this.writeRibbonBuffers(
      this.samples,
      this.activeSampleCount,
      this.trailGeo,
      this.trailPositions,
      this.trailUvs,
      this.trailLife,
      this.trailCrimson,
      this.trailStyle,
      this.trailIndices
    );
    this.trailMesh.visible = this.trailGeo.drawRange.count > 0;
    this.writeRibbonBuffers(
      this.secSamples,
      this.activeSecSampleCount,
      this.secTrailGeo,
      this.secTrailPositions,
      this.secTrailUvs,
      this.secTrailLife,
      this.secTrailCrimson,
      this.secTrailStyle,
      this.secTrailIndices
    );
    this.secTrailMesh.visible = this.secTrailGeo.drawRange.count > 0;

    // 3. Update Pooled Dissolving Sumi-e Samurai Afterimages
    let ghostsDirty = false;
    let activeGhosts = 0;
    for (let i = 0; i < MAX_AFTERIMAGES; i++) {
      const g = this.afterimages[i];
      if (!g.active) continue;
      ghostsDirty = true;
      g.age += dt;
      if (g.age >= g.lifetime) {
        g.active = false;
        this.afterimageDummy.scale.setScalar(0.0001);
        this.afterimageDummy.updateMatrix();
        this.afterimageInst.setMatrixAt(i, this.afterimageDummy.matrix);
        this.afterimageLifeAttr.setX(i, 0);
      } else {
        activeGhosts++;
        const t = g.age / g.lifetime;
        const life = 1 - t * t;
        g.pos.addScaledVector(g.vel, dt);
        g.vel.multiplyScalar(Math.max(0, 1 - dt * 4.2));

        this.afterimageDummy.position.copy(g.pos);
        this.afterimageDummy.rotation.set(0, g.yaw, 0);
        this.afterimageDummy.scale.set(
          0.96 + t * 0.08,
          g.scaleY * (1.0 - t * 0.06),
          1.02 + t * 0.18
        );
        this.afterimageDummy.updateMatrix();
        this.afterimageInst.setMatrixAt(i, this.afterimageDummy.matrix);
        this.afterimageLifeAttr.setX(i, life);
        this.afterimageCrimsonAttr.setX(i, g.crimsonBoost);
      }
    }
    this.afterimageInst.visible = activeGhosts > 0;
    if (ghostsDirty) {
      this.afterimageInst.instanceMatrix.needsUpdate = true;
      this.afterimageLifeAttr.needsUpdate = true;
      this.afterimageCrimsonAttr.needsUpdate = true;
    }

    // 4. Update Pooled Matte Sumi-Ink Splash Droplets
    let blobsDirty = false;
    let activeBlobs = 0;
    for (let i = 0; i < MAX_INK_BLOBS; i++) {
      const b = this.inkBlobs[i];
      if (!b.active) continue;
      blobsDirty = true;
      b.age += dt;
      if (b.age >= b.lifetime) {
        b.active = false;
        this.blobDummy.scale.setScalar(0.0001);
        this.blobDummy.updateMatrix();
        this.inkBlobInst.setMatrixAt(i, this.blobDummy.matrix);
      } else {
        activeBlobs++;
        const t = b.age / b.lifetime;
        b.vel.y -= 7.2 * dt;
        b.vel.multiplyScalar(Math.max(0, 1 - dt * 2.8));
        b.pos.addScaledVector(b.vel, dt);
        b.rotZ += b.spin * dt;

        const popIn = Math.min(1, t * 8.0);
        const fadeOut = 1 - Math.pow(t, 2.2);
        const sc = Math.max(0.001, b.baseScale * (0.58 + popIn * 0.56) * fadeOut);

        this.blobDummy.position.copy(b.pos);
        this.blobDummy.lookAt(cameraPos);
        _camQuat.copy(this.blobDummy.quaternion);
        _rotZQuat.setFromAxisAngle(_axisZ, b.rotZ);
        this.blobDummy.quaternion.copy(_camQuat).multiply(_rotZQuat);
        this.blobDummy.scale.set(sc, sc * (0.86 + 0.24 * popIn), sc);
        this.blobDummy.updateMatrix();
        this.inkBlobInst.setMatrixAt(i, this.blobDummy.matrix);
      }
    }
    this.inkBlobInst.visible = activeBlobs > 0;
    if (blobsDirty) {
      this.inkBlobInst.instanceMatrix.needsUpdate = true;
    }

    // 5. Update Pooled Fine Dispersing Ink Flecks
    let fragsDirty = false;
    let activeFrags = 0;
    for (let i = 0; i < MAX_INK_FRAGMENTS; i++) {
      const f = this.inkFrags[i];
      if (!f.active) continue;
      fragsDirty = true;
      f.age += dt;
      if (f.age >= f.lifetime) {
        f.active = false;
        this.fragDummy.scale.setScalar(0.0001);
        this.fragDummy.updateMatrix();
        this.inkFragInst.setMatrixAt(i, this.fragDummy.matrix);
      } else {
        activeFrags++;
        const t = f.age / f.lifetime;
        const curl = Math.sin(f.age * 4.8 + f.driftPhase);
        f.vel.x += curl * 0.72 * dt;
        f.vel.y -= 1.45 * dt;
        f.vel.z += Math.cos(f.age * 4.1 + f.driftPhase) * 0.72 * dt;
        f.vel.multiplyScalar(Math.max(0, 1 - dt * 2.4));
        f.pos.addScaledVector(f.vel, dt);
        f.rotZ += f.spin * dt;

        const sc = Math.max(0.001, f.baseScale * (0.72 + Math.min(1, t * 5) * 0.34) * (1 - t * t));
        this.fragDummy.position.copy(f.pos);
        this.fragDummy.lookAt(cameraPos);
        _camQuat.copy(this.fragDummy.quaternion);
        _rotZQuat.setFromAxisAngle(_axisZ, f.rotZ);
        this.fragDummy.quaternion.copy(_camQuat).multiply(_rotZQuat);
        this.fragDummy.scale.set(sc * 1.14, sc * 0.82, sc);
        this.fragDummy.updateMatrix();
        this.inkFragInst.setMatrixAt(i, this.fragDummy.matrix);
      }
    }
    this.inkFragInst.visible = activeFrags > 0;
    if (fragsDirty) {
      this.inkFragInst.instanceMatrix.needsUpdate = true;
    }

    // 6. Update Pooled Directional Crimson Impact Shards
    let spikesDirty = false;
    let activeSpikes = 0;
    for (let i = 0; i < MAX_CRIMSON_SPIKES; i++) {
      const s = this.spikes[i];
      if (!s.active) continue;
      spikesDirty = true;
      s.age += dt;
      if (s.age >= s.lifetime) {
        s.active = false;
        this.spikeDummy.scale.setScalar(0.0001);
        this.spikeDummy.updateMatrix();
        this.spikeInst.setMatrixAt(i, this.spikeDummy.matrix);
      } else {
        activeSpikes++;
        const t = s.age / s.lifetime;
        s.vel.y -= 9.8 * dt;
        s.vel.multiplyScalar(Math.max(0, 1 - dt * 2.8));
        s.pos.addScaledVector(s.vel, dt);
        _dir.copy(s.vel);
        const speed = _dir.length();
        if (speed > 0.01) {
          _dir.divideScalar(speed);
          _quat.setFromUnitVectors(_up, _dir);
          this.spikeDummy.quaternion.copy(_quat);
        }
        const fade = Math.max(0.001, 1 - t * t);
        this.spikeDummy.position.copy(s.pos);
        this.spikeDummy.scale.set(
          s.scale * fade * 0.78,
          s.scale * (0.78 + Math.min(2.1, speed * 0.3)) * fade,
          s.scale * fade * 0.78
        );
        this.spikeDummy.updateMatrix();
        this.spikeInst.setMatrixAt(i, this.spikeDummy.matrix);
      }
    }
    this.spikeInst.visible = activeSpikes > 0;
    if (spikesDirty) {
      this.spikeInst.instanceMatrix.needsUpdate = true;
    }

    // 7. Update Transient Slash-Aligned Ground Ink Brush Scars
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const d = this.groundDecals[i];
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.lifetime) {
        d.active = false;
        d.mesh.visible = false;
        d.mat.opacity = 0;
      } else {
        const t = d.age / d.lifetime;
        const expand = 1 - Math.pow(1 - Math.min(1, d.age / 0.1), 3);
        d.mesh.scale.setScalar(d.maxScale * (0.35 + expand * 0.65));
        const fadeStart = 0.45;
        d.mat.opacity =
          t < fadeStart
            ? 0.92
            : 0.92 * (1 - THREE.MathUtils.smootherstep(t, fadeStart, 1.0));
      }
    }

    // 8. Update Pooled Blue-White Block/Parry Clash Sparks
    let clashSparksDirty = false;
    let activeClashSparks = 0;
    for (let i = 0; i < MAX_CLASH_SPARKS; i++) {
      const s = this.clashSparks[i];
      if (!s.active) continue;
      clashSparksDirty = true;
      s.age += dt;
      if (s.age >= s.lifetime) {
        s.active = false;
        this.clashSparkDummy.scale.setScalar(0.0001);
        this.clashSparkDummy.updateMatrix();
        this.clashSparkInst.setMatrixAt(i, this.clashSparkDummy.matrix);
      } else {
        activeClashSparks++;
        const t = s.age / s.lifetime;
        s.vel.y -= 11.2 * dt;
        s.vel.multiplyScalar(Math.max(0, 1 - dt * 3.1));
        s.pos.addScaledVector(s.vel, dt);
        _dir.copy(s.vel);
        const speed = _dir.length();
        if (speed > 0.01) {
          _dir.divideScalar(speed);
          _quat.setFromUnitVectors(_up, _dir);
          this.clashSparkDummy.quaternion.copy(_quat);
        }
        const fade = Math.max(0.001, 1 - t * t);
        this.clashSparkDummy.position.copy(s.pos);
        this.clashSparkDummy.scale.set(
          s.scale * fade * 0.72,
          s.scale * (0.82 + Math.min(2.4, speed * 0.32)) * fade,
          s.scale * fade * 0.72
        );
        this.clashSparkDummy.updateMatrix();
        this.clashSparkInst.setMatrixAt(i, this.clashSparkDummy.matrix);
      }
    }
    this.clashSparkInst.visible = activeClashSparks > 0;
    if (clashSparksDirty) {
      this.clashSparkInst.instanceMatrix.needsUpdate = true;
    }

    // 9. Update Pooled Blue-White Block/Parry Clash Flashes
    let flashesDirty = false;
    let activeFlashes = 0;
    for (let i = 0; i < MAX_CLASH_FLASHES; i++) {
      const f = this.clashFlashes[i];
      if (!f.active) continue;
      flashesDirty = true;
      f.age += dt;
      if (f.age >= f.lifetime) {
        f.active = false;
        this.clashFlashDummy.scale.setScalar(0.0001);
        this.clashFlashDummy.updateMatrix();
        this.clashFlashInst.setMatrixAt(i, this.clashFlashDummy.matrix);
      } else {
        activeFlashes++;
        const t = f.age / f.lifetime;
        const burst = t < 0.25 ? THREE.MathUtils.lerp(0.45, 1.0, t / 0.25) : 1.0 - (t - 0.25) / 0.75;
        const sc = Math.max(0.001, f.maxScale * burst);
        this.clashFlashDummy.position.copy(f.pos);
        this.clashFlashDummy.lookAt(cameraPos);
        _camQuat.copy(this.clashFlashDummy.quaternion);
        _rotZQuat.setFromAxisAngle(_axisZ, f.rotZ + t * 0.45);
        this.clashFlashDummy.quaternion.copy(_camQuat).multiply(_rotZQuat);
        this.clashFlashDummy.scale.set(sc, sc, sc);
        this.clashFlashDummy.updateMatrix();
        this.clashFlashInst.setMatrixAt(i, this.clashFlashDummy.matrix);
      }
    }
    this.clashFlashInst.visible = activeFlashes > 0;
    if (flashesDirty) {
      this.clashFlashInst.instanceMatrix.needsUpdate = true;
    }

    // 10. Update Pooled Shadow Dash Crimson-Black Energy Streaks
    let streaksDirty = false;
    let activeStreaks = 0;
    for (let i = 0; i < MAX_SHADOW_STREAKS; i++) {
      const s = this.shadowStreaks[i];
      if (!s.active) continue;
      streaksDirty = true;
      s.age += dt;
      if (s.age >= s.lifetime) {
        s.active = false;
        this.shadowStreakDummy.scale.setScalar(0.0001);
        this.shadowStreakDummy.updateMatrix();
        this.shadowStreakInst.setMatrixAt(i, this.shadowStreakDummy.matrix);
      } else {
        activeStreaks++;
        const t = s.age / s.lifetime;
        s.vel.multiplyScalar(Math.max(0, 1 - dt * 5.2));
        s.pos.addScaledVector(s.vel, dt);
        _dir.copy(s.vel);
        const speed = _dir.length();
        if (speed > 0.01) {
          _dir.divideScalar(speed);
          _quat.setFromUnitVectors(_up, _dir);
          this.shadowStreakDummy.quaternion.copy(_quat);
        }
        const fade = Math.max(0.001, 1 - t * t);
        this.shadowStreakDummy.position.copy(s.pos);
        this.shadowStreakDummy.scale.set(
          s.scale * fade * 0.72,
          s.scale * (0.9 + Math.min(2.2, speed * 0.25)) * fade,
          s.scale * fade * 0.72
        );
        this.shadowStreakDummy.updateMatrix();
        this.shadowStreakInst.setMatrixAt(i, this.shadowStreakDummy.matrix);
      }
    }
    this.shadowStreakInst.visible = activeStreaks > 0;
    if (streaksDirty) {
      this.shadowStreakInst.instanceMatrix.needsUpdate = true;
    }

    // 11. Update Pooled Shadow Ink Evasion Sumi-e Brushstroke Sweeps
    for (let i = 0; i < MAX_EVASION_SWEEPS; i++) {
      const sw = this.evasionSweeps[i];
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.lifetime) {
        sw.active = false;
        sw.mesh.visible = false;
        sw.mat.opacity = 0;
      } else {
        const t = sw.age / sw.lifetime;
        const stretch = 1 - Math.pow(1 - Math.min(1, t * 2.4), 3);
        const fade = t < 0.34 ? 1.0 : 1 - THREE.MathUtils.smootherstep(t, 0.34, 1.0);
        sw.mesh.scale.set(Math.max(0.2, sw.length * (0.35 + 0.65 * stretch)), sw.height * (0.94 + t * 0.14), 1);
        sw.mat.opacity = (i % 2 === 0 ? 0.94 : 0.72) * fade;
      }
    }
  }

  public dispose(): void {
    this.brushNoiseTex.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.secTrailGeo.dispose();
    this.secTrailMat.dispose();
    this.afterimageGeo.dispose();
    this.afterimageMat.dispose();
    this.inkBlobGeo.dispose();
    this.inkBlobTex.dispose();
    this.inkBlobMat.dispose();
    this.inkFragGeo.dispose();
    this.inkFragTex.dispose();
    this.inkFragMat.dispose();
    this.spikeGeo.dispose();
    this.spikeMat.dispose();
    this.clashSparkGeo.dispose();
    this.clashSparkMat.dispose();
    this.clashFlashGeo.dispose();
    this.clashFlashTex.dispose();
    this.clashFlashMat.dispose();
    this.shadowStreakGeo.dispose();
    this.shadowStreakMat.dispose();
    this.evasionSweepGeo.dispose();
    this.evasionSweepTex.dispose();
    this.evasionSweeps.forEach((s) => s.mat.dispose());
    this.decalGeo.dispose();
    this.decalTex.dispose();
    this.groundDecals.forEach((d) => d.mat.dispose());
  }
}

/** Procedural irregular sumi-e black brushstroke sweep with blood-crimson edge filaments. */
function createEvasionBrushTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Main dry-brush black sumi-e core streaking from left (tail) to right (reform head)
  for (let pass = 0; pass < 9; pass++) {
    const yBase = h * 0.5 + (pass - 4) * 9.5;
    const thick = pass >= 3 && pass <= 5 ? 24 : 9 + (pass % 3) * 5;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, 'rgba(5, 4, 6, 0.0)');
    grad.addColorStop(0.16, 'rgba(7, 5, 8, 0.88)');
    grad.addColorStop(0.68, 'rgba(10, 6, 10, 0.94)');
    grad.addColorStop(0.92, 'rgba(14, 6, 10, 0.62)');
    grad.addColorStop(1.0, 'rgba(14, 6, 10, 0.0)');

    ctx.strokeStyle = grad;
    ctx.lineWidth = thick;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.02, yBase + Math.sin(pass * 1.9) * 6);
    for (let x = 0.1; x <= 0.98; x += 0.08) {
      const wave =
        Math.sin(x * 13 + pass * 1.7) * (6 + (pass % 3) * 3) +
        Math.cos(x * 23 + pass * 0.9) * 4;
      ctx.lineTo(w * x, yBase + wave);
    }
    ctx.stroke();
  }

  // Hot crimson energy filament running down the brush spine
  for (let f = 0; f < 3; f++) {
    const yOff = (f - 1) * 14;
    const cGrad = ctx.createLinearGradient(0, 0, w, 0);
    cGrad.addColorStop(0.0, 'rgba(180, 18, 32, 0.0)');
    cGrad.addColorStop(0.28, 'rgba(215, 24, 42, 0.72)');
    cGrad.addColorStop(0.75, 'rgba(255, 58, 48, 0.92)');
    cGrad.addColorStop(0.96, 'rgba(255, 118, 86, 0.65)');
    cGrad.addColorStop(1.0, 'rgba(255, 118, 86, 0.0)');
    ctx.strokeStyle = cGrad;
    ctx.lineWidth = f === 1 ? 7 : 3.2;
    ctx.beginPath();
    ctx.moveTo(w * 0.12, h * 0.5 + yOff);
    for (let x = 0.18; x <= 0.96; x += 0.07) {
      ctx.lineTo(w * x, h * 0.5 + yOff + Math.sin(x * 27 + f * 2.1) * 8);
    }
    ctx.stroke();
  }

  // Scattered ink droplets flanking the stroke
  for (let i = 0; i < 42; i++) {
    const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const ry = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const x = Math.abs(rx) * w * 0.92 + w * 0.04;
    const y = h * 0.5 + (Math.abs(ry) - 0.5) * h * 0.86;
    const r = 1.6 + (i % 4) * 1.4;
    ctx.fillStyle = i % 5 === 0 ? 'rgba(220, 32, 48, 0.82)' : 'rgba(8, 5, 8, 0.86)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
