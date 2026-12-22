import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from './materials';
import { ArenaBounds, CollisionVolume, EnvironmentModule, createSeededRandom } from './types';

export const ARENA_BOUNDS: ArenaBounds = {
  minX: -18.2,
  maxX: 18.2,
  minZ: -21.2,
  maxZ: 20.2,
  centralPlazaCenter: new THREE.Vector3(0, 0, -2),
  centralPlazaRadius: 11.4,
};

/**
 * Continuous, smooth terrain elevation function shared by all environment
 * modules and Phase 2 character/enemy grounding.
 * - Clean level combat arena & walkways inside the courtyard (y = 0).
 * - Smooth stepped rise onto the North Moonlit Overlook Terrace.
 * - Continuous gentle rolling foothills surrounding the shrine with zero
 *   abrupt cliffs or geometric cut-offs, opening into a misty northern valley
 *   that frames the blood-red moon and distant mountain ridges.
 */
export function groundHeightAt(x: number, z: number): number {
  // Smooth rounded-rectangle distance outside the flat inner shrine courtyard
  const flatHalfX = 20.4;
  const flatMinZ = -22.6;
  const flatMaxZ = 24.4;

  const dx = Math.max(0, Math.abs(x) - flatHalfX);
  const dz = z < flatMinZ ? Math.max(0, flatMinZ - z) : Math.max(0, z - flatMaxZ);
  const distOut = Math.hypot(dx, dz);

  let hillHeight = 0;
  if (distOut > 0.001) {
    // Smooth organic ramp from courtyard edge into surrounding mossy hills
    const blend = THREE.MathUtils.smootherstep(distOut, 0, 14);

    // North valley corridor opens organically toward the blood-red moon (smooth C2 transition)
    const northFade = THREE.MathUtils.smootherstep(-z, 12, 28);
    const northMask = 1 - 0.76 * northFade * Math.exp(-(x * x) / (2 * 25 * 25));

    // Layered low-frequency rolling Japanese foothills
    const n1 = Math.sin(x * 0.042 + 0.7) * Math.cos(z * 0.039 - 0.25);
    const n2 = Math.sin(x * 0.095 - z * 0.078 + 1.2) * 0.42;
    const n3 = Math.cos((x * 0.65 - z * 0.85) * 0.028) * 0.65;

    const macroRise = Math.min(20, Math.pow(distOut * 0.11, 1.42) * 1.55);
    const organicUndulation = (n1 * 2.9 + n2 * 1.4 + n3 * 2.1 + 1.9) * blend;

    hillHeight = Math.max(-0.25, (macroRise + organicUndulation) * northMask * blend);

    // Far northern misty valley basin dipping smoothly below terrace horizon
    if (z < -35) {
      const valleyT = THREE.MathUtils.smootherstep(-z, 35, 68);
      const corridorT = Math.exp(-(x * x) / (2 * 22 * 22));
      const valleyDip = valleyT * corridorT;
      hillHeight = Math.max(
        -2.4,
        hillHeight * (1 - valleyDip * 0.58) - valleyDip * 1.6
      );
    }
  }

  // Smoothly blend the elevated North Moonlit Overlook Terrace plateau into hillHeight
  if (z < -22.6 && z > -40.0 && Math.abs(x) < 15.5) {
    const stairT = THREE.MathUtils.clamp((-22.6 - z) / 3.8, 0, 1);
    const frontMask = THREE.MathUtils.smootherstep(stairT, 0, 1);
    const backMask = 1 - THREE.MathUtils.smootherstep(-z, 34.0, 40.0);
    const sideMask = 1 - THREE.MathUtils.smootherstep(Math.abs(x), 8.6, 15.5);
    const terraceBlend = frontMask * backMask * sideMask;
    return THREE.MathUtils.lerp(hillHeight, 1.15, terraceBlend);
  }

  return hillHeight;
}

/**
 * Returns the exact top visual walkable stone/earth height at (x, z), accounting for
 * the raised central plaza disc, beveled walkway flagstones, North Terrace stone steps,
 * and North Terrace paving cap so character boots always rest cleanly ON TOP of stones.
 */
