export type GraphicsQualityPreset = 'low' | 'medium' | 'high';

export interface GraphicsQualityProfile {
  id: GraphicsQualityPreset;
  label: string;
  /** Maximum devicePixelRatio cap before renderScale is applied. */
  maxPixelRatio: number;
  /** Internal resolution scale multiplier (0.72..1.0). */
  baseRenderScale: number;
  /** Lower bound for conservative dynamic resolution scaling (equals baseRenderScale to disable DRS). */
  minDynamicScale: number;
  /** Directional shadow map resolution (px). */
  shadowMapSize: number;
  /** 'pcf' is faster on integrated GPUs; 'pcfsoft' provides softer edges on faster GPUs. */
  shadowType: 'pcf' | 'pcfsoft';
  /** Render the shadow map every N frames (1 = every frame, 2 = alternate frames on LOW). */
  shadowUpdateInterval: number;
  /** Whether alpha-tested double-sided maple canopies cast shadows. */
  foliageCastShadow: boolean;
  /** Whether outer maple tree trunks cast shadows. */
  trunkCastShadow: boolean;
  /** Number of dynamic lantern PointLights active in the scene (compiled into PBR shaders). */
  activeLanternLights: number;
  /** Whether the secondary cool directional fill light is active. */
  enableFillLight: boolean;
  /** Cool directional fill light intensity (zero shadows, low shader cost). */
  fillIntensity: number;
  /** Controlled directional back/edge rim light intensity for silhouette separation. */
  rimIntensity: number;
  /** Subtle character-focused non-shadow fill PointLight intensity. */
  heroFillIntensity: number;
  /** Lightweight Fresnel edge-rim strength on samurai materials (keeps armor/blade crisp without IBL). */
  heroRimStrength: number;
  /** Scene PMREM IBL intensity (0 disables scene.environment cubemap lookups on every fragment). */
  iblIntensity: number;
  /** Hemisphere light intensity compensation when IBL / fill light are reduced. */
  hemiIntensity: number;
  /** Whether bumpMap screen-space derivatives are enabled on stone/roof/ground PBR materials. */
  enableBumpMaps: boolean;
  /** Texture anisotropic filtering level. */
  anisotropy: number;
  /** Instance count ratios (0..1) for scalable instanced scenery without rebuilding geometry. */
  forestRatio: number;
  grassRatio: number;
  bushRatio: number;
  sprigRatio: number;
  fallenLeafRatio: number;
  pebbleRatio: number;
  rockRatio: number;
  /** Atmosphere overdraw & particle density ratios (0..1). */
  mistRatio: number;
  moteRatio: number;
  fallingLeafRatio: number;
  emberRatio: number;
  /** 0 = single-octave lightweight sky cloud noise, 1 = full two-octave noise. */
  skyCloudQuality: number;
  /** Crimson spiritual flame shader detail & ink-wisp complexity (0..1). */
  blueFlameDetail: number;
  /** Rising crimson ember particle ratio (0..1). */
  blueFlameParticleRatio: number;
  /** Floating crimson spiritual wisp count ratio (0..1). */
  blueWispRatio: number;
  /** Restrained crimson halo & local surface illumination intensity multiplier. */
  blueGlowIntensity: number;
}

