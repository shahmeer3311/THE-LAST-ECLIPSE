import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';
import { EnvironmentModule, createSeededRandom } from './types';

export interface AtmosphereModuleResult extends EnvironmentModule {
  moonPosition: THREE.Vector3;
  setFogEnabled: (enabled: boolean) => void;
  setBossApproachIntensity: (intensity: number) => void;
  applyQuality: (
    profile: import('./graphicsQuality').GraphicsQualityProfile,
    effectivePixelRatio?: number,
    viewportHeight?: number
  ) => void;
  syncPointScale: (viewportHeight: number, effectivePixelRatio: number) => void;
}

interface MistBillboard {
  baseX: number;
  baseY: number;
  baseZ: number;
  rotY: number;
  scaleX: number;
  scaleY: number;
  speed: number;
  range: number;
  phase: number;
}

interface FallingLeaf {
  x: number;
  y: number;
  z: number;
  vy: number;
  vx: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  phase: number;
  scale: number;
}

/**
 * Builds a smooth, domain-warped geological Japanese mountain ridge ring
 * (zero harsh triangular spikes or random vertex noise). Stores normalized
 * ridge-height in UV.y so the lightweight ridge shader blends foothills
 * seamlessly into horizon mist and kisses only the upper ridges with soft moonlight.
 */
function createSmoothMountainRidgeGeometry(
  radius: number,
  segments: number,
  minHeight: number,
  maxHeight: number,
  phaseOffset: number,
  northPassFrame: boolean
): THREE.BufferGeometry {
  const verticalSegs = 5;
  const geo = new THREE.CylinderGeometry(radius, radius * 1.1, 1, segments, verticalSegs, true);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  // Smooth geological multi-octave ridge profile (no per-vertex jitter)
  const rawHeights: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const dirX = Math.sin(theta);
    const dirZ = Math.cos(theta);

    // Domain warp bends ridge spacing organically like eroded mountain ranges
    const warp = Math.sin(theta * 2.0 + phaseOffset) * 0.24 + Math.cos(theta * 4.0 - phaseOffset) * 0.1;
    const wt = theta + warp;

    // Softened ridgeline curves (smooth rounded crests + broad foothills)
    const broadMassif = 0.5 + 0.5 * Math.sin(wt * 3.0 + phaseOffset);
    const secondaryRange = 0.5 + 0.5 * Math.cos(wt * 5.0 - phaseOffset * 1.4);
    const gentleShoulders = 0.5 + 0.5 * Math.sin(wt * 9.0 + phaseOffset * 2.1);

    // Smoothly blend rounded swells without sharp triangular sawtooths
    const combined =
      Math.pow(broadMassif, 0.85) * 0.52 +
      Math.pow(secondaryRange, 1.1) * 0.32 +
      gentleShoulders * 0.16;

    let h = THREE.MathUtils.lerp(minHeight, maxHeight, THREE.MathUtils.clamp(combined, 0.04, 1.0));

    // Broad asymmetric mountain pass beneath the crimson moon (-Z) with layered flanking shoulders
    if (northPassFrame && dirZ < -0.35) {
      const moonOffset = Math.abs(dirX);
      if (moonOffset < 0.22) {
        const saddle = THREE.MathUtils.smootherstep(moonOffset, 0.0, 0.22);
        h *= 0.42 + saddle * 0.44;
      } else if (moonOffset < 0.56) {
        const flank = Math.sin(((moonOffset - 0.22) / 0.34) * Math.PI);
        const asym = dirX < 0 ? 1.12 : 0.88;
        const subRidge = 0.86 + 0.18 * Math.sin(theta * 11.0 + phaseOffset);
        h += Math.pow(flank, 1.1) * maxHeight * 0.38 * asym * subRidge;
      }
    }

    rawHeights.push(h);
  }

  // Two-pass Gaussian smoothing guarantees natural continuous ridge silhouettes
  let ridgeHeights = rawHeights;
  for (let pass = 0; pass < 2; pass++) {
    ridgeHeights = ridgeHeights.map((_, i) => {
      const p2 = ridgeHeights[(i - 2 + segments) % segments];
      const p1 = ridgeHeights[(i - 1 + segments) % segments];
      const c = ridgeHeights[i % segments];
      const n1 = ridgeHeights[(i + 1) % segments];
      const n2 = ridgeHeights[(i + 2) % segments];
      return p2 * 0.08 + p1 * 0.24 + c * 0.36 + n1 * 0.24 + n2 * 0.08;
    });
  }

  const bottomY = -14;
  for (let i = 0; i < pos.count; i++) {
    const colIdx = i % (segments + 1);
    const vNorm = pos.getY(i) + 0.5; // 0 = base, 1 = ridge crest
    const crestY = ridgeHeights[colIdx];

    // Gentle outward slope taper toward foothills
    const foothillSpread = (1 - vNorm) * 0.07;
    const vx = pos.getX(i) * (1 + foothillSpread);
    const vz = pos.getZ(i) * (1 + foothillSpread);
    const vy = THREE.MathUtils.lerp(bottomY, crestY, Math.pow(vNorm, 0.86));
    pos.setXYZ(i, vx, vy, vz);
    uv.setY(i, vNorm);
  }

  geo.computeVertexNormals();
  return geo;
}

