import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from './materials';
import { ProceduralTextureSet } from './textures';
import { groundHeightAt } from './terrain';
import { CollisionVolume, EnvironmentModule, LanternAnchor, createSeededRandom } from './types';

export interface ArchitectureModuleResult extends EnvironmentModule {
  lanternAnchors: LanternAnchor[];
  lanternHaloSprites: THREE.Sprite[];
  applyQuality: (profile: import('./graphicsQuality').GraphicsQualityProfile) => void;
}

/**
 * Generates a gracefully curved traditional Japanese hip-and-gable roof (Irimoya)
 * with concave swooping eaves and upturned corner sori lift.
 */
function createCurvedJapaneseRoofGeometry(
  width: number,
  depth: number,
  height: number,
  ridgeWidthRatio = 0.42
): THREE.BufferGeometry {
  const segX = 16;
  const segZ = 12;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const ridgeHalfW = halfW * ridgeWidthRatio;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    const ax = Math.abs(x);
    const az = Math.abs(z);

    const dxRidge = Math.max(0, ax - ridgeHalfW) / Math.max(0.001, halfW - ridgeHalfW);
    const dzRidge = az / halfD;
    const slopeT = Math.min(1, Math.max(dxRidge, dzRidge));

    const concaveY = height * Math.pow(1 - slopeT, 1.58);
    const cornerFactor = Math.pow((ax / halfW) * (az / halfD), 1.65);
    const edgeLift = Math.pow(slopeT, 4) * height * 0.14 + cornerFactor * height * 0.44;

    pos.setY(i, concaveY + edgeLift);
  }

  geo.computeVertexNormals();
  return geo;
}

/** Smoothly curved Japanese stone lantern pagoda cap (Kasa) using LatheGeometry */
function createCurvedLanternCapGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.52),
    new THREE.Vector2(0.18, 0.42),
    new THREE.Vector2(0.42, 0.25),
    new THREE.Vector2(0.72, 0.08),
    new THREE.Vector2(0.92, 0.13), // Authentic upturned lantern eave lip
    new THREE.Vector2(0.84, 0.0),
    new THREE.Vector2(0.32, -0.02),
    new THREE.Vector2(0.0, -0.02),
  ];
  const geo = new THREE.LatheGeometry(profile, 6);
  geo.computeVertexNormals();
  return geo;
}

/** Chamfered octagonal carved stone block (softens sharp architectural pillar edges) */
function createChamferedBlockGeometry(
  width: number,
  height: number,
  depth: number,
  chamferRatio = 0.12
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const c = Math.min(width, depth) * chamferRatio;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + c, -hd);
  shape.lineTo(hw - c, -hd);
  shape.lineTo(hw, -hd + c);
  shape.lineTo(hw, hd - c);
  shape.lineTo(hw - c, hd);
  shape.lineTo(-hw + c, hd);
  shape.lineTo(-hw, hd - c);
  shape.lineTo(-hw, -hd + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

/**
 * Collapses a complex hierarchy of static architectural meshes into one merged
 * BufferGeometry per material, dramatically reducing draw calls for integrated GPUs.
 */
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
    // Strip any extra mismatched attributes so mergeGeometries never fails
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
    const batchedMesh = new THREE.Mesh(merged, mat);
    const cast = !noShadowMaterials.has(mat);
    batchedMesh.castShadow = cast;
    batchedMesh.receiveShadow = true;
    targetGroup.add(batchedMesh);
  });
}

/** Builds a refined 8-part Japanese stone lantern (Tōrō) with curved lathe pagoda cap */
function buildStoneLantern(
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[],
  scale = 1,
  includeFlameCore = true
): THREE.Group {
  const lantern = new THREE.Group();

  const baseGeo = new THREE.CylinderGeometry(0.56, 0.76, 0.5, 6);
  const plinthGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.24, 6);
  const shaftGeo = new THREE.CylinderGeometry(0.21, 0.27, 1.06, 8);
  const platformGeo = new THREE.CylinderGeometry(0.56, 0.3, 0.26, 6);
  const postGeo = new THREE.BoxGeometry(0.085, 0.52, 0.085);
  const flameGeo = new THREE.OctahedronGeometry(0.16, 1);
  const capGeo = createCurvedLanternCapGeometry();
  const finialGeo = new THREE.ConeGeometry(0.13, 0.28, 6);

  tempGeos.push(baseGeo, plinthGeo, shaftGeo, platformGeo, postGeo, flameGeo, capGeo, finialGeo);

  // Base extends slightly below y=0 for seamless ground seating
  const base = new THREE.Mesh(baseGeo, materials.carvedStone);
  base.position.y = 0.09;
  lantern.add(base);

  const plinth = new THREE.Mesh(plinthGeo, materials.darkStoneAccent);
  plinth.position.y = 0.45;
  lantern.add(plinth);

  const shaft = new THREE.Mesh(shaftGeo, materials.carvedStone);
  shaft.position.y = 1.08;
  lantern.add(shaft);

  const platform = new THREE.Mesh(platformGeo, materials.darkStoneAccent);
  platform.position.y = 1.72;
  lantern.add(platform);

  const postOffsets: Array<[number, number]> = [
    [-0.24, -0.24],
    [0.24, -0.24],
    [-0.24, 0.24],
    [0.24, 0.24],
  ];
  for (const [px, pz] of postOffsets) {
    const post = new THREE.Mesh(postGeo, materials.carvedStone);
    post.position.set(px, 2.08, pz);
    lantern.add(post);
  }

  if (includeFlameCore) {
    const flame = new THREE.Mesh(flameGeo, materials.lanternFlameCore);
    flame.position.y = 2.08;
    flame.scale.set(0.85, 1.25, 0.85);
    lantern.add(flame);
  }

  const cap = new THREE.Mesh(capGeo, materials.roofTile);
  cap.position.y = 2.34;
  cap.rotation.y = Math.PI / 6;
  lantern.add(cap);

  const finial = new THREE.Mesh(finialGeo, materials.darkStoneAccent);
  finial.position.y = 2.94;
  lantern.add(finial);

  lantern.scale.setScalar(scale);
  return lantern;
}

