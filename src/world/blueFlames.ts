import * as THREE from 'three';
import type { GraphicsQualityProfile } from './graphicsQuality';
import type { MaterialLibrary } from './materials';
import { groundHeightAt, walkableSurfaceHeightAt } from './terrain';
import type { ProceduralTextureSet } from './textures';
import { EnvironmentModule, createSeededRandom } from './types';

export interface BlueFlamesModuleResult extends EnvironmentModule {
  applyQuality: (profile: GraphicsQualityProfile, effectivePixelRatio?: number) => void;
  setBossIntensity: (boost: number) => void;
  getActiveParticleCount: () => number;
  getFlameAnchorCount: () => number;
  getActiveWispCount: () => number;
}

interface FlameAnchorSpec {
  position: THREE.Vector3;
  scale: number;
  phase: number;
  heightBias: number;
  haloScale: number;
  haloOpacity: number;
  groundY: number;
  groundPoolScale: number;
  groundPoolOpacity: number;
  tier: 'shrine' | 'vista' | 'far';
  wallWash?: {
    position: THREE.Vector3;
    rotationY: number;
    scaleX: number;
    scaleY: number;
  };
  needsSaucer?: boolean;
  needsAltarPedestal?: boolean;
}

/**
 * Builds a 3-plane intersecting sculpted teardrop flame geometry (0°, 60°, 120°)
 * so each crimson spiritual flame reads as layered 3D energy from every camera angle
 * in a single InstancedMesh draw call.
 */
function createSpiritualFlameGeometry(): THREE.BufferGeometry {
  const ribbonCount = 3;
  const segX = 3;
  const segY = 7;
  const baseWidth = 0.44;
  const flameHeight = 0.92;

  const single = new THREE.PlaneGeometry(baseWidth, flameHeight, segX, segY);
  single.translate(0, flameHeight * 0.5, 0);

  const srcPos = single.attributes.position;
  const srcUv = single.attributes.uv;
  const srcIndex = single.index!;

  const vertsPerRibbon = srcPos.count;
  const totalVerts = vertsPerRibbon * ribbonCount;
  const indicesPerRibbon = srcIndex.count;
  const totalIndices = indicesPerRibbon * ribbonCount;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint16Array(totalIndices);

  for (let r = 0; r < ribbonCount; r++) {
    const angle = (r / ribbonCount) * Math.PI;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const vOffset = r * vertsPerRibbon;

    for (let i = 0; i < vertsPerRibbon; i++) {
      const px = srcPos.getX(i);
      const py = srcPos.getY(i);
      const yNorm = THREE.MathUtils.clamp(py / flameHeight, 0, 1);

      // Teardrop profile: fuller supernatural belly near lower third, narrowing into wispy curling tip
      const taper = Math.sin(Math.pow(yNorm, 0.56) * Math.PI);
      const shapedX = px * (0.28 + 0.92 * taper);

      const dstV = vOffset + i;
      positions[dstV * 3] = shapedX * cosA;
      positions[dstV * 3 + 1] = py;
      positions[dstV * 3 + 2] = shapedX * sinA;

      uvs[dstV * 2] = srcUv.getX(i);
      uvs[dstV * 2 + 1] = srcUv.getY(i);
    }

    const iOffset = r * indicesPerRibbon;
    for (let k = 0; k < indicesPerRibbon; k++) {
      indices[iOffset + k] = srcIndex.getX(k) + vOffset;
    }
  }

  single.dispose();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a compact stepped stone brazier-altar geometry via LatheGeometry for
 * selected mountain-side Vista overlooks (bottom-center pivot sits flush on terrain).
 */
function createVistaAltarPedestalGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.76, 0.0),
    new THREE.Vector2(0.72, 0.16),
    new THREE.Vector2(0.48, 0.24),
    new THREE.Vector2(0.38, 0.62),
    new THREE.Vector2(0.46, 0.72),
    new THREE.Vector2(0.62, 0.84),
    new THREE.Vector2(0.58, 0.94),
    new THREE.Vector2(0.36, 0.86),
    new THREE.Vector2(0.0, 0.82),
  ];
  const geo = new THREE.LatheGeometry(profile, 8);
  geo.computeVertexNormals();
  return geo;
}

