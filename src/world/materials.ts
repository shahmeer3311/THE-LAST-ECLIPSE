import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

export interface MaterialLibrary {
  courtyardStone: THREE.MeshStandardMaterial;
  flagstoneSlab: THREE.MeshStandardMaterial;
  plazaFloor: THREE.MeshStandardMaterial;
  terrainEarth: THREE.MeshLambertMaterial;
  carvedStone: THREE.MeshLambertMaterial;
  darkStoneAccent: THREE.MeshLambertMaterial;
  plasterWall: THREE.MeshLambertMaterial;
  roofTile: THREE.MeshStandardMaterial;
  roofRidgeTrim: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshLambertMaterial;
  crimsonWood: THREE.MeshStandardMaterial;
  shojiGlow: THREE.MeshLambertMaterial;
  ironMetal: THREE.MeshStandardMaterial;
  lanternFlameCore: THREE.MeshLambertMaterial;
  mapleBark: THREE.MeshLambertMaterial;
  mapleCanopy: THREE.MeshLambertMaterial;
  shrubFoliage: THREE.MeshLambertMaterial;
  grassBlade: THREE.MeshLambertMaterial;
  fallenLeaf: THREE.MeshLambertMaterial;
  distantPine: THREE.MeshLambertMaterial;
  shimenawaRope: THREE.MeshLambertMaterial;
  talismanPaper: THREE.MeshLambertMaterial;
  votiveCloth: THREE.MeshLambertMaterial;
  cushionMoss: THREE.MeshLambertMaterial;
  agedBronze: THREE.MeshStandardMaterial;
  steelBlade: THREE.MeshStandardMaterial;
  basinWater: THREE.MeshStandardMaterial;
  relicSealGlow: THREE.MeshLambertMaterial;
  /** Shared wind-time uniform updated once per frame with zero CPU matrix overhead. */
  windTimeUniform: { value: number };
  /** Shared dynamic mountain wind gust multiplier (~0.75..1.65) synced across foliage, talismans, and particles. */
  windGustUniform: { value: number };
  applyQuality: (profile: import('./graphicsQuality').GraphicsQualityProfile) => void;
  dispose: () => void;
}

/**
 * Injects lightweight GPU vertex wind sway into MeshStandardMaterial / MeshLambertMaterial via
 * onBeforeCompile so foliage & grass sway smoothly at 60fps with zero CPU
 * per-instance matrix updates.
 */
function attachGPUWindSway(
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  windTimeUniform: { value: number },
  windGustUniform: { value: number },
  amplitude: number,
  speed: number,
  maskMode: 'full' | 'bottomPinned' | 'topPinned' = 'full'
): void {
  const windParamsUniform = { value: new THREE.Vector2(amplitude, speed) };
  const windMaskWeightsUniform = {
    value:
      maskMode === 'bottomPinned'
        ? new THREE.Vector3(0, 1, 0)
        : maskMode === 'topPinned'
          ? new THREE.Vector3(0, 0, 1)
          : new THREE.Vector3(1, 0, 0),
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTimeUniform;
    shader.uniforms.uWindGust = windGustUniform;
    shader.uniforms.uWindParams = windParamsUniform;
    shader.uniforms.uWindMaskWeights = windMaskWeightsUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWindTime;
         uniform float uWindGust;
         uniform vec2 uWindParams;
         uniform vec3 uWindMaskWeights;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 windWorldRef = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         #ifdef USE_INSTANCING
           windWorldRef = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         #endif
         float windPhase = windWorldRef.x * 0.37 + windWorldRef.z * 0.29;
         float windMask = dot(uWindMaskWeights, vec3(1.0, clamp(position.y * 1.9, 0.0, 1.0), clamp(-position.y * 1.65, 0.0, 1.0)));
         float windSpeed = uWindParams.y;
         float w1 = sin(uWindTime * windSpeed + windPhase + position.x * 0.6);
         float w2 = cos(uWindTime * (windSpeed * 0.72) + windPhase * 1.3);
         float gustAmp = uWindParams.x * uWindGust;
         transformed.x += w1 * gustAmp * windMask;
         transformed.z += w2 * (gustAmp * 0.65) * windMask;`
      );
  };
  material.customProgramCacheKey = () => 'inkbound-wind-v3';
}

/**
 * Injects a zero-extra-draw-call, same-pass sumi-e ink contour and subtle dry-brush
 * tonal grain via onBeforeCompile. Uses a single shared cache key per material class
 * and uniform parameters so LOW/MEDIUM/HIGH quality switches never recompile shaders.
 */
function attachSumiInkContour(
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  inkStrength: number,
  grainStrength: number,
  maxDist = 56.0
): void {
  const inkUniforms = {
    uInkParams: { value: new THREE.Vector3(inkStrength, grainStrength, maxDist) },
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uInkParams = inkUniforms.uInkParams;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vInkPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 inkWp = modelMatrix * vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           inkWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
         #endif
         vInkPos = inkWp.xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vInkPos;
         uniform vec3 uInkParams;`
      )
      .replace(
        '#include <dithering_fragment>',
        `{
           float viewDist = length(vViewPosition);
           float inkFade = 1.0 - smoothstep(14.0, uInkParams.z, viewDist);
           if (inkFade > 0.005) {
             float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
             float wobble = sin(vInkPos.x * 3.1 + vInkPos.y * 2.3) * 0.5 + sin(vInkPos.z * 2.7 - vInkPos.y * 3.7) * 0.5;
             float edgeWidth = 0.28 + wobble * 0.09;
             float inkEdge = (1.0 - smoothstep(0.06, edgeWidth, ndv)) * inkFade * uInkParams.x;
             // Subtle dry-brush washi value modulation across painted surfaces
             float brushGrain = sin(vInkPos.x * 1.9 - vInkPos.y * 1.3 + vInkPos.z * 1.7) * 0.5
                              + sin(vInkPos.y * 4.3 + vInkPos.x * 2.9) * 0.5;
             gl_FragColor.rgb *= 1.0 + brushGrain * uInkParams.y * inkFade;
             // Charcoal sumi-e ink edge darkening (not pure black)
             gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.047, 0.055, 0.075), clamp(inkEdge, 0.0, 0.85));
           }
         }
         #include <dithering_fragment>`
      );
  };
  material.customProgramCacheKey = () => 'inkbound-arch-ink-v1';
}