/** Builds a chamfered weathered & cracked carved stone pillar (hero foreground silhouette) */
function buildCrackedStonePillar(
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[],
  height = 4.6
): THREE.Group {
  const pillar = new THREE.Group();

  const footGeo = createChamferedBlockGeometry(1.52, 0.65, 1.52, 0.12);
  const plinthGeo = createChamferedBlockGeometry(1.26, 0.36, 1.26, 0.14);
  const lowerShaftGeo = createChamferedBlockGeometry(0.96, height * 0.48, 0.96, 0.12);
  const collarGeo = createChamferedBlockGeometry(1.12, 0.2, 1.12, 0.14);
  const upperShaftGeo = createChamferedBlockGeometry(0.88, height * 0.31, 0.88, 0.12);
  const capGeo = createChamferedBlockGeometry(1.2, 0.28, 1.2, 0.16);

  tempGeos.push(footGeo, plinthGeo, lowerShaftGeo, collarGeo, upperShaftGeo, capGeo);

  const foot = new THREE.Mesh(footGeo, materials.darkStoneAccent);
  foot.position.y = 0.08; // extends -0.25m below ground
  pillar.add(foot);

  const plinth = new THREE.Mesh(plinthGeo, materials.carvedStone);
  plinth.position.y = 0.56;
  pillar.add(plinth);

  const lower = new THREE.Mesh(lowerShaftGeo, materials.carvedStone);
  lower.position.y = 0.74 + height * 0.24;
  pillar.add(lower);

  const collar = new THREE.Mesh(collarGeo, materials.darkStoneAccent);
  collar.position.y = 0.74 + height * 0.49;
  pillar.add(collar);

  const upper = new THREE.Mesh(upperShaftGeo, materials.carvedStone);
  upper.position.y = 0.84 + height * 0.65;
  upper.rotation.y = 0.032;
  upper.position.x = 0.025;
  pillar.add(upper);

  const cap = new THREE.Mesh(capGeo, materials.darkStoneAccent);
  cap.position.y = 0.92 + height * 0.82;
  cap.rotation.z = -0.02;
  pillar.add(cap);

  return pillar;
}

/** Builds a weathered seated guardian Jizo stone statue with lotus base */
function buildStoneStatue(
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[],
  scale = 1
): THREE.Group {
  const statue = new THREE.Group();

  const pedestalGeo = createChamferedBlockGeometry(1.18, 0.62, 1.18, 0.14);
  const lotusGeo = new THREE.CylinderGeometry(0.5, 0.64, 0.24, 10);
  const torsoGeo = new THREE.CylinderGeometry(0.32, 0.48, 0.94, 10);
  const shoulderGeo = new THREE.SphereGeometry(0.39, 10, 8);
  const headGeo = new THREE.SphereGeometry(0.25, 10, 8);
  const haloGeo = new THREE.TorusGeometry(0.43, 0.06, 6, 16);

  tempGeos.push(pedestalGeo, lotusGeo, torsoGeo, shoulderGeo, headGeo, haloGeo);

  const pedestal = new THREE.Mesh(pedestalGeo, materials.darkStoneAccent);
  pedestal.position.y = 0.14;
  statue.add(pedestal);

  const lotus = new THREE.Mesh(lotusGeo, materials.carvedStone);
  lotus.position.y = 0.55;
  statue.add(lotus);

  const torso = new THREE.Mesh(torsoGeo, materials.carvedStone);
  torso.position.y = 1.1;
  statue.add(torso);

  const shoulders = new THREE.Mesh(shoulderGeo, materials.carvedStone);
  shoulders.position.y = 1.46;
  shoulders.scale.set(1.15, 0.68, 0.88);
  statue.add(shoulders);

  const head = new THREE.Mesh(headGeo, materials.carvedStone);
  head.position.y = 1.86;
  head.scale.set(0.95, 1.08, 0.95);
  statue.add(head);

  const halo = new THREE.Mesh(haloGeo, materials.darkStoneAccent);
  halo.position.set(0, 1.8, -0.22);
  statue.add(halo);

  statue.scale.setScalar(scale);
  return statue;
}