export function walkableSurfaceHeightAt(x: number, z: number): number {
  const baseH = groundHeightAt(x, z);

  // 1. North Terrace flat stone top cap (terraceTop sits at y = 1.18)
  if (z <= -25.6 && z >= -34.2 && Math.abs(x) <= 8.5) {
    const edgeX = 1 - THREE.MathUtils.smootherstep(Math.abs(x), 7.8, 8.5);
    const edgeZ = 1 - THREE.MathUtils.smootherstep(-z, 33.4, 34.2);
    const frontZ = THREE.MathUtils.smootherstep(-z, 25.4, 26.2);
    const capBlend = edgeX * edgeZ * frontZ;
    return THREE.MathUtils.lerp(Math.max(baseH, 1.18 * frontZ), 1.185, capBlend);
  }

  // 2. North Terrace stone stairs (5 steps rising smoothly from z = -22.5 to z = -25.9)
  if (z < -22.2 && z > -26.2 && Math.abs(x) < 6.0) {
    const stairProgress = THREE.MathUtils.clamp((-22.3 - z) / 3.55, 0, 1);
    const stairY = THREE.MathUtils.lerp(0.032, 1.185, stairProgress);
    const sideFade = 1 - THREE.MathUtils.smootherstep(Math.abs(x), 5.4, 6.0);
    return Math.max(baseH, THREE.MathUtils.lerp(baseH, stairY, sideFade));
  }

  // 3. Central circular ceremonial combat plaza + beveled stone border ring
  const distPlaza = Math.hypot(x, z + 2.0);
  if (distPlaza < 12.35) {
    const plazaMask = 1 - THREE.MathUtils.smootherstep(distPlaza, 11.2, 11.7);
    let h = baseH + 0.024 * plazaMask;
    // Account smoothly for raised border ring curb stones around radius 11.72 (excluding cardinal openings)
    const ringBand =
      THREE.MathUtils.smootherstep(distPlaza, 11.25, 11.58) *
      (1 - THREE.MathUtils.smootherstep(distPlaza, 11.9, 12.32));
    if (ringBand > 0.001) {
      const ang = Math.atan2(z + 2.0, x);
      const sinA = Math.abs(Math.sin(ang));
      const cosA = Math.abs(Math.cos(ang));
      const isCardOpening = (cosA < 0.25 && sinA > 0.96) || (sinA < 0.23 && cosA > 0.97);
      if (!isCardOpening) {
        h = Math.max(h, baseH + 0.056 * ringBand);
      }
    }
    return h;
  }

  // 4. Courtyard flagstone avenues (beveled flagstones sit flush around +0.036m)
  const onSouthPath =
    (1 - THREE.MathUtils.smootherstep(Math.abs(x), 3.7, 4.5)) *
    THREE.MathUtils.smootherstep(z, 9.2, 10.2) *
    (1 - THREE.MathUtils.smootherstep(z, 30.8, 32.8));
  const onNorthPath =
    (1 - THREE.MathUtils.smootherstep(Math.abs(x), 4.1, 4.9)) *
    THREE.MathUtils.smootherstep(-z, 13.4, 14.3) *
    (1 - THREE.MathUtils.smootherstep(-z, 21.8, 22.8));
  const onEastWestPath =
    (1 - THREE.MathUtils.smootherstep(Math.abs(z + 4.0), 2.1, 2.9)) *
    THREE.MathUtils.smootherstep(Math.abs(x), 11.8, 12.6) *
    (1 - THREE.MathUtils.smootherstep(Math.abs(x), 18.8, 20.0));

  const pathMask = Math.max(onSouthPath, onNorthPath, onEastWestPath);

  // Subtle courtyard base settle outside arena (matches courtyardGeo vertices)
  let settle = 0;
  if (Math.abs(x) < 18.5 && z > -21.0 && z < 21.5) {
    settle = Math.max(0, Math.sin(x * 0.35) * Math.cos(z * 0.31) * 0.024);
  }

  return baseH + settle + pathMask * 0.038;
}

/** Creates a weathered beveled octagonal flagstone slab (softer catch-lights than sharp boxes) */
function createBeveledFlagstoneGeometry(
  width: number,
  depth: number,
  thickness: number
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const ch = Math.min(width, depth) * 0.14;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + ch, -hd);
  shape.lineTo(hw - ch, -hd);
  shape.lineTo(hw, -hd + ch);
  shape.lineTo(hw, hd - ch);
  shape.lineTo(hw - ch, hd);
  shape.lineTo(-hw + ch, hd);
  shape.lineTo(-hw, hd - ch);
  shape.lineTo(-hw, -hd + ch);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.042,
    bevelSegments: 1,
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