const FLAME_VERTEX_SHADER = `
  attribute float aPhase;
  attribute float aHeightBias;
  attribute float aTier;

  uniform float uTime;
  uniform float uWindGust;

  varying vec2 vUv;
  varying float vPhase;
  varying float vFlicker;
  varying float vViewDist;
  varying float vTier;

  void main() {
    vUv = uv;
    vPhase = aPhase;
    vTier = aTier;

    float t = uTime;
    float p = aPhase;

    // Multi-harmonic organic flicker so flames breathe independently (never rigid or synchronized)
    float flicker = sin(t * 3.1 + p) * 0.44
                  + sin(t * 6.7 + p * 2.13) * 0.30
                  + cos(t * 11.4 + p * 0.71) * 0.17
                  + sin(t * 1.35 + p * 3.1) * 0.09;
    vFlicker = flicker;

    vec3 pos = position;
    float h = clamp(uv.y, 0.0, 1.0);
    float swayMask = smoothstep(0.06, 1.0, h);

    // Gentle vertical elongation & breathing flame tip
    pos.y *= aHeightBias * (1.0 + flicker * 0.115 * smoothstep(0.12, 1.0, h));

    // Subtle organic curl & wind sway along upper tongue
    float curlX = sin(t * 3.6 - h * 4.6 + p) * 0.092
                + cos(t * 7.4 - h * 7.2 + p * 1.55) * 0.036;
    float curlZ = cos(t * 3.0 - h * 4.1 + p * 1.27) * 0.072 * uWindGust
                + sin(t * 5.9 - h * 6.4 + p * 0.9) * 0.024;

    pos.x += curlX * swayMask;
    pos.z += curlZ * swayMask;

    // Delicate twist near the crest on near/mid flames
    float twist = sin(t * 2.2 + h * 3.0 + p) * 0.18 * swayMask * (1.0 - aTier * 0.5);
    float ct = cos(twist);
    float st = sin(twist);
    vec2 rxz = vec2(pos.x * ct - pos.z * st, pos.x * st + pos.z * ct);
    pos.x = rxz.x;
    pos.z = rxz.y;

    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
    vViewDist = max(0.0, -mvPos.z);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FLAME_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uDetailLevel;
  uniform float uGlowIntensity;

  varying vec2 vUv;
  varying float vPhase;
  varying float vFlicker;
  varying float vViewDist;
  varying float vTier;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float valueNoise(vec2 st) {
    vec2 i = floor(st);
    vec2 f = fract(st);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  void main() {
    float h = clamp(vUv.y, 0.0, 1.0);
    float dx = abs(vUv.x - 0.5) * 2.0;

    // Distance-based LOD: distant Vista flames skip secondary turbulence & fine ink erosion
    float lodFactor = uDetailLevel * (1.0 - smoothstep(26.0, 56.0, vViewDist));

    // Upward scrolling organic flame turbulence (true branch skips 2nd octave on LOW & far Vista)
    float scrollY = h * 3.4 - uTime * 2.15;
    float n1 = valueNoise(vec2(vUv.x * 3.1 + vPhase, scrollY));
    float n2 = 0.5;
    if (lodFactor > 0.02) {
      n2 = mix(
        0.5,
        valueNoise(vec2(vUv.x * 6.4 - vPhase * 0.72, scrollY * 1.95)),
        lodFactor
      );
    }
    float n = n1 * 0.68 + n2 * 0.32;

    // Sculpted teardrop contour with organically eroding supernatural tips
    float widthEnv = mix(0.94, 0.19, pow(h, 0.76));
    float radial = dx / max(0.08, widthEnv);
    float erode = (n - 0.48) * mix(0.24, 0.72, smoothstep(0.14, 0.96, h));

    float baseMask = smoothstep(0.0, 0.14, h);
    float tipFade = 1.0 - smoothstep(0.66, 1.0, h + (n - 0.5) * 0.28);
    float radialMask = 1.0 - smoothstep(0.24, 0.98, radial + erode);

    float alpha = baseMask * tipFade * radialMask;
    if (alpha < 0.015) discard;

    // Dark-fantasy crimson spiritual palette:
    // deep crimson edges -> bright blood-red mantle -> tight orange-red heart
    vec3 outerCrimson = vec3(0.54, 0.030, 0.056);
    vec3 bloodRed = vec3(1.16, 0.115, 0.088);
    vec3 coreEmber = vec3(1.44, 0.36, 0.12);

    float coreMask = (1.0 - smoothstep(0.0, 0.48, radial)) * (1.0 - smoothstep(0.08, 0.56, h));
    float innerHeart = (1.0 - smoothstep(0.0, 0.26, radial)) * (1.0 - smoothstep(0.06, 0.34, h));
    float edgeFactor = smoothstep(0.36, 0.92, h) * 0.58 + smoothstep(0.30, 0.90, radial) * 0.62;

    vec3 col = mix(bloodRed, outerCrimson, clamp(edgeFactor, 0.0, 0.92));
    col = mix(col, coreEmber, clamp(innerHeart * 0.72 + coreMask * 0.24, 0.0, 0.85));

    // Occasional black sumi-e ink wisps weaving gently through close/mid shrine flames
    // (true branch skips noise fetch on LOW, distant Vista beacons, and lower core)
    float inkMask = 0.0;
    float inkTierWeight = (1.0 - vTier * 0.55) * mix(0.35, 0.85, uDetailLevel);
    if (lodFactor > 0.02 && inkTierWeight > 0.02 && h > 0.18 && radial > 0.22) {
      float inkWave = smoothstep(0.12, 0.86, sin(uTime * 1.15 + vPhase * 2.3) * 0.5 + 0.5);
      float inkNoise = mix(
        0.5,
        valueNoise(vec2(vUv.x * 4.2 + vPhase * 1.7 + sin(h * 3.0) * 0.35, h * 3.8 - uTime * 1.75)),
        lodFactor
      );
      inkMask = smoothstep(0.60, 0.86, inkNoise)
              * smoothstep(0.18, 0.72, h)
              * (0.35 + 0.65 * smoothstep(0.24, 0.78, radial))
              * (0.28 + 0.52 * inkWave)
              * inkTierWeight;
    }

    vec3 inkCol = vec3(0.018, 0.008, 0.014);
    col = mix(col, inkCol, clamp(inkMask, 0.0, 0.72));

    float breath = (0.9 + vFlicker * 0.14) * mix(0.84, 1.08, uGlowIntensity);
    col *= breath;

    // Gentle distance fog attenuation matched to shrine nocturnal mist without erasing ridge beacons
    float fogDensity = mix(0.0074, 0.0086, vTier);
    float mistFade = exp(-fogDensity * fogDensity * vViewDist * vViewDist);
    float alphaBoost = mix(0.68, 0.95, max(coreMask, inkMask * 0.65));
    float finalAlpha = clamp(alpha * alphaBoost * mistFade, 0.0, 0.95);

    gl_FragColor = vec4(col, finalAlpha);
  }
`;