/** Builds a traditional Japanese tiled courtyard wall (Tsuijibei) with stone molding & timber posts */
function buildPerimeterWallSegment(
  length: number,
  height: number,
  ruined: boolean,
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[]
): THREE.Group {
  const wall = new THREE.Group();

  // Deep-seated stone plinth + beveled stone drip molding
  const baseGeo = new THREE.BoxGeometry(length, 1.05, 0.88);
  const moldingGeo = new THREE.BoxGeometry(length + 0.1, 0.14, 0.96);
  tempGeos.push(baseGeo, moldingGeo);

  const base = new THREE.Mesh(baseGeo, materials.carvedStone);
  base.position.y = 0.22; // sinks -0.3m below ground for zero gaps
  wall.add(base);

  const molding = new THREE.Mesh(moldingGeo, materials.darkStoneAccent);
  molding.position.y = 0.78;
  wall.add(molding);

  if (!ruined) {
    const bodyH = height - 0.82;
    const bodyGeo = new THREE.BoxGeometry(length - 0.06, bodyH, 0.56);
    tempGeos.push(bodyGeo);
    const body = new THREE.Mesh(bodyGeo, materials.plasterWall);
    body.position.y = 0.82 + bodyH * 0.5;
    wall.add(body);

    const postCount = Math.max(2, Math.round(length / 3.2) + 1);
    const postGeo = new THREE.BoxGeometry(0.18, bodyH + 0.08, 0.64);
    tempGeos.push(postGeo);
    for (let i = 0; i < postCount; i++) {
      const px = -length * 0.5 + 0.16 + (i / (postCount - 1)) * (length - 0.32);
      const post = new THREE.Mesh(postGeo, materials.darkWood);
      post.position.set(px, 0.82 + bodyH * 0.5, 0);
      wall.add(post);
    }

    const eaveBeamGeo = new THREE.BoxGeometry(length + 0.28, 0.2, 0.78);
    tempGeos.push(eaveBeamGeo);
    const eaveBeam = new THREE.Mesh(eaveBeamGeo, materials.darkWood);
    eaveBeam.position.y = height + 0.04;
    wall.add(eaveBeam);

    const capGeo = createCurvedJapaneseRoofGeometry(length + 0.72, 1.54, 0.64, 0.92);
    tempGeos.push(capGeo);
    const cap = new THREE.Mesh(capGeo, materials.roofTile);
    cap.position.y = height + 0.08;
    wall.add(cap);

    const ridgeGeo = new THREE.BoxGeometry(length + 0.44, 0.18, 0.24);
    tempGeos.push(ridgeGeo);
    const ridge = new THREE.Mesh(ridgeGeo, materials.roofRidgeTrim);
    ridge.position.y = height + 0.73;
    wall.add(ridge);
  } else {
    // Organic broken breach with stepped weathered plaster stumps & leaning timber
    const leftLen = length * 0.33;
    const rightLen = length * 0.29;
    const leftH = (height - 0.82) * 0.8;
    const rightH = (height - 0.82) * 0.52;

    const leftGeo = new THREE.BoxGeometry(leftLen, leftH, 0.55);
    const rightGeo = new THREE.BoxGeometry(rightLen, rightH, 0.55);
    const stubPostGeo = new THREE.BoxGeometry(0.17, leftH + 0.32, 0.62);
    tempGeos.push(leftGeo, rightGeo, stubPostGeo);

    const leftBody = new THREE.Mesh(leftGeo, materials.plasterWall);
    leftBody.position.set(-length * 0.5 + leftLen * 0.5, 0.82 + leftH * 0.5, 0);
    wall.add(leftBody);

    const rightBody = new THREE.Mesh(rightGeo, materials.plasterWall);
    rightBody.position.set(length * 0.5 - rightLen * 0.5, 0.82 + rightH * 0.5, 0);
    wall.add(rightBody);

    const partialCapGeo = createCurvedJapaneseRoofGeometry(leftLen + 0.44, 1.48, 0.52, 0.88);
    tempGeos.push(partialCapGeo);
    const partialCap = new THREE.Mesh(partialCapGeo, materials.roofTile);
    partialCap.position.set(-length * 0.5 + leftLen * 0.5, 0.82 + leftH + 0.04, 0);
    partialCap.rotation.z = -0.075;
    wall.add(partialCap);

    const brokenPost = new THREE.Mesh(stubPostGeo, materials.darkWood);
    brokenPost.position.set(-length * 0.5 + leftLen - 0.08, 0.82 + leftH * 0.5, 0);
    brokenPost.rotation.z = -0.14;
    wall.add(brokenPost);
  }

  return wall;
}

