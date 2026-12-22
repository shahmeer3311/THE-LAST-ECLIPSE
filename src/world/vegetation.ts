import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from './materials';
import { groundHeightAt } from './terrain';
import { CollisionVolume, EnvironmentModule, createSeededRandom } from './types';
import type { GraphicsQualityProfile } from './graphicsQuality';

export interface VegetationModuleResult extends EnvironmentModule {
  applyQuality: (profile: GraphicsQualityProfile) => void;
}

/**
 * Generates an organic tapered trunk or gnarled Japanese maple limb along a 3D spline
 * with natural basal root flare and subtle bark-twist irregularity.
 */
function createTaperedBranchGeometry(
  points: THREE.Vector3[],
  radiusStart: number,
  radiusEnd: number,
  tubularSegments = 12,
  radialSegments = 6,
  withRootFlare = false
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1, radialSegments, false);

  const pos = geo.attributes.position;
  const ringVerts = radialSegments + 1;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, center);
    const flare =
      withRootFlare && t < 0.18 ? 1 + Math.pow(1 - t / 0.18, 2) * 0.56 : 1;
    // Slight organic gnarl knot swell mid-trunk
    const gnarl = 1 + Math.sin(t * Math.PI * 3.0) * 0.06;
    const radius =
      THREE.MathUtils.lerp(radiusStart, radiusEnd, Math.pow(t, 0.84)) * flare * gnarl;

    for (let j = 0; j < ringVerts; j++) {
      const idx = i * ringVerts + j;
      v.fromBufferAttribute(pos, idx).sub(center).multiplyScalar(radius).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Primary sculpted volumetric Japanese maple foliage cloud pad:
 * A softly undulating ruffled dome shell + gentle curved under-canopy leaf bough
 * mapped to our airy 5-lobed maple leaf texture — zero flat intersecting X-card seams!
 */
function createMapleCrownCloudGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Ruffled asymmetric upper foliage dome (fuller vertical profile so eye-level silhouettes stay lush)
  const dome = new THREE.SphereGeometry(1.36, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.66);
  const pos = dome.attributes.position;
  const uv = dome.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const rad = Math.hypot(vx, vz);

    // Organic scalloped maple-bough lobe undulations
    const lobe = 0.86 + 0.19 * Math.sin(ang * 3.0 + 0.4) + 0.1 * Math.cos(ang * 5.0 - 0.7);
    const nx = vx * lobe * 1.14;
    const nz = vz * lobe * 0.96;
    const ny = (vy - 0.42) * 0.68 + Math.sin(ang * 2.0) * rad * 0.1;
    pos.setXYZ(i, nx, ny, nz);

    const u = THREE.MathUtils.clamp(0.5 + nx / 3.1, 0.02, 0.98);
    const vCoord = THREE.MathUtils.clamp(0.5 + nz / 2.8, 0.02, 0.98);
    uv.setXY(i, u, vCoord);
  }
  dome.computeVertexNormals();
  parts.push(dome);

  // Two opposing curved outer maple bough skirts for rich 3D side-view foliage volume
  const skirtSpecs = [
    { rx: -0.62, ry: 0.35, tx: 0.2, ty: -0.14, tz: 0.38 },
    { rx: -0.58, ry: -2.25, tx: -0.22, ty: -0.1, tz: -0.34 },
  ];
  for (const s of skirtSpecs) {
    const skirt = new THREE.PlaneGeometry(2.1, 1.25, 2, 2);
    const sp = skirt.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const sx = sp.getX(i);
      const sy = sp.getY(i);
      sp.setZ(i, -sx * sx * 0.15 - sy * sy * 0.1);
    }
    skirt.rotateX(s.rx);
    skirt.rotateY(s.ry);
    skirt.translate(s.tx, s.ty, s.tz);
    skirt.computeVertexNormals();
    parts.push(skirt);
  }

  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Secondary airy curved maple bough-tip sprig geometry for lacy irregular
 * silhouettes and varied canopy density along outer branches.
 */
function createMapleWispySprigGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(1.95, 1.45, 3, 3);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Gentle graceful maple-bough arch curving downward toward outer tips
    const droop = -(x * x * 0.14 + z * z * 0.16) + x * 0.1;
    pos.setY(i, 0.18 + droop);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-segment curving grass tuft geometry for organic ground integration.
 */
function createArchingGrassTuftGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  const bladeCount = 6;

  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.34;
    const height = 0.36 + ((i * 37) % 10) * 0.028;
    const width = 0.072;
    const bend = 0.18 + (i % 3) * 0.08;

    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const px = -sin * width;
    const pz = cos * width;
    const mx = cos * bend * 0.38;
    const mz = sin * bend * 0.38;
    const tx = cos * bend;
    const tz = sin * bend;
    const midY = height * 0.56;

    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array([
      -px, 0, -pz,
      px, 0, pz,
      mx + px * 0.55, midY, mz + pz * 0.55,

      -px, 0, -pz,
      mx + px * 0.55, midY, mz + pz * 0.55,
      mx - px * 0.55, midY, mz - pz * 0.55,

      mx - px * 0.55, midY, mz - pz * 0.55,
      mx + px * 0.55, midY, mz + pz * 0.55,
      tx, height, tz,
    ]);
    const uvs = new Float32Array([
      0, 0, 1, 0, 0.8, 0.55,
      0, 0, 0.8, 0.55, 0.2, 0.55,
      0.2, 0.55, 0.8, 0.55, 0.5, 1,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    blades.push(geo);
  }

  const merged = mergeGeometries(blades, false)!;
  blades.forEach((b) => b.dispose());
  return merged;
}

/**
 * Natural distant Japanese mountain cedar / pine forest silhouette built from
 * wide, flattened, organically ruffled horizontal bough shelves — zero harsh
 * triangular cones AND zero bulbous stacked balls, while cutting triangle count ~55%.
 */
function createOrganicForestTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = createSeededRandom(33719);

  const trunk = new THREE.CylinderGeometry(0.16, 0.32, 4.4, 5);
  trunk.translate(0, 2.2, 0);
  parts.push(trunk);

  // 4 layered asymmetric sweeping Japanese cedar bough tiers (broad & flat-bottomed)
  const boughs = [
    { x: -0.42, y: 3.8, z: 0.22, rx: 2.85, ry: 0.88, rz: 2.55 },
    { x: 0.48, y: 5.2, z: -0.26, rx: 2.35, ry: 0.84, rz: 2.15 },
    { x: -0.24, y: 6.7, z: -0.14, rx: 1.75, ry: 0.8, rz: 1.62 },
    { x: 0.12, y: 8.1, z: 0.1, rx: 1.12, ry: 0.86, rz: 1.05 },
  ];

  for (const b of boughs) {
    const shelf = new THREE.SphereGeometry(1.0, 5, 3);
    const pos = shelf.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const ang = Math.atan2(vz, vx);
      // Sweeping scalloped cedar branch tips with flat undersides
      const spread = 0.8 + 0.28 * Math.sin(ang * 3.0 + b.y * 1.1) + (rand() - 0.5) * 0.14;
      const flatBottom = vy < 0 ? 0.48 : 1.08;
      // Gentle outer tip droop like old mountain sugi/hinoki boughs
      const tipDroop = Math.hypot(vx, vz) * 0.18;
      pos.setXYZ(
        i,
        vx * b.rx * spread + b.x,
        vy * b.ry * flatBottom - tipDroop + b.y,
        vz * b.rz * spread + b.z
      );
    }
    shelf.computeVertexNormals();
    parts.push(shelf);
  }

  const normalized = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (g !== p) p.dispose();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    return g;
  });

  const merged = mergeGeometries(normalized, false)!;
  normalized.forEach((p) => p.dispose());
  return merged;
}

type MapleArchetype = 'sweeping' | 'forked' | 'windswept' | 'sentinel';

interface TreePlacement {
  x: number;
  z: number;
  heightScale: number;
  spreadScale: number;
  density: number; // Controls natural lushness vs airy gnarled sparseness
  rotY: number;
  leanX: number;
  leanZ: number;
  archetype: MapleArchetype;
  paletteShift: number;
  seed: number;
  registerCollider: boolean;
}

interface FoliageSlot {
  pos: THREE.Vector3;
  rot: THREE.Euler;
  scale: THREE.Vector3;
  color: THREE.Color;
}

