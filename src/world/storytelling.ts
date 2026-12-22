import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from './materials';
import { groundHeightAt } from './terrain';
import { ProceduralTextureSet } from './textures';
import {
  CollisionVolume,
  EnvironmentModule,
  LanternAnchor,
  PointOfInterest,
  createSeededRandom,
} from './types';

export interface StorytellingModuleResult extends EnvironmentModule {
  pointsOfInterest: PointOfInterest[];
  extraLanternAnchors: LanternAnchor[];
  lanternHaloSprites: THREE.Sprite[];
  setDiscoveredIds: (ids: ReadonlySet<string>) => void;
}

/** Smoothly curved Japanese shrine roof segment for Belfry & roadside Jizo Hokora */
function createSmallCurvedRoofGeometry(
  width: number,
  depth: number,
  height: number,
  ridgeRatio = 0.45
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, 10, 8);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const rhw = hw * ridgeRatio;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const ax = Math.abs(x);
    const az = Math.abs(z);
    const dx = Math.max(0, ax - rhw) / Math.max(0.001, hw - rhw);
    const dz = az / hd;
    const t = Math.min(1, Math.max(dx, dz));
    const concave = height * Math.pow(1 - t, 1.55);
    const corner = Math.pow((ax / hw) * (az / hd), 1.65);
    pos.setY(i, concave + Math.pow(t, 4) * height * 0.14 + corner * height * 0.42);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted catenary braided Shimenawa sacred rope with thicker center taper */
function createShimenawaRopeGeometry(
  span: number,
  sag: number,
  centerRadius: number,
  endRadius: number
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = (t - 0.5) * span;
    const y = -Math.sin(t * Math.PI) * sag;
    pts.push(new THREE.Vector3(x, y, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const radialSegs = 6;
  const geo = new THREE.TubeGeometry(curve, segs, 1, radialSegs, false);
  const pos = geo.attributes.position;
  const ringVerts = radialSegs + 1;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, center);
    const bulge = Math.sin(t * Math.PI);
    const radius = THREE.MathUtils.lerp(endRadius, centerRadius, Math.pow(bulge, 0.72));
    for (let j = 0; j < ringVerts; j++) {
      const idx = i * ringVerts + j;
      v.fromBufferAttribute(pos, idx).sub(center).multiplyScalar(radius).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Zigzag Shide paper talisman geometry pinned at y=0, hanging downward to y=-0.62 */
function createShideTalismanGeometry(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(0.18, 0.62, 1, 5);
  geo.translate(0, -0.31, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const step = Math.floor((-y / 0.62) * 4.5);
    const zig = (step % 2 === 0 ? 1 : -1) * 0.048 * Math.min(1, -y * 2.2);
    const curl = Math.sin(-y * 5.0) * 0.025;
    pos.setX(i, pos.getX(i) + zig);
    pos.setZ(i, pos.getZ(i) + curl);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Organic rounded cushion moss mound geometry */
function createMossCushionGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.45, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const ripple = 0.85 + 0.18 * Math.sin(ang * 3.0 + 0.6) + 0.08 * Math.cos(ang * 5.0);
    pos.setXYZ(i, vx * ripple, vy * 0.42, vz * ripple);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Wide-hatted Yukimi-dōrō (snow-viewing stone lantern) with 3 arched stone legs */
function buildYukimiLantern(
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[],
  scale = 1
): THREE.Group {
  const lantern = new THREE.Group();

  const legGeo = new THREE.CylinderGeometry(0.085, 0.11, 0.62, 6);
  const trayGeo = new THREE.CylinderGeometry(0.48, 0.34, 0.16, 6);
  const postGeo = new THREE.BoxGeometry(0.065, 0.34, 0.065);
  const flameGeo = new THREE.OctahedronGeometry(0.12, 1);

  // Broad umbrella snow-viewing pagoda cap
  const profile = [
    new THREE.Vector2(0.0, 0.46),
    new THREE.Vector2(0.22, 0.34),
    new THREE.Vector2(0.62, 0.16),
    new THREE.Vector2(0.98, 0.06),
    new THREE.Vector2(1.06, 0.09),
    new THREE.Vector2(0.94, -0.02),
    new THREE.Vector2(0.26, -0.02),
    new THREE.Vector2(0.0, -0.02),
  ];
  const capGeo = new THREE.LatheGeometry(profile, 6);
  capGeo.computeVertexNormals();
  const finialGeo = new THREE.ConeGeometry(0.1, 0.2, 6);

  tempGeos.push(legGeo, trayGeo, postGeo, flameGeo, capGeo, finialGeo);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.2;
    const leg = new THREE.Mesh(legGeo, materials.carvedStone);
    leg.position.set(Math.cos(a) * 0.3, 0.24, Math.sin(a) * 0.3);
    leg.rotation.z = Math.cos(a) * 0.24;
    leg.rotation.x = -Math.sin(a) * 0.24;
    lantern.add(leg);
  }

  const tray = new THREE.Mesh(trayGeo, materials.darkStoneAccent);
  tray.position.y = 0.56;
  lantern.add(tray);

  for (const [px, pz] of [
    [-0.18, -0.18],
    [0.18, -0.18],
    [-0.18, 0.18],
    [0.18, 0.18],
  ]) {
    const post = new THREE.Mesh(postGeo, materials.carvedStone);
    post.position.set(px, 0.81, pz);
    lantern.add(post);
  }

  const flame = new THREE.Mesh(flameGeo, materials.lanternFlameCore);
  flame.position.y = 0.81;
  flame.scale.set(0.82, 1.2, 0.82);
  lantern.add(flame);

  const cap = new THREE.Mesh(capGeo, materials.roofTile);
  cap.position.y = 0.99;
  lantern.add(cap);

  const finial = new THREE.Mesh(finialGeo, materials.darkStoneAccent);
  finial.position.y = 1.5;
  lantern.add(finial);

  lantern.scale.setScalar(scale);
  return lantern;
}

/** Smaller weathered sanctuary Torii framing the North Terrace without blocking the Blood-Red Moon */
function buildNorthSanctuaryTorii(
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[]
): THREE.Group {
  const torii = new THREE.Group();

  const pedGeo = new THREE.CylinderGeometry(0.42, 0.58, 0.9, 10);
  const pillarGeo = new THREE.CylinderGeometry(0.25, 0.33, 5.1, 10);
  const nukiGeo = new THREE.BoxGeometry(9.8, 0.38, 0.32);
  const shimakiGeo = new THREE.BoxGeometry(10.6, 0.32, 0.52);
  const tabletGeo = new THREE.BoxGeometry(0.84, 1.05, 0.18);
  const ropeGeo = createShimenawaRopeGeometry(7.2, 0.42, 0.16, 0.065);
  tempGeos.push(pedGeo, pillarGeo, nukiGeo, shimakiGeo, tabletGeo, ropeGeo);

  const kasagiGeo = new THREE.BoxGeometry(11.4, 0.4, 0.82, 14, 1, 1);
  const kPos = kasagiGeo.attributes.position;
  for (let i = 0; i < kPos.count; i++) {
    const t = Math.abs(kPos.getX(i)) / 5.7;
    kPos.setY(i, kPos.getY(i) + Math.pow(t, 2.3) * 0.64);
  }
  kasagiGeo.computeVertexNormals();
  tempGeos.push(kasagiGeo);

  for (const side of [-1, 1]) {
    const ped = new THREE.Mesh(pedGeo, materials.darkStoneAccent);
    ped.position.set(side * 3.85, 0.2, 0);
    torii.add(ped);

    const pillar = new THREE.Mesh(pillarGeo, materials.crimsonWood);
    pillar.position.set(side * 3.75, 2.8, 0);
    pillar.rotation.z = side * 0.038;
    torii.add(pillar);
  }

  const nuki = new THREE.Mesh(nukiGeo, materials.crimsonWood);
  nuki.position.y = 4.24;
  torii.add(nuki);

  const shimaki = new THREE.Mesh(shimakiGeo, materials.crimsonWood);
  shimaki.position.y = 5.18;
  torii.add(shimaki);

  const kasagi = new THREE.Mesh(kasagiGeo, materials.roofRidgeTrim);
  kasagi.position.y = 5.54;
  torii.add(kasagi);

  const tablet = new THREE.Mesh(tabletGeo, materials.darkWood);
  tablet.position.y = 4.72;
  torii.add(tablet);

  const rope = new THREE.Mesh(ropeGeo, materials.shimenawaRope);
  rope.position.set(0, 4.18, 0.18);
  torii.add(rope);

  return torii;
}

/** Batch static storytelling meshes cleanly by material into minimal draw calls */
function batchStaticHierarchy(
  root: THREE.Group,
  targetGroup: THREE.Group,
  geometriesOut: THREE.BufferGeometry[],
  noShadowMaterials: Set<THREE.Material>
): void {
  root.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) return;
    const mat = obj.material;

    const src = obj.geometry;
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.applyMatrix4(obj.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)
      );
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
    mesh.castShadow = !noShadowMaterials.has(mat);
    mesh.receiveShadow = true;
    targetGroup.add(mesh);
  });
}