/** Builds a detailed traditional wooden Japanese Shrine Pavilion with rafters, moldings & curved roofs */
function buildShrinePavilion(
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[],
  options: { width: number; depth: number; twoTier?: boolean; ruined?: boolean }
): THREE.Group {
  const { width, depth, twoTier = true, ruined = false } = options;
  const shrine = new THREE.Group();

  // 1. Deep-seated carved stone foundation + upper stone coping molding
  const plinthH = 1.15;
  const plinthGeo = new THREE.BoxGeometry(width + 1.85, plinthH + 0.5, depth + 1.85);
  const plinthCapGeo = new THREE.BoxGeometry(width + 2.0, 0.16, depth + 2.0);
  tempGeos.push(plinthGeo, plinthCapGeo);

  const plinth = new THREE.Mesh(plinthGeo, materials.carvedStone);
  plinth.position.y = plinthH * 0.5 - 0.25;
  shrine.add(plinth);

  const plinthCap = new THREE.Mesh(plinthCapGeo, materials.darkStoneAccent);
  plinthCap.position.y = plinthH + 0.02;
  shrine.add(plinthCap);

  // Entrance stone stairs + side stone stair balustrades on +Z face
  for (let s = 0; s < 4; s++) {
    const stepGeo = new THREE.BoxGeometry(4.3, 0.32, 0.62);
    tempGeos.push(stepGeo);
    const step = new THREE.Mesh(stepGeo, materials.carvedStone);
    step.position.set(0, 0.12 + s * 0.27, depth * 0.5 + 2.32 - s * 0.48);
    shrine.add(step);
  }
  const railGeo = new THREE.BoxGeometry(0.32, 0.72, 2.2);
  tempGeos.push(railGeo);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, materials.darkStoneAccent);
    rail.position.set(side * 2.25, 0.55, depth * 0.5 + 1.55);
    rail.rotation.x = 0.32;
    shrine.add(rail);
  }

  // 2. Wooden Engawa veranda deck + perimeter timber rail posts
  const deckGeo = new THREE.BoxGeometry(width + 1.25, 0.22, depth + 1.25);
  tempGeos.push(deckGeo);
  const deck = new THREE.Mesh(deckGeo, materials.darkWood);
  deck.position.y = plinthH + 0.19;
  shrine.add(deck);

  // 3. Main Sanctuary Wall Body & Warm Shoji Lattice
  const wallH = 3.85;
  const wallY = plinthH + 0.28 + wallH * 0.5;
  const innerWallGeo = new THREE.BoxGeometry(width - 1.2, wallH, depth - 1.2);
  tempGeos.push(innerWallGeo);
  const innerWall = new THREE.Mesh(
    innerWallGeo,
    ruined ? materials.plasterWall : materials.darkWood
  );
  innerWall.position.y = wallY;
  shrine.add(innerWall);

  if (!ruined) {
    const shojiGeo = new THREE.PlaneGeometry(width * 0.56, wallH * 0.7);
    tempGeos.push(shojiGeo);
    const shoji = new THREE.Mesh(shojiGeo, materials.shojiGlow);
    shoji.position.set(0, wallY - 0.12, (depth - 1.2) * 0.5 + 0.04);
    shrine.add(shoji);
  }

  // 4. Timber columns with carved stone column shoes (Soseki) & crimson tie beams
  const colGeo = new THREE.CylinderGeometry(0.21, 0.25, wallH + 0.4, 10);
  const shoeGeo = new THREE.CylinderGeometry(0.29, 0.34, 0.22, 8);
  tempGeos.push(colGeo, shoeGeo);
  const colX = [-width * 0.48, -width * 0.18, width * 0.18, width * 0.48];
  const colZ = [-depth * 0.46, depth * 0.46];

  for (const cx of colX) {
    for (const cz of colZ) {
      const shoe = new THREE.Mesh(shoeGeo, materials.darkStoneAccent);
      shoe.position.set(cx, plinthH + 0.36, cz);
      shrine.add(shoe);

      const col = new THREE.Mesh(colGeo, materials.crimsonWood);
      col.position.set(cx, plinthH + 0.28 + wallH * 0.52, cz);
      if (ruined && cx > 0 && cz > 0) {
        col.rotation.z = -0.22;
        col.scale.y = 0.72;
        col.position.y -= 0.45;
      }
      shrine.add(col);
    }
  }

  // Crimson under-eave fascia beams + exposed dark wooden rafters (Taruki)
  const beamFrontGeo = new THREE.BoxGeometry(width + 1.7, 0.36, 0.42);
  const beamSideGeo = new THREE.BoxGeometry(0.42, 0.36, depth + 1.7);
  const rafterGeo = new THREE.BoxGeometry(0.14, 0.14, depth + 3.4);
  tempGeos.push(beamFrontGeo, beamSideGeo, rafterGeo);

  for (const side of [-1, 1]) {
    const bf = new THREE.Mesh(beamFrontGeo, materials.crimsonWood);
    bf.position.set(0, plinthH + wallH + 0.34, side * (depth * 0.5 + 0.34));
    shrine.add(bf);

    const bs = new THREE.Mesh(beamSideGeo, materials.crimsonWood);
    bs.position.set(side * (width * 0.5 + 0.34), plinthH + wallH + 0.34, 0);
    shrine.add(bs);
  }

  // Rafter tails visible beneath sweeping eaves
  const rafterCount = Math.max(4, Math.floor(width / 1.8));
  for (let r = 0; r < rafterCount; r++) {
    const rx = -width * 0.46 + (r / (rafterCount - 1)) * width * 0.92;
    const rafter = new THREE.Mesh(rafterGeo, materials.darkWood);
    rafter.position.set(rx, plinthH + wallH + 0.46, 0);
    if (ruined && r > rafterCount - 2) {
      rafter.rotation.x = 0.22;
      rafter.position.y -= 0.25;
    }
    shrine.add(rafter);
  }

  // 5. Lower sweeping curved kawara tiled roof
  const lowerRoofGeo = createCurvedJapaneseRoofGeometry(width + 4.6, depth + 4.4, 2.58, 0.48);
  tempGeos.push(lowerRoofGeo);
  const lowerRoof = new THREE.Mesh(lowerRoofGeo, materials.roofTile);
  lowerRoof.position.y = plinthH + wallH + 0.28;
  if (ruined) {
    lowerRoof.rotation.z = -0.1;
    lowerRoof.rotation.x = 0.035;
    lowerRoof.position.y -= 0.32;
  }
  shrine.add(lowerRoof);

  const ridgeLen = (width + 4.5) * 0.5;
  const ridgeGeo = new THREE.BoxGeometry(ridgeLen, 0.38, 0.44);
  const onigawaraGeo = createChamferedBlockGeometry(0.46, 0.72, 0.54, 0.18);
  tempGeos.push(ridgeGeo, onigawaraGeo);

  if (twoTier && !ruined) {
    const upperWallGeo = new THREE.BoxGeometry(width * 0.62, 1.85, depth * 0.56);
    const upperTrimGeo = new THREE.BoxGeometry(width * 0.69, 0.28, depth * 0.63);
    const upperRoofGeo = createCurvedJapaneseRoofGeometry(width * 0.98, depth * 0.94, 2.5, 0.46);
    tempGeos.push(upperWallGeo, upperTrimGeo, upperRoofGeo);

    const upperWall = new THREE.Mesh(upperWallGeo, materials.plasterWall);
    upperWall.position.y = plinthH + wallH + 2.6;
    shrine.add(upperWall);

    const upperTrim = new THREE.Mesh(upperTrimGeo, materials.crimsonWood);
    upperTrim.position.y = plinthH + wallH + 3.5;
    shrine.add(upperTrim);

    const upperRoof = new THREE.Mesh(upperRoofGeo, materials.roofTile);
    upperRoof.position.y = plinthH + wallH + 3.42;
    shrine.add(upperRoof);

    const topRidge = new THREE.Mesh(ridgeGeo, materials.roofRidgeTrim);
    topRidge.position.y = plinthH + wallH + 5.92;
    topRidge.scale.set(0.75, 1, 1);
    shrine.add(topRidge);

    for (const side of [-1, 1]) {
      const capEnd = new THREE.Mesh(onigawaraGeo, materials.ironMetal);
      capEnd.position.set(side * ridgeLen * 0.39, plinthH + wallH + 6.18, 0);
      capEnd.rotation.z = side * -0.18;
      shrine.add(capEnd);
    }
  } else {
    const lowerRidge = new THREE.Mesh(ridgeGeo, materials.roofRidgeTrim);
    lowerRidge.position.y = plinthH + wallH + (ruined ? 2.48 : 2.84);
    if (ruined) lowerRidge.rotation.z = -0.1;
    shrine.add(lowerRidge);

    for (const side of [-1, 1]) {
      if (ruined && side > 0) continue;
      const capEnd = new THREE.Mesh(onigawaraGeo, materials.ironMetal);
      capEnd.position.set(side * ridgeLen * 0.5, plinthH + wallH + (ruined ? 2.74 : 3.06), 0);
      shrine.add(capEnd);
    }
  }

  return shrine;
}