export const GRAPHICS_QUALITY_PROFILES: Record<GraphicsQualityPreset, GraphicsQualityProfile> = {
  low: {
    id: 'low',
    label: 'LOW',
    maxPixelRatio: 1.0,
    baseRenderScale: 0.82,
    minDynamicScale: 0.65,
    shadowMapSize: 1024,
    shadowType: 'pcf',
    shadowUpdateInterval: 4,
    foliageCastShadow: false,
    trunkCastShadow: false,
    activeLanternLights: 0,
    enableFillLight: true,
    fillIntensity: 0.36,
    rimIntensity: 0,
    heroFillIntensity: 0.76,
    heroRimStrength: 0.48,
    iblIntensity: 0,
    hemiIntensity: 1.06,
    enableBumpMaps: false,
    anisotropy: 2,
    forestRatio: 0.36,
    grassRatio: 0.32,
    bushRatio: 0.42,
    sprigRatio: 0.4,
    fallenLeafRatio: 0.38,
    pebbleRatio: 0.3,
    rockRatio: 0.55,
    mistRatio: 0.25,
    moteRatio: 0.4,
    fallingLeafRatio: 0.38,
    emberRatio: 0.5,
    skyCloudQuality: 0,
    blueFlameDetail: 0.0,
    blueFlameParticleRatio: 0.25,
    blueWispRatio: 0.35,
    blueGlowIntensity: 0.8,
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    maxPixelRatio: 1.0,
    baseRenderScale: 0.9,
    minDynamicScale: 0.72,
    shadowMapSize: 1024,
    shadowType: 'pcf',
    shadowUpdateInterval: 2,
    foliageCastShadow: false,
    trunkCastShadow: true,
    activeLanternLights: 1,
    enableFillLight: true,
    fillIntensity: 0.38,
    rimIntensity: 0.52,
    heroFillIntensity: 0.66,
    heroRimStrength: 0.3,
    iblIntensity: 0.12,
    hemiIntensity: 0.8,
    enableBumpMaps: false,
    anisotropy: 2,
    forestRatio: 0.68,
    grassRatio: 0.66,
    bushRatio: 0.7,
    sprigRatio: 0.7,
    fallenLeafRatio: 0.7,
    pebbleRatio: 0.6,
    rockRatio: 0.75,
    mistRatio: 0.5,
    moteRatio: 0.68,
    fallingLeafRatio: 0.68,
    emberRatio: 0.75,
    skyCloudQuality: 1,
    blueFlameDetail: 0.4,
    blueFlameParticleRatio: 0.5,
    blueWispRatio: 0.6,
    blueGlowIntensity: 0.92,
  },
  high: {
    id: 'high',
    label: 'HIGH',
    maxPixelRatio: 1.25,
    baseRenderScale: 1.0,
    minDynamicScale: 0.75,
    shadowMapSize: 1024,
    shadowType: 'pcfsoft',
    shadowUpdateInterval: 2,
    foliageCastShadow: false,
    trunkCastShadow: true,
    activeLanternLights: 2,
    enableFillLight: true,
    fillIntensity: 0.36,
    rimIntensity: 0.6,
    heroFillIntensity: 0.62,
    heroRimStrength: 0.28,
    iblIntensity: 0.17,
    hemiIntensity: 0.74,
    enableBumpMaps: true,
    anisotropy: 2,
    forestRatio: 1.0,
    grassRatio: 1.0,
    bushRatio: 1.0,
    sprigRatio: 1.0,
    fallenLeafRatio: 1.0,
    pebbleRatio: 1.0,
    rockRatio: 1.0,
    mistRatio: 0.75,
    moteRatio: 1.0,
    fallingLeafRatio: 1.0,
    emberRatio: 1.0,
    skyCloudQuality: 1,
    blueFlameDetail: 1.0,
    blueFlameParticleRatio: 1.0,
    blueWispRatio: 1.0,
    blueGlowIntensity: 1.02,
  },
};

export const GRAPHICS_QUALITY_STORAGE_KEY = 'inkbound.graphicsQuality';

export function loadSavedGraphicsQuality(): GraphicsQualityPreset | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const saved = window.localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY);
    if (saved === 'low' || saved === 'medium' || saved === 'high') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
  return null;
}

export function saveGraphicsQuality(preset: GraphicsQualityPreset): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(GRAPHICS_QUALITY_STORAGE_KEY, preset);
  } catch {
    // Ignore storage access errors in restricted iframes
  }
}

/**
 * Picks a sensible default quality tier from the raw WebGL renderer string:
 * - Software renderers & Intel integrated GPUs (including Intel Macs via ANGLE) -> LOW
 * - Discrete desktop/laptop GPUs & Apple Silicon -> HIGH
 * - Unknown / masked ANGLE GPUs -> MEDIUM (balanced default)
 */
export function detectDefaultGraphicsQuality(
  rawRenderer: string,
  isSoftwareGl: boolean
): GraphicsQualityPreset {
  const saved = loadSavedGraphicsQuality();
  if (saved) return saved;

  if (isSoftwareGl) return 'low';

  // Integrated Intel GPUs (Intel HD / UHD / Iris / Iris Plus / Iris Xe on Mac/Windows/Linux)
  if (/\bIntel\b|Iris|UHD Graphics|HD Graphics|Mesa Intel/i.test(rawRenderer)) {
    return 'low';
  }

  // Discrete GPUs & Apple Silicon GPUs handle HIGH comfortably
  if (
    /NVIDIA|GeForce|RTX|GTX|Quadro|Radeon\s*(RX|Pro|VII)|AMD\s*Radeon\s*(RX|Pro)|Apple\s*M[1-9]|Apple\s*GPU/i.test(
      rawRenderer
    )
  ) {
    return 'high';
  }

  // Masked ANGLE / unrecognized integrated GPUs default conservatively to LOW on Intel-era
  // macOS user agents, otherwise MEDIUM.
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/Macintosh.*Intel Mac OS X/i.test(ua) && /^ANGLE/i.test(rawRenderer)) {
      return 'low';
    }
  }

  return 'medium';
}