export function createVegetationModule(
  materials: MaterialLibrary,
  colliders: CollisionVolume[]
): VegetationModuleResult {
  const group = new THREE.Group();
  group.name = 'ShrineVegetation';
  const geometries: THREE.BufferGeometry[] = [];
  const rand = createSeededRandom(88421);

  // 1. Sculptural Japanese Maple Trees with multi-order branching & volumetric layered foliage
  const treeSpecs: TreePlacement[] = [
    // Iconic twin hero maples framing the crimson moon — distinct natural silhouettes
    {
      x: -11.4,
      z: -15.6,
      heightScale: 1.26,
      spreadScale: 1.36,
      density: 1.12,
      rotY: 0.25,
      leanX: 2.15,
      leanZ: 0.95,
      archetype: 'sweeping',
      paletteShift: 0.14,
      seed: 101,
      registerCollider: true,
    },
    {
      x: 11.4,
      z: -15.6,
      heightScale: 1.15,
      spreadScale: 1.24,
      density: 1.04,
      rotY: -0.62,
      leanX: -1.9,
      leanZ: 0.8,
      archetype: 'forked',
      paletteShift: -0.1,
      seed: 202,
      registerCollider: true,
    },
    // Varied courtyard perimeter maples
    {
      x: -15.2,
      z: 5.2,
      heightScale: 1.0,
      spreadScale: 1.12,
      density: 0.82, // Airier wind-worn maple near ruined west wing
      rotY: 1.15,
      leanX: 1.55,
      leanZ: -0.65,
      archetype: 'windswept',
      paletteShift: -0.24,
      seed: 303,
      registerCollider: true,
    },
    {
      x: 15.2,
      z: -13.2,
      heightScale: 0.9,
      spreadScale: 0.96,
      density: 0.92,
      rotY: 2.25,
      leanX: -0.95,
      leanZ: 0.6,
      archetype: 'sentinel',
      paletteShift: 0.26,
      seed: 404,
      registerCollider: true,
    },
    {
      x: -14.8,
      z: 15.8,
      heightScale: 1.14,
      spreadScale: 1.08,
      density: 0.98,
      rotY: 0.72,
      leanX: 1.25,
      leanZ: -1.15,
      archetype: 'forked',
      paletteShift: 0.04,
      seed: 505,
      registerCollider: true,
    },
    {
      x: 12.6,
      z: 16.2,
      heightScale: 0.94,
      spreadScale: 1.1,
      density: 0.88,
      rotY: -1.42,
      leanX: -1.2,
      leanZ: -0.85,
      archetype: 'sweeping',
      paletteShift: -0.18,
      seed: 606,
      registerCollider: true,
    },
    // Outer maples peeking above perimeter walls for multi-layered skyline depth
    {
      x: -22.5,
      z: -21.0,
      heightScale: 1.4,
      spreadScale: 1.32,
      density: 1.0,
      rotY: 0.45,
      leanX: 1.35,
      leanZ: 1.15,
      archetype: 'sentinel',
      paletteShift: -0.2,
      seed: 707,
      registerCollider: false,
    },
    {
      x: 22.8,
      z: -20.5,
      heightScale: 1.3,
      spreadScale: 1.24,
      density: 0.9,
      rotY: -0.85,
      leanX: -1.25,
      leanZ: 0.95,
      archetype: 'windswept',
      paletteShift: 0.12,
      seed: 808,
      registerCollider: false,
    },
    {
      x: -16.4,
      z: -28.8,
      heightScale: 1.2,
      spreadScale: 1.16,
      density: 0.95,
      rotY: 1.8,
      leanX: 0.9,
      leanZ: 0.55,
      archetype: 'forked',
      paletteShift: -0.15,
      seed: 909,
      registerCollider: false,
    },
    {
      x: 16.8,
      z: -28.2,
      heightScale: 1.08,
      spreadScale: 1.2,
      density: 0.92,
      rotY: -1.85,
      leanX: -0.85,
      leanZ: 0.65,
      archetype: 'sweeping',
      paletteShift: 0.2,
      seed: 1010,
      registerCollider: false,
    },
  ];

  const trunkGeos: THREE.BufferGeometry[] = [];
  const crownSlots: FoliageSlot[] = [];
  const sprigSlots: FoliageSlot[] = [];

  const autumnPalette = [
    new THREE.Color('#c93836'), // rich sumi-e maple crimson
    new THREE.Color('#a6262a'), // deep lacquer red
    new THREE.Color('#dc5848'), // painterly vermilion highlight
    new THREE.Color('#841c24'), // shadowed oxblood maple
    new THREE.Color('#b33030'), // classic Japanese momiji red
    new THREE.Color('#5c1820'), // deep under-canopy ink-russet
  ];

  const shadeAutumnColor = (
    tRand: () => number,
    heightNorm: number,
    paletteShift: number,
    isLowerShade: boolean
  ): THREE.Color => {
    const col = autumnPalette[Math.floor(tRand() * autumnPalette.length)].clone();
    col.multiplyScalar((isLowerShade ? 0.72 : 0.88) + heightNorm * 0.26);
    if (paletteShift > 0) {
      col.r = Math.min(1, col.r + paletteShift * 0.14);
      col.g = Math.min(1, col.g + paletteShift * 0.055);
    } else if (paletteShift < 0) {
      col.multiplyScalar(1 + paletteShift * 0.18);
    }
    return col;
  };

  treeSpecs.forEach((spec, tIdx) => {
    const tRand = createSeededRandom(spec.seed);
    const gy = groundHeightAt(spec.x, spec.z);
    const hs = spec.heightScale;
    const ss = spec.spreadScale;

    // 5-point sinuous gnarled main trunk with graceful S-curve posture
    const twistX = (tRand() - 0.5) * 0.85;
    const twistZ = (tRand() - 0.5) * 0.75;
    const p0 = new THREE.Vector3(0, -0.32, 0);
    const p1 = new THREE.Vector3(
      spec.leanX * 0.18 + twistX * 0.45,
      1.15 * hs,
      spec.leanZ * 0.18 + twistZ * 0.45
    );
    const p2 = new THREE.Vector3(
      spec.leanX * 0.52 - twistX * 0.38,
      2.45 * hs,
      spec.leanZ * 0.42 + twistZ * 0.32
    );
    const p3 = new THREE.Vector3(
      spec.leanX * 0.85 + twistX * 0.22,
      3.75 * hs,
      spec.leanZ * 0.68 - twistZ * 0.2
    );
    const p4 = new THREE.Vector3(
      spec.leanX * (spec.archetype === 'sweeping' ? 1.18 : 0.92),
      (spec.archetype === 'sentinel' ? 5.55 : 4.85) * hs,
      spec.leanZ * 0.82
    );

    const trunkCurve = new THREE.CatmullRomCurve3([p0, p1, p2, p3, p4]);
    const trunkGeo = createTaperedBranchGeometry(
      [p0, p1, p2, p3, p4],
      0.46 * ((hs + ss) * 0.5),
      0.13 * ss,
      14,
      6,
      true
    );
    trunkGeo.translate(spec.x, gy, spec.z);
    trunkGeos.push(trunkGeo);

    // Secondary lower co-dominant fork trunk on 'forked' archetype
    if (spec.archetype === 'forked') {
      const fAngle = spec.rotY + 1.42 + (tRand() - 0.5) * 0.45;
      const forkStart = trunkCurve.getPointAt(0.32);
      const forkMid = forkStart.clone().add(
        new THREE.Vector3(Math.cos(fAngle) * 1.15 * ss, 1.45 * hs, Math.sin(fAngle) * 1.15 * ss)
      );
      const forkTip = forkMid.clone().add(
        new THREE.Vector3(
          Math.cos(fAngle + 0.25) * 1.45 * ss,
          1.35 * hs,
          Math.sin(fAngle + 0.25) * 1.45 * ss
        )
      );
      const forkGeo = createTaperedBranchGeometry([forkStart, forkMid, forkTip], 0.25 * ss, 0.075 * ss, 8, 5);
      forkGeo.translate(spec.x, gy, spec.z);
      trunkGeos.push(forkGeo);
    }

    // 4 twisting surface buttress roots gripping soil & stone crevices
    for (let r = 0; r < 4; r++) {
      const ra = spec.rotY + (r / 4) * Math.PI * 2 + (tRand() - 0.5) * 0.55;
      const rLen = (1.15 + tRand() * 0.72) * ss;
      const rootPts = [
        new THREE.Vector3(0, 0.46 * hs, 0),
        new THREE.Vector3(Math.cos(ra) * rLen * 0.46, 0.16 * hs, Math.sin(ra) * rLen * 0.46),
        new THREE.Vector3(Math.cos(ra + 0.16) * rLen, -0.2, Math.sin(ra + 0.16) * rLen),
      ];
      const rootGeo = createTaperedBranchGeometry(rootPts, 0.21 * ss, 0.05 * ss, 5, 5);
      rootGeo.translate(spec.x, gy, spec.z);
      trunkGeos.push(rootGeo);
    }

    // Multi-order sinuous primary limbs (dip-then-lift momiji arc) + forked secondary twigs
    const branchCount = spec.archetype === 'sweeping' ? 6 : spec.archetype === 'sentinel' ? 5 : 6;
    for (let b = 0; b < branchCount; b++) {
      const startT = THREE.MathUtils.clamp(0.4 + (b / branchCount) * 0.54 + (tRand() - 0.5) * 0.07, 0.35, 0.96);
      const origin = trunkCurve.getPointAt(startT);

      let bAngle = spec.rotY + b * 2.39996 + (tRand() - 0.5) * 0.76;
      if (spec.archetype === 'windswept') {
        const leanAng = Math.atan2(spec.leanZ, spec.leanX);
        bAngle = leanAng + (tRand() - 0.5) * 2.05;
      }

      const isLowerLimb = b < 2;
      const reach = (isLowerLimb ? 2.85 + tRand() * 1.95 : 1.85 + tRand() * 1.75) * ss;
      const rise = (isLowerLimb ? 0.38 + tRand() * 0.85 : 0.9 + tRand() * 1.38) * hs;

      // 4-point dip-and-lift Japanese maple bough sweep
      const shoulder = new THREE.Vector3(
        origin.x + Math.cos(bAngle) * reach * 0.32,
        origin.y + rise * 0.45,
        origin.z + Math.sin(bAngle) * reach * 0.32
      );
      const elbow = new THREE.Vector3(
        origin.x + Math.cos(bAngle + (tRand() - 0.5) * 0.22) * reach * 0.66,
        origin.y + rise * (isLowerLimb ? 0.32 : 0.72), // graceful mid-bough dip on lower limbs
        origin.z + Math.sin(bAngle + (tRand() - 0.5) * 0.22) * reach * 0.66
      );
      const tip = new THREE.Vector3(
        origin.x + Math.cos(bAngle + (tRand() - 0.5) * 0.3) * reach,
        origin.y + rise * 1.05, // subtle upward lift at foliage tip
        origin.z + Math.sin(bAngle + (tRand() - 0.5) * 0.3) * reach
      );

      const limbGeo = createTaperedBranchGeometry([origin, shoulder, elbow, tip], 0.165 * ss, 0.038 * ss, 8, 5);
      limbGeo.translate(spec.x, gy, spec.z);
      trunkGeos.push(limbGeo);

      // Forked secondary twig A
      const subAngle = bAngle + (b % 2 === 0 ? 0.62 : -0.62) + (tRand() - 0.5) * 0.35;
      const subReach = reach * (0.44 + tRand() * 0.24);
      const subTip = new THREE.Vector3(
        elbow.x + Math.cos(subAngle) * subReach,
        elbow.y + (0.36 + tRand() * 0.62) * hs,
        elbow.z + Math.sin(subAngle) * subReach
      );
      const subGeo = createTaperedBranchGeometry([elbow, subTip], 0.08 * ss, 0.025 * ss, 5, 4);
      subGeo.translate(spec.x, gy, spec.z);
      trunkGeos.push(subGeo);

      // Place volumetric ruffled crown pads & lacy hanging sprigs with density variation
      const addCrownPad = (anchor: THREE.Vector3, baseScale: number, lowerShade: boolean) => {
        const worldPos = new THREE.Vector3(
          spec.x + anchor.x + (tRand() - 0.5) * 0.55 * ss,
          gy + anchor.y + (tRand() - 0.28) * 0.36 * hs,
          spec.z + anchor.z + (tRand() - 0.5) * 0.55 * ss
        );
        const hNorm = THREE.MathUtils.clamp((worldPos.y - gy) / (6.6 * hs), 0, 1);
        const sX = baseScale * (0.95 + tRand() * 0.45);
        const sY = baseScale * (0.68 + tRand() * 0.36);
        const sZ = baseScale * (0.92 + tRand() * 0.42);
        crownSlots.push({
          pos: worldPos,
          rot: new THREE.Euler(
            (tRand() - 0.5) * 0.3,
            tRand() * Math.PI * 2,
            (tRand() - 0.5) * 0.3
          ),
          scale: new THREE.Vector3(sX, sY, sZ),
          color: shadeAutumnColor(tRand, hNorm, spec.paletteShift, lowerShade),
        });
      };

      const addWispySprig = (anchor: THREE.Vector3, baseScale: number) => {
        const a = tRand() * Math.PI * 2;
        const dist = (0.45 + tRand() * 0.75) * ss;
        const worldPos = new THREE.Vector3(
          spec.x + anchor.x + Math.cos(a) * dist,
          gy + anchor.y + (tRand() - 0.45) * 0.42 * hs,
          spec.z + anchor.z + Math.sin(a) * dist
        );
        const hNorm = THREE.MathUtils.clamp((worldPos.y - gy) / (6.6 * hs), 0, 1);
        sprigSlots.push({
          pos: worldPos,
          rot: new THREE.Euler(
            (tRand() - 0.5) * 0.45,
            a + (tRand() - 0.5) * 0.8,
            (tRand() - 0.5) * 0.35
          ),
          scale: new THREE.Vector3(baseScale * 1.1, baseScale, baseScale * 0.92),
          color: shadeAutumnColor(tRand, hNorm, spec.paletteShift, false),
        });
      };

      // Primary tip pad + sub-tip pad
      addCrownPad(tip, (0.74 + tRand() * 0.36) * ss, isLowerLimb);
      addCrownPad(subTip, (0.62 + tRand() * 0.32) * ss, false);

      // Density-modulated extra layered cloud pad & wispy outer sprigs
      if (tRand() < spec.density * 0.72) {
        addCrownPad(shoulder.clone().lerp(tip, 0.58), (0.66 + tRand() * 0.3) * ss, true);
      }
      addWispySprig(tip, (0.68 + tRand() * 0.4) * ss);
      if (tRand() < spec.density * 0.85) {
        addWispySprig(subTip, (0.58 + tRand() * 0.35) * ss);
      }
    }

    // Irregular layered apex crown (2–3 asymmetric cloud pads + 2 wispy crown sprigs)
    const crownCount = spec.density > 0.95 ? 3 : 2;
    for (let top = 0; top < crownCount; top++) {
      const ta = spec.rotY + top * 2.25 + (tRand() - 0.5) * 0.7;
      const dist = (0.35 + tRand() * 0.95) * ss;
      const worldPos = new THREE.Vector3(
        spec.x + p4.x + Math.cos(ta) * dist,
        gy + p4.y + (0.28 + tRand() * 0.68) * hs,
        spec.z + p4.z + Math.sin(ta) * dist
      );
      const padScale = (0.82 + tRand() * 0.46) * ss;
      crownSlots.push({
        pos: worldPos,
        rot: new THREE.Euler((tRand() - 0.5) * 0.24, tRand() * Math.PI * 2, (tRand() - 0.5) * 0.24),
        scale: new THREE.Vector3(padScale * 1.15, padScale * 0.78, padScale * 1.05),
        color: shadeAutumnColor(tRand, 0.95, spec.paletteShift, false),
      });
    }
    for (let ws = 0; ws < 2; ws++) {
      const ta = spec.rotY + ws * 3.1 + tRand() * 0.8;
      const worldPos = new THREE.Vector3(
        spec.x + p4.x + Math.cos(ta) * 1.1 * ss,
        gy + p4.y + (0.45 + tRand() * 0.55) * hs,
        spec.z + p4.z + Math.sin(ta) * 1.1 * ss
      );
      sprigSlots.push({
        pos: worldPos,
        rot: new THREE.Euler((tRand() - 0.5) * 0.35, ta, (tRand() - 0.5) * 0.3),
        scale: new THREE.Vector3(0.85 * ss, 0.85 * ss, 0.85 * ss),
        color: shadeAutumnColor(tRand, 1.0, spec.paletteShift, false),
      });
    }

    if (spec.registerCollider) {
      colliders.push({
        id: `maple-tree-${tIdx}`,
        kind: 'cylinder',
        center: new THREE.Vector3(spec.x, gy + 2.4 * hs, spec.z),
        radius: 0.65 * ss,
        height: 4.8 * hs,
        category: 'tree',
      });
    }
  });

  // Merge all gnarled maple trunks, forks, limbs & roots into 1 single batched draw call
  const mergedTrunks = mergeGeometries(trunkGeos, false);
  trunkGeos.forEach((g) => g.dispose());
  let trunksMesh: THREE.Mesh | null = null;
  if (mergedTrunks) {
    geometries.push(mergedTrunks);
    trunksMesh = new THREE.Mesh(mergedTrunks, materials.mapleBark);
    trunksMesh.castShadow = true;
    trunksMesh.receiveShadow = true;
    group.add(trunksMesh);
  }

  // Soft mossy soil mounds hugging courtyard maple root bases (1 draw call for seamless grounding)
  const moundGeo = new THREE.SphereGeometry(1.45, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5);
  moundGeo.scale(1.0, 0.2, 1.0);
  const moundPos = moundGeo.attributes.position;
  const moundColors = new Float32Array(moundPos.count * 3);
  for (let i = 0; i < moundPos.count; i++) {
    const h = THREE.MathUtils.clamp(moundPos.getY(i) / 0.29, 0, 1);
    // Darker damp earth near the trunk base, subtle olive-moss edge blending into terrain
    moundColors[i * 3] = THREE.MathUtils.lerp(0.62, 0.54, h);
    moundColors[i * 3 + 1] = THREE.MathUtils.lerp(0.72, 0.58, h);
    moundColors[i * 3 + 2] = THREE.MathUtils.lerp(0.6, 0.52, h);
  }
  moundGeo.setAttribute('color', new THREE.BufferAttribute(moundColors, 3));
  geometries.push(moundGeo);
  const moundInst = new THREE.InstancedMesh(moundGeo, materials.terrainEarth, treeSpecs.length);
  moundInst.receiveShadow = true;
  moundInst.castShadow = false;
  const dummy = new THREE.Object3D();
  treeSpecs.forEach((spec, idx) => {
    const gy = groundHeightAt(spec.x, spec.z);
    dummy.position.set(spec.x, gy - 0.04, spec.z);
    dummy.rotation.set(0, spec.rotY, 0);
    dummy.scale.set(spec.spreadScale * 1.12, 1.0, spec.spreadScale * 1.05);
    dummy.updateMatrix();
    moundInst.setMatrixAt(idx, dummy.matrix);
  });
  moundInst.instanceMatrix.needsUpdate = true;
  moundInst.computeBoundingSphere();
  group.add(moundInst);

  // Instanced volumetric ruffled maple crown clouds (Draw call #1 for foliage, GPU wind animated)
  const crownGeo = createMapleCrownCloudGeometry();
  geometries.push(crownGeo);
  const crownInst = new THREE.InstancedMesh(crownGeo, materials.mapleCanopy, crownSlots.length);
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  crownSlots.forEach((c, idx) => {
    dummy.position.copy(c.pos);
    dummy.rotation.copy(c.rot);
    dummy.scale.copy(c.scale);
    dummy.updateMatrix();
    crownInst.setMatrixAt(idx, dummy.matrix);
    crownInst.setColorAt(idx, c.color);
  });
  crownInst.instanceMatrix.needsUpdate = true;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  crownInst.computeBoundingSphere();
  group.add(crownInst);

  // Instanced lacy outer maple bough sprigs (Draw call #2 for foliage, GPU wind animated)
  const sprigGeo = createMapleWispySprigGeometry();
  geometries.push(sprigGeo);
  const sprigInst = new THREE.InstancedMesh(sprigGeo, materials.mapleCanopy, sprigSlots.length);
  sprigInst.castShadow = false; // Primary crown clouds cast soft canopy shadows; wisps add lacy silhouettes cheaply
  sprigInst.receiveShadow = true;
  sprigSlots.forEach((s, idx) => {
    dummy.position.copy(s.pos);
    dummy.rotation.copy(s.rot);
    dummy.scale.copy(s.scale);
    dummy.updateMatrix();
    sprigInst.setMatrixAt(idx, dummy.matrix);
    sprigInst.setColorAt(idx, s.color);
  });
  sprigInst.instanceMatrix.needsUpdate = true;
  if (sprigInst.instanceColor) sprigInst.instanceColor.needsUpdate = true;
  sprigInst.computeBoundingSphere();
  group.add(sprigInst);

  // 2. Natural Low Bushes & Mountain Ferns hugging walls, boulders & tree bases
  const bushCount = 58;
  const bushInst = new THREE.InstancedMesh(crownGeo, materials.shrubFoliage, bushCount);
  bushInst.castShadow = false;
  bushInst.receiveShadow = true;
  const bushTint = new THREE.Color();

  for (let i = 0; i < bushCount; i++) {
    let bx: number;
    let bz: number;
    if (i < 38) {
      const side = i % 4;
      if (side === 0) {
        bx = -18.8 + rand() * 4.8;
        bz = -20 + rand() * 38;
      } else if (side === 1) {
        bx = 14.0 + rand() * 4.8;
        bz = -20 + rand() * 38;
      } else if (side === 2) {
        bx = -18 + rand() * 36;
        bz = -21.4 + rand() * 3.6;
        if (Math.abs(bx) < 6.8) bx = (bx >= 0 ? 1 : -1) * (8 + rand() * 8);
      } else {
        bx = -18 + rand() * 36;
        bz = 17.6 + rand() * 3.4;
        if (Math.abs(bx) < 5.8) bx = (bx >= 0 ? 1 : -1) * (7.5 + rand() * 8);
      }
    } else {
      const a = rand() * Math.PI * 2;
      const d = 23 + rand() * 26;
      bx = Math.cos(a) * d;
      bz = Math.sin(a) * d;
    }

    const by = groundHeightAt(bx, bz);
    const bs = 0.34 + rand() * 0.42;
    dummy.position.set(bx, by + bs * 0.24, bz);
    dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
    dummy.scale.set(bs * 0.92, bs * 0.65, bs * 0.92);
    dummy.updateMatrix();
    bushInst.setMatrixAt(i, dummy.matrix);

    const tone = rand();
    if (tone < 0.36) {
      bushTint.set('#824825');
    } else if (tone < 0.68) {
      bushTint.set('#534735');
    } else {
      bushTint.set('#3d503a');
    }
    bushInst.setColorAt(i, bushTint);
  }
  bushInst.instanceMatrix.needsUpdate = true;
  if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
  bushInst.computeBoundingSphere();
  group.add(bushInst);

  // 3. Arching Stylized Grass Tufts tucked naturally into stone seams, pillars & embankments
  const grassGeo = createArchingGrassTuftGeometry();
  geometries.push(grassGeo);
  const grassCount = 340;
  const grassInst = new THREE.InstancedMesh(grassGeo, materials.grassBlade, grassCount);
  grassInst.castShadow = false;
  grassInst.receiveShadow = true;
  const grassTint = new THREE.Color();

  const grassAnchors: Array<[number, number, number]> = [
    [-9.6, 7.2, 3.4],
    [9.2, 6.6, 3.1],
    [-11.8, -15.6, 4.6],
    [11.8, -15.6, 4.6],
    [-18.6, 0, 14.5],
    [18.6, 0, 14.5],
    [0, -21.8, 16.5],
    [0, 19.8, 15.5],
  ];

  for (let i = 0; i < grassCount; i++) {
    const [ax, az, spread] = grassAnchors[i % grassAnchors.length];
    let gx = ax + (rand() - 0.5) * spread * 2;
    let gz = az + (rand() - 0.5) * spread * 2;

    const dArena = Math.hypot(gx, gz + 2);
    if (dArena < 11.4) {
      const pushAngle = Math.atan2(gz + 2, gx);
      const pushDist = 11.6 + rand() * 3.8;
      gx = Math.cos(pushAngle) * pushDist;
      gz = -2 + Math.sin(pushAngle) * pushDist;
    }

    const gy = groundHeightAt(gx, gz);
    const gs = 0.62 + rand() * 0.82;
    dummy.position.set(gx, gy - 0.01, gz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(gs, gs * (0.72 + rand() * 0.62), gs);
    dummy.updateMatrix();
    grassInst.setMatrixAt(i, dummy.matrix);

    const gShade = 0.62 + rand() * 0.44;
    const dryTip = rand() > 0.72;
    grassTint.setRGB(
      (dryTip ? 0.42 : 0.3) * gShade,
      (dryTip ? 0.38 : 0.39) * gShade,
      (dryTip ? 0.25 : 0.28) * gShade
    );
    grassInst.setColorAt(i, grassTint);
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  grassInst.computeBoundingSphere();
  group.add(grassInst);

  // 4. Scattered Fallen Autumn Maple Leaves pooling around maple roots & wall crevices
  const leafGeo = new THREE.PlaneGeometry(0.32, 0.32);
  leafGeo.rotateX(-Math.PI / 2);
  geometries.push(leafGeo);

  const leafCount = 440;
  const leafInst = new THREE.InstancedMesh(leafGeo, materials.fallenLeaf, leafCount);
  leafInst.castShadow = false;
  leafInst.receiveShadow = true;
  const leafTint = new THREE.Color();

  for (let i = 0; i < leafCount; i++) {
    let lx: number;
    let lz: number;
    if (i < 280) {
      const tree = treeSpecs[i % 6];
      const a = rand() * Math.PI * 2;
      const dist = 0.7 + Math.sqrt(rand()) * 6.5;
      lx = tree.x + Math.cos(a) * dist;
      lz = tree.z + Math.sin(a) * dist;
    } else {
      lx = (rand() - 0.5) * 34;
      lz = -20 + rand() * 40;
    }

    const ly = groundHeightAt(lx, lz);
    const ls = 0.64 + rand() * 0.82;
    dummy.position.set(lx, ly + 0.03 + rand() * 0.012, lz);
    dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
    dummy.scale.setScalar(ls);
    dummy.updateMatrix();
    leafInst.setMatrixAt(i, dummy.matrix);

    const col = autumnPalette[Math.floor(rand() * autumnPalette.length)];
    leafTint.copy(col).multiplyScalar(0.84 + rand() * 0.28);
    leafInst.setColorAt(i, leafTint);
  }
  leafInst.instanceMatrix.needsUpdate = true;
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
  leafInst.computeBoundingSphere();
  group.add(leafInst);

  // 5. Organic Distant Japanese Mountain Forest Trees (sweeping cedar bough shelves blending into hill mist)
  const forestTreeGeo = createOrganicForestTreeGeometry();
  geometries.push(forestTreeGeo);

  const forestCount = 96;
  const forestInst = new THREE.InstancedMesh(forestTreeGeo, materials.distantPine, forestCount);
  forestInst.castShadow = false;
  forestInst.receiveShadow = false;
  const forestTint = new THREE.Color();

  for (let i = 0; i < forestCount; i++) {
    const angle = (i / forestCount) * Math.PI * 2 + (rand() - 0.5) * 0.36;
    const dist = 36 + Math.pow(rand(), 0.85) * 52;
    let px = Math.cos(angle) * dist;
    let pz = Math.sin(angle) * dist;

    // Keep northern moon valley sightline organically open
    if (pz < -28 && Math.abs(px) < 19.5) {
      px = (px >= 0 ? 1 : -1) * (20.5 + rand() * 26);
    }

    const py = groundHeightAt(px, pz);
    const widthScale = 0.75 + rand() * 0.82;
    const heightScale = 0.74 + rand() * 0.86;
    dummy.position.set(px, py - 0.65, pz);
    dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
    dummy.scale.set(widthScale, heightScale, widthScale * (0.86 + rand() * 0.28));
    dummy.updateMatrix();
    forestInst.setMatrixAt(i, dummy.matrix);

    const cShade = 0.82 + rand() * 0.38;
    forestTint.setRGB(0.15 * cShade, 0.21 * cShade, 0.28 * cShade);
    forestInst.setColorAt(i, forestTint);
  }
  forestInst.instanceMatrix.needsUpdate = true;
  if (forestInst.instanceColor) forestInst.instanceColor.needsUpdate = true;
  forestInst.computeBoundingSphere();
  group.add(forestInst);

  return {
    group,
    applyQuality: (profile: GraphicsQualityProfile) => {
      crownInst.castShadow = profile.foliageCastShadow;
      if (trunksMesh) {
        trunksMesh.castShadow = profile.trunkCastShadow;
      }
      sprigInst.count = Math.max(24, Math.round(sprigSlots.length * profile.sprigRatio));
      bushInst.count = Math.max(16, Math.round(bushCount * profile.bushRatio));
      grassInst.count = Math.max(80, Math.round(grassCount * profile.grassRatio));
      leafInst.count = Math.max(120, Math.round(leafCount * profile.fallenLeafRatio));
      forestInst.count = Math.max(28, Math.round(forestCount * profile.forestRatio));
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
    },
  };
}