/** Builds a traditional Myōjin Torii Gate with stone bases, wedges & curved kasagi cap */
function buildToriiGate(
  materials: MaterialLibrary,
  tempGeos: THREE.BufferGeometry[]
): THREE.Group {
  const torii = new THREE.Group();

  const pedGeo = new THREE.CylinderGeometry(0.56, 0.78, 1.25, 10);
  const collarGeo = new THREE.CylinderGeometry(0.45, 0.52, 0.24, 10);
  const pillarGeo = new THREE.CylinderGeometry(0.36, 0.46, 7.6, 12);
  const nukiGeo = new THREE.BoxGeometry(10.8, 0.54, 0.46);
  const wedgeGeo = new THREE.BoxGeometry(0.68, 0.24, 0.6);
  const tabletGeo = new THREE.BoxGeometry(1.12, 1.48, 0.24);
  const shimakiGeo = new THREE.BoxGeometry(11.6, 0.44, 0.72);
  tempGeos.push(pedGeo, collarGeo, pillarGeo, nukiGeo, wedgeGeo, tabletGeo, shimakiGeo);

  const kasagiGeo = new THREE.BoxGeometry(12.9, 0.56, 1.08, 16, 1, 1);
  const kPos = kasagiGeo.attributes.position;
  for (let i = 0; i < kPos.count; i++) {
    const x = kPos.getX(i);
    const t = Math.abs(x) / 6.45;
    kPos.setY(i, kPos.getY(i) + Math.pow(t, 2.35) * 0.9);
  }
  kasagiGeo.computeVertexNormals();
  tempGeos.push(kasagiGeo);

  for (const side of [-1, 1]) {
    const ped = new THREE.Mesh(pedGeo, materials.darkStoneAccent);
    ped.position.set(side * 3.6, 0.35, 0);
    torii.add(ped);

    const col = new THREE.Mesh(collarGeo, materials.ironMetal);
    col.position.set(side * 3.55, 1.0, 0);
    torii.add(col);

    const pillar = new THREE.Mesh(pillarGeo, materials.crimsonWood);
    pillar.position.set(side * 3.45, 4.18, 0);
    pillar.rotation.z = side * 0.045;
    torii.add(pillar);

    const wedge = new THREE.Mesh(wedgeGeo, materials.darkWood);
    wedge.position.set(side * 3.36, 6.2, 0);
    torii.add(wedge);
  }

  const nuki = new THREE.Mesh(nukiGeo, materials.crimsonWood);
  nuki.position.y = 6.2;
  torii.add(nuki);

  const shimaki = new THREE.Mesh(shimakiGeo, materials.crimsonWood);
  shimaki.position.y = 7.75;
  torii.add(shimaki);

  const kasagi = new THREE.Mesh(kasagiGeo, materials.roofRidgeTrim);
  kasagi.position.y = 8.24;
  torii.add(kasagi);

  const tablet = new THREE.Mesh(tabletGeo, materials.darkWood);
  tablet.position.y = 6.98;
  torii.add(tablet);

  return torii;
}