const HALO_VERTEX_SHADER = `
  attribute float aPhase;
  attribute float aScale;
  attribute float aOpacity;
  attribute float aTier;

  uniform float uTime;

  varying vec2 vUv;
  varying float vFlicker;
  varying float vOpacity;
  varying float vViewDist;
  varying float vTier;

  void main() {
    vUv = uv;
    vOpacity = aOpacity;
    vTier = aTier;

    float flicker = sin(uTime * 3.1 + aPhase) * 0.085
                  + sin(uTime * 6.9 + aPhase * 1.8) * 0.045;
    vFlicker = flicker;

    float s = aScale * (1.0 + flicker);
    vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vViewDist = max(0.0, -mvCenter.z);
    mvCenter.xy += position.xy * s;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const HALO_FRAGMENT_SHADER = `
  uniform sampler2D uHaloMap;
  uniform vec3 uColor;
  uniform float uGlowIntensity;

  varying vec2 vUv;
  varying float vFlicker;
  varying float vOpacity;
  varying float vViewDist;
  varying float vTier;

  void main() {
    vec4 tex = texture2D(uHaloMap, vUv);
    float fogDensity = mix(0.008, 0.0088, vTier);
    float distFade = exp(-fogDensity * fogDensity * vViewDist * vViewDist);
    float a = tex.a * vOpacity * uGlowIntensity * (1.0 + vFlicker * 1.35) * distFade;
    if (a < 0.005) discard;
    gl_FragColor = vec4(uColor * tex.rgb, a);
  }