/** Lightweight atmospheric ridge shader with smooth mist-base dissolve & subtle moonlit crest rim */
function createMountainRidgeMaterial(
  peakColorHex: string,
  midColorHex: string,
  mistColorHex: string,
  rimTintHex: string,
  rimStrength: number,
  moonDir: THREE.Vector3
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    uniforms: {
      uPeakColor: { value: new THREE.Color(peakColorHex) },
      uMidColor: { value: new THREE.Color(midColorHex) },
      uMistColor: { value: new THREE.Color(mistColorHex) },
      uRimTint: { value: new THREE.Color(rimTintHex) },
      uRimStrength: { value: rimStrength },
      uMoonDir: { value: moonDir.clone().normalize() },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      uniform vec3 uPeakColor;
      uniform vec3 uMidColor;
      uniform vec3 uMistColor;
      uniform vec3 uRimTint;
      uniform float uRimStrength;
      uniform vec3 uMoonDir;

      void main() {
        float h = clamp(vUv.y, 0.0, 1.0);
        vec3 dir = normalize(vWorldPos);
        float angle = atan(vWorldPos.z, vWorldPos.x);

        // Suibokuga (Japanese ink-wash) layered horizontal contour wash & soft vertical brush bleed
        float washBand = sin(h * 19.0 + sin(angle * 7.0) * 1.15) * 0.5 + 0.5;
        float brushBleed = sin(angle * 34.0 + h * 5.0) * 0.5 + sin(angle * 17.0 - h * 9.0) * 0.5;
        float inkHeight = clamp(h + (washBand - 0.5) * 0.08 + brushBleed * 0.035, 0.0, 1.0);

        // Pale cool ivory-slate misty base rising into charcoal ink mountain flanks
        vec3 col = mix(uMistColor, uMidColor, smoothstep(0.14, 0.62, inkHeight));
        col = mix(col, uPeakColor, smoothstep(0.56, 0.94, inkHeight));

        // Darker sumi-e ink ridge stroke hugging the upper mountain silhouette
        float crestStroke = smoothstep(0.84, 0.97, h) * (0.72 + 0.28 * sin(angle * 29.0 + 0.8));
        col = mix(col, uPeakColor * 0.52, crestStroke * 0.68);

        // Subtle pale dry-brush valley mist ribbons drifting across mid-slopes
        float mistRibbon = smoothstep(0.55, 0.95, washBand) * (1.0 - smoothstep(0.32, 0.78, h)) * smoothstep(0.05, 0.22, h);
        col = mix(col, vec3(0.18, 0.21, 0.26), mistRibbon * 0.24);

        // Restrained blood-moon crimson ink bleed along crests facing the moon
        float moonFacing = pow(max(dot(normalize(vec3(dir.x, 0.18, dir.z)), normalize(vec3(uMoonDir.x, 0.18, uMoonDir.z))), 0.0), 2.5);
        float crestRim = smoothstep(0.76, 1.0, h) * (0.30 + 0.70 * moonFacing);
        col += uRimTint * crestRim * uRimStrength;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function createAtmosphereModule(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  windGustUniform?: { value: number },
  emberOrigins?: THREE.Vector3[]
): AtmosphereModuleResult {
  const group = new THREE.Group();
  group.name = 'SkyAndAtmosphere';
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const rand = createSeededRandom(77319);

  // Cool blue-grey nocturnal atmospheric fog matched seamlessly to horizon sky & mountain foothills
  const baseFogColor = new THREE.Color('#0c121c');
  const bossFogColor = new THREE.Color('#150b13');
  const fogColor = baseFogColor.clone();
  const baseFogDensity = 0.0128;
  const activeFog = new THREE.FogExp2(fogColor.getHex(), baseFogDensity);
  scene.fog = activeFog;
  scene.background = fogColor;

  // Enormous celestial Blood-Red Moon centered above the northern mountain pass (beyond all mountain layers)
  const moonPosition = new THREE.Vector3(0, 49.5, -192);
  const moonDir = moonPosition.clone().normalize();

  // 1. Custom GLSL Night Sky Dome (deep indigo night sky + delicate localized moon scatter)
  const skyGeo = new THREE.SphereGeometry(230, 28, 18);
  geometries.push(skyGeo);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color('#04060c') },
      uMidSkyColor: { value: new THREE.Color('#090f19') },
      uHorizonColor: { value: new THREE.Color('#0c121c') },
      uMoonGlowColor: { value: new THREE.Color('#7e2130') },
      uMoonDir: { value: moonDir },
      uTime: { value: 0 },
      uCloudQuality: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        // Pin sky dome strictly to far plane (z/w = 1.0) so rendering after opaque world lets Early-Z skip ~60% of sky pixels
        vec4 clipPos = projectionMatrix * viewMatrix * worldPos;
        gl_Position = clipPos.xyww;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uMoonGlowColor;
      uniform vec3 uMoonDir;
      uniform float uTime;
      uniform float uCloudQuality;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        vec3 col = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.22, h));
        col = mix(col, uZenithColor, smoothstep(0.20, 0.72, h));

        // Subtle high-altitude drifting nocturnal clouds (skip below horizon & branch 2nd octave)
        float cloud = 0.0;
        if (h > 0.03 && h < 0.86) {
          vec2 cloudUv = dir.xz / (dir.y + 0.34) * 1.35 + vec2(uTime * 0.006, uTime * 0.002);
          float c1 = noise(cloudUv * 2.1);
          float cloudField = c1;
          if (uCloudQuality > 0.5) {
            cloudField = c1 * 0.65 + noise(cloudUv * 4.4 + vec2(3.1, 1.7)) * 0.35;
          }
          cloud = smoothstep(0.45, 0.85, cloudField)
                * smoothstep(0.03, 0.24, h)
                * (1.0 - smoothstep(0.46, 0.86, h));
          col = mix(col, vec3(0.15, 0.20, 0.28), cloud * 0.32);
        }

        // Restrained celestial atmospheric scatter around the moon (no full-sky red wash)
        float moonDot = max(dot(dir, uMoonDir), 0.0);
        if (moonDot > 0.45) {
          float innerScatter = pow(moonDot, 28.0) * 0.30;
          float cloudRim = pow(moonDot, 7.5) * (0.08 + cloud * 0.12);
          col += uMoonGlowColor * (innerScatter + cloudRim);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  materials.push(skyMat);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  // Draw after opaque world geometry (renderOrder 0) so Early-Z rejects occluded sky fragments
  skyDome.renderOrder = 1;
  skyDome.frustumCulled = false;
  group.add(skyDome);

  // 2. Crisp Distant Celestial Blood-Red Moon (true circular disc + spherical limb darkening + passing cloud wisps)
  const moonHaloMat = new THREE.SpriteMaterial({
    map: textures.softGlowHalo,
    color: new THREE.Color('#882030'),
    transparent: true,
    opacity: 0.22, // Subtle atmospheric corona instead of harsh neon bloom
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  materials.push(moonHaloMat);
  const moonHalo = new THREE.Sprite(moonHaloMat);
  moonHalo.position.copy(moonPosition).add(new THREE.Vector3(0, 0, -3.0));
  moonHalo.scale.set(88, 88, 1);
  moonHalo.renderOrder = -6;
  group.add(moonHalo);

  const moonDiscGeo = new THREE.CircleGeometry(24.6, 64);
  geometries.push(moonDiscGeo);
  const moonDiscMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uMoonMap: { value: textures.bloodMoonAlbedo },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D uMoonMap;
      uniform float uTime;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float r = length(centered);
        if (r > 1.0) discard;

        // Delicate organic brush-edge whisper while preserving true circular blood-moon silhouette
        float rimAngle = atan(centered.y, centered.x);
        float edgeWhisper = (sin(rimAngle * 11.0) * 0.5 + sin(rimAngle * 23.0 + 1.3) * 0.5) * 0.006;
        float discAlpha = smoothstep(1.0, 0.962 + edgeWhisper, r);

        vec3 lunarCol = texture2D(uMoonMap, vUv).rgb;

        // Natural spherical limb darkening (reads as a distant 3D celestial body, not a flat sticker)
        float sphereZ = sqrt(max(0.0, 1.0 - r * r));
        float limb = mix(0.46, 1.0, pow(sphereZ, 0.42));
        lunarCol *= limb;

        // Delicate high-altitude dark night cloud wisps drifting slowly across the lunar face
        vec2 wispUv = vUv * vec2(2.8, 5.2) + vec2(uTime * 0.014, 0.25);
        float w1 = noise(wispUv);
        float w2 = noise(wispUv * 2.1 + vec2(1.7, 3.3));
        float wisp = smoothstep(0.56, 0.86, w1 * 0.65 + w2 * 0.35) * smoothstep(0.18, 0.72, 1.0 - vUv.y);
        lunarCol = mix(lunarCol, vec3(0.11, 0.08, 0.13), wisp * 0.34);

        // Soft warm-crimson atmospheric edge scatter right along the lunar rim
        float rimGlow = smoothstep(0.84, 0.99, r) * 0.22;
        lunarCol += vec3(0.75, 0.22, 0.28) * rimGlow;

        gl_FragColor = vec4(lunarCol, discAlpha);
      }
    `,
  });
  materials.push(moonDiscMat);

  const moonMesh = new THREE.Mesh(moonDiscGeo, moonDiscMat);
  moonMesh.position.copy(moonPosition);
  moonMesh.lookAt(0, 4.5, 4); // Faces directly toward courtyard vista with true circular geometry
  moonMesh.renderOrder = -5;
  group.add(moonMesh);

  // 3. Three Smooth Layered Japanese Mountain Ranges fading in true nocturnal aerial perspective
  const nearMtnGeo = createSmoothMountainRidgeGeometry(102, 144, 11, 26, 0.4, true);
  const midMtnGeo = createSmoothMountainRidgeGeometry(138, 144, 19, 39, 2.2, true);
  const farMtnGeo = createSmoothMountainRidgeGeometry(178, 144, 27, 50, 4.1, true);
  geometries.push(nearMtnGeo, midMtnGeo, farMtnGeo);

  const nearMtnMat = createMountainRidgeMaterial('#0d1118', '#151922', '#0c121c', '#5e3c47', 0.18, moonDir);
  const midMtnMat = createMountainRidgeMaterial('#131822', '#1b212b', '#0c121c', '#693c46', 0.16, moonDir);
  const farMtnMat = createMountainRidgeMaterial('#1a202b', '#232a35', '#0c121c', '#5c343f', 0.13, moonDir);
  materials.push(nearMtnMat, midMtnMat, farMtnMat);

  const farMountains = new THREE.Mesh(farMtnGeo, farMtnMat);
  farMountains.position.y = -4;
  const midMountains = new THREE.Mesh(midMtnGeo, midMtnMat);
  midMountains.position.y = -3;
  const nearMountains = new THREE.Mesh(nearMtnGeo, nearMtnMat);
  nearMountains.position.y = -2;
  group.add(farMountains, midMountains, nearMountains);

  // 4. Batched Drifting Ground Fog Wisps (12 planes in 1 single InstancedMesh draw call)
  const mistGeo = new THREE.PlaneGeometry(28, 8.2);
  geometries.push(mistGeo);
  const mistMat = new THREE.MeshBasicMaterial({
    map: textures.mistWisp,
    color: new THREE.Color('#6a7380'),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  materials.push(mistMat);

  // Layered courtyard + deep northern valley mist sheets (20 planes in 1 single InstancedMesh draw call)
  const mistLocations: Array<[number, number, number, number]> = [
    [-11, 2.0, -22, 1.35],
    [0, 1.9, -26, 1.55],
    [11, 2.0, -22, 1.35],
    [-16, 2.3, -34, 1.8],
    [16, 2.3, -34, 1.8],
    [0, 2.6, -42, 2.1],
    [-21, 1.8, -6, 1.3],
    [-18, 1.6, 11, 1.2],
    [20, 1.8, -10, 1.25],
    [19, 1.7, 5, 1.2],
    [-10, 1.7, 22, 1.3],
    [10, 1.7, 22, 1.3],
    // Secondary deeper valley-floor mist veil for dramatic layered depth past the North Terrace
    [-24, 1.4, -46, 2.45],
    [24, 1.4, -46, 2.45],
    [-12, 1.1, -56, 2.75],
    [12, 1.1, -56, 2.75],
    [0, 1.6, -64, 3.1],
    [-30, 3.2, -26, 2.1],
    [30, 3.2, -26, 2.1],
    [0, 1.5, 31, 1.6],
  ];

  const mistInst = new THREE.InstancedMesh(mistGeo, mistMat, mistLocations.length);
  mistInst.frustumCulled = true;
  const mistPlanes: MistBillboard[] = [];
  const mistDummy = new THREE.Object3D();

  mistLocations.forEach(([mx, my, mz, sc], idx) => {
    const rotY = Math.atan2(-mx, -mz) + (rand() - 0.5) * 0.4;
    const scaleX = sc;
    const scaleY = sc * 0.72;
    mistDummy.position.set(mx, my, mz);
    mistDummy.rotation.set(0, rotY, 0);
    mistDummy.scale.set(scaleX, scaleY, 1);
    mistDummy.updateMatrix();
    mistInst.setMatrixAt(idx, mistDummy.matrix);
    mistPlanes.push({
      baseX: mx,
      baseY: my,
      baseZ: mz,
      rotY,
      scaleX,
      scaleY,
      speed: 0.13 + rand() * 0.15,
      range: 2.0 + rand() * 2.6,
      phase: rand() * Math.PI * 2,
    });
  });
  mistInst.instanceMatrix.needsUpdate = true;
  group.add(mistInst);

  // 5. Subtle Lightweight Drifting Moonlight Motes (96 particles, GPU-animated, zero per-frame CPU uploads)
  const moteCount = 96;
  const motePositions = new Float32Array(moteCount * 3);
  const moteColors = new Float32Array(moteCount * 3);
  const moteSpeeds = new Float32Array(moteCount * 3);
  const motePhases = new Float32Array(moteCount);

  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (rand() - 0.5) * 42;
    motePositions[i * 3 + 1] = 0.6 + rand() * 10;
    motePositions[i * 3 + 2] = -23 + rand() * 44;

    moteSpeeds[i * 3] = (rand() - 0.5) * 0.22;
    moteSpeeds[i * 3 + 1] = 0.06 + rand() * 0.18;
    moteSpeeds[i * 3 + 2] = (rand() - 0.5) * 0.2;
    motePhases[i] = i;

    const roll = rand();
    if (roll < 0.35) {
      moteColors[i * 3] = 0.92;
      moteColors[i * 3 + 1] = 0.68;
      moteColors[i * 3 + 2] = 0.44;
    } else if (roll < 0.75) {
      moteColors[i * 3] = 0.72;
      moteColors[i * 3 + 1] = 0.8;
      moteColors[i * 3 + 2] = 0.92;
    } else {
      moteColors[i * 3] = 0.86;
      moteColors[i * 3 + 1] = 0.46;
      moteColors[i * 3 + 2] = 0.48;
    }
  }

  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  moteGeo.setAttribute('color', new THREE.BufferAttribute(moteColors, 3));
  moteGeo.setAttribute('aSpeed', new THREE.BufferAttribute(moteSpeeds, 3));
  moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhases, 1));
  moteGeo.computeBoundingSphere();
  if (moteGeo.boundingSphere) moteGeo.boundingSphere.radius += 14;
  geometries.push(moteGeo);

  const sharedPointScale = { value: 360.0 };
  const sharedGustUniform = windGustUniform ?? { value: 1.0 };

  const moteMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWindGust: sharedGustUniform,
      uPointScale: sharedPointScale,
      uMap: { value: textures.softGlowHalo },
      uOpacity: { value: 0.52 },
    },
    vertexShader: `
      attribute vec3 color;
      attribute vec3 aSpeed;
      attribute float aPhase;
      uniform float uTime;
      uniform float uWindGust;
      uniform float uPointScale;
      varying vec3 vColor;
      void main() {
        vColor = color;
        float spanY = 10.5;
        float baseY = position.y - 0.5;
        float yAge = mod(baseY + aSpeed.y * uTime, spanY);
        float cycleTime = yAge / max(0.02, aSpeed.y);
        float sway = sin(uTime * 0.65 + aPhase) * 0.25 * uWindGust;
        vec3 p;
        p.x = mod(position.x + aSpeed.x * uWindGust * cycleTime + sway + 21.0, 42.0) - 21.0;
        p.y = 0.5 + yAge;
        p.z = mod(position.z + aSpeed.z * uWindGust * cycleTime + 23.0, 44.0) - 23.0;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(0.26 * (uPointScale / max(1.0, -mvPos.z)), 1.0, 28.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uOpacity;
      varying vec3 vColor;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(vColor * tex.rgb, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  materials.push(moteMat);

  const motesPoints = new THREE.Points(moteGeo, moteMat);
  group.add(motesPoints);

  // 6. Lightweight Spiraling Falling Autumn Maple Leaves (36 instances)
  const fallingLeafGeo = new THREE.PlaneGeometry(0.28, 0.28);
  geometries.push(fallingLeafGeo);
  const fallingLeafMat = new THREE.MeshLambertMaterial({
    map: textures.fallenLeafAlpha,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#330e13'),
    emissiveIntensity: 0.25,
  });
  materials.push(fallingLeafMat);

  const fallingCount = 36;
  const fallingInst = new THREE.InstancedMesh(fallingLeafGeo, fallingLeafMat, fallingCount);
  fallingInst.frustumCulled = false;

  const leaves: FallingLeaf[] = [];
  const leafPalette = ['#c84238', '#9e252c', '#681a22', '#dc5b48'];
  const cTmp = new THREE.Color();

  for (let i = 0; i < fallingCount; i++) {
    leaves.push({
      x: (rand() - 0.5) * 32,
      y: 0.8 + rand() * 9.5,
      z: -20 + rand() * 36,
      vy: 0.34 + rand() * 0.36,
      vx: 0.22 + rand() * 0.3,
      vz: (rand() - 0.5) * 0.26,
      rotX: rand() * Math.PI * 2,
      rotY: rand() * Math.PI * 2,
      rotZ: rand() * Math.PI * 2,
      spinX: (rand() - 0.5) * 1.4,
      spinY: (rand() - 0.5) * 1.2,
      phase: rand() * Math.PI * 2,
      scale: 0.72 + rand() * 0.6,
    });
    cTmp.set(leafPalette[i % leafPalette.length]);
    fallingInst.setColorAt(i, cTmp);
  }
  if (fallingInst.instanceColor) fallingInst.instanceColor.needsUpdate = true;
  group.add(fallingInst);

  const leafDummy = new THREE.Object3D();

  // 7. Delicate Rising Lantern & Altar Incense Embers (28 particles, GPU-animated, zero CPU uploads)
  const sources =
    emberOrigins && emberOrigins.length > 0
      ? emberOrigins
      : [new THREE.Vector3(0, 2.55, -31.8), new THREE.Vector3(9.2, 2.35, 6.8)];
  const emberCount = 28;
  const emberAnchorPos = new Float32Array(emberCount * 3);
  const emberStartAges = new Float32Array(emberCount);
  const emberLifetimes = new Float32Array(emberCount);
  const emberSeeds = new Float32Array(emberCount);
  const emberSpeedY = new Float32Array(emberCount);

  for (let i = 0; i < emberCount; i++) {
    const srcIdx = i % sources.length;
    const life = 2.6 + rand() * 2.8;
    emberLifetimes[i] = life;
    emberStartAges[i] = rand() * life;
    emberSeeds[i] = i;
    emberSpeedY[i] = 0.34 + (i % 3) * 0.08;
    const src = sources[srcIdx];
    emberAnchorPos[i * 3] = src.x;
    emberAnchorPos[i * 3 + 1] = src.y;
    emberAnchorPos[i * 3 + 2] = src.z;
  }

  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberAnchorPos, 3));
  emberGeo.setAttribute('aLife', new THREE.BufferAttribute(emberLifetimes, 1));
  emberGeo.setAttribute('aStartAge', new THREE.BufferAttribute(emberStartAges, 1));
  emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(emberSeeds, 1));
  emberGeo.setAttribute('aSpeedY', new THREE.BufferAttribute(emberSpeedY, 1));
  emberGeo.computeBoundingSphere();
  if (emberGeo.boundingSphere) emberGeo.boundingSphere.radius += 4.5;
  geometries.push(emberGeo);

  const emberMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWindGust: sharedGustUniform,
      uPointScale: sharedPointScale,
      uMap: { value: textures.softGlowHalo },
      uColor: { value: new THREE.Color('#ff9d52') },
      uOpacity: { value: 0.68 },
    },
    vertexShader: `
      attribute float aLife;
      attribute float aStartAge;
      attribute float aSeed;
      attribute float aSpeedY;
      uniform float uTime;
      uniform float uWindGust;
      uniform float uPointScale;
      varying float vFade;
      void main() {
        float age = mod(aStartAge + uTime, aLife);
        float tNorm = age / max(0.01, aLife);
        vec3 p = position;
        p.x += sin(aSeed * 2.3) * 0.16 + 0.09 * uWindGust * age + sin(uTime * 2.6 + aSeed * 1.7) * 0.12;
        p.y += aSpeedY * age;
        p.z += cos(aSeed * 1.9) * 0.16 + cos(uTime * 2.1 + aSeed * 1.3) * 0.1;
        vFade = smoothstep(0.0, 0.12, tNorm) * (1.0 - smoothstep(0.72, 1.0, tNorm));
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(0.16 * (uPointScale / max(1.0, -mvPos.z)), 1.0, 22.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vFade;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * uOpacity * vFade;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * tex.rgb, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  materials.push(emberMat);

  const emberPoints = new THREE.Points(emberGeo, emberMat);
  group.add(emberPoints);

  let activeMistCount = mistPlanes.length;
  let activeMoteCount = moteCount;
  let activeFallingCount = fallingCount;
  let activeEmberCount = emberCount;
  let mistUpdateAccum = 0.06;
  let leafUpdateAccum = 0.04;
  mistInst.computeBoundingSphere();
  if (mistInst.boundingSphere) mistInst.boundingSphere.radius += 6;

  return {
    group,
    moonPosition,
    setFogEnabled: (enabled: boolean) => {
      scene.fog = enabled ? activeFog : null;
      mistInst.visible = enabled;
    },
    setBossApproachIntensity: (intensity: number) => {
      const t = THREE.MathUtils.clamp(intensity, 0, 1);
      fogColor.copy(baseFogColor).lerp(bossFogColor, t * 0.78);
      activeFog.color.copy(fogColor);
      activeFog.density = baseFogDensity + t * 0.0038;
      moonHaloMat.opacity = 0.22 + t * 0.12;
      skyMat.uniforms.uHorizonColor.value.copy(fogColor);
    },
    syncPointScale: (viewportHeight: number, effectivePixelRatio: number) => {
      if (viewportHeight > 0 && effectivePixelRatio > 0) {
        sharedPointScale.value = Math.max(200, viewportHeight * effectivePixelRatio * 0.5);
      }
    },
    applyQuality: (profile, effectivePixelRatio, viewportHeight) => {
      activeMistCount = Math.max(6, Math.round(mistPlanes.length * profile.mistRatio));
      mistInst.count = activeMistCount;

      activeMoteCount = Math.max(24, Math.round(moteCount * profile.moteRatio));
      moteGeo.setDrawRange(0, activeMoteCount);

      activeFallingCount = Math.max(12, Math.round(fallingCount * profile.fallingLeafRatio));
      fallingInst.count = activeFallingCount;

      activeEmberCount = Math.max(12, Math.round(emberCount * profile.emberRatio));
      emberGeo.setDrawRange(0, activeEmberCount);

      skyMat.uniforms.uCloudQuality.value = profile.skyCloudQuality;
      if (viewportHeight && viewportHeight > 0 && effectivePixelRatio && effectivePixelRatio > 0) {
        sharedPointScale.value = Math.max(200, viewportHeight * effectivePixelRatio * 0.5);
      } else {
        sharedPointScale.value = 360.0 * profile.maxPixelRatio * profile.baseRenderScale;
      }
    },
    update: (delta: number, elapsed: number) => {
      skyMat.uniforms.uTime.value = elapsed;
      moonDiscMat.uniforms.uTime.value = elapsed;
      moteMat.uniforms.uTime.value = elapsed;
      emberMat.uniforms.uTime.value = elapsed;
      const gust = windGustUniform ? windGustUniform.value : 1.0;

      if (mistInst.visible) {
        mistUpdateAccum += delta;
        if (mistUpdateAccum >= 0.05) {
          mistUpdateAccum = 0;
          for (let i = 0; i < activeMistCount; i++) {
            const mb = mistPlanes[i];
            mistDummy.position.set(
              mb.baseX + Math.sin(elapsed * mb.speed + mb.phase) * mb.range * (0.85 + gust * 0.15),
              mb.baseY + Math.cos(elapsed * mb.speed * 0.6 + mb.phase) * 0.18,
              mb.baseZ
            );
            mistDummy.rotation.set(0, mb.rotY, 0);
            mistDummy.scale.set(mb.scaleX, mb.scaleY, 1);
            mistDummy.updateMatrix();
            mistInst.setMatrixAt(i, mistDummy.matrix);
          }
          mistInst.instanceMatrix.needsUpdate = true;
        }
      }

      if (activeFallingCount > 0) {
        leafUpdateAccum += delta;
        if (leafUpdateAccum >= 0.033) {
          const stepDt = leafUpdateAccum;
          leafUpdateAccum = 0;
          for (let i = 0; i < activeFallingCount; i++) {
            const lf = leaves[i];
            lf.y -= lf.vy * stepDt;
            lf.x += (lf.vx * gust + Math.sin(elapsed * 1.05 + lf.phase) * 0.44 * gust) * stepDt;
            lf.z += (lf.vz * gust + Math.cos(elapsed * 0.85 + lf.phase) * 0.34 * gust) * stepDt;
            lf.rotX += lf.spinX * gust * stepDt;
            lf.rotY += lf.spinY * gust * stepDt;

            if (lf.y < 0.15) {
              lf.y = 8.2 + (i % 5) * 0.65;
              lf.x = ((i * 9.7) % 30) - 15;
              lf.z = ((i * 13.3) % 34) - 19;
            }

            leafDummy.position.set(lf.x, lf.y, lf.z);
            leafDummy.rotation.set(lf.rotX, lf.rotY, lf.rotZ);
            leafDummy.scale.setScalar(lf.scale);
            leafDummy.updateMatrix();
            fallingInst.setMatrixAt(i, leafDummy.matrix);
          }
          fallingInst.instanceMatrix.needsUpdate = true;
        }
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