/**
 * Shared painterly PBR material registry with deliberate roughness/metalness
 * differentiation, weathered age, and zero-allocation GPU foliage wind sway.
 */
export function createMaterialLibrary(textures: ProceduralTextureSet): MaterialLibrary {
  const windTimeUniform = { value: 0 };
  const windGustUniform = { value: 1.0 };

  const courtyardStone = new THREE.MeshStandardMaterial({
    map: textures.flagstoneAlbedo,
    bumpMap: textures.flagstoneBump,
    bumpScale: 0.25,
    roughness: 0.72,
    metalness: 0.06,
  });

  const flagstoneSlab = new THREE.MeshStandardMaterial({
    map: textures.carvedStoneAlbedo,
    bumpMap: textures.carvedStoneBump,
    bumpScale: 0.18,
    color: new THREE.Color('#a4b4c4'),
    roughness: 0.68,
    metalness: 0.07,
  });

  const plazaFloor = new THREE.MeshStandardMaterial({
    map: textures.plazaAlbedo,
    bumpMap: textures.flagstoneBump,
    bumpScale: 0.14,
    roughness: 0.86,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const terrainEarth = new THREE.MeshLambertMaterial({
    map: textures.terrainEarthAlbedo,
    vertexColors: true,
  });

  const carvedStone = new THREE.MeshLambertMaterial({
    map: textures.carvedStoneAlbedo,
    bumpMap: textures.carvedStoneBump,
    bumpScale: 0.2,
  });
  attachSumiInkContour(carvedStone, 0.62, 0.055, 58.0);

  const darkStoneAccent = new THREE.MeshLambertMaterial({
    map: textures.carvedStoneAlbedo,
    bumpMap: textures.carvedStoneBump,
    bumpScale: 0.16,
    color: new THREE.Color('#748394'),
  });
  attachSumiInkContour(darkStoneAccent, 0.58, 0.05, 58.0);

  const plasterWall = new THREE.MeshLambertMaterial({
    map: textures.plasterWallAlbedo,
  });
  attachSumiInkContour(plasterWall, 0.68, 0.06, 56.0);

  const roofTile = new THREE.MeshStandardMaterial({
    map: textures.roofTileAlbedo,
    bumpMap: textures.roofTileBump,
    bumpScale: 0.24,
    roughness: 0.58,
    metalness: 0.12,
  });
  attachSumiInkContour(roofTile, 0.66, 0.045, 62.0);

  const roofRidgeTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#283342'),
    roughness: 0.44,
    metalness: 0.24,
  });

  const darkWood = new THREE.MeshLambertMaterial({
    map: textures.darkWoodAlbedo,
  });
  attachSumiInkContour(darkWood, 0.64, 0.05, 56.0);

  const crimsonWood = new THREE.MeshStandardMaterial({
    map: textures.crimsonWoodAlbedo,
    roughness: 0.62,
    metalness: 0.05,
  });
  attachSumiInkContour(crimsonWood, 0.7, 0.045, 62.0);

  const shojiGlow = new THREE.MeshLambertMaterial({
    map: textures.shojiLatticeAlbedo,
    emissive: new THREE.Color('#d9843e'),
    emissiveMap: textures.shojiLatticeAlbedo,
    emissiveIntensity: 0.62,
  });

  const ironMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#252c35'),
    roughness: 0.36,
    metalness: 0.78,
  });

  const lanternFlameCore = new THREE.MeshLambertMaterial({
    color: new THREE.Color('#ffe5bd'),
    emissive: new THREE.Color('#ff9d42'),
    emissiveIntensity: 2.75,
  });

  const mapleBark = new THREE.MeshLambertMaterial({
    map: textures.mapleBarkAlbedo,
  });

  const mapleCanopy = new THREE.MeshLambertMaterial({
    map: textures.mapleLeafCluster,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#3d1115'),
    emissiveIntensity: 0.24,
  });
  attachGPUWindSway(mapleCanopy, windTimeUniform, windGustUniform, 0.078, 1.15, 'full');

  const shrubFoliage = new THREE.MeshLambertMaterial({
    map: textures.mapleLeafCluster,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    color: new THREE.Color('#7a4c44'),
  });
  attachGPUWindSway(shrubFoliage, windTimeUniform, windGustUniform, 0.038, 1.35, 'bottomPinned');

  const grassBlade = new THREE.MeshLambertMaterial({
    color: new THREE.Color('#6a7b60'),
    side: THREE.DoubleSide,
  });
  attachGPUWindSway(grassBlade, windTimeUniform, windGustUniform, 0.065, 1.9, 'bottomPinned');

  const fallenLeaf = new THREE.MeshLambertMaterial({
    map: textures.fallenLeafAlpha,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const distantPine = new THREE.MeshLambertMaterial({
    color: new THREE.Color('#233040'),
  });

  // Phase 2 Environmental Storytelling Materials
  const shimenawaRope = new THREE.MeshLambertMaterial({
    map: textures.shimenawaRopeAlbedo,
  });

  const talismanPaper = new THREE.MeshLambertMaterial({
    map: textures.ofudaPaperAlbedo,
    side: THREE.DoubleSide,
  });
  attachGPUWindSway(talismanPaper, windTimeUniform, windGustUniform, 0.085, 2.35, 'topPinned');

  const votiveCloth = new THREE.MeshLambertMaterial({
    color: new THREE.Color('#6d242a'),
    side: THREE.DoubleSide,
  });

  const cushionMoss = new THREE.MeshLambertMaterial({
    map: textures.mossCapAlbedo,
  });

  const agedBronze = new THREE.MeshStandardMaterial({
    map: textures.verdigrisBronzeAlbedo,
    roughness: 0.44,
    metalness: 0.68,
  });

  const steelBlade = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8c9aa8'),
    roughness: 0.24,
    metalness: 0.88,
  });

  const basinWater = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#192534'),
    roughness: 0.14,
    metalness: 0.25,
    emissive: new THREE.Color('#2c161e'),
    emissiveIntensity: 0.18,
  });

  const relicSealGlow = new THREE.MeshLambertMaterial({
    color: new THREE.Color('#d95b52'),
    emissive: new THREE.Color('#c83b3e'),
    emissiveIntensity: 1.45,
  });

  const all: THREE.Material[] = [
    courtyardStone,
    flagstoneSlab,
    plazaFloor,
    terrainEarth,
    carvedStone,
    darkStoneAccent,
    plasterWall,
    roofTile,
    roofRidgeTrim,
    darkWood,
    crimsonWood,
    shojiGlow,
    ironMetal,
    lanternFlameCore,
    mapleBark,
    mapleCanopy,
    shrubFoliage,
    grassBlade,
    fallenLeaf,
    distantPine,
    shimenawaRope,
    talismanPaper,
    votiveCloth,
    cushionMoss,
    agedBronze,
    steelBlade,
    basinWater,
    relicSealGlow,
  ];

  let currentBumpMapsEnabled = true;
  const applyQuality = (profile: import('./graphicsQuality').GraphicsQualityProfile) => {
    if (profile.enableBumpMaps === currentBumpMapsEnabled) return;
    currentBumpMapsEnabled = profile.enableBumpMaps;

    // Modulate bumpScale uniformly instead of toggling bumpMap null/non-null + needsUpdate=true,
    // preventing synchronous shader recompilation freezes when switching MEDIUM <-> HIGH.
    const on = profile.enableBumpMaps ? 1 : 0;
    courtyardStone.bumpScale = 0.25 * on;
    flagstoneSlab.bumpScale = 0.18 * on;
    plazaFloor.bumpScale = 0.14 * on;
    carvedStone.bumpScale = 0.2 * on;
    darkStoneAccent.bumpScale = 0.16 * on;
    roofTile.bumpScale = 0.24 * on;
  };

  return {
    courtyardStone,
    flagstoneSlab,
    plazaFloor,
    terrainEarth,
    carvedStone,
    darkStoneAccent,
    plasterWall,
    roofTile,
    roofRidgeTrim,
    darkWood,
    crimsonWood,
    shojiGlow,
    ironMetal,
    lanternFlameCore,
    mapleBark,
    mapleCanopy,
    shrubFoliage,
    grassBlade,
    fallenLeaf,
    distantPine,
    shimenawaRope,
    talismanPaper,
    votiveCloth,
    cushionMoss,
    agedBronze,
    steelBlade,
    basinWater,
    relicSealGlow,
    windTimeUniform,
    windGustUniform,
    applyQuality,
    dispose: () => {
      all.forEach((m) => m.dispose());
    },
  };
}
