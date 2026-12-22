import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GraphicsQualityProfile } from './graphicsQuality';
import { EnvironmentModule, LanternAnchor } from './types';

export interface LightingModuleResult extends EnvironmentModule {
  moonLight: THREE.DirectionalLight;
  lanternLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }>;
  /** Keeps the moonlight shadow frustum texel-snapped around the hero (zero shimmer, crisp shadows everywhere). */
  syncShadowCenter: (worldFocus: THREE.Vector3) => void;
  /** Smoothly positions the subtle character-focused fill light relative to camera and hero (zero shadows). */
  syncHeroFocus: (playerPos: THREE.Vector3, cameraPos: THREE.Vector3) => void;
  /** Applies graphics quality preset cleanly (active PointLights, fill light, rim light, IBL, shadow map size & filtering). */
  applyQuality: (profile: GraphicsQualityProfile) => void;
  /** Rebuilds PMREM IBL & resets shadow map safely after WebGL context restoration. */
  rebuildEnvironment: () => void;
  /** Returns active PointLight count currently attached to the scene graph. */
  getActivePointLightCount: () => number;
}

const _lightDir = new THREE.Vector3(5, 32, -46).normalize();
const _lightRight = new THREE.Vector3();
const _lightUp = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _snappedFocus = new THREE.Vector3();
const _heroCamDir = new THREE.Vector3();
const _heroCamRight = new THREE.Vector3();

/**
 * Balanced nocturnal Japanese dark fantasy lighting rig:
 * - Procedural RoomEnvironment IBL (scaled or disabled on LOW to save PMREM cubemap fragment fetches)
 * - Cool blue-grey nighttime HemisphereLight preserving authentic slate stone surroundings
 * - Restrained silver-rose directional moonlight (single texel-snapped shadow caster)
 * - Cool silver-blue directional fill light (zero shadow cost, keeps camera-facing geometry legible)
 * - Controlled back-edge directional rim light separating hero/enemy silhouettes from dark night backgrounds
 * - Tight-radius non-shadow character-focused fill PointLight highlighting armor, helmet, shoulders, legs & blade
 * - Warm golden-amber stone lantern PointLights dynamically attached by quality tier
 */