/** Normalizes geometry attributes before merging static batches cleanly */
function normalizeForMerge(geo: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(matrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

export interface TerrainModuleResult extends EnvironmentModule {
  applyQuality: (profile: import('./graphicsQuality').GraphicsQualityProfile) => void;
}

export function createTerrainModule(
  materials: MaterialLibrary,
  colliders: CollisionVolume[]
): TerrainModuleResult {
  const group = new THREE.Group();
  group.name = 'TerrainAndCourtyard';
  const geometries: THREE.BufferGeometry[] = [];
  const rand = createSeededRandom(202612);

  // 1. Continuous surrounding natural terrain with vertex-color moss/slate/loam blending
  // 44x44 cuts terrain triangles ~58% vs 68x68 while preserving broad hillside silhouettes
  const terrainGeo = new THREE.PlaneGeometry(250, 250, 44, 44);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    let vy = groundHeightAt(vx, vz);

    // Smoothly tuck earth right under the central stone courtyard so perimeter edges blend naturally
    const inStoneX = Math.abs(vx) < 18.8;
    const inStoneZ = vz > -21.8 && vz < 21.8;
    if (inStoneX && inStoneZ) {
      vy = -0.05;
    } else if (Math.abs(vx) < 22.8 && vz > -25.0 && vz < 26.5) {
      // Gentle mossy earthen berm edging along courtyard perimeter walls
      const edgeT = Math.max(
        THREE.MathUtils.clamp((Math.abs(vx) - 18.5) / 4.2, 0, 1),
        THREE.MathUtils.clamp((Math.abs(vz) - 21.5) / 4.5, 0, 1)
      );
      vy = THREE.MathUtils.lerp(-0.04, vy + 0.08, edgeT);
    }

    posAttr.setY(i, vy);

    // Painterly terrain tinting: mossy base near walls, cool slate on high slopes, warm leaf loam in hollows
    const slopeShade = THREE.MathUtils.clamp(vy / 14, 0, 1);
    const mossNoise = 0.5 + 0.5 * Math.sin(vx * 0.14 + vz * 0.11);
    const r = THREE.MathUtils.lerp(0.74, 0.56, slopeShade) + mossNoise * 0.06;
    const g = THREE.MathUtils.lerp(0.84, 0.64, slopeShade) + mossNoise * 0.09;
    const b = THREE.MathUtils.lerp(0.82, 0.78, slopeShade);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  geometries.push(terrainGeo);

  const terrainMesh = new THREE.Mesh(terrainGeo, materials.terrainEarth);
  terrainMesh.receiveShadow = true;
  terrainMesh.renderOrder = 2;
  group.add(terrainMesh);

  // 2. Main stone-paved courtyard with gently sunken outer edges so moss & earth encroach organically
  const courtyardGeo = new THREE.PlaneGeometry(43, 47, 14, 16);
  courtyardGeo.rotateX(-Math.PI / 2);
  const cPos = courtyardGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const vx = cPos.getX(i);
    const vz = cPos.getZ(i) + 0.4;
    const edgeX = THREE.MathUtils.smootherstep(Math.abs(vx), 17.5, 21.5);
    const edgeZ = THREE.MathUtils.smootherstep(Math.abs(vz - 0.4), 19.5, 23.5);
    const edgeDrop = Math.max(edgeX, edgeZ);
    // Subtle aged stone settling outside the flat boss arena
    const distArena = Math.hypot(vx, vz + 2);
    const subtleSettle =
      distArena > 12.2
        ? Math.sin(vx * 0.35) * Math.cos(vz * 0.31) * 0.025 * (1 - edgeDrop)
        : 0;
    cPos.setY(i, subtleSettle - edgeDrop * 0.12);
  }
  courtyardGeo.computeVertexNormals();
  geometries.push(courtyardGeo);

  const courtyardBase = new THREE.Mesh(courtyardGeo, materials.courtyardStone);
  courtyardBase.position.set(0, 0.0, 0.4);
  courtyardBase.receiveShadow = true;
  courtyardBase.renderOrder = 1;
  group.add(courtyardBase);

  // 3. Central circular ceremonial combat plaza (open boss arena)
  const plazaGeo = new THREE.CircleGeometry(11.6, 36);
  plazaGeo.rotateX(-Math.PI / 2);
  geometries.push(plazaGeo);

  const plazaMesh = new THREE.Mesh(plazaGeo, materials.plazaFloor);
  plazaMesh.position.set(0, 0.022, -2.0);
  plazaMesh.receiveShadow = true;
  plazaMesh.renderOrder = 0;
  group.add(plazaMesh);

  // Beveled weathered arena border ring stones (InstancedMesh)
  const curbGeo = createBeveledFlagstoneGeometry(1.52, 0.56, 0.12);
  geometries.push(curbGeo);
  const curbCount = 44;
  const curbInst = new THREE.InstancedMesh(curbGeo, materials.carvedStone, curbCount);
  curbInst.receiveShadow = true;
  curbInst.castShadow = false;
  curbInst.renderOrder = 0;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < curbCount; i++) {
    const angle = (i / curbCount) * Math.PI * 2;
    const sinA = Math.abs(Math.sin(angle));
    const cosA = Math.abs(Math.cos(angle));
    const isCardOpening = (cosA < 0.25 && sinA > 0.96) || (sinA < 0.23 && cosA > 0.97);
    const radius = 11.72 + (rand() - 0.5) * 0.08;
    dummy.position.set(
      Math.cos(angle) * radius,
      isCardOpening ? -0.045 : 0.014 + (rand() - 0.5) * 0.016,
      -2.0 + Math.sin(angle) * radius
    );
    dummy.rotation.set(
      (rand() - 0.5) * 0.025,
      -angle + Math.PI / 2 + (rand() - 0.5) * 0.03,
      (rand() - 0.5) * 0.025
    );
    dummy.scale.set(0.95 + rand() * 0.14, isCardOpening ? 0.42 : 0.68 + rand() * 0.18, 1);
    dummy.updateMatrix();
    curbInst.setMatrixAt(i, dummy.matrix);

    const shade = 0.74 + rand() * 0.26;
    color.setRGB(shade * 0.9, shade * 0.96, shade * 1.04);
    curbInst.setColorAt(i, color);
  }
  curbInst.instanceMatrix.needsUpdate = true;
  if (curbInst.instanceColor) curbInst.instanceColor.needsUpdate = true;
  curbInst.computeBoundingSphere();
  group.add(curbInst);

  // 4. Sculpted beveled 3D uneven stone flagstones forming organic pathways & weathered relief
  const slabGeo = createBeveledFlagstoneGeometry(1.68, 1.28, 0.09);
  geometries.push(slabGeo);

  const slabTransforms: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    ry: number;
    rx: number;
    rz: number;
    tint: number;
    mossy: boolean;
  }> = [];

  // South ceremonial approach avenue (z = 10 to 32)
  for (let row = 0; row < 15; row++) {
    const z = 10.2 + row * 1.56;
    const cols = row % 2 === 0 ? 4 : 3;
    for (let c = 0; c < cols; c++) {
      // Natural occasional weathered gap on outer far approach
      if (row > 11 && rand() > 0.76) continue;
      const x = (c - (cols - 1) * 0.5) * 1.92 + (rand() - 0.5) * 0.18;
      const gY = groundHeightAt(x, z);
      slabTransforms.push({
        x,
        y: gY + 0.012 + (rand() - 0.5) * 0.028,
        z,
        sx: 0.84 + rand() * 0.28,
        sy: 0.72 + rand() * 0.42,
        sz: 0.82 + rand() * 0.26,
        ry: (rand() - 0.5) * 0.1,
        rx: (rand() - 0.5) * 0.04,
        rz: (rand() - 0.5) * 0.04,
        tint: 0.74 + rand() * 0.28,
        mossy: rand() > 0.72,
      });
    }
  }

  // North ceremonial walkway toward Moonlit Terrace (z = -14.2 to -22.2)
  for (let row = 0; row < 6; row++) {
    const z = -14.3 - row * 1.48;
    const cols = row % 2 === 0 ? 4 : 5;
    for (let c = 0; c < cols; c++) {
      const x = (c - (cols - 1) * 0.5) * 1.88 + (rand() - 0.5) * 0.16;
      slabTransforms.push({
        x,
        y: 0.015 + (rand() - 0.5) * 0.025,
        z,
        sx: 0.84 + rand() * 0.25,
        sy: 0.75 + rand() * 0.35,
        sz: 0.84 + rand() * 0.24,
        ry: (rand() - 0.5) * 0.09,
        rx: (rand() - 0.5) * 0.035,
        rz: (rand() - 0.5) * 0.035,
        tint: 0.76 + rand() * 0.26,
        mossy: rand() > 0.75,
      });
    }
  }

  // East & West shrine walkways
  for (const side of [-1, 1]) {
    for (let step = 0; step < 5; step++) {
      const x = side * (12.8 + step * 1.54);
      for (let lane = -1; lane <= 1; lane++) {
        const z = -4.0 + lane * 1.55 + (rand() - 0.5) * 0.2;
        slabTransforms.push({
          x,
          y: 0.012 + (rand() - 0.5) * 0.028,
          z,
          sx: 0.8 + rand() * 0.28,
          sy: 0.75 + rand() * 0.38,
          sz: 0.8 + rand() * 0.25,
          ry: (rand() - 0.5) * 0.12,
          rx: (rand() - 0.5) * 0.045,
          rz: (rand() - 0.5) * 0.045,
          tint: 0.72 + rand() * 0.28,
          mossy: rand() > 0.65,
        });
      }
    }
  }

  // Organic scattered stepping stones bridging outer courtyard quadrants & mossy edges
  for (let i = 0; i < 72; i++) {
    const x = (rand() - 0.5) * 36;
    const z = -19.5 + rand() * 38;
    const distFromCenter = Math.hypot(x, z + 2);
    if (distFromCenter < 12.6) continue;
    if (Math.abs(x) < 4.5 && z > 8) continue;
    slabTransforms.push({
      x,
      y: groundHeightAt(x, z) + 0.006 + (rand() - 0.5) * 0.03,
      z,
      sx: 0.48 + rand() * 0.64,
      sy: 0.6 + rand() * 0.45,
      sz: 0.48 + rand() * 0.62,
      ry: rand() * Math.PI,
      rx: (rand() - 0.5) * 0.065,
      rz: (rand() - 0.5) * 0.065,
      tint: 0.64 + rand() * 0.3,
      mossy: rand() > 0.52,
    });
  }

  const slabInst = new THREE.InstancedMesh(slabGeo, materials.flagstoneSlab, slabTransforms.length);
  slabInst.receiveShadow = true;
  slabInst.castShadow = false;
  slabInst.renderOrder = 0;
  slabTransforms.forEach((s, idx) => {
    // Seat flagstones flush into the stone bed so top faces match walkableSurfaceHeightAt (~+0.036m)
    dummy.position.set(s.x, s.y - 0.026, s.z);
    dummy.rotation.set(s.rx * 0.45, s.ry, s.rz * 0.45);
    dummy.scale.set(s.sx, s.sy * 0.62, s.sz);
    dummy.updateMatrix();
    slabInst.setMatrixAt(idx, dummy.matrix);
    if (s.mossy) {
      color.setRGB(s.tint * 0.82, s.tint * 0.94, s.tint * 0.92);
    } else {
      color.setRGB(s.tint * 0.87, s.tint * 0.93, s.tint * 1.03);
    }
    slabInst.setColorAt(idx, color);
  });
  slabInst.instanceMatrix.needsUpdate = true;
  if (slabInst.instanceColor) slabInst.instanceColor.needsUpdate = true;
  slabInst.computeBoundingSphere();
  group.add(slabInst);

  // 4b. Lightweight InstancedMesh of weathered pebbles & mossy stone chips along seams (1 draw call!)
  const pebbleGeo = new THREE.DodecahedronGeometry(0.085, 0);
  pebbleGeo.scale(1.2, 0.42, 0.92);
  geometries.push(pebbleGeo);
  const pebbleCount = 128;
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, materials.carvedStone, pebbleCount);
  pebbleInst.receiveShadow = true;
  pebbleInst.castShadow = false;

  for (let i = 0; i < pebbleCount; i++) {
    let px = 0;
    let pz = 0;
    if (i < 52) {
      // Clustered near circular plaza curb rim & weathered outer cracks
      const ang = rand() * Math.PI * 2;
      const rad = 10.6 + rand() * 2.4;
      px = Math.cos(ang) * rad;
      pz = -2.0 + Math.sin(ang) * rad;
    } else if (i < 96) {
      // Scattered along courtyard walkway shoulders
      const side = rand() > 0.5 ? 1 : -1;
      px = side * (3.6 + rand() * 2.2);
      pz = -18.5 + rand() * 38.0;
    } else {
      // Sparse weathered stone chips in outer courtyard corners
      px = (rand() - 0.5) * 32.0;
      pz = -18.0 + rand() * 34.0;
    }
    const py = walkableSurfaceHeightAt(px, pz) - 0.006;
    const sc = 0.45 + rand() * 1.05;
    dummy.position.set(px, py, pz);
    dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
    dummy.scale.set(sc * (0.8 + rand() * 0.5), sc * (0.55 + rand() * 0.45), sc * (0.8 + rand() * 0.5));
    dummy.updateMatrix();
    pebbleInst.setMatrixAt(i, dummy.matrix);

    const tone = 0.62 + rand() * 0.34;
    if (rand() > 0.65) {
      color.setRGB(tone * 0.78, tone * 0.92, tone * 0.84); // subtle mossy chip
    } else {
      color.setRGB(tone * 0.86, tone * 0.92, tone * 1.02); // weathered slate pebble
    }
    pebbleInst.setColorAt(i, color);
  }
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  pebbleInst.computeBoundingSphere();
  group.add(pebbleInst);

  // 5. Batched North Moonlit Terrace Steps, Cheek Walls, Ritual Altar & South Curbs (2 draw calls total!)
  const carvedBatches: THREE.BufferGeometry[] = [];
  const darkStoneBatches: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    w: number,
    h: number,
    d: number,
    px: number,
    py: number,
    pz: number
  ) => {
    const b = new THREE.BoxGeometry(w, h, d);
    mat4.makeTranslation(px, py, pz);
    bucket.push(normalizeForMerge(b, mat4));
    b.dispose();
  };

  // Wide weathered stone stairs leading to North Terrace
  for (let i = 0; i < 5; i++) {
    pushBox(carvedBatches, 11.8 - i * 0.22, 0.28, 0.78, 0, 0.1 + i * 0.23, -22.9 - i * 0.64);
  }

  // Stepped terrace stone cheek walls with beveled cap moldings
  for (const side of [-1, 1]) {
    pushBox(carvedBatches, 0.86, 1.55, 3.8, side * 6.25, 0.55, -24.4);
    pushBox(darkStoneBatches, 1.02, 0.18, 4.0, side * 6.25, 1.38, -24.4);

    colliders.push({
      id: `north-stair-cheek-${side > 0 ? 'east' : 'west'}`,
      kind: 'box',
      center: new THREE.Vector3(side * 6.25, 0.65, -24.4),
      halfExtents: new THREE.Vector3(0.5, 0.75, 1.95),
      category: 'architecture',
    });
  }

  // North terrace stone retaining edge & low ritual altar plinth
  pushBox(carvedBatches, 16.8, 0.95, 8.6, 0, 0.68, -29.8);
  pushBox(carvedBatches, 4.4, 0.48, 2.3, 0, 1.38, -31.8);
  pushBox(darkStoneBatches, 3.6, 0.3, 1.68, 0, 1.74, -31.8);

  colliders.push({
    id: 'north-ritual-altar',
    kind: 'box',
    center: new THREE.Vector3(0, 1.5, -31.8),
    halfExtents: new THREE.Vector3(2.2, 0.6, 1.15),
    category: 'prop',
  });

  // Low weathered roadside curbs lining south entrance avenue
  for (const side of [-1, 1]) {
    pushBox(carvedBatches, 0.5, 0.28, 17.6, side * 4.48, 0.04, 19.4);
  }

  const mergedCarved = mergeGeometries(carvedBatches, false);
  carvedBatches.forEach((g) => g.dispose());
  if (mergedCarved) {
    geometries.push(mergedCarved);
    const mesh = new THREE.Mesh(mergedCarved, materials.carvedStone);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const mergedDark = mergeGeometries(darkStoneBatches, false);
  darkStoneBatches.forEach((g) => g.dispose());
  if (mergedDark) {
    geometries.push(mergedDark);
    const mesh = new THREE.Mesh(mergedDark, materials.darkStoneAccent);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Paved top cap of North Terrace using courtyard flagstone material
  const terraceTopGeo = new THREE.PlaneGeometry(16.4, 8.2);
  terraceTopGeo.rotateX(-Math.PI / 2);
  geometries.push(terraceTopGeo);
  const terraceTop = new THREE.Mesh(terraceTopGeo, materials.courtyardStone);
  terraceTop.position.set(0, 1.18, -29.8);
  terraceTop.receiveShadow = true;
  group.add(terraceTop);

  return {
    group,
    applyQuality: (profile) => {
      pebbleInst.count = Math.max(16, Math.round(pebbleCount * profile.pebbleRatio));
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
    },
  };
}