export function createStorytellingModule(
  materials: MaterialLibrary,
  textures: ProceduralTextureSet,
  colliders: CollisionVolume[]
): StorytellingModuleResult {
  const group = new THREE.Group();
  group.name = 'EnvironmentalStorytelling';

  const tempRoot = new THREE.Group();
  const tempGeos: THREE.BufferGeometry[] = [];
  const finalGeos: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];
  const extraLanternAnchors: LanternAnchor[] = [];
  const lanternHaloSprites: THREE.Sprite[] = [];
  const rand = createSeededRandom(202602);

  // Collect hanging Shide / Ofuda paper talisman transforms for a single GPU-wind InstancedMesh
  const talismanSlots: Array<{ pos: THREE.Vector3; rotY: number; scale: number }> = [];
  const pushShideRow = (
    cx: number,
    cy: number,
    cz: number,
    span: number,
    sag: number,
    count: number,
    rotY: number,
    scale = 1
  ) => {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (let i = 0; i < count; i++) {
      const t = (i + 1) / (count + 1);
      const localX = (t - 0.5) * span;
      const drop = Math.sin(t * Math.PI) * sag + 0.05;
      talismanSlots.push({
        pos: new THREE.Vector3(cx + localX * cos, cy - drop, cz - localX * sin),
        rotY,
        scale,
      });
    }
  };

  // =========================================================================
  // 1. NORTH SANCTUARY TORII & SACRED SHIMENAWA ROPES ACROSS KEY GATEWAYS
  // =========================================================================
  const northTorii = buildNorthSanctuaryTorii(materials, tempGeos);
  northTorii.position.set(0, groundHeightAt(0, -22.2), -22.2);
  tempRoot.add(northTorii);
  pushShideRow(0, groundHeightAt(0, -22.2) + 4.18, -22.0, 6.4, 0.42, 5, 0, 0.95);

  for (const side of [-1, 1]) {
    colliders.push({
      id: `north-torii-pillar-${side > 0 ? 'e' : 'w'}`,
      kind: 'cylinder',
      center: new THREE.Vector3(side * 3.8, 2.7, -22.2),
      radius: 0.5,
      height: 5.4,
      category: 'architecture',
    });
  }

  // Grand Shimenawa & fluttering Shide draped across the South Entrance Torii (z = 25.5)
  const southToriiY = groundHeightAt(0, 25.5);
  const southRopeGeo = createShimenawaRopeGeometry(6.8, 0.56, 0.22, 0.085);
  tempGeos.push(southRopeGeo);
  const southRope = new THREE.Mesh(southRopeGeo, materials.shimenawaRope);
  southRope.position.set(0, southToriiY + 5.95, 25.72);
  tempRoot.add(southRope);
  pushShideRow(0, southToriiY + 5.95, 25.78, 6.0, 0.56, 5, 0, 1.12);

  // Shimenawa draped beneath East Shrine Hall sanctuary eave (facing courtyard -X)
  const eastShrineY = groundHeightAt(21.0, -4.0);
  const eastRopeGeo = createShimenawaRopeGeometry(5.8, 0.38, 0.16, 0.07);
  tempGeos.push(eastRopeGeo);
  const eastRope = new THREE.Mesh(eastRopeGeo, materials.shimenawaRope);
  eastRope.position.set(19.05, eastShrineY + 4.7, -4.0);
  eastRope.rotation.y = Math.PI / 2;
  tempRoot.add(eastRope);
  pushShideRow(18.96, eastShrineY + 4.7, -4.0, 5.2, 0.38, 4, Math.PI / 2, 0.88);

  // =========================================================================
  // 2. POI #1 — ALTAR OF THE INKBOUND MOON (North Terrace Plinth: 0, 1.89, -31.8)
  // =========================================================================
  const altarTopY = 1.89;
  const altarGroup = new THREE.Group();
  altarGroup.position.set(0, altarTopY, -31.8);

  // Ancient verdigris bronze ritual incense cauldron (Kōro)
  const koroProfile = [
    new THREE.Vector2(0.0, 0.02),
    new THREE.Vector2(0.32, 0.04),
    new THREE.Vector2(0.46, 0.22),
    new THREE.Vector2(0.48, 0.44),
    new THREE.Vector2(0.39, 0.58),
    new THREE.Vector2(0.45, 0.64),
    new THREE.Vector2(0.36, 0.64),
    new THREE.Vector2(0.32, 0.48),
  ];
  const koroGeo = new THREE.LatheGeometry(koroProfile, 12);
  const koroLegGeo = new THREE.CylinderGeometry(0.055, 0.045, 0.2, 6);
  const emberBedGeo = new THREE.CylinderGeometry(0.32, 0.3, 0.08, 10);
  const vesselGeo = new THREE.CylinderGeometry(0.06, 0.13, 0.32, 8);
  const offeringBowlGeo = new THREE.CylinderGeometry(0.2, 0.12, 0.11, 8);
  const sealPostGeo = new THREE.BoxGeometry(0.12, 1.05, 0.08);
  tempGeos.push(koroGeo, koroLegGeo, emberBedGeo, vesselGeo, offeringBowlGeo, sealPostGeo);

  const koro = new THREE.Mesh(koroGeo, materials.agedBronze);
  koro.position.y = 0.14;
  altarGroup.add(koro);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(koroLegGeo, materials.agedBronze);
    leg.position.set(Math.cos(a) * 0.28, 0.09, Math.sin(a) * 0.28);
    altarGroup.add(leg);
  }

  const emberBed = new THREE.Mesh(emberBedGeo, materials.relicSealGlow);
  emberBed.position.y = 0.68;
  altarGroup.add(emberBed);

  for (const side of [-1, 1]) {
    const vessel = new THREE.Mesh(vesselGeo, materials.carvedStone);
    vessel.position.set(side * 0.92, 0.16, 0.14);
    altarGroup.add(vessel);

    const bowl = new THREE.Mesh(offeringBowlGeo, materials.darkStoneAccent);
    bowl.position.set(side * 1.28, 0.06, -0.12);
    altarGroup.add(bowl);

    const post = new THREE.Mesh(sealPostGeo, materials.darkWood);
    post.position.set(side * 1.56, 0.52, -0.34);
    post.rotation.z = side * -0.04;
    altarGroup.add(post);
  }
  tempRoot.add(altarGroup);

  // Subtle crimson ember glow above cauldron harmonizing with flanking spiritual flames
  const altarGlowMat = new THREE.SpriteMaterial({
    map: textures.softGlowHalo,
    color: new THREE.Color('#d62432'),
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  localMaterials.push(altarGlowMat);
  const altarGlow = new THREE.Sprite(altarGlowMat);
  altarGlow.position.set(0, altarTopY + 0.85, -31.8);
  altarGlow.scale.set(1.85, 1.85, 1);
  group.add(altarGlow);

  // =========================================================================
  // 3. POI #2 — THE SUNKEN BLADE OF THE WATCH (-14.6, y, -1.6)
  // =========================================================================
  const bladeX = -14.6;
  const bladeZ = -1.6;
  const bladeY = groundHeightAt(bladeX, bladeZ);
  const bladeGroup = new THREE.Group();
  bladeGroup.position.set(bladeX, bladeY, bladeZ);

  const cairnBaseGeo = new THREE.DodecahedronGeometry(0.68, 1);
  cairnBaseGeo.scale(1.25, 0.52, 1.05);
  const swordBladeGeo = new THREE.BoxGeometry(0.055, 1.45, 0.018);
  const swordGuardGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.025, 10);
  const swordHiltGeo = new THREE.CylinderGeometry(0.026, 0.03, 0.42, 8);
  const helmetDomeGeo = new THREE.SphereGeometry(0.24, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const hornGeo = new THREE.ConeGeometry(0.038, 0.32, 5);
  const pebbleGeo = new THREE.DodecahedronGeometry(0.18, 0);
  tempGeos.push(cairnBaseGeo, swordBladeGeo, swordGuardGeo, swordHiltGeo, helmetDomeGeo, hornGeo, pebbleGeo);

  const cairnBase = new THREE.Mesh(cairnBaseGeo, materials.carvedStone);
  cairnBase.position.y = 0.22;
  bladeGroup.add(cairnBase);

  const swordPivot = new THREE.Group();
  swordPivot.position.set(0.04, 0.36, 0.02);
  swordPivot.rotation.set(0.14, 0.55, -0.22);
  const bladeMesh = new THREE.Mesh(swordBladeGeo, materials.steelBlade);
  bladeMesh.position.y = 0.56;
  const guardMesh = new THREE.Mesh(swordGuardGeo, materials.ironMetal);
  guardMesh.position.y = 1.28;
  const hiltMesh = new THREE.Mesh(swordHiltGeo, materials.crimsonWood);
  hiltMesh.position.y = 1.5;
  swordPivot.add(bladeMesh, guardMesh, hiltMesh);
  bladeGroup.add(swordPivot);

  // Fallen weathered samurai kabuto resting against the cairn
  const kabuto = new THREE.Mesh(helmetDomeGeo, materials.ironMetal);
  kabuto.position.set(0.58, 0.14, 0.42);
  kabuto.rotation.set(0.28, -0.8, 0.35);
  bladeGroup.add(kabuto);
  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(hornGeo, materials.agedBronze);
    horn.position.set(0.58 + side * 0.12, 0.34, 0.46);
    horn.rotation.set(0.2, 0, side * -0.52);
    bladeGroup.add(horn);
  }

  // Stacked memorial river stones (Tsumi-ishi) beside the sunken blade
  const stackOffsets: Array<[number, number, number, number]> = [
    [-0.62, 0.12, 0.35, 1.0],
    [-0.6, 0.29, 0.34, 0.76],
    [-0.61, 0.43, 0.35, 0.54],
    [0.24, 0.1, -0.58, 0.92],
    [0.25, 0.25, -0.57, 0.66],
  ];
  for (const [px, py, pz, sc] of stackOffsets) {
    const p = new THREE.Mesh(pebbleGeo, materials.darkStoneAccent);
    p.position.set(px, py, pz);
    p.scale.set(sc * 1.2, sc * 0.68, sc * 1.1);
    p.rotation.y = px * 5;
    bladeGroup.add(p);
  }

  tempRoot.add(bladeGroup);
  colliders.push({
    id: 'relic-sunken-blade-cairn',
    kind: 'cylinder',
    center: new THREE.Vector3(bladeX, bladeY + 0.9, bladeZ),
    radius: 0.95,
    height: 1.8,
    category: 'prop',
  });

  // =========================================================================
  // 4. POI #3 — BELFRY OF THE SILENT WATCH (Shōrō at 11.8, y, 10.6)
  // =========================================================================
  const belfryX = 11.8;
  const belfryZ = 10.6;
  const belfryY = groundHeightAt(belfryX, belfryZ);
  const belfryStatic = new THREE.Group();
  belfryStatic.position.set(belfryX, belfryY, belfryZ);
  belfryStatic.rotation.y = -Math.PI * 0.22;

  const bfPlinthGeo = new THREE.BoxGeometry(3.6, 0.62, 3.6);
  const bfPostGeo = new THREE.CylinderGeometry(0.14, 0.18, 3.15, 8);
  const bfBeamGeo = new THREE.BoxGeometry(3.2, 0.22, 0.22);
  const bfRoofGeo = createSmallCurvedRoofGeometry(4.9, 4.9, 1.48, 0.34);
  const bfRidgeGeo = new THREE.BoxGeometry(2.1, 0.22, 0.24);
  tempGeos.push(bfPlinthGeo, bfPostGeo, bfBeamGeo, bfRoofGeo, bfRidgeGeo);

  const bfPlinth = new THREE.Mesh(bfPlinthGeo, materials.carvedStone);
  bfPlinth.position.y = 0.16;
  belfryStatic.add(bfPlinth);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(bfPostGeo, materials.crimsonWood);
      post.position.set(sx * 1.24, 1.92, sz * 1.24);
      post.rotation.z = sx * 0.06;
      post.rotation.x = -sz * 0.06;
      belfryStatic.add(post);
    }
  }
  for (const side of [-1, 1]) {
    const b1 = new THREE.Mesh(bfBeamGeo, materials.darkWood);
    b1.position.set(0, 3.38, side * 1.14);
    belfryStatic.add(b1);
    const b2 = new THREE.Mesh(bfBeamGeo, materials.darkWood);
    b2.position.set(side * 1.14, 3.38, 0);
    b2.rotation.y = Math.PI / 2;
    belfryStatic.add(b2);
  }
  const bfRoof = new THREE.Mesh(bfRoofGeo, materials.roofTile);
  bfRoof.position.y = 3.42;
  belfryStatic.add(bfRoof);
  const bfRidge = new THREE.Mesh(bfRidgeGeo, materials.roofRidgeTrim);
  bfRidge.position.y = 4.94;
  belfryStatic.add(bfRidge);

  tempRoot.add(belfryStatic);
  colliders.push({
    id: 'belfry-shoro',
    kind: 'box',
    center: new THREE.Vector3(belfryX, belfryY + 2.2, belfryZ),
    halfExtents: new THREE.Vector3(1.9, 2.2, 1.9),
    rotationY: -Math.PI * 0.22,
    category: 'architecture',
  });

  // Animated suspended verdigris Bronze Temple Bell (Bonshō) + swaying wooden striker (Shumoku)
  const bellPivot = new THREE.Group();
  bellPivot.position.set(belfryX, belfryY + 3.25, belfryZ);
  bellPivot.rotation.y = -Math.PI * 0.22;

  const bellProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, -0.08),
    new THREE.Vector2(0.42, -0.34),
    new THREE.Vector2(0.46, -0.82),
    new THREE.Vector2(0.52, -1.28),
    new THREE.Vector2(0.58, -1.52),
    new THREE.Vector2(0.48, -1.52),
    new THREE.Vector2(0.42, -1.2),
  ];
  const bellGeo = new THREE.LatheGeometry(bellProfile, 14);
  bellGeo.computeVertexNormals();
  const bellHookGeo = new THREE.TorusGeometry(0.16, 0.045, 6, 12);
  const strikerGeo = new THREE.CylinderGeometry(0.09, 0.1, 1.85, 8);
  strikerGeo.rotateZ(Math.PI / 2);
  const ropeVertGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.35, 5);
  finalGeos.push(bellGeo, bellHookGeo, strikerGeo, ropeVertGeo);

  const bellMesh = new THREE.Mesh(bellGeo, materials.agedBronze);
  bellMesh.position.y = -0.22;
  bellMesh.castShadow = true;
  bellMesh.receiveShadow = true;
  const bellHook = new THREE.Mesh(bellHookGeo, materials.ironMetal);
  bellHook.position.y = -0.14;
  bellPivot.add(bellMesh, bellHook);

  const strikerPivot = new THREE.Group();
  strikerPivot.position.set(0, -0.1, 0.96);
  const strikerLog = new THREE.Mesh(strikerGeo, materials.darkWood);
  strikerLog.position.set(0.38, -1.35, 0);
  const ropeL = new THREE.Mesh(ropeVertGeo, materials.shimenawaRope);
  ropeL.position.set(-0.15, -0.68, 0);
  const ropeR = new THREE.Mesh(ropeVertGeo, materials.shimenawaRope);
  ropeR.position.set(0.88, -0.68, 0);
  strikerPivot.add(strikerLog, ropeL, ropeR);
  bellPivot.add(strikerPivot);
  group.add(bellPivot);

  // =========================================================================
  // 5. POI #4 — CHŌZUYA WATER BASIN & EMA PRAYER RACK (East Shrine Approach)
  // =========================================================================
  const basinX = 14.2;
  const basinZ = 4.4;
  const basinY = groundHeightAt(basinX, basinZ);
  const chozuya = new THREE.Group();
  chozuya.position.set(basinX, basinY, basinZ);
  chozuya.rotation.y = -Math.PI * 0.48;

  const basinBodyGeo = new THREE.BoxGeometry(1.75, 0.82, 1.12);
  const basinRimGeo = new THREE.BoxGeometry(1.88, 0.16, 1.24);
  const waterSurfaceGeo = new THREE.PlaneGeometry(1.42, 0.78);
  waterSurfaceGeo.rotateX(-Math.PI / 2);
  const bambooPostGeo = new THREE.CylinderGeometry(0.055, 0.06, 1.05, 7);
  const bambooSpoutGeo = new THREE.CylinderGeometry(0.04, 0.045, 0.72, 7);
  const ladleHandleGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.78, 5);
  const ladleCupGeo = new THREE.CylinderGeometry(0.07, 0.065, 0.1, 8);
  const canopyPostGeo = new THREE.CylinderGeometry(0.095, 0.11, 2.55, 7);
  const canopyRoofGeo = createSmallCurvedRoofGeometry(3.2, 2.5, 0.92, 0.56);
  tempGeos.push(
    basinBodyGeo,
    basinRimGeo,
    waterSurfaceGeo,
    bambooPostGeo,
    bambooSpoutGeo,
    ladleHandleGeo,
    ladleCupGeo,
    canopyPostGeo,
    canopyRoofGeo
  );

  const basinBody = new THREE.Mesh(basinBodyGeo, materials.carvedStone);
  basinBody.position.y = 0.34;
  chozuya.add(basinBody);

  const basinRim = new THREE.Mesh(basinRimGeo, materials.darkStoneAccent);
  basinRim.position.y = 0.8;
  chozuya.add(basinRim);

  const waterSurface = new THREE.Mesh(waterSurfaceGeo, materials.basinWater);
  waterSurface.position.y = 0.89;
  chozuya.add(waterSurface);

  const bPost = new THREE.Mesh(bambooPostGeo, materials.darkWood);
  bPost.position.set(0, 0.96, -0.58);
  chozuya.add(bPost);

  const bSpout = new THREE.Mesh(bambooSpoutGeo, materials.darkWood);
  bSpout.position.set(0, 1.22, -0.3);
  bSpout.rotation.x = Math.PI * 0.44;
  chozuya.add(bSpout);

  const ladleH = new THREE.Mesh(ladleHandleGeo, materials.shimenawaRope);
  ladleH.position.set(0.32, 0.92, 0.15);
  ladleH.rotation.set(Math.PI / 2, 0, 0.35);
  const ladleC = new THREE.Mesh(ladleCupGeo, materials.darkWood);
  ladleC.position.set(0.18, 0.95, -0.18);
  chozuya.add(ladleH, ladleC);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cp = new THREE.Mesh(canopyPostGeo, materials.darkWood);
      cp.position.set(sx * 1.08, 1.22, sz * 0.78);
      chozuya.add(cp);
    }
  }
  const cRoof = new THREE.Mesh(canopyRoofGeo, materials.roofTile);
  cRoof.position.y = 2.42;
  chozuya.add(cRoof);
  tempRoot.add(chozuya);

  colliders.push({
    id: 'east-chozuya-basin',
    kind: 'box',
    center: new THREE.Vector3(basinX, basinY + 1.3, basinZ),
    halfExtents: new THREE.Vector3(1.1, 1.3, 1.3),
    category: 'prop',
  });

  // Sheltered Ema Prayer-Plaque Rack beside East Shrine North Side (15.4, y, -10.8)
  const emaX = 15.4;
  const emaZ = -10.8;
  const emaY = groundHeightAt(emaX, emaZ);
  const emaRack = new THREE.Group();
  emaRack.position.set(emaX, emaY, emaZ);
  emaRack.rotation.y = -Math.PI * 0.42;

  const rackPostGeo = new THREE.BoxGeometry(0.14, 2.2, 0.14);
  const rackBarGeo = new THREE.BoxGeometry(2.6, 0.08, 0.08);
  const rackRoofGeo = createSmallCurvedRoofGeometry(3.15, 1.15, 0.48, 0.8);
  tempGeos.push(rackPostGeo, rackBarGeo, rackRoofGeo);

  for (const sx of [-1, 1]) {
    const rp = new THREE.Mesh(rackPostGeo, materials.darkWood);
    rp.position.set(sx * 1.18, 1.05, 0);
    emaRack.add(rp);
  }
  for (const ry of [1.18, 1.62]) {
    const rb = new THREE.Mesh(rackBarGeo, materials.crimsonWood);
    rb.position.set(0, ry, 0);
    emaRack.add(rb);
  }
  const rRoof = new THREE.Mesh(rackRoofGeo, materials.roofTile);
  rRoof.position.y = 2.1;
  emaRack.add(rRoof);
  tempRoot.add(emaRack);

  // Add fluttering prayer slips / ema plaques along the rack
  pushShideRow(emaX, emaY + 1.62, emaZ, 2.0, 0.02, 6, -Math.PI * 0.42, 0.56);
  pushShideRow(emaX, emaY + 1.18, emaZ, 1.9, 0.02, 5, -Math.PI * 0.42, 0.52);

  colliders.push({
    id: 'east-ema-prayer-rack',
    kind: 'box',
    center: new THREE.Vector3(emaX, emaY + 1.1, emaZ),
    halfExtents: new THREE.Vector3(0.55, 1.1, 1.35),
    category: 'prop',
  });

  // =========================================================================
  // 6. POI #5 — SHRINE OF THE WEEPING JIZO (-15.6, y, -12.6)
  // =========================================================================
  const jizoX = -15.6;
  const jizoZ = -12.6;
  const jizoY = groundHeightAt(jizoX, jizoZ);
  const jizoShrine = new THREE.Group();
  jizoShrine.position.set(jizoX, jizoY, jizoZ);
  jizoShrine.rotation.y = Math.PI * 0.34;

  const hokoraBaseGeo = new THREE.BoxGeometry(2.5, 0.45, 1.18);
  const hokoraPostGeo = new THREE.BoxGeometry(0.11, 1.68, 0.11);
  const hokoraRoofGeo = createSmallCurvedRoofGeometry(3.0, 1.56, 0.65, 0.72);
  const miniBodyGeo = new THREE.CylinderGeometry(0.14, 0.21, 0.52, 8);
  const miniHeadGeo = new THREE.SphereGeometry(0.135, 8, 6);
  const bibGeo = new THREE.ConeGeometry(0.19, 0.24, 6, 1, true, -Math.PI * 0.45, Math.PI * 0.9);
  tempGeos.push(hokoraBaseGeo, hokoraPostGeo, hokoraRoofGeo, miniBodyGeo, miniHeadGeo, bibGeo);

  const hBase = new THREE.Mesh(hokoraBaseGeo, materials.carvedStone);
  hBase.position.y = 0.14;
  jizoShrine.add(hBase);

  for (const sx of [-1, 1]) {
    for (const sz of [-0.46, 0.46]) {
      const hp = new THREE.Mesh(hokoraPostGeo, materials.darkWood);
      hp.position.set(sx * 1.06, 1.14, sz);
      jizoShrine.add(hp);
    }
  }
  const hRoof = new THREE.Mesh(hokoraRoofGeo, materials.roofTile);
  hRoof.position.y = 1.94;
  jizoShrine.add(hRoof);

  // Three weathered Jizo guardians draped with faded vermilion votive bibs
  const jizoOffsets: Array<[number, number, number]> = [
    [-0.64, 0.92, 0.08],
    [0.0, 1.06, -0.02],
    [0.64, 0.88, -0.06],
  ];
  for (const [jx, jScale, jTilt] of jizoOffsets) {
    const jGroup = new THREE.Group();
    jGroup.position.set(jx, 0.36, 0);
    jGroup.scale.setScalar(jScale);
    jGroup.rotation.z = jTilt;

    const jb = new THREE.Mesh(miniBodyGeo, materials.carvedStone);
    jb.position.y = 0.26;
    const jh = new THREE.Mesh(miniHeadGeo, materials.carvedStone);
    jh.position.y = 0.61;
    const bib = new THREE.Mesh(bibGeo, materials.votiveCloth);
    bib.position.set(0, 0.41, 0.03);
    bib.rotation.x = 0.18;
    jGroup.add(jb, jh, bib);
    jizoShrine.add(jGroup);
  }
  tempRoot.add(jizoShrine);
  colliders.push({
    id: 'weeping-jizo-shrine',
    kind: 'box',
    center: new THREE.Vector3(jizoX, jizoY + 1.1, jizoZ),
    halfExtents: new THREE.Vector3(1.15, 1.1, 1.3),
    rotationY: Math.PI * 0.34,
    category: 'prop',
  });

  // =========================================================================
  // 7. POI #6 — THE SEALED BOUNDARY STELE (Decorates existing NE stele 7.4, -12.8)
  // =========================================================================
  const steleX = 7.4;
  const steleZ = -12.8;
  const steleY = groundHeightAt(steleX, steleZ);
  const steleDecor = new THREE.Group();
  steleDecor.position.set(steleX, steleY, steleZ);
  steleDecor.rotation.y = -0.18;

  const steleWrapGeo = new THREE.TorusGeometry(0.56, 0.068, 6, 14);
  steleWrapGeo.scale(1.06, 0.62, 1.0);
  steleWrapGeo.rotateX(Math.PI / 2);
  const sealGlyphGeo = new THREE.RingGeometry(0.12, 0.17, 16);
  const sealBarGeo = new THREE.PlaneGeometry(0.055, 0.42);
  tempGeos.push(steleWrapGeo, sealGlyphGeo, sealBarGeo);

  const steleWrap = new THREE.Mesh(steleWrapGeo, materials.shimenawaRope);
  steleWrap.position.y = 1.24;
  steleDecor.add(steleWrap);

  // Subtle carved crimson ink-seal inlay on front face of stele
  const sealRing = new THREE.Mesh(sealGlyphGeo, materials.relicSealGlow);
  sealRing.position.set(0, 1.48, 0.24);
  const sealBar = new THREE.Mesh(sealBarGeo, materials.relicSealGlow);
  sealBar.position.set(0, 1.48, 0.242);
  steleDecor.add(sealRing, sealBar);

  tempRoot.add(steleDecor);
  pushShideRow(steleX + 0.05, steleY + 1.24, steleZ + 0.34, 0.78, 0.02, 3, -0.18, 0.58);

  // =========================================================================
  // 8. TWO ADDITIONAL LOW YUKIMI-DŌRŌ (SNOW-VIEWING LANTERNS)
  // =========================================================================
  const yukimiHaloMat = new THREE.SpriteMaterial({
    map: textures.softGlowHalo,
    color: new THREE.Color('#ffac54'),
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  localMaterials.push(yukimiHaloMat);

  const yukimiSpecs: Array<{ x: number; z: number; scale: number; hasPointLight: boolean; intensity: number }> = [
    { x: -13.9, z: -11.4, scale: 1.04, hasPointLight: true, intensity: 3.1 }, // Illuminates Weeping Jizo alcove
    { x: 12.6, z: 5.5, scale: 0.98, hasPointLight: false, intensity: 0 },     // Glows beside Purification Basin
  ];

  yukimiSpecs.forEach((yl, idx) => {
    const y = groundHeightAt(yl.x, yl.z);
    const lantern = buildYukimiLantern(materials, tempGeos, yl.scale);
    lantern.position.set(yl.x, y, yl.z);
    lantern.rotation.y = rand() * Math.PI;
    tempRoot.add(lantern);

    const flamePos = new THREE.Vector3(yl.x, y + 0.82 * yl.scale, yl.z);
    const halo = new THREE.Sprite(yukimiHaloMat);
    halo.position.copy(flamePos);
    halo.scale.set(1.75 * yl.scale, 1.75 * yl.scale, 1);
    group.add(halo);
    lanternHaloSprites.push(halo);

    extraLanternAnchors.push({
      position: flamePos,
      hasPointLight: yl.hasPointLight,
      intensity: yl.intensity,
    });

    colliders.push({
      id: `yukimi-lantern-${idx}`,
      kind: 'cylinder',
      center: new THREE.Vector3(yl.x, y + 0.75 * yl.scale, yl.z),
      radius: 0.65 * yl.scale,
      height: 1.5 * yl.scale,
      category: 'prop',
    });
  });

  // Batch ALL static storytelling geometry by material (~8 draw calls total!)
  const noShadowMats = new Set<THREE.Material>([
    materials.lanternFlameCore,
    materials.relicSealGlow,
    materials.basinWater,
    materials.ironMetal,
    materials.steelBlade,
  ]);
  batchStaticHierarchy(tempRoot, group, finalGeos, noShadowMats);
  tempGeos.forEach((g) => g.dispose());

  // =========================================================================
  // 9. GPU WIND-ANIMATED SHIDE & OFUDA TALISMANS (1 single InstancedMesh)
  // =========================================================================
  const shideGeo = createShideTalismanGeometry();
  finalGeos.push(shideGeo);
  const shideInst = new THREE.InstancedMesh(shideGeo, materials.talismanPaper, talismanSlots.length);
  shideInst.castShadow = false;
  shideInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  talismanSlots.forEach((slot, idx) => {
    dummy.position.copy(slot.pos);
    dummy.rotation.set(0, slot.rotY, 0);
    dummy.scale.setScalar(slot.scale);
    dummy.updateMatrix();
    shideInst.setMatrixAt(idx, dummy.matrix);
    const shade = 0.82 + (idx % 5) * 0.04;
    cTmp.setRGB(shade, shade * 0.96, shade * 0.9);
    shideInst.setColorAt(idx, cTmp);
  });
  shideInst.instanceMatrix.needsUpdate = true;
  if (shideInst.instanceColor) shideInst.instanceColor.needsUpdate = true;
  shideInst.computeBoundingSphere();
  group.add(shideInst);

  // =========================================================================
  // 10. INSTANCED CUSHION MOSS PATCHES UNITING STONE & EARTH (1 draw call)
  // =========================================================================
  const mossGeo = createMossCushionGeometry();
  finalGeos.push(mossGeo);

  const mossSpots: Array<[number, number, number, number]> = [
    // Around cracked stone pillars & ruined walls
    [-9.5, 0.04, 6.9, 1.35],
    [-10.3, 0.04, 7.8, 1.1],
    [-8.0, 0.04, -18.3, 1.2],
    [8.4, 0.04, -18.3, 1.15],
    [-19.1, 0.78, 10.5, 1.4],
    [-19.1, 0.78, 14.2, 1.25],
    [-19.1, 0.78, -12.4, 1.15],
    [19.1, 0.78, 4.8, 1.2],
    [11.4, 0.78, 20.1, 1.35],
    // North stair cheeks & terrace rim
    [-6.25, 1.44, -23.6, 0.95],
    [6.25, 1.44, -25.1, 0.9],
    [-4.8, 1.2, -26.8, 1.1],
    [5.2, 1.2, -27.2, 1.05],
    // Storytelling vignettes (blade cairn, jizo shrine, chozuya basin, stele, belfry)
    [bladeX - 0.5, bladeY + 0.02, bladeZ - 0.4, 1.25],
    [bladeX + 0.7, bladeY + 0.02, bladeZ + 0.1, 1.05],
    [jizoX + 0.9, jizoY + 0.02, jizoZ + 0.5, 1.3],
    [jizoX - 0.8, jizoY + 0.02, jizoZ - 0.6, 1.2],
    [basinX - 0.85, basinY + 0.02, basinZ - 0.75, 1.15],
    [basinX + 0.75, basinY + 0.02, basinZ + 0.85, 1.1],
    [steleX - 0.55, steleY + 0.02, steleZ + 0.3, 1.0],
    [belfryX - 1.5, belfryY + 0.02, belfryZ + 1.2, 1.25],
  ];

  // Add 50 organic courtyard perimeter & ruin-edge moss cushions
  for (let i = 0; i < 50; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 12.8 + rand() * 8.2;
    const mx = Math.cos(angle) * dist;
    const mz = -1.5 + Math.sin(angle) * dist;
    if (Math.abs(mx) < 4.5 && mz > 9) continue;
    mossSpots.push([mx, groundHeightAt(mx, mz) + 0.01, mz, 0.65 + rand() * 1.1]);
  }

  const mossInst = new THREE.InstancedMesh(mossGeo, materials.cushionMoss, mossSpots.length);
  mossInst.castShadow = false;
  mossInst.receiveShadow = true;
  mossSpots.forEach(([mx, my, mz, sc], idx) => {
    dummy.position.set(mx, my, mz);
    dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
    dummy.scale.set(sc * (0.9 + rand() * 0.45), sc * (0.7 + rand() * 0.45), sc * (0.85 + rand() * 0.45));
    dummy.updateMatrix();
    mossInst.setMatrixAt(idx, dummy.matrix);
    const shade = 0.76 + rand() * 0.34;
    cTmp.setRGB(shade * 0.84, shade * 1.02, shade * 0.82);
    mossInst.setColorAt(idx, cTmp);
  });
  mossInst.instanceMatrix.needsUpdate = true;
  if (mossInst.instanceColor) mossInst.instanceColor.needsUpdate = true;
  mossInst.computeBoundingSphere();
  group.add(mossInst);

  // =========================================================================
  // 11. WIND-SWEPT AUTUMN LEAF DRIFTS AGAINST WALLS & RELICS (1 draw call)
  // =========================================================================
  const driftGeo = new THREE.PlaneGeometry(0.42, 0.42);
  driftGeo.rotateX(-Math.PI / 2);
  finalGeos.push(driftGeo);

  const driftAnchors: Array<[number, number, number]> = [
    [-9.8, 7.4, 2.2],
    [9.2, 6.8, 2.0],
    [bladeX, bladeZ, 2.4],
    [jizoX, jizoZ, 2.6],
    [basinX, basinZ, 2.0],
    [belfryX, belfryZ, 2.4],
    [steleX, steleZ, 1.9],
    [-6.2, -23.0, 2.2],
    [6.2, -23.0, 2.2],
  ];

  const driftCount = 90;
  const driftInst = new THREE.InstancedMesh(driftGeo, materials.fallenLeaf, driftCount);
  driftInst.receiveShadow = true;
  const leafPalette = ['#b85e27', '#94431e', '#d6853c', '#743218'];

  for (let i = 0; i < driftCount; i++) {
    const [ax, az, rad] = driftAnchors[i % driftAnchors.length];
    const ang = rand() * Math.PI * 2;
    const d = 0.45 + rand() * rad;
    const lx = ax + Math.cos(ang) * d;
    const lz = az + Math.sin(ang) * d;
    dummy.position.set(lx, groundHeightAt(lx, lz) + 0.036 + (i % 4) * 0.004, lz);
    dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    dummy.scale.setScalar(0.68 + rand() * 0.85);
    dummy.updateMatrix();
    driftInst.setMatrixAt(i, dummy.matrix);
    cTmp.set(leafPalette[i % leafPalette.length]);
    driftInst.setColorAt(i, cTmp);
  }
  driftInst.instanceMatrix.needsUpdate = true;
  if (driftInst.instanceColor) driftInst.instanceColor.needsUpdate = true;
  driftInst.computeBoundingSphere();
  group.add(driftInst);

  // =========================================================================
  // 12. SIX ENVIRONMENTAL STORYTELLING POINTS OF INTEREST + SUBTLE SPIRIT WISPS
  // =========================================================================
  const pointsOfInterest: PointOfInterest[] = [
    {
      id: 'altar-inkbound-moon',
      title: 'Altar of the Inkbound Moon',
      subtitle: 'North Moonlit Overlook',
      lore: 'Charcoal still smolders within the bronze cauldron, tended by no mortal hand since the kingdom fell beneath the red eclipse.',
      hint: 'Ascend the northern steps beyond the inner Torii gate.',
      position: new THREE.Vector3(0, altarTopY + 0.7, -31.8),
      viewPosition: [3.2, 3.8, -26.0],
      viewLookAt: [0, 2.4, -31.8],
      discoveryRadius: 6.8,
    },
    {
      id: 'sunken-blade-watch',
      title: 'Sunken Blade of the Watch',
      subtitle: 'West Ruined Wing',
      lore: 'A watch-captain’s nodachi driven deep into split granite beside a fractured kabuto—left standing as a quiet oath to the fallen.',
      hint: 'Search the mossy rubble outside the collapsed western pavilion.',
      position: new THREE.Vector3(bladeX, bladeY + 1.1, bladeZ),
      viewPosition: [-9.8, 2.4, 1.8],
      viewLookAt: [bladeX, bladeY + 0.9, bladeZ],
      discoveryRadius: 6.5,
    },
    {
      id: 'belfry-silent-watch',
      title: 'Belfry of the Silent Watch',
      subtitle: 'South-East Sanctuary',
      lore: 'The oxidized bronze bonshō sways faintly in the mountain draft, its hollow toll once summoning guards across the misty valley.',
      hint: 'Inspect the open timber bell tower in the south-east corner.',
      position: new THREE.Vector3(belfryX, belfryY + 2.1, belfryZ),
      viewPosition: [6.4, 2.9, 7.6],
      viewLookAt: [belfryX, belfryY + 2.0, belfryZ],
      discoveryRadius: 7.2,
    },
    {
      id: 'chozuya-purification',
      title: 'Purification Basin & Prayer Rack',
      subtitle: 'East Shrine Approach',
      lore: 'Still water mirrors the blood-red sky while weathered calligraphy slips flutter in the wind beside the East Haiden sanctuary.',
      hint: 'Follow the stone walkway east toward the sheltered water basin.',
      position: new THREE.Vector3(basinX, basinY + 1.1, basinZ),
      viewPosition: [9.4, 2.3, 6.8],
      viewLookAt: [basinX, basinY + 1.0, basinZ],
      discoveryRadius: 6.8,
    },
    {
      id: 'weeping-jizo-alcove',
      title: 'Shrine of the Weeping Jizo',
      subtitle: 'North-West Maple Grove',
      lore: 'Three moss-draped roadside guardians shelter beneath autumn boughs, still wearing faded crimson bibs and stacked traveler stones.',
      hint: 'Look beneath the sweeping autumn maples in the north-west alcove.',
      position: new THREE.Vector3(jizoX, jizoY + 1.0, jizoZ),
      viewPosition: [-10.4, 2.2, -9.8],
      viewLookAt: [jizoX, jizoY + 0.9, jizoZ],
      discoveryRadius: 6.8,
    },
    {
      id: 'sealed-boundary-stele',
      title: 'The Sealed Boundary Stele',
      subtitle: 'Inner Courtyard North-East',
      lore: 'Bound in braided straw rope and ink-ward ofuda strips, this carved boundary marker holds back whatever sleeps below the plaza.',
      hint: 'Examine the rope-bound memorial stone north-east of the circular plaza.',
      position: new THREE.Vector3(steleX, steleY + 1.3, steleZ),
      viewPosition: [3.8, 2.2, -9.2],
      viewLookAt: [steleX, steleY + 1.25, steleZ],
      discoveryRadius: 6.2,
    },
  ];

  // Delicate floating spirit-ember wisps gently orbiting undiscovered POIs (low-profile, atmospheric)
  const wispUndiscoveredMat = new THREE.SpriteMaterial({
    map: textures.softGlowHalo,
    color: new THREE.Color('#e88a68'),
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const wispDiscoveredMat = new THREE.SpriteMaterial({
    map: textures.softGlowHalo,
    color: new THREE.Color('#8cb0d4'),
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  localMaterials.push(wispUndiscoveredMat, wispDiscoveredMat);

  const poiWisps: Array<{
    id: string;
    sprite: THREE.Sprite;
    anchor: THREE.Vector3;
    phase: number;
  }> = [];

  pointsOfInterest.forEach((poi, idx) => {
    const sprite = new THREE.Sprite(wispUndiscoveredMat);
    sprite.position.copy(poi.position).add(new THREE.Vector3(0, 0.55, 0));
    sprite.scale.set(0.85, 0.85, 1);
    group.add(sprite);
    poiWisps.push({
      id: poi.id,
      sprite,
      anchor: poi.position.clone().add(new THREE.Vector3(0, 0.55, 0)),
      phase: idx * 1.37,
    });
  });

  const discoveredSet = new Set<string>();

  return {
    group,
    pointsOfInterest,
    extraLanternAnchors,
    lanternHaloSprites,
    setDiscoveredIds: (ids: ReadonlySet<string>) => {
      discoveredSet.clear();
      ids.forEach((id) => discoveredSet.add(id));
      for (const w of poiWisps) {
        w.sprite.material = discoveredSet.has(w.id) ? wispDiscoveredMat : wispUndiscoveredMat;
      }
    },
    update: (_delta: number, elapsed: number) => {
      const gust = materials.windGustUniform.value;

      // Gentle breeze sway on the hanging temple bell & wooden striker
      bellPivot.rotation.z = Math.sin(elapsed * 0.72) * 0.022 * gust;
      strikerPivot.rotation.x = Math.sin(elapsed * 1.15 + 0.8) * 0.04 * gust;

      // Subtle breathing pulse on altar ember glow & carved seal material
      const altarPulse = 1 + Math.sin(elapsed * 3.1) * 0.08 + Math.sin(elapsed * 6.7) * 0.04;
      altarGlow.scale.set(1.8 * altarPulse, 1.8 * altarPulse, 1);
      materials.relicSealGlow.emissiveIntensity = 1.25 + Math.sin(elapsed * 2.1) * 0.25;

      // Delicate drifting spirit wisps around exploration Points of Interest
      for (let i = 0; i < poiWisps.length; i++) {
        const w = poiWisps[i];
        const isFound = discoveredSet.has(w.id);
        const orbitR = isFound ? 0.22 : 0.42;
        w.sprite.position.set(
          w.anchor.x + Math.cos(elapsed * 0.85 + w.phase) * orbitR,
          w.anchor.y + Math.sin(elapsed * 1.3 + w.phase) * 0.22,
          w.anchor.z + Math.sin(elapsed * 0.85 + w.phase) * orbitR
        );
        const pulse = (isFound ? 0.52 : 0.84) + Math.sin(elapsed * 2.4 + w.phase) * 0.14;
        w.sprite.scale.set(pulse, pulse, 1);
      }
    },
    dispose: () => {
      finalGeos.forEach((g) => g.dispose());
      localMaterials.forEach((m) => m.dispose());
    },
  };
}