`;

const SURFACE_WASH_VERTEX_SHADER = `
  attribute float aPhase;
  attribute float aOpacity;

  uniform float uTime;

  varying vec2 vUv;
  varying float vAlphaMod;
  varying float vViewDist;

  void main() {
    vUv = uv;
    float wave = sin(uTime * 3.0 + aPhase) * 0.095 + cos(uTime * 6.5 + aPhase * 1.45) * 0.048;
    vAlphaMod = aOpacity * (1.0 + wave);

    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vViewDist = max(0.0, -mvPos.z);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SURFACE_WASH_FRAGMENT_SHADER = `
  uniform sampler2D uHaloMap;
  uniform vec3 uColor;
  uniform float uGlowIntensity;

  varying vec2 vUv;
  varying float vAlphaMod;
  varying float vViewDist;

  void main() {
    vec4 tex = texture2D(uHaloMap, vUv);
    float distFade = exp(-0.00014 * vViewDist * vViewDist);
    float a = tex.a * vAlphaMod * uGlowIntensity * distFade;
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor * tex.rgb, a);
  }
`;

const PARTICLE_VERTEX_SHADER = `
  attribute float aAnchorScale;
  attribute float aPhase;
  attribute float aLife;
  attribute float aStartAge;
  attribute float aSpeedY;
  attribute float aColorMix;

  uniform float uTime;
  uniform float uWindGust;
  uniform float uPointScale;

  varying float vAlpha;
  varying float vColorMix;

  void main() {
    float cycleTime = aStartAge + uTime;
    float cycleIndex = floor(cycleTime / aLife);
    float age = mod(cycleTime, aLife);
    float t = age / aLife;

    float spawnSeed = aPhase + cycleIndex * 1.73;
    float sx = position.x + sin(spawnSeed) * 0.12 * aAnchorScale;
    float sy = position.y + 0.15 * aAnchorScale + age * aSpeedY;
    float sz = position.z + cos(spawnSeed) * 0.12 * aAnchorScale;

    // Slow organic ember drift & curling rise synced with mountain wind entirely on GPU
    float swayAmp = 0.068 * uWindGust * age;
    sx += sin(uTime * 1.85 + aPhase + age * 1.65) * swayAmp;
    sz += cos(uTime * 1.55 + aPhase * 1.3 + age * 1.45) * swayAmp;

    vec4 mvPos = modelViewMatrix * vec4(sx, sy, sz, 1.0);
    float dist = max(1.0, -mvPos.z);
    float distFade = exp(-0.00014 * dist * dist);

    // Natural gentle fade-in and long fading ember tail
    float fade = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.45, 1.0, t));
    float shimmer = 0.84 + 0.16 * sin(uTime * 5.8 + aPhase);
    vAlpha = fade * shimmer * 0.78 * distFade;
    vColorMix = aColorMix;

    float pSize = (0.11 + (1.0 - t) * 0.16) * (0.7 + aAnchorScale * 0.5);
    gl_PointSize = pSize * (uPointScale / dist);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAGMENT_SHADER = `
  uniform sampler2D uHaloMap;
  uniform float uGlowIntensity;

  varying float vAlpha;
  varying float vColorMix;

  void main() {
    vec4 tex = texture2D(uHaloMap, gl_PointCoord);
    float a = tex.a * vAlpha * uGlowIntensity;
    if (a < 0.01) discard;
    // Deep crimson sparks transitioning into bright blood-red / subtle orange-red ember tips
    vec3 deepCrimson = vec3(0.82, 0.055, 0.085);
    vec3 emberWarm = vec3(1.18, 0.28, 0.095);
    vec3 col = mix(deepCrimson, emberWarm, vColorMix);
    gl_FragColor = vec4(col * tex.rgb, a);
  }
`;

const WISP_VERTEX_SHADER = `
  attribute float aPhase;
  attribute float aScale;
  attribute float aOrbitRadius;

  uniform float uTime;

  varying vec2 vUv;
  varying float vPulse;
  varying float vViewDist;

  void main() {
    vUv = uv;
    float t = uTime;
    float p = aPhase;

    // Gentle organic figure-8 supernatural drift entirely on GPU (zero CPU updates)
    vec3 drift = vec3(
      sin(t * 0.54 + p) * aOrbitRadius,
      sin(t * 1.05 + p * 1.3) * 0.28 + cos(t * 0.41 + p) * 0.12,
      cos(t * 0.48 + p * 0.8) * aOrbitRadius
    );

    float pulse = 0.82 + 0.18 * sin(t * 2.1 + p * 1.5) + 0.08 * cos(t * 4.9 + p);
    vPulse = pulse;

    vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(drift, 1.0);
    vViewDist = max(0.0, -mvCenter.z);
    mvCenter.xy += position.xy * (aScale * (0.92 + pulse * 0.14));
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const WISP_FRAGMENT_SHADER = `
  uniform float uGlowIntensity;

  varying vec2 vUv;
  varying float vPulse;
  varying float vViewDist;

  void main() {
    vec2 d = vUv - vec2(0.5);
    float r = length(d) * 2.0;
    if (r > 1.0) discard;

    // Blood-red inner spirit core + dark crimson misty outer halo
    float core = exp(-r * r * 11.5);
    float aura = pow(max(0.0, 1.0 - r), 2.3) * 0.42;

    vec3 bloodCore = vec3(1.18, 0.18, 0.12);
    vec3 crimsonOuter = vec3(0.58, 0.035, 0.065);
    vec3 col = mix(crimsonOuter, bloodCore, clamp(core * 1.35, 0.0, 1.0));

    float distFade = exp(-0.0001 * vViewDist * vViewDist);
    float alpha = (core * 0.82 + aura) * vPulse * mix(0.75, 1.0, uGlowIntensity) * distFade;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
  }
`;

/**
 * Supernatural Crimson Spiritual Flames & Vista Beacons module:
 * Dark-fantasy crimson flames with bright blood-red / orange-red cores,
 * occasional curling black ink wisps, floating crimson embers, and soft
 * red surface illumination extending into the distant Vista mountains & ruins.
 *
 * Strictly optimized for Intel integrated GPUs: instanced geometry, GPU-only
 * vertex/fragment animation, distance-based LOD & fog attenuation, zero extra
 * PointLights, zero shadow casters, and zero per-frame JS heap allocations.
 */
export function createBlueFlamesModule(
  _materials: MaterialLibrary,
  textures: ProceduralTextureSet,
  shrineLanternPositions: THREE.Vector3[],
  windGustUniform?: { value: number }
): BlueFlamesModuleResult {
  const group = new THREE.Group();
  group.name = 'AncientCrimsonSpiritualFlames';

  const geometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];
  const rand = createSeededRandom(440917);

  // =========================================================================
  // 1. CURATED SHRINE + VISTA CRIMSON SPIRITUAL FLAMES (27 anchors total)
  // =========================================================================
  const anchors: FlameAnchorSpec[] = [];

  // A. Selected Stone Lanterns along the sacred Shrine Axis (4 lanterns)
  for (let i = 0; i < shrineLanternPositions.length; i++) {
    const pos = shrineLanternPositions[i];
    const gY = walkableSurfaceHeightAt(pos.x, pos.z);
    anchors.push({
      position: pos.clone().add(new THREE.Vector3(0, -0.14, 0)),
      scale: 0.44,
      phase: rand() * Math.PI * 2,
      heightBias: 0.96 + rand() * 0.16,
      haloScale: 1.82,
      haloOpacity: 0.34,
      groundY: gY + 0.028,
      groundPoolScale: 3.1,
      groundPoolOpacity: 0.16,
      tier: 'shrine',
      needsSaucer: false,
    });
  }

  // B. Abandoned / Ruined Shrine Structures (3 atmospheric spirit anchors)
  const westRuinsY = groundHeightAt(-18.6, -3.6);
  anchors.push({
    position: new THREE.Vector3(-18.6, westRuinsY + 0.1, -3.6),
    scale: 0.72,
    phase: rand() * Math.PI * 2,
    heightBias: 1.08,
    haloScale: 2.3,
    haloOpacity: 0.4,
    groundY: westRuinsY + 0.03,
    groundPoolScale: 3.8,
    groundPoolOpacity: 0.19,
    tier: 'shrine',
    wallWash: {
      position: new THREE.Vector3(-19.25, westRuinsY + 1.05, -3.6),
      rotationY: Math.PI / 2,
      scaleX: 3.6,
      scaleY: 2.4,
    },
    needsSaucer: true,
  });

  const swBreachY = groundHeightAt(-18.4, 11.4);
  anchors.push({
    position: new THREE.Vector3(-18.4, swBreachY + 0.12, 11.4),
    scale: 0.62,
    phase: rand() * Math.PI * 2,
    heightBias: 0.96,
    haloScale: 2.0,
    haloOpacity: 0.36,
    groundY: swBreachY + 0.03,
    groundPoolScale: 3.3,
    groundPoolOpacity: 0.17,
    tier: 'shrine',
    wallWash: {
      position: new THREE.Vector3(-19.0, swBreachY + 0.95, 11.4),
      rotationY: Math.PI / 2,
      scaleX: 3.1,
      scaleY: 2.1,
    },
    needsSaucer: true,
  });

  const seBreachY = groundHeightAt(10.8, 19.5);
  anchors.push({
    position: new THREE.Vector3(10.8, seBreachY + 0.1, 19.5),
    scale: 0.58,
    phase: rand() * Math.PI * 2,
    heightBias: 1.0,
    haloScale: 1.9,
    haloOpacity: 0.35,
    groundY: seBreachY + 0.03,
    groundPoolScale: 3.0,
    groundPoolOpacity: 0.16,
    tier: 'shrine',
    wallWash: {
      position: new THREE.Vector3(10.8, seBreachY + 0.9, 20.0),
      rotationY: Math.PI,
      scaleX: 2.9,
      scaleY: 2.0,
    },
    needsSaucer: true,
  });

  // C. Twin Threshold Braziers Flanking the North Shrine Gate (z = -21.2)
  for (const side of [-1, 1]) {
    const gx = side * 4.65;
    const gz = -21.2;
    const gy = walkableSurfaceHeightAt(gx, gz);
    anchors.push({
      position: new THREE.Vector3(gx, gy + 0.08, gz),
      scale: 0.64,
      phase: rand() * Math.PI * 2,
      heightBias: 1.02 + side * 0.04,
      haloScale: 2.12,
      haloOpacity: 0.38,
      groundY: gy + 0.025,
      groundPoolScale: 3.5,
      groundPoolOpacity: 0.18,
      tier: 'shrine',
      wallWash: {
        position: new THREE.Vector3(side * 3.92, gy + 1.1, -21.85),
        rotationY: side * -0.45,
        scaleX: 2.4,
        scaleY: 2.5,
      },
      needsSaucer: true,
    });
  }

  // D. North Terrace Altar & Sanctuary Overlook (4 sacred flames framing the altar)
  for (const side of [-1, 1]) {
    const ax = side * 1.28;
    const az = -31.92;
    const bowlTopY = 1.89 + 0.12;
    anchors.push({
      position: new THREE.Vector3(ax, bowlTopY, az),
      scale: 0.48,
      phase: rand() * Math.PI * 2,
      heightBias: 0.98,
      haloScale: 1.62,
      haloOpacity: 0.32,
      groundY: 1.89 + 0.015,
      groundPoolScale: 2.2,
      groundPoolOpacity: 0.14,
      tier: 'shrine',
      needsSaucer: false,
    });
  }

  for (const side of [-1, 1]) {
    const tx = side * 5.05;
    const tz = -30.2;
    const ty = walkableSurfaceHeightAt(tx, tz);
    anchors.push({
      position: new THREE.Vector3(tx, ty + 0.08, tz),
      scale: 0.68,
      phase: rand() * Math.PI * 2,
      heightBias: 1.06,
      haloScale: 2.22,
      haloOpacity: 0.39,
      groundY: ty + 0.025,
      groundPoolScale: 3.6,
      groundPoolOpacity: 0.19,
      tier: 'shrine',
      needsSaucer: true,
    });
  }

  // E. Ancient Crimson Flame Altars on Mountain-Side Vista Overlooks (4 elevated altars visible from courtyard & Vista)
  const vistaAltarCoords: Array<[number, number, number]> = [
    [-26.0, -48.0, 0.88], // NW elevated valley shoulder overlook
    [24.5, -48.5, 0.86],  // NE elevated valley shoulder overlook
    [-38.5, -52.0, 0.94], // High western ridge altar peeking above maples/walls
    [39.5, -52.5, 0.92],  // High eastern ridge altar framing the eastern skyline
  ];
  for (const [vx, vz, sc] of vistaAltarCoords) {
    const vy = groundHeightAt(vx, vz);
    anchors.push({
      position: new THREE.Vector3(vx, vy + 0.86, vz),
      scale: sc,
      phase: rand() * Math.PI * 2,
      heightBias: 1.04 + rand() * 0.12,
      haloScale: 2.95,
      haloOpacity: 0.42,
      groundY: vy + 0.04,
      groundPoolScale: 3.8,
      groundPoolOpacity: 0.14,
      tier: 'vista',
      needsAltarPedestal: true,
    });
  }

  // F. Distant Stone Pathway & Approach Beacons (4 grounded saucer flames)
  const vistaPathCoords: Array<[number, number, number]> = [
    [-7.8, -39.5, 0.56], // Outer North Valley descent marker west
    [8.2, -41.5, 0.54],  // Outer North Valley descent marker east
    [-4.8, 30.8, 0.52],  // Outer South Torii approach west
    [4.8, 32.2, 0.52],   // Outer South Torii approach east
  ];
  for (const [px, pz, sc] of vistaPathCoords) {
    const py = groundHeightAt(px, pz);
    anchors.push({
      position: new THREE.Vector3(px, py + 0.09, pz),
      scale: sc,
      phase: rand() * Math.PI * 2,
      heightBias: 0.96 + rand() * 0.1,
      haloScale: 1.85,
      haloOpacity: 0.28,
      groundY: py + 0.035,
      groundPoolScale: 2.8,
      groundPoolOpacity: 0.11,
      tier: 'vista',
      needsSaucer: true,
    });
  }

  // G. Subtle Flames Near Distant Ruined / Abandoned Structures (4 grounded flames)
  const vistaRuinCoords: Array<[number, number, number]> = [
    [-29.2, -9.8, 0.58],  // Behind West Ruined Shrine north eaves
    [-28.6, 4.4, 0.54],   // Behind West Ruined Shrine south slope
    [31.5, -12.5, 0.56],  // East Shrine hillside outer garden
    [-26.5, 18.2, 0.52],  // SW ruined perimeter overlook
  ];
  for (const [rx, rz, sc] of vistaRuinCoords) {
    const ry = groundHeightAt(rx, rz);
    anchors.push({
      position: new THREE.Vector3(rx, ry + 0.09, rz),
      scale: sc,
      phase: rand() * Math.PI * 2,
      heightBias: 0.95 + rand() * 0.12,
      haloScale: 1.8,
      haloOpacity: 0.26,
      groundY: ry + 0.035,
      groundPoolScale: 2.6,
      groundPoolOpacity: 0.1,
      tier: 'vista',
      needsSaucer: true,
    });
  }

  // H. Isolated Deep-Valley Ridge Flames for Distant Atmospheric Depth (2 beacons)
  const farLandscapeCoords: Array<[number, number, number]> = [
    [-34.0, -68.0, 0.96], // Deep misty northern west ridge flanking the Blood-Red Moon
    [34.5, -68.0, 0.94],  // Deep misty northern east ridge flanking the Blood-Red Moon
  ];
  for (const [fx, fz, sc] of farLandscapeCoords) {
    const fy = groundHeightAt(fx, fz);
    anchors.push({
      position: new THREE.Vector3(fx, fy + 0.12, fz),
      scale: sc,
      phase: rand() * Math.PI * 2,
      heightBias: 1.06,
      haloScale: 3.2,
      haloOpacity: 0.36,
      groundY: fy + 0.04,
      groundPoolScale: 0, // Skip ground wash on far landscape flames to avoid unnecessary overdraw
      groundPoolOpacity: 0,
      tier: 'far',
      needsSaucer: true,
    });
  }

  const flameCount = anchors.length;

  // =========================================================================
  // 2. CARVED STONE BRAZIER SAUCERS & VISTA ALTAR PEDESTALS (2 InstancedMesh)
  // =========================================================================
  const dummy = new THREE.Object3D();

  const saucerAnchors = anchors.filter((a) => a.needsSaucer);
  if (saucerAnchors.length > 0) {
    const saucerGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.14, 8);
    geometries.push(saucerGeo);

    const saucerInst = new THREE.InstancedMesh(
      saucerGeo,
      _materials.darkStoneAccent,
      saucerAnchors.length
    );
    saucerInst.castShadow = false;
    saucerInst.receiveShadow = true;

    for (let i = 0; i < saucerAnchors.length; i++) {
      const a = saucerAnchors[i];
      dummy.position.set(a.position.x, a.position.y - 0.05, a.position.z);
      dummy.rotation.set(0, a.phase, 0);
      dummy.scale.setScalar(0.85 + a.scale * 0.35);
      dummy.updateMatrix();
      saucerInst.setMatrixAt(i, dummy.matrix);
    }
    saucerInst.instanceMatrix.needsUpdate = true;
    saucerInst.computeBoundingSphere();
    group.add(saucerInst);
  }

  const altarPedestalAnchors = anchors.filter((a) => a.needsAltarPedestal);
  if (altarPedestalAnchors.length > 0) {
    const altarGeo = createVistaAltarPedestalGeometry();
    geometries.push(altarGeo);

    const altarInst = new THREE.InstancedMesh(
      altarGeo,
      _materials.darkStoneAccent,
      altarPedestalAnchors.length
    );
    altarInst.castShadow = false;
    altarInst.receiveShadow = false;

    for (let i = 0; i < altarPedestalAnchors.length; i++) {
      const a = altarPedestalAnchors[i];
      dummy.position.set(a.position.x, a.position.y - 0.9, a.position.z);
      dummy.rotation.set(0, a.phase, 0);
      dummy.scale.setScalar(0.95 + (i % 2) * 0.12);
      dummy.updateMatrix();
      altarInst.setMatrixAt(i, dummy.matrix);
    }
    altarInst.instanceMatrix.needsUpdate = true;
    altarInst.computeBoundingSphere();
    group.add(altarInst);
  }

  // =========================================================================
  // 3. LAYERED VOLUMETRIC SHADER-ANIMATED CRIMSON FLAMES (1 InstancedMesh)
  // =========================================================================
  const flameGeo = createSpiritualFlameGeometry();
  geometries.push(flameGeo);

  const phases = new Float32Array(flameCount);
  const heightBiases = new Float32Array(flameCount);
  const tiers = new Float32Array(flameCount);
  for (let i = 0; i < flameCount; i++) {
    phases[i] = anchors[i].phase;
    heightBiases[i] = anchors[i].heightBias;
    tiers[i] = anchors[i].tier === 'shrine' ? 0.0 : anchors[i].tier === 'vista' ? 0.55 : 1.0;
  }
  flameGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  flameGeo.setAttribute('aHeightBias', new THREE.InstancedBufferAttribute(heightBiases, 1));
  flameGeo.setAttribute('aTier', new THREE.InstancedBufferAttribute(tiers, 1));

  const flameMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWindGust: windGustUniform ?? { value: 1.0 },
      uDetailLevel: { value: 1.0 },
      uGlowIntensity: { value: 1.0 },
    },
    vertexShader: FLAME_VERTEX_SHADER,
    fragmentShader: FLAME_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
  localMaterials.push(flameMat);

  const flameInst = new THREE.InstancedMesh(flameGeo, flameMat, flameCount);
  flameInst.renderOrder = 8;

  for (let i = 0; i < flameCount; i++) {
    const a = anchors[i];
    dummy.position.copy(a.position);
    dummy.rotation.set(0, a.phase * 0.7, 0);
    dummy.scale.setScalar(a.scale);
    dummy.updateMatrix();
    flameInst.setMatrixAt(i, dummy.matrix);
  }
  flameInst.instanceMatrix.needsUpdate = true;
  flameInst.computeBoundingSphere();
  if (flameInst.boundingSphere) flameInst.boundingSphere.radius += 2.5;
  group.add(flameInst);

  // =========================================================================
  // 4. SOFT GPU-BILLBOARDED CRIMSON GLOW HALOS (1 InstancedMesh)
  // =========================================================================
  const haloGeo = new THREE.PlaneGeometry(1, 1);
  geometries.push(haloGeo);

  const haloPhases = new Float32Array(flameCount);
  const haloScales = new Float32Array(flameCount);
  const haloOpacities = new Float32Array(flameCount);
  const haloTiers = new Float32Array(flameCount);
  for (let i = 0; i < flameCount; i++) {
    haloPhases[i] = anchors[i].phase;
    haloScales[i] = anchors[i].haloScale;
    haloOpacities[i] = anchors[i].haloOpacity;
    haloTiers[i] = tiers[i];
  }
  haloGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(haloPhases, 1));
  haloGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(haloScales, 1));
  haloGeo.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(haloOpacities, 1));
  haloGeo.setAttribute('aTier', new THREE.InstancedBufferAttribute(haloTiers, 1));

  const haloMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uHaloMap: { value: textures.softGlowHalo },
      uColor: { value: new THREE.Color('#bf2231') },
      uGlowIntensity: { value: 1.0 },
    },
    vertexShader: HALO_VERTEX_SHADER,
    fragmentShader: HALO_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  localMaterials.push(haloMat);

  const haloInst = new THREE.InstancedMesh(haloGeo, haloMat, flameCount);
  haloInst.renderOrder = 7;

  for (let i = 0; i < flameCount; i++) {
    const a = anchors[i];
    dummy.position.set(a.position.x, a.position.y + 0.34 * a.scale, a.position.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    haloInst.setMatrixAt(i, dummy.matrix);
  }
  haloInst.instanceMatrix.needsUpdate = true;
  haloInst.computeBoundingSphere();
  if (haloInst.boundingSphere) haloInst.boundingSphere.radius += 2.5;
  group.add(haloInst);

  // =========================================================================
  // 5. SOFT RED SURFACE ILLUMINATION POOLS & WALL WASHES (1 InstancedMesh)
  // =========================================================================
  const washCount = anchors.reduce(
    (acc, a) => acc + (a.groundPoolScale > 0 ? 1 : 0) + (a.wallWash ? 1 : 0),
    0
  );
  const washGeo = new THREE.PlaneGeometry(1, 1);
  geometries.push(washGeo);

  const washPhases = new Float32Array(washCount);
  const washOpacities = new Float32Array(washCount);

  const washMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uHaloMap: { value: textures.softGlowHalo },
      uColor: { value: new THREE.Color('#9f1b29') },
      uGlowIntensity: { value: 1.0 },
    },
    vertexShader: SURFACE_WASH_VERTEX_SHADER,
    fragmentShader: SURFACE_WASH_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  localMaterials.push(washMat);

  const washInst = new THREE.InstancedMesh(washGeo, washMat, washCount);
  washInst.renderOrder = 3;

  let wIdx = 0;
  for (let i = 0; i < flameCount; i++) {
    const a = anchors[i];
    if (a.groundPoolScale > 0) {
      dummy.position.set(a.position.x, a.groundY, a.position.z);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.set(a.groundPoolScale, a.groundPoolScale, 1);
      dummy.updateMatrix();
      washInst.setMatrixAt(wIdx, dummy.matrix);
      washPhases[wIdx] = a.phase;
      washOpacities[wIdx] = a.groundPoolOpacity;
      wIdx++;
    }

    if (a.wallWash) {
      dummy.position.copy(a.wallWash.position);
      dummy.rotation.set(0, a.wallWash.rotationY, 0);
      dummy.scale.set(a.wallWash.scaleX, a.wallWash.scaleY, 1);
      dummy.updateMatrix();
      washInst.setMatrixAt(wIdx, dummy.matrix);
      washPhases[wIdx] = a.phase + 0.35;
      washOpacities[wIdx] = a.groundPoolOpacity * 0.78;
      wIdx++;
    }
  }
  washGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(washPhases, 1));
  washGeo.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(washOpacities, 1));
  washInst.instanceMatrix.needsUpdate = true;
  washInst.computeBoundingSphere();
  if (washInst.boundingSphere) washInst.boundingSphere.radius += 2.5;
  group.add(washInst);

  // =========================================================================
  // 6. FLOATING CRIMSON SPIRITUAL WISPS (Shrine + Distant Vista, 1 InstancedMesh)
  // =========================================================================
  const wispSpots: Array<{ pos: [number, number, number]; scale: number; orbit: number }> = [
    { pos: [-4.8, 3.35, -22.2], scale: 0.44, orbit: 0.55 }, // North Shrine Gate West
    { pos: [-19.4, 2.8, -5.8], scale: 0.48, orbit: 0.65 },  // West Ruined Pavilion eaves
    { pos: [4.8, 3.35, -22.2], scale: 0.42, orbit: 0.55 },  // North Shrine Gate East
    { pos: [-5.6, 2.65, -29.0], scale: 0.46, orbit: 0.62 }, // North Terrace Overlook West
    { pos: [5.6, 2.65, -29.0], scale: 0.46, orbit: 0.62 },  // North Terrace Overlook East
    { pos: [-14.8, 2.35, -13.2], scale: 0.4, orbit: 0.58 }, // Weeping Jizo maple grove
    { pos: [-18.2, 2.3, 8.2], scale: 0.42, orbit: 0.52 },   // West Ruined Wall breach
    { pos: [13.2, 2.15, 2.6], scale: 0.38, orbit: 0.48 },   // East Basin & sanctuary garden
    { pos: [-14.6, 2.55, -1.6], scale: 0.38, orbit: 0.5 },  // Above Sunken Blade cairn
    { pos: [0.0, 3.45, -33.2], scale: 0.5, orbit: 0.7 },    // Behind North Altar facing Moon
    // Subtle distant Vista wisps drifting over elevated northern valley ridges & overlooks
    { pos: [-25.5, groundHeightAt(-25.5, -48.0) + 3.0, -48.0], scale: 0.52, orbit: 0.72 },
    { pos: [24.2, groundHeightAt(24.2, -48.5) + 2.9, -48.5], scale: 0.5, orbit: 0.68 },
    { pos: [-37.8, groundHeightAt(-37.8, -52.0) + 3.2, -52.0], scale: 0.54, orbit: 0.8 },
    { pos: [38.8, groundHeightAt(38.8, -52.5) + 3.2, -52.5], scale: 0.52, orbit: 0.78 },
    { pos: [-33.0, groundHeightAt(-33.0, -68.0) + 3.0, -68.0], scale: 0.52, orbit: 0.88 },
    { pos: [33.5, groundHeightAt(33.5, -68.0) + 3.0, -68.0], scale: 0.5, orbit: 0.85 },
  ];

  const wispCount = wispSpots.length;
  const wispGeo = new THREE.PlaneGeometry(1, 1);
  geometries.push(wispGeo);

  const wispPhases = new Float32Array(wispCount);
  const wispScales = new Float32Array(wispCount);
  const wispOrbits = new Float32Array(wispCount);
  for (let i = 0; i < wispCount; i++) {
    wispPhases[i] = rand() * Math.PI * 2;
    wispScales[i] = wispSpots[i].scale;
    wispOrbits[i] = wispSpots[i].orbit;
  }
  wispGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(wispPhases, 1));
  wispGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(wispScales, 1));
  wispGeo.setAttribute('aOrbitRadius', new THREE.InstancedBufferAttribute(wispOrbits, 1));

  const wispMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlowIntensity: { value: 1.0 },
    },
    vertexShader: WISP_VERTEX_SHADER,
    fragmentShader: WISP_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  localMaterials.push(wispMat);

  const wispInst = new THREE.InstancedMesh(wispGeo, wispMat, wispCount);
  wispInst.renderOrder = 9;

  for (let i = 0; i < wispCount; i++) {
    const [wx, wy, wz] = wispSpots[i].pos;
    dummy.position.set(wx, wy, wz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    wispInst.setMatrixAt(i, dummy.matrix);
  }
  wispInst.instanceMatrix.needsUpdate = true;
  wispInst.computeBoundingSphere();
  if (wispInst.boundingSphere) wispInst.boundingSphere.radius += 2.5;
  group.add(wispInst);

  // =========================================================================
  // 7. GPU SHADER-ANIMATED RISING CRIMSON EMBERS (zero CPU buffer uploads)
  // =========================================================================
  const emberAnchors = anchors.filter((a) => a.tier !== 'far');
  const maxParticles = 112;
  const pAnchorPos = new Float32Array(maxParticles * 3);
  const pAnchorScale = new Float32Array(maxParticles);
  const pPhases = new Float32Array(maxParticles);
  const pLifetimes = new Float32Array(maxParticles);
  const pStartAges = new Float32Array(maxParticles);
  const pSpeedY = new Float32Array(maxParticles);
  const pColorMix = new Float32Array(maxParticles);

  // Concentrate ~75% of embers on close shrine flames and ~25% on mid Vista beacons
  const shrineOnly = emberAnchors.filter((a) => a.tier === 'shrine');
  const vistaOnly = emberAnchors.filter((a) => a.tier === 'vista');
  for (let i = 0; i < maxParticles; i++) {
    const useVista = vistaOnly.length > 0 && i % 4 === 3;
    const pool = useVista ? vistaOnly : shrineOnly;
    const anchor = pool[i % pool.length];
    const life = 1.9 + rand() * 2.1;

    pAnchorPos[i * 3] = anchor.position.x;
    pAnchorPos[i * 3 + 1] = anchor.position.y;
    pAnchorPos[i * 3 + 2] = anchor.position.z;
    pAnchorScale[i] = anchor.scale;
    pLifetimes[i] = life;
    pStartAges[i] = rand() * life;
    pSpeedY[i] = 0.24 + rand() * 0.3;
    pPhases[i] = rand() * Math.PI * 2;
    pColorMix[i] = rand() * 0.85;
  }

  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(pAnchorPos, 3));
  particleGeo.setAttribute('aAnchorScale', new THREE.BufferAttribute(pAnchorScale, 1));
  particleGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhases, 1));
  particleGeo.setAttribute('aLife', new THREE.BufferAttribute(pLifetimes, 1));
  particleGeo.setAttribute('aStartAge', new THREE.BufferAttribute(pStartAges, 1));
  particleGeo.setAttribute('aSpeedY', new THREE.BufferAttribute(pSpeedY, 1));
  particleGeo.setAttribute('aColorMix', new THREE.BufferAttribute(pColorMix, 1));
  particleGeo.computeBoundingSphere();
  if (particleGeo.boundingSphere) particleGeo.boundingSphere.radius += 3.0;
  geometries.push(particleGeo);

  const particleMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWindGust: windGustUniform ?? { value: 1.0 },
      uHaloMap: { value: textures.softGlowHalo },
      uGlowIntensity: { value: 1.0 },
      uPointScale: { value: 360.0 },
    },
    vertexShader: PARTICLE_VERTEX_SHADER,
    fragmentShader: PARTICLE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  localMaterials.push(particleMat);

  const particlePoints = new THREE.Points(particleGeo, particleMat);
  particlePoints.renderOrder = 9;
  group.add(particlePoints);

  let activeParticleCount = maxParticles;
  let activeWispCount = wispCount;
  let baseGlowIntensity = 1.0;
  let bossBoost = 0.0;

  const syncGlowUniforms = () => {
    const g = baseGlowIntensity * (1.0 + bossBoost * 0.32);
    flameMat.uniforms.uGlowIntensity.value = g;
    haloMat.uniforms.uGlowIntensity.value = g;
    washMat.uniforms.uGlowIntensity.value = g;
    wispMat.uniforms.uGlowIntensity.value = g;
    particleMat.uniforms.uGlowIntensity.value = g;
  };

  return {
    group,
    getActiveParticleCount: () => activeParticleCount,
    getFlameAnchorCount: () => flameCount,
    getActiveWispCount: () => activeWispCount,
    setBossIntensity: (boost: number) => {
      const clamped = THREE.MathUtils.clamp(boost, 0, 1);
      if (Math.abs(clamped - bossBoost) < 0.005) return;
      bossBoost = clamped;
      syncGlowUniforms();
    },
    applyQuality: (profile, effectivePixelRatio) => {
      flameMat.uniforms.uDetailLevel.value = profile.blueFlameDetail;
      baseGlowIntensity = profile.blueGlowIntensity;
      syncGlowUniforms();
      const prScale =
        effectivePixelRatio !== undefined
          ? effectivePixelRatio
          : profile.maxPixelRatio * profile.baseRenderScale;
      particleMat.uniforms.uPointScale.value = 360.0 * prScale;

      activeParticleCount = Math.max(16, Math.round(maxParticles * profile.blueFlameParticleRatio));
      particleGeo.setDrawRange(0, activeParticleCount);

      activeWispCount = Math.max(4, Math.round(wispCount * profile.blueWispRatio));
      wispInst.count = activeWispCount;
    },
    update: (_delta: number, elapsed: number) => {
      flameMat.uniforms.uTime.value = elapsed;
      haloMat.uniforms.uTime.value = elapsed;
      washMat.uniforms.uTime.value = elapsed;
      wispMat.uniforms.uTime.value = elapsed;
      particleMat.uniforms.uTime.value = elapsed;
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      localMaterials.forEach((m) => m.dispose());
    },
  };
}