export function createLightingModule(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  lanternAnchors: LanternAnchor[],
  lanternHaloSprites: THREE.Sprite[] = []
): LightingModuleResult {
  const group = new THREE.Group();
  group.name = 'ShrineLighting';

  // 1. Procedural IBL environment map (dispose RoomEnvironment immediately after baking)
  let envRT: THREE.WebGLRenderTarget | null = null;
  let lastIblIntensity = 0.24;
  const bakeEnvironment = () => {
    const gl = renderer.getContext();
    if (!gl || gl.isContextLost()) return;
    if (envRT) {
      envRT.dispose();
      envRT = null;
    }
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    pmremGenerator.dispose();
    if (envRT) {
      scene.environment = envRT.texture;
      scene.environmentIntensity = lastIblIntensity;
    }
  };
  bakeEnvironment();

  // 2. Cool nocturnal blue-grey sky-to-ground hemisphere light (deep indigo shadows, rich midtone readability)
  const hemiLight = new THREE.HemisphereLight('#4a678c', '#162030', 0.8);
  hemiLight.position.set(0, 48, 0);
  group.add(hemiLight);

  // 3. Crisp silver-lavender moonlight aligned with the northern Blood-Red Moon
  const baseMoonIntensity = 1.78;
  const moonLight = new THREE.DirectionalLight('#cbc0d6', baseMoonIntensity);
  const shadowDist = 54;
  moonLight.position.set(_lightDir.x * shadowDist, _lightDir.y * shadowDist, _lightDir.z * shadowDist);
  moonLight.target.position.set(0, 0, -2);
  moonLight.castShadow = true;

  // Tight 36m x 36m texel-snapped shadow frustum -> crisp hero & boot shadows on iGPUs
  let currentShadowMapSize = 1024;
  const shadowBounds = 18;
  let shadowTexelWorld = (shadowBounds * 2) / currentShadowMapSize;
  moonLight.shadow.mapSize.width = currentShadowMapSize;
  moonLight.shadow.mapSize.height = currentShadowMapSize;
  moonLight.shadow.camera.near = 8;
  moonLight.shadow.camera.far = 115;
  moonLight.shadow.camera.left = -shadowBounds;
  moonLight.shadow.camera.right = shadowBounds;
  moonLight.shadow.camera.top = shadowBounds;
  moonLight.shadow.camera.bottom = -shadowBounds;
  moonLight.shadow.bias = -0.00028;
  moonLight.shadow.normalBias = 0.016;
  moonLight.shadow.radius = 1.25;

  group.add(moonLight, moonLight.target);

  // Precompute light-space right & up basis vectors for texel-grid snapping (eliminates shadow swimming)
  _lightRight.crossVectors(_worldUp, _lightDir).normalize();
  _lightUp.crossVectors(_lightDir, _lightRight).normalize();

  const lastFocus = new THREE.Vector3(0, 0, -2);
  const syncShadowCenter = (worldFocus: THREE.Vector3) => {
    lastFocus.copy(worldFocus);
    const projR = Math.round(worldFocus.dot(_lightRight) / shadowTexelWorld) * shadowTexelWorld;
    const projU = Math.round(worldFocus.dot(_lightUp) / shadowTexelWorld) * shadowTexelWorld;
    const projD = worldFocus.dot(_lightDir);
    _snappedFocus
      .set(0, 0, 0)
      .addScaledVector(_lightRight, projR)
      .addScaledVector(_lightUp, projU)
      .addScaledVector(_lightDir, projD);
    moonLight.target.position.copy(_snappedFocus);
    moonLight.position.copy(_snappedFocus).addScaledVector(_lightDir, shadowDist);
    moonLight.target.updateMatrixWorld();
  };

  // 4. Cool blue-slate secondary fill from south-west (subtle nocturnal bounce preserving deep shadows)
  const fillLight = new THREE.DirectionalLight('#5c7ca6', 0.38);
  fillLight.position.set(-20, 16, 26);
  fillLight.target.position.set(0, 0, -4);
  let fillAttached = true;
  group.add(fillLight, fillLight.target);

  // 5. Controlled silver-crimson rim light from upper north-west (cleanly separates hero, enemies & eaves)
  const rimLight = new THREE.DirectionalLight('#cfc0d8', 0.56);
  rimLight.position.set(-15, 19, -30);
  rimLight.target.position.set(0, 1.0, -2);
  rimLight.castShadow = false;
  let rimAttached = true;
  group.add(rimLight, rimLight.target);

  // 6. Subtle character-focused non-shadow fill PointLight (sculpts armor & blade without flooding the ground)
  const heroFillLight = new THREE.PointLight('#b2c8e8', 0.68, 5.8, 1.58);
  heroFillLight.position.set(0.6, 1.85, 20.6);
  heroFillLight.castShadow = false;
  let heroFillAttached = true;
  group.add(heroFillLight);

  const lastHeroFocusPlayer = new THREE.Vector3(Infinity, Infinity, Infinity);
  const lastHeroFocusCam = new THREE.Vector3(Infinity, Infinity, Infinity);
  const syncHeroFocus = (playerPos: THREE.Vector3, cameraPos: THREE.Vector3) => {
    if (!heroFillAttached) return;
    if (
      lastHeroFocusPlayer.distanceToSquared(playerPos) < 0.0004 &&
      lastHeroFocusCam.distanceToSquared(cameraPos) < 0.0004
    ) {
      return;
    }
    lastHeroFocusPlayer.copy(playerPos);
    lastHeroFocusCam.copy(cameraPos);
    _heroCamDir.set(cameraPos.x - playerPos.x, 0, cameraPos.z - playerPos.z);
    if (_heroCamDir.lengthSq() < 0.001) {
      _heroCamDir.set(0, 0, 1);
    } else {
      _heroCamDir.normalize();
    }
    _heroCamRight.set(_heroCamDir.z, 0, -_heroCamDir.x);
    // Offset slightly camera-side & right shoulder at upper-chest height so helmet, shoulders,
    // cuirass, hakama legs, and katana steel pick up crisp modeling light without washing out the ground.
    heroFillLight.position.set(
      playerPos.x + _heroCamDir.x * 1.75 + _heroCamRight.x * 0.55,
      playerPos.y + 1.65,
      playerPos.z + _heroCamDir.z * 1.75 + _heroCamRight.z * 0.55
    );
  };

  // 7. Warm golden-amber stone lantern PointLights (capped at 2 hero lanterns + 1 hero fill = 3 PointLights total,
  // permanently attached across all presets so NUM_POINT_LIGHTS never changes and preset switching never recompiles shaders!)
  const MAX_ATTACHED_LANTERNS = 2;
  const lanternLights: Array<{
    light: THREE.PointLight;
    baseIntensity: number;
    phase: number;
    active: boolean;
  }> = [];
  const coolAmber = new THREE.Color('#f49342');
  const warmGold = new THREE.Color('#ffbe6e');

  lanternAnchors.forEach((anchor, idx) => {
    if (!anchor.hasPointLight) return;
    if (lanternLights.length >= MAX_ATTACHED_LANTERNS) return;
    const refinedIntensity = anchor.intensity * 0.88;
    const pLight = new THREE.PointLight('#ffa64f', refinedIntensity, 13.2, 1.86);
    pLight.position.copy(anchor.position);
    pLight.castShadow = false;
    group.add(pLight);
    lanternLights.push({
      light: pLight,
      baseIntensity: refinedIntensity,
      phase: idx * 1.9 + 0.4,
      active: true,
    });
  });

  // Store base scales for synced gentle lantern halo breath
  const haloEntries = lanternHaloSprites.map((sprite, idx) => ({
    sprite,
    baseScale: sprite.scale.x,
    phase: idx * 1.63 + 0.5,
  }));

  let activePointLights = lanternLights.length + 1;

  const applyQuality = (profile: GraphicsQualityProfile) => {
    // 1. IBL intensity via pure uniform (keeps scene.environment permanently bound -> zero shader recompile!)
    lastIblIntensity = profile.iblIntensity;
    if (envRT && scene.environment !== envRT.texture) {
      scene.environment = envRT.texture;
    }
    scene.environmentIntensity = profile.iblIntensity;

    // 2. Hemisphere compensation so reduced IBL preserves nocturnal readability
    hemiLight.intensity = profile.hemiIntensity;

    // 3. Secondary directional fill light (always attached -> zero NUM_DIR_LIGHTS recompile)
    fillLight.intensity = profile.enableFillLight ? profile.fillIntensity : 0;

    // 4. Controlled directional rim light (always attached -> zero NUM_DIR_LIGHTS recompile)
    rimLight.intensity = profile.rimIntensity;

    // 5. Character-focused fill PointLight (always attached -> zero NUM_POINT_LIGHTS recompile)
    heroFillLight.intensity = profile.heroFillIntensity;
    heroFillAttached = profile.heroFillIntensity > 0;

    // 6. Lantern PointLights (modulate intensity only -> zero NUM_POINT_LIGHTS recompile!)
    const targetCount = Math.max(0, Math.min(lanternLights.length, profile.activeLanternLights));
    activePointLights = targetCount + (heroFillAttached ? 1 : 0);
    for (let i = 0; i < lanternLights.length; i++) {
      const entry = lanternLights[i];
      entry.active = i < targetCount;
      entry.light.intensity = entry.active ? entry.baseIntensity : 0;
    }

    // 7. Keep single fixed 1024x1024 PCFShadowMap allocated across all presets to prevent
    // framebuffer destroy/reallocate freezes; modulate filtering radius & update interval only.
    const targetShadowType = THREE.PCFShadowMap;
    if (renderer.shadowMap.type !== targetShadowType) {
      renderer.shadowMap.type = targetShadowType;
    }
    moonLight.shadow.radius = profile.shadowType === 'pcfsoft' ? 1.25 : 1.0;
    renderer.shadowMap.needsUpdate = true;
  };

  const rebuildEnvironment = () => {
    const gl = renderer.getContext();
    if (!gl || gl.isContextLost()) return;
    // After webglcontextrestored, pre-loss GPU handles are already invalid — drop references
    // instead of calling .dispose() so WebGL never emits INVALID_OPERATION delete warnings.
    envRT = null;
    moonLight.shadow.map = null;
    bakeEnvironment();
    syncShadowCenter(lastFocus);
    renderer.shadowMap.needsUpdate = true;
  };

  return {
    group,
    moonLight,
    lanternLights,
    syncShadowCenter,
    syncHeroFocus,
    applyQuality,
    rebuildEnvironment,
    getActivePointLightCount: () => activePointLights,
    update: (_delta: number, elapsed: number) => {
      // Imperceptible atmospheric cloud-veil modulation across the lunar light
      const moonCloudBreath = 1 + Math.sin(elapsed * 0.24) * 0.032 + Math.cos(elapsed * 0.41) * 0.018;
      moonLight.intensity = baseMoonIntensity * moonCloudBreath;

      for (let i = 0; i < lanternLights.length; i++) {
        const entry = lanternLights[i];
        if (!entry.active) continue;
        const wave =
          Math.sin(elapsed * 3.4 + entry.phase) * 0.055 +
          Math.sin(elapsed * 7.9 + entry.phase * 1.6) * 0.028 +
          Math.cos(elapsed * 13.1 + entry.phase * 0.7) * 0.012;
        entry.light.intensity = entry.baseIntensity * (1 + wave);
        entry.light.color.copy(coolAmber).lerp(warmGold, THREE.MathUtils.clamp(0.5 + wave * 4.5, 0, 1));
      }

      for (let i = 0; i < haloEntries.length; i++) {
        const h = haloEntries[i];
        const pulse = 1 + Math.sin(elapsed * 3.6 + h.phase) * 0.065 + Math.sin(elapsed * 8.2 + h.phase) * 0.025;
        const s = h.baseScale * pulse;
        h.sprite.scale.set(s, s, 1);
      }
    },
    dispose: () => {
      scene.environment = null;
      if (envRT) {
        envRT.dispose();
        envRT = null;
      }
    },
  };
}