export function createArchitectureModule(
  materials: MaterialLibrary,
  textures: ProceduralTextureSet,
  colliders: CollisionVolume[]
): ArchitectureModuleResult {
  const group = new THREE.Group();
  group.name = 'ShrineArchitecture';
  const tempRoot = new THREE.Group();
  const tempGeos: THREE.BufferGeometry[] = [];
  const finalGeos: THREE.BufferGeometry[] = [];
  const spriteMaterials: THREE.SpriteMaterial[] = [];
  const lanternAnchors: LanternAnchor[] = [];
  const lanternHaloSprites: THREE.Sprite[] = [];
  const rand = createSeededRandom(55913);

  // 1. East Shrine Hall (Haiden Pavilion)
  const eastShrine = buildShrinePavilion(materials, tempGeos, {
    width: 13.5,
    depth: 9.0,
    twoTier: true,
    ruined: false,
  });
  eastShrine.position.set(24.2, groundHeightAt(21.0, -4.0), -4.0);
  eastShrine.rotation.y = -Math.PI / 2;
  tempRoot.add(eastShrine);
  colliders.push({
    id: 'east-shrine-hall',
    kind: 'box',
    center: new THREE.Vector3(24.2, 3.5, -4.0),
    halfExtents: new THREE.Vector3(5.6, 3.5, 7.6),
    category: 'architecture',
  });

  // 2. South-East Bell Pavilion
  const sePavilion = buildShrinePavilion(materials, tempGeos, {
    width: 7.4,
    depth: 6.4,
    twoTier: false,
    ruined: false,
  });
  sePavilion.position.set(17.4, groundHeightAt(17.4, 12.2), 12.2);
  sePavilion.rotation.y = -Math.PI * 0.65;
  tempRoot.add(sePavilion);
  colliders.push({
    id: 'se-bell-pavilion',
    kind: 'box',
    center: new THREE.Vector3(17.4, 2.8, 12.2),
    halfExtents: new THREE.Vector3(4.2, 2.8, 4.0),
    rotationY: -Math.PI * 0.65,
    category: 'architecture',
  });

  // 3. West Ruined Shrine Pavilion
  const westRuins = buildShrinePavilion(materials, tempGeos, {
    width: 11.2,
    depth: 8.2,
    twoTier: false,
    ruined: true,
  });
  westRuins.position.set(-24.2, groundHeightAt(-21.0, -4.8), -4.8);
  westRuins.rotation.y = Math.PI / 2;
  tempRoot.add(westRuins);
  colliders.push({
    id: 'west-ruined-shrine',
    kind: 'box',
    center: new THREE.Vector3(-24.2, 3.0, -4.8),
    halfExtents: new THREE.Vector3(5.2, 3.0, 6.4),
    category: 'architecture',
  });

  // 4. Grand South Entrance Torii Gate
  const torii = buildToriiGate(materials, tempGeos);
  torii.position.set(0, groundHeightAt(0, 25.5), 25.5);
  tempRoot.add(torii);
  for (const side of [-1, 1]) {
    colliders.push({
      id: `south-torii-pillar-${side > 0 ? 'e' : 'w'}`,
      kind: 'cylinder',
      center: new THREE.Vector3(side * 3.55, 3.8, 25.5),
      radius: 0.65,
      height: 7.6,
      category: 'architecture',
    });
  }

  // 5. Traditional Tiled Perimeter Courtyard Walls with weathered ruined breaches
  const wallSpecs: Array<{
    id: string;
    x: number;
    z: number;
    len: number;
    rotY: number;
    ruined: boolean;
  }> = [
    { id: 'wall-n-w1', x: -13.6, z: -22.2, len: 12.4, rotY: 0, ruined: false },
    { id: 'wall-n-e1', x: 13.6, z: -22.2, len: 12.4, rotY: 0, ruined: false },
    { id: 'wall-w-n', x: -19.6, z: -15.8, len: 12.4, rotY: Math.PI / 2, ruined: false },
    { id: 'wall-w-s', x: -19.6, z: 11.4, len: 16.5, rotY: Math.PI / 2, ruined: true },
    { id: 'wall-e-n', x: 19.6, z: -16.2, len: 11.6, rotY: Math.PI / 2, ruined: false },
    { id: 'wall-e-s', x: 19.6, z: 4.5, len: 6.2, rotY: Math.PI / 2, ruined: true },
    { id: 'wall-s-w', x: -12.6, z: 20.6, len: 14.0, rotY: 0, ruined: false },
    { id: 'wall-s-e', x: 11.2, z: 20.6, len: 11.2, rotY: 0, ruined: true },
  ];

  for (const w of wallSpecs) {
    const seg = buildPerimeterWallSegment(w.len, 3.15, w.ruined, materials, tempGeos);
    seg.position.set(w.x, groundHeightAt(w.x, w.z), w.z);
    seg.rotation.y = w.rotY;
    tempRoot.add(seg);

    const isZAligned = Math.abs(w.rotY - Math.PI / 2) < 0.1;
    colliders.push({
      id: w.id,
      kind: 'box',
      center: new THREE.Vector3(w.x, 1.6, w.z),
      halfExtents: new THREE.Vector3(
        isZAligned ? 0.55 : w.len * 0.5,
        1.6,
        isZAligned ? w.len * 0.5 : 0.55
      ),
      category: 'wall',
    });
  }

  // 6. Iconic Cracked Carved Stone Pillars
  const pillarSpecs: Array<{ x: number; z: number; h: number; rotY: number; tiltZ: number }> = [
    { x: -9.8, z: 7.4, h: 4.9, rotY: 0.08, tiltZ: 0.015 },
    { x: -8.2, z: -18.8, h: 4.2, rotY: -0.05, tiltZ: -0.02 },
    { x: 8.2, z: -18.8, h: 4.3, rotY: 0.1, tiltZ: 0.01 },
    { x: -10.5, z: 16.5, h: 3.9, rotY: 0.18, tiltZ: -0.04 },
    { x: 9.8, z: 16.5, h: 3.6, rotY: -0.14, tiltZ: 0.03 },
  ];

  pillarSpecs.forEach((p, idx) => {
    const pillar = buildCrackedStonePillar(materials, tempGeos, p.h);
    pillar.position.set(p.x, groundHeightAt(p.x, p.z), p.z);
    pillar.rotation.set(0, p.rotY, p.tiltZ);
    tempRoot.add(pillar);

    colliders.push({
      id: `stone-pillar-${idx}`,
      kind: 'box',
      center: new THREE.Vector3(p.x, p.h * 0.5, p.z),
      halfExtents: new THREE.Vector3(0.75, p.h * 0.5, 0.75),
      category: 'prop',
    });
  });

  // 7. Traditional Japanese Stone Lanterns (Tōrō) + shared soft golden-amber halo SpriteMaterial
  const sharedLanternHaloMat = new THREE.SpriteMaterial({
    map: textures.softGlowHalo,
    color: new THREE.Color('#ff9f48'),
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  spriteMaterials.push(sharedLanternHaloMat);

  const lanternSpecs: Array<{
    x: number;
    z: number;
    scale: number;
    hasPointLight: boolean;
    intensity: number;
    blueFlame?: boolean;
  }> = [
    { x: 9.2, z: 6.8, scale: 1.12, hasPointLight: true, intensity: 4.2 },
    { x: -12.6, z: -9.6, scale: 1.0, hasPointLight: true, intensity: 3.6 },
    { x: 14.2, z: -8.8, scale: 1.04, hasPointLight: true, intensity: 4.0 },
    { x: 14.2, z: 0.8, scale: 1.02, hasPointLight: true, intensity: 3.4 },
    { x: -7.2, z: -23.6, scale: 1.0, hasPointLight: false, intensity: 0, blueFlame: true },
    { x: 7.2, z: -23.6, scale: 1.0, hasPointLight: false, intensity: 0, blueFlame: true },
    { x: -5.4, z: 19.6, scale: 1.05, hasPointLight: false, intensity: 0, blueFlame: true },
    { x: 5.4, z: 19.6, scale: 1.05, hasPointLight: false, intensity: 0, blueFlame: true },
  ];

  lanternSpecs.forEach((l, idx) => {
    const y = groundHeightAt(l.x, l.z);
    const isBlue = Boolean(l.blueFlame);
    const lantern = buildStoneLantern(materials, tempGeos, l.scale, !isBlue);
    lantern.position.set(l.x, y, l.z);
    lantern.rotation.y = rand() * Math.PI * 0.5;
    tempRoot.add(lantern);

    const flamePos = new THREE.Vector3(l.x, y + 2.08 * l.scale, l.z);
    if (!isBlue) {
      const halo = new THREE.Sprite(sharedLanternHaloMat);
      halo.position.copy(flamePos);
      halo.scale.set(2.1 * l.scale, 2.1 * l.scale, 1);
      group.add(halo);
      lanternHaloSprites.push(halo);
    }

    lanternAnchors.push({
      position: flamePos,
      hasPointLight: !isBlue && l.hasPointLight,
      intensity: isBlue ? 0 : l.intensity,
      blueFlame: isBlue,
    });

    colliders.push({
      id: `stone-lantern-${idx}`,
      kind: 'cylinder',
      center: new THREE.Vector3(l.x, y + 1.5 * l.scale, l.z),
      radius: 0.72 * l.scale,
      height: 3.0 * l.scale,
      category: 'prop',
    });
  });

  // 8. Ancient Stone Statues & Weathered Memorial Steles
  const statueSpecs: Array<{ x: number; z: number; rotY: number; scale: number }> = [
    { x: -14.8, z: -16.8, rotY: 0.55, scale: 1.15 },
    { x: 14.6, z: -17.2, rotY: -0.62, scale: 1.12 },
    { x: -15.4, z: 2.2, rotY: 1.25, scale: 1.0 },
    { x: 6.4, z: -28.6, rotY: -0.45, scale: 1.08 },
    { x: -6.4, z: -28.6, rotY: 0.45, scale: 1.08 },
  ];

  statueSpecs.forEach((s, idx) => {
    const y = groundHeightAt(s.x, s.z);
    const statue = buildStoneStatue(materials, tempGeos, s.scale);
    statue.position.set(s.x, y, s.z);
    statue.rotation.y = s.rotY;
    tempRoot.add(statue);

    colliders.push({
      id: `stone-statue-${idx}`,
      kind: 'cylinder',
      center: new THREE.Vector3(s.x, y + 1.2, s.z),
      radius: 0.72 * s.scale,
      height: 2.4 * s.scale,
      category: 'prop',
    });
  });

  const steleGeo = createChamferedBlockGeometry(0.92, 1.85, 0.42, 0.14);
  const steleBaseGeo = createChamferedBlockGeometry(1.18, 0.46, 0.68, 0.14);
  tempGeos.push(steleGeo, steleBaseGeo);
  const stelePositions: Array<[number, number, number]> = [
    [7.4, -12.8, -0.18],
    [-11.8, -14.2, 0.32],
    [-15.8, 13.6, 0.52],
  ];
  stelePositions.forEach(([sx, sz, rotY], idx) => {
    const steleGroup = new THREE.Group();
    const sBase = new THREE.Mesh(steleBaseGeo, materials.darkStoneAccent);
    sBase.position.y = 0.12;
    const sBody = new THREE.Mesh(steleGeo, materials.carvedStone);
    sBody.position.y = 1.18;
    sBody.rotation.z = (rand() - 0.5) * 0.08;
    steleGroup.add(sBase, sBody);
    steleGroup.position.set(sx, groundHeightAt(sx, sz), sz);
    steleGroup.rotation.y = rotY;
    tempRoot.add(steleGroup);

    colliders.push({
      id: `memorial-stele-${idx}`,
      kind: 'box',
      center: new THREE.Vector3(sx, 1.0, sz),
      halfExtents: new THREE.Vector3(0.65, 1.0, 0.4),
      rotationY: rotY,
      category: 'prop',
    });
  });

  // Batch all 220+ static architectural sub-meshes into ~9 material-grouped draw calls!
  const noShadowMats = new Set<THREE.Material>([
    materials.lanternFlameCore,
    materials.shojiGlow,
    materials.ironMetal,
  ]);
  batchStaticHierarchy(tempRoot, group, finalGeos, noShadowMats);
  tempGeos.forEach((g) => g.dispose());

  // 9. Environmental Debris: Instanced Sculpted Mossy Rocks & Fallen Masonry Blocks
  const rockGeo = new THREE.DodecahedronGeometry(0.75, 1);
  const rPos = rockGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const noise = 0.78 + 0.34 * Math.sin(vx * 5.2 + vy * 3.7) * Math.cos(vz * 4.9);
    rPos.setXYZ(i, vx * noise, vy * noise * 0.64, vz * noise);
  }
  rockGeo.computeVertexNormals();
  finalGeos.push(rockGeo);

  const rockCount = 92;
  const rockInst = new THREE.InstancedMesh(rockGeo, materials.carvedStone, rockCount);
  rockInst.castShadow = false; // Ground-hugging rocks receive shadows cleanly without doubling shadow draw passes
  rockInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  const rockHotspots: Array<[number, number, number]> = [
    [-9.4, 6.8, 3.0],
    [9.0, 6.2, 2.7],
    [-18.2, -5.0, 5.2],
    [-17.8, 10.5, 4.4],
    [17.5, 4.8, 3.6],
    [-12.2, -16.8, 4.0],
    [12.2, -16.8, 4.0],
    [-11.0, 18.8, 3.8],
    [10.5, 18.8, 3.8],
  ];

  for (let i = 0; i < rockCount; i++) {
    let rx: number;
    let rz: number;
    if (i < 66) {
      const [hx, hz, spread] = rockHotspots[i % rockHotspots.length];
      const angle = rand() * Math.PI * 2;
      const dist = 0.55 + rand() * spread;
      rx = hx + Math.cos(angle) * dist;
      rz = hz + Math.sin(angle) * dist;
    } else {
      const angle = rand() * Math.PI * 2;
      const dist = 24 + rand() * 34;
      rx = Math.cos(angle) * dist;
      rz = Math.sin(angle) * dist;
    }

    if (Math.hypot(rx, rz + 2) < 12.2 || (Math.abs(rx) < 4.2 && Math.abs(rz) < 26)) {
      rx = (rx >= 0 ? 1 : -1) * (13.4 + rand() * 4.5);
    }

    const ry = groundHeightAt(rx, rz);
    const sBase = i < 66 ? 0.34 + rand() * 0.88 : 1.15 + rand() * 2.2;
    dummy.position.set(rx, ry + sBase * 0.14, rz); // nestled organically into soil
    dummy.rotation.set((rand() - 0.5) * 0.4, rand() * Math.PI * 2, (rand() - 0.5) * 0.4);
    dummy.scale.set(
      sBase * (0.85 + rand() * 0.55),
      sBase * (0.5 + rand() * 0.42),
      sBase * (0.85 + rand() * 0.55)
    );
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);

    const shade = 0.58 + rand() * 0.34;
    const mossy = rand() > 0.6;
    tint.setRGB(
      shade * (mossy ? 0.8 : 0.88),
      shade * (mossy ? 0.96 : 0.94),
      shade * (mossy ? 0.88 : 1.04)
    );
    rockInst.setColorAt(i, tint);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  // Fallen weathered masonry blocks near ruined walls (InstancedMesh, beveled)
  const blockGeo = createChamferedBlockGeometry(0.92, 0.46, 0.54, 0.14);
  finalGeos.push(blockGeo);
  const blockCount = 28;
  const blockInst = new THREE.InstancedMesh(blockGeo, materials.darkStoneAccent, blockCount);
  blockInst.castShadow = false;
  blockInst.receiveShadow = true;

  const ruinZones: Array<[number, number]> = [
    [-18.6, 11.2],
    [-19.2, -5.2],
    [18.8, 4.4],
    [11.2, 19.6],
    [-9.6, 7.6],
  ];

  for (let i = 0; i < blockCount; i++) {
    const [zx, zz] = ruinZones[i % ruinZones.length];
    const bx = zx + (rand() - 0.5) * 4.4;
    const bz = zz + (rand() - 0.5) * 4.4;
    dummy.position.set(bx, groundHeightAt(bx, bz) + 0.12, bz);
    dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI, (rand() - 0.5) * 0.35);
    dummy.scale.set(0.65 + rand() * 0.72, 0.65 + rand() * 0.55, 0.65 + rand() * 0.68);
    dummy.updateMatrix();
    blockInst.setMatrixAt(i, dummy.matrix);
  }
  blockInst.instanceMatrix.needsUpdate = true;
  blockInst.computeBoundingSphere();
  group.add(blockInst);

  return {
    group,
    lanternAnchors,
    lanternHaloSprites,
    applyQuality: (profile) => {
      rockInst.count = Math.max(24, Math.round(rockCount * profile.rockRatio));
      blockInst.count = Math.max(12, Math.round(blockCount * profile.rockRatio));
    },
    dispose: () => {
      finalGeos.forEach((g) => g.dispose());
      spriteMaterials.forEach((m) => m.dispose());
    },
  };
}
