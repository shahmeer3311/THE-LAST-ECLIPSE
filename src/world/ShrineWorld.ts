import * as THREE from 'three';
import { createArchitectureModule } from './architecture';
import { createAtmosphereModule } from './atmosphere';
import { createBlueFlamesModule } from './blueFlames';
import { BOSS_ID, BossSkeletalKing } from './bossSkeletalKing';
import type { CampaignLevelId, PermanentPlayerProgression } from '../campaign/types';
import { CAMERA_PRESETS, CameraMode, FreeFlyCameraController } from './cameraController';
import { EnemyPlayerQuery, ShrineCombatEnemies } from './combatEnemies';
import { LevelProgressionController } from './levelProgression';
import { createLightingModule } from './lighting';
import { LockOnSystem } from './lockOnSystem';
import { ElementalMagicSystem } from './magicSystem';
import { createMaterialLibrary } from './materials';
import { FootstepEvent, SamuraiCharacter } from './playerCharacter';
import {
  DirectAttackKind,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  PlayerMovementController,
} from './playerController';
import { createStorytellingModule } from './storytelling';
import { ARENA_BOUNDS, createTerrainModule, groundHeightAt, walkableSurfaceHeightAt } from './terrain';
import { createProceduralTextures } from './textures';
import { ThirdPersonCameraController } from './thirdPersonCamera';
import {
  ArenaBounds,
  CollisionVolume,
  CombatAudioEvent,
  DiscoveryState,
  EnvironmentModule,
  ExplorationMode,
  InteractionState,
  LockOnTarget,
  MagicAbilityId,
  PointOfInterest,
  WorldSnapshot,
} from './types';
import {
  GRAPHICS_QUALITY_PROFILES,
  GraphicsQualityPreset,
  GraphicsQualityProfile,
  detectDefaultGraphicsQuality,
  saveGraphicsQuality,
} from './graphicsQuality';
import {
  PERF_TEST_SCENARIOS,
  PerfTestRunResult,
  PerfTestRunnerState,
  PerfTestScenarioDef,
  PerfTestScenarioId,
} from './perfBenchmark';
import { createVegetationModule } from './vegetation';

interface GpuProbeResult {
  isSoftwareGl: boolean;
  rendererName: string;
  rawRenderer: string;
  webglVersion: string;
}

function probeGpuFromContext(gl: WebGLRenderingContext | WebGL2RenderingContext | null): GpuProbeResult {
  try {
    if (!gl || gl.isContextLost()) {
      return {
        isSoftwareGl: true,
        rendererName: 'WebGL Unavailable',
        rawRenderer: '',
        webglVersion: 'None',
      };
    }
    const isWebGL2 =
      typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const webglVersion = isWebGL2 ? 'WebGL2' : 'WebGL1';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rawGpu = String(gl.getParameter(param) ?? webglVersion);
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rawGpu);

    // Extract actual GPU model from ANGLE strings like:
    // "ANGLE (Intel Inc., ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics, Unspecified Version)"
    let cleaned = rawGpu;
    const angleMetalMatch = rawGpu.match(/Renderer:\s*([^,)]+)/i);
    if (angleMetalMatch && angleMetalMatch[1]) {
      cleaned = angleMetalMatch[1];
    } else {
      cleaned = rawGpu
        .replace(/^ANGLE\s*\(([^,]+,\s*)?/i, '')
        .replace(/,\s*Unspecified Version.*$/i, '')
        .replace(/\s*Direct3D.*$|\s*OpenGL.*$|\s*vs_\d+.*$|\)$/gi, '');
    }
    cleaned = cleaned.replace(/\(R\)|\(TM\)/gi, '').replace(/\s+/g, ' ').trim();

    return {
      isSoftwareGl,
      rendererName: cleaned || rawGpu.slice(0, 36),
      rawRenderer: rawGpu,
      webglVersion,
    };
  } catch {
    return {
      isSoftwareGl: true,
      rendererName: 'WebGL Software',
      rawRenderer: '',
      webglVersion: 'Unknown',
    };
  }
}

export interface ShrineWorldCallbacks {
  onPresetChange?: (presetId: string) => void;
  onModeChange?: (mode: ExplorationMode) => void;
  onStatsUpdate?: (snapshot: WorldSnapshot) => void;
  onDiscoveryUpdate?: (state: DiscoveryState) => void;
  onInteractionUpdate?: (state: InteractionState) => void;
  onNewDiscovery?: (poi: PointOfInterest) => void;
  onFootstep?: (event: FootstepEvent) => void;
  onCombatAudio?: (event: CombatAudioEvent) => void;
  onQualityChange?: (preset: GraphicsQualityPreset) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onLevelComplete?: (levelId: CampaignLevelId, defeatedBossId?: string) => void;
}

/**
 * Modular Environment & Playable Character Controller for INKBOUND: THE FORGOTTEN KINGDOM.
 * Tuned for smooth performance on integrated laptop GPUs while exposing clean
 * terrain, collision, lock-on, and combat animation systems.
 */
export class ShrineWorld {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isSoftwareGl: boolean;
  public readonly rendererName: string;
  public readonly rawRenderer: string;
  public readonly webglVersion: string;

  private container: HTMLElement;
  private cameraController: FreeFlyCameraController;
  private thirdPersonCamera: ThirdPersonCameraController;
  private character: SamuraiCharacter;
  private enemies: ShrineCombatEnemies;
  private boss: BossSkeletalKing;
  private magic: ElementalMagicSystem;
  private levelProgression: LevelProgressionController;
  private playerController: PlayerMovementController;
  private lockOnSystem: LockOnSystem;
  private readonly bossIntroEye = new THREE.Vector3();
  private readonly bossIntroLook = new THREE.Vector3();
  private readonly magicBladeBase = new THREE.Vector3();
  private readonly magicBladeTip = new THREE.Vector3();
  private bossIntroWasActive = false;
  private modules: EnvironmentModule[] = [];
  private colliders: CollisionVolume[] = [];
  private collisionDebugGroup: THREE.Group | null = null;
  private callbacks?: ShrineWorldCallbacks;
  private permanentProgression: PermanentPlayerProgression | null = null;

  private textures: ReturnType<typeof createProceduralTextures>;
  private materials: ReturnType<typeof createMaterialLibrary>;
  private terrain: ReturnType<typeof createTerrainModule>;
  private architecture: ReturnType<typeof createArchitectureModule>;
  private vegetation: ReturnType<typeof createVegetationModule>;
  private atmosphere: ReturnType<typeof createAtmosphereModule>;
  private blueFlames: ReturnType<typeof createBlueFlamesModule>;
  private storytelling: ReturnType<typeof createStorytellingModule>;
  private lighting: ReturnType<typeof createLightingModule>;

  private graphicsQuality: GraphicsQualityPreset;
  private qualityProfile: GraphicsQualityProfile;
  private isIntelGpu = false;
  private inRenderTick = false;
  private pendingQualityPreset: { preset: GraphicsQualityPreset; persist: boolean } | null = null;
  private dynamicRenderScale = 1.0;
  private drsSmoothedMs = 16.7;
  private drsOverBudgetTime = 0;
  private drsUnderBudgetTime = 0;
  private shadowFrameCounter = 0;

  private cameraMode: CameraMode = 'title';
  private discoveredPoiIds = new Set<string>();
  private nearbyPoiId: string | null = null;
  private activeToastPoi: PointOfInterest | null = null;
  private toastRemaining = 0;

  private promptPoiId: string | null = null;
  private inspectingPoi: PointOfInterest | null = null;

  private frameId = 0;
  private isDisposed = false;
  private isTabHidden = false;
  private isRenderPaused = false;
  private isWebGlContextLost = false;
  private skipStatFrames = 2;
  private drsWarmupFrames = 2;
  private lastTimestamp = 0;
  private elapsed = 0;
  private lastResizeW = 0;
  private lastResizeH = 0;
  private lastPixelRatio = 0;

  // Lightweight zero-GC performance telemetry & enemy query scratch object
  private statsEnabled = false;
  private statsFrameCount = 0;
  private statsAccumTime = 0;
  private statsWorstWindowTime = 0;
  private statsWorstFrameMs = 0;
  private statsCurrentWindowWorstMs = 0;
  private lastFps = 0;
  private lastAvgFrameMs = 0;
  private lastFrameMs = 0;
  private lastInstantFps = 0;
  private statsListeners = new Set<(snapshot: WorldSnapshot) => void>();
  private lastInteractionSignature = '';
  private lastInteractionEmitAt = 0;
  private interactionEmitPending = false;
  private readonly statsSnapshot: WorldSnapshot = {
    fps: 0,
    frameTimeMs: 0,
    latestFps: 0,
    latestFrameTimeMs: 0,
    worstFrameTimeMs: 0,
    activeEnemies: 0,
    activeParticles: 0,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    collisionCount: 0,
    pixelRatio: 1,
    renderScale: 1,
    canvasWidth: 0,
    canvasHeight: 0,
    graphicsQuality: 'medium',
    rendererName: '',
    rawRenderer: '',
    webglVersion: 'WebGL2',
    isSoftwareGl: false,
  };

  // Temporary non-destructive Intel Mac Performance Benchmark state
  private perfQueue: Array<{ scenario: PerfTestScenarioDef; preset: GraphicsQualityPreset }> = [];
  private perfQueueTotal = 0;
  private perfActiveItem: { scenario: PerfTestScenarioDef; preset: GraphicsQualityPreset } | null = null;
  private perfPhase: 'idle' | 'warmup' | 'measuring' = 'idle';
  private perfPhaseWallElapsed = 0;
  private perfDurationOverrideSec: number | null = null;
  private perfActionTimer = 0;
  private perfStepIdx = 0;
  private perfSampleFrames = 0;
  private perfSampleWallSec = 0;
  private perfSampleWorstMs = 0;
  private perfSampleMinFps = Infinity;
  private perfSampleDrawsSum = 0;
  private perfSampleTrisSum = 0;
  private perfSampleParticlesSum = 0;
  private perfSampleEnemiesMax = 0;
  private perfSampleGeometries = 0;
  private perfSampleTextures = 0;
  private perfUiEmitTimer = 0;
  private perfResults: PerfTestRunResult[] = [];
  private perfListeners = new Set<(state: PerfTestRunnerState) => void>();
  private perfPrevQuality: GraphicsQualityPreset | null = null;
  private readonly enemyPlayerQuery: EnemyPlayerQuery = {
    position: new THREE.Vector3(),
    yaw: 0,
    radius: PLAYER_RADIUS,
    height: PLAYER_HEIGHT,
    isInvulnerable: false,
    isDead: false,
    combatActive: false,
    attackActive: false,
    attackMoveId: null,
    attackThreatKind: 'none',
    attackNormTime: 0,
    attackHeavy: false,
    attackComboStep: 0,
    attackSerial: 0,
  };

  constructor(container: HTMLElement, callbacks?: ShrineWorldCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.2, 320);

    // Create a single WebGL context (avoids double-context creation and forced loseContext() races)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });

    const probe = probeGpuFromContext(this.renderer.getContext());
    this.isSoftwareGl = probe.isSoftwareGl;
    this.rendererName = probe.rendererName;
    this.rawRenderer = probe.rawRenderer;
    this.webglVersion = probe.webglVersion;
    this.isIntelGpu =
      !this.isSoftwareGl &&
      (/\bIntel\b|Iris|UHD Graphics|HD Graphics|Mesa Intel/i.test(probe.rawRenderer) ||
        (typeof navigator !== 'undefined' &&
          /Macintosh.*Intel Mac OS X/i.test(navigator.userAgent || '') &&
          /^ANGLE/i.test(probe.rawRenderer)));
    this.graphicsQuality = detectDefaultGraphicsQuality(probe.rawRenderer, this.isSoftwareGl);
    this.qualityProfile = GRAPHICS_QUALITY_PROFILES[this.graphicsQuality];
    this.dynamicRenderScale = this.qualityProfile.baseRenderScale;
    this.isWebGlContextLost = Boolean(this.renderer.getContext()?.isContextLost());

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    // Cap DPR at 1.5 on laptops/Retina screens to save ~44% fragment fill-rate on Intel iGPUs
    const initialPr = this.computeTargetPixelRatio();
    this.lastPixelRatio = initialPr;
    this.lastResizeW = width;
    this.lastResizeH = height;
    this.renderer.setPixelRatio(initialPr);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    // Build modular environment layers (cap baked anisotropy at 2 once to avoid runtime texture re-uploads)
    this.textures = createProceduralTextures(Math.min(2, this.renderer.capabilities.getMaxAnisotropy()));
    this.materials = createMaterialLibrary(this.textures);

    this.terrain = createTerrainModule(this.materials, this.colliders);
    this.architecture = createArchitectureModule(this.materials, this.textures, this.colliders);
    this.vegetation = createVegetationModule(this.materials, this.colliders);
    this.storytelling = createStorytellingModule(this.materials, this.textures, this.colliders);

    const allLanternAnchors = [
      ...this.architecture.lanternAnchors,
      ...this.storytelling.extraLanternAnchors,
    ];
    const allLanternHalos = [
      ...this.architecture.lanternHaloSprites,
      ...this.storytelling.lanternHaloSprites,
    ];
    const warmLanternAnchors = allLanternAnchors.filter((a) => !a.blueFlame);
    const blueLanternPositions = allLanternAnchors
      .filter((a) => a.blueFlame)
      .map((a) => a.position);

    const emberOrigins = [
      new THREE.Vector3(0, 2.58, -31.8), // North Terrace incense cauldron
      ...warmLanternAnchors.slice(0, 5).map((a) => a.position),
    ];

    this.atmosphere = createAtmosphereModule(
      this.scene,
      this.textures,
      this.materials.windGustUniform,
      emberOrigins
    );
    this.blueFlames = createBlueFlamesModule(
      this.materials,
      this.textures,
      blueLanternPositions,
      this.materials.windGustUniform
    );
    this.lighting = createLightingModule(
      this.scene,
      this.renderer,
      warmLanternAnchors,
      allLanternHalos
    );

    this.modules = [
      this.terrain,
      this.architecture,
      this.vegetation,
      this.storytelling,
      this.atmosphere,
      this.blueFlames,
      this.lighting,
    ];
    for (const mod of this.modules) {
      this.scene.add(mod.group);
    }

    // Playable Samurai Character, Courtyard Combat Enemies, Lock-On & Combat Systems
    this.character = new SamuraiCharacter(this.materials, this.textures);
    this.scene.add(this.character.group);
    this.scene.add(this.character.getDustMesh());

    this.enemies = new ShrineCombatEnemies(this.colliders, {
      onAttackHitPlayer: (hit) => this.playerController?.resolveEnemyAttack(hit),
      onAudio: (ev) => callbacks?.onCombatAudio?.(ev),
      onEncounterStateChange: () => this.emitInteractionState(true),
    });
    this.scene.add(this.enemies.group);

    this.boss = new BossSkeletalKing(this.colliders, {
      onAttackHitPlayer: (hit) => this.playerController?.resolveEnemyAttack(hit),
      onAudio: (ev) => callbacks?.onCombatAudio?.(ev),
      onStateChange: () => this.emitInteractionState(),
      onIntroComplete: () => {
        this.lockOnSystem.clearLock();
        if (this.cameraMode === 'player') {
          this.thirdPersonCamera.snapBehindPlayer(
            this.playerController.position,
            this.playerController.yaw
          );
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.emitInteractionState(true);
      },
      onPhaseChange: (phase) => {
        this.atmosphere.setBossApproachIntensity(phase === 2 ? 1.0 : 0.72);
        this.blueFlames.setBossIntensity(phase === 2 ? 1.0 : 0.45);
        this.emitInteractionState(true);
      },
      onDefeated: () => {
        this.lockOnSystem.clearLock();
        this.levelProgression.markBossDefeated();
        this.blueFlames.setBossIntensity(0.15);
        this.emitInteractionState(true);
        this.callbacks?.onLevelComplete?.('forgotten_shrine', BOSS_ID);
      },
      onCameraImpulse: (strength) => this.thirdPersonCamera.addImpulse(strength),
      onAtmosphereBoost: (intensity) => {
        this.atmosphere.setBossApproachIntensity(intensity);
        this.blueFlames.setBossIntensity(intensity);
      },
    });
    this.scene.add(this.boss.group);

    this.levelProgression = new LevelProgressionController(this.enemies, this.colliders, {
      onAudio: (ev) => callbacks?.onCombatAudio?.(ev),
      onProgressChange: () => this.emitInteractionState(),
      onBossAtmosphereChange: (intensity) => {
        this.atmosphere.setBossApproachIntensity(intensity);
        if (!this.boss.isActiveOrIntro()) {
          this.blueFlames.setBossIntensity(intensity * 0.4);
        }
      },
      onBossApproachEnter: () => {
        if (this.boss.getStatus() === 'dormant') {
          this.boss.startIntro();
          this.emitInteractionState(true);
        }
      },
    });
    this.scene.add(this.levelProgression.group);

    this.lockOnSystem = new LockOnSystem();
    this.scene.add(this.lockOnSystem.group);
    for (const enemyTarget of this.enemies.getLockOnTargets()) {
      this.lockOnSystem.registerTarget(enemyTarget);
    }
    this.lockOnSystem.registerTarget(this.boss.getLockOnTarget());
    this.registerShrinePracticeLockTargets();

    this.playerController = new PlayerMovementController(
      this.character,
      this.colliders,
      {
        onFootstep: (ev) => callbacks?.onFootstep?.(ev),
        onCombatAudio: (ev) => callbacks?.onCombatAudio?.(ev),
        onCameraImpulse: (strength) => this.thirdPersonCamera.addImpulse(strength),
        onCameraKick: (strength, heavy) => this.thirdPersonCamera.addCombatKick(strength, heavy),
        onPlayerDeath: () => {
          this.lockOnSystem.clearLock();
          this.emitInteractionState(true);
        },
        onExitInspectByMove: () => {
          if (this.inspectingPoi) {
            this.inspectingPoi = null;
            this.thirdPersonCamera.setInspectingPoi(null);
            this.emitInteractionState();
          }
        },
        onWalkToggleChange: () => this.emitInteractionState(),
        onCombatStateChange: () => this.emitInteractionState(),
        onRequestToggleLockOn: (cycle) => this.toggleLockOn(cycle),
        onRequestDodge: () => this.triggerDodge(),
      },
      this.enemies
    );
    this.playerController.setBoss(this.boss);

    this.magic = new ElementalMagicSystem({
      onAudio: (ev) => callbacks?.onCombatAudio?.(ev),
      onCameraImpulse: (strength) => this.thirdPersonCamera.addImpulse(strength),
      onStateChange: () => this.emitInteractionState(),
      onCastPose: (kind, duration) => this.character.triggerSpellCastPose(kind, duration),
    });
    this.scene.add(this.magic.group);
    this.playerController.setMagicSystem(this.magic);

    this.thirdPersonCamera = new ThirdPersonCameraController(this.camera, canvas, this.colliders, {
      onPrimaryAttack: () => this.triggerLightCombo(),
      onSecondaryAttack: () => this.triggerAttack('vertical'),
      onToggleLockOn: () => this.toggleLockOn(false),
    });

    // Optional Phase 2 collision/navigation wireframe overlay (hidden by default)
    this.collisionDebugGroup = this.buildCollisionDebugGroup();
    this.collisionDebugGroup.visible = false;
    this.scene.add(this.collisionDebugGroup);

    this.cameraController = new FreeFlyCameraController(
      this.camera,
      canvas,
      callbacks?.onPresetChange
    );

    // Apply initial graphics quality tier BEFORE shader pre-warm so only the active
    // quality preset's GLSL variants (lights, bump maps, shadows, IBL) are compiled at startup.
    this.applyGraphicsQualityProfile(this.qualityProfile);

    if (!this.isSoftwareGl && !this.isWebGlContextLost && !this.renderer.getContext().isContextLost()) {
      // Pre-warm ALL dormant enemies, telegraphs, HP bars, ground ink decals, and lock-on reticle
      // so WebGL compiles their GLSL programs once at startup instead of stalling mid-combat.
      const prevLockVisible = this.lockOnSystem.group.visible;
      this.enemies.setPrewarmVisible(true);
      this.boss.setPrewarmVisible(true);
      this.character.setPrewarmVisible(true);
      this.magic.setPrewarmVisible(true);
      this.lockOnSystem.group.visible = true;
      this.renderer.compile(this.scene, this.camera);
      this.enemies.prewarmTextures(this.renderer);
      this.enemies.setPrewarmVisible(false);
      this.boss.setPrewarmVisible(false);
      this.character.setPrewarmVisible(false);
      this.magic.setPrewarmVisible(false);
      this.lockOnSystem.group.visible = prevLockVisible;
    }

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.startLoop();
  }

  private computeTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const maxCap = this.isIntelGpu
      ? Math.min(this.qualityProfile.maxPixelRatio, 1.0)
      : this.qualityProfile.maxPixelRatio;
    const baseCap = Math.min(window.devicePixelRatio || 1, maxCap);
    return Math.max(0.65, Number((baseCap * this.dynamicRenderScale).toFixed(3)));
  }

  public getGraphicsQuality(): GraphicsQualityPreset {
    return this.graphicsQuality;
  }

  public setGraphicsQuality(preset: GraphicsQualityPreset, persist = true): void {
    // Coalesce overlapping transitions cleanly if called mid-frame
    if (this.inRenderTick) {
      this.pendingQualityPreset = { preset, persist };
      return;
    }
    if (preset === this.graphicsQuality) return;
    this.applyQualityNow(preset, persist);
  }

  private applyQualityNow(preset: GraphicsQualityPreset, persist: boolean): void {
    if (preset === this.graphicsQuality) return;
    this.graphicsQuality = preset;
    this.qualityProfile = GRAPHICS_QUALITY_PROFILES[preset];
    this.dynamicRenderScale = this.qualityProfile.baseRenderScale;
    this.drsOverBudgetTime = 0;
    this.drsUnderBudgetTime = 0;
    if (persist) {
      saveGraphicsQuality(preset);
    }
    this.applyGraphicsQualityProfile(this.qualityProfile);
    // Reset stats for the new preset (skip only the transition frame so real frame times stay honest)
    this.drsWarmupFrames = 2;
    this.resetPerformanceStats(1);
    this.callbacks?.onQualityChange?.(preset);
  }

  private applyGraphicsQualityProfile(profile: GraphicsQualityProfile): void {
    const targetPr = this.computeTargetPixelRatio();
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.materials.applyQuality(profile);
    this.terrain.applyQuality(profile);
    this.architecture.applyQuality(profile);
    this.vegetation.applyQuality(profile);
    this.atmosphere.applyQuality(profile, targetPr, height);
    this.blueFlames.applyQuality(profile, targetPr);
    this.lighting.applyQuality(profile);
    this.enemies.applyQuality(profile);
    this.boss.applyQuality(profile);
    this.magic.applyQuality(profile);
    const vfxScale = profile.id === 'low' ? 0.65 : profile.id === 'medium' ? 0.9 : 1.0;
    this.playerController.setVfxQualityScale(vfxScale);
    this.character.setHeroRimStrength(profile.heroRimStrength);

    // Shadow update cadence: keep autoUpdate off when interval > 1 (same-frame sync in tick())
    this.shadowFrameCounter = 0;
    this.renderer.shadowMap.autoUpdate = profile.shadowUpdateInterval <= 1;
    if (!this.isWebGlContextLost && !this.renderer.getContext().isContextLost()) {
      this.renderer.shadowMap.needsUpdate = true;
      const prChanged = Math.abs(targetPr - this.lastPixelRatio) > 0.005;
      const sizeChanged = width > 0 && height > 0 && (width !== this.lastResizeW || height !== this.lastResizeH);
      if (prChanged) {
        this.lastPixelRatio = targetPr;
        this.renderer.setPixelRatio(targetPr);
      }
      if (sizeChanged) {
        this.lastResizeW = width;
        this.lastResizeH = height;
        this.renderer.setSize(width, height);
      }
    }
  }

  public setCameraMode(mode: CameraMode, options?: { syncCamera?: boolean }): void {
    const prevMode = this.cameraMode;
    this.cameraMode = mode;

    // Clear any active inspection cleanly when switching modes
    if (this.inspectingPoi) {
      this.inspectingPoi = null;
      this.playerController.setInspectingPoi(null);
      this.thirdPersonCamera.setInspectingPoi(null);
    }

    if (mode === 'player') {
      this.cameraController.setMode('player');
      this.playerController.setActive(true);
      this.thirdPersonCamera.setActive(
        true,
        this.playerController.position,
        this.playerController.yaw
      );
      this.renderer.domElement.style.cursor = 'grab';
      this.nearbyPoiId = null;
      this.emitDiscoveryState();
    } else if (mode === 'freefly') {
      this.playerController.setActive(false);
      this.thirdPersonCamera.setActive(false);
      this.lockOnSystem.clearLock();
      const syncFromCam = options?.syncCamera ?? prevMode === 'player';
      this.cameraController.setMode('freefly', syncFromCam);
      this.renderer.domElement.style.cursor = 'grab';
      this.promptPoiId = null;
    } else {
      // Title Screen mode
      this.playerController.setActive(false);
      this.thirdPersonCamera.setActive(false);
      this.lockOnSystem.clearLock();
      this.playerController.resetToCourtyardStart();
      this.boss.resetBoss(false);
      this.blueFlames.setBossIntensity(0);
      this.levelProgression.reset(true);
      this.cameraController.setMode('title');
      this.renderer.domElement.style.cursor = 'default';
      this.nearbyPoiId = null;
      this.promptPoiId = null;
      this.activeToastPoi = null;
      this.toastRemaining = 0;
      this.emitDiscoveryState();
    }

    this.emitInteractionState(true);
    this.callbacks?.onModeChange?.(mode);
  }

  /**
   * Pauses simulation and rendering cleanly while full-screen opaque overlays (such as
   * Level Select) cover the viewport, preventing wasted Intel iGPU/CPU work.
   */
  public setRenderPaused(paused: boolean): void {
    if (this.isDisposed || this.isRenderPaused === paused) return;
    this.isRenderPaused = paused;
    if (paused) {
      this.stopLoop();
    } else if (!this.isTabHidden && !this.isWebGlContextLost) {
      this.lastTimestamp = 0;
      this.skipStatFrames = Math.max(this.skipStatFrames, 1);
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.startLoop();
    }
  }

  /**
   * Registers courtyard stone guardian statues & ancient pillars as diegetic
   * Phase 4 lock-on practice anchors. Future Phase 5 enemies plug directly into
   * `registerLockOnTarget` / `unregisterLockOnTarget`.
   */
  private registerShrinePracticeLockTargets(): void {
    const anchors: Array<{ id: string; label: string; x: number; z: number; h: number }> = [
      { id: 'anchor-pillar-nw', label: 'West Guardian Pillar', x: -7.6, z: -11.4, h: 1.55 },
      { id: 'anchor-stele-ne', label: 'Sealed Boundary Stele', x: 7.4, z: -12.8, h: 1.35 },
      { id: 'anchor-blade-w', label: 'Sunken Blade Cairn', x: -14.6, z: -1.6, h: 1.25 },
      { id: 'anchor-lantern-e', label: 'East Courtyard Lantern', x: 10.6, z: 2.2, h: 1.45 },
    ];
    for (const a of anchors) {
      this.lockOnSystem.registerTarget({
        id: a.id,
        label: a.label,
        position: new THREE.Vector3(a.x, groundHeightAt(a.x, a.z), a.z),
        heightOffset: a.h,
        category: 'practice',
        active: true,
      });
    }
  }

  public registerLockOnTarget(target: LockOnTarget): void {
    this.lockOnSystem.registerTarget(target);
  }

  public unregisterLockOnTarget(id: string): void {
    this.lockOnSystem.unregisterTarget(id);
    this.emitInteractionState();
  }

  public toggleCombatStance(): void {
    if (this.cameraMode !== 'player') return;
    this.playerController.toggleCombatStance();
  }

  public triggerLightCombo(): void {
    if (this.cameraMode !== 'player') return;
    this.playerController.triggerLightCombo();
  }

  public triggerAttack(kind: DirectAttackKind): void {
    if (this.cameraMode !== 'player') return;
    this.playerController.triggerAttack(kind);
  }

  public triggerDodge(): void {
    if (this.cameraMode !== 'player') return;
    this.playerController.triggerDodge(this.lockOnSystem.getLockedTarget());
  }

  public toggleLockOn(cycle = true): void {
    if (this.cameraMode !== 'player') return;
    if (this.inspectingPoi) return;
    this.lockOnSystem.toggleOrCycle(
      this.playerController.position,
      this.thirdPersonCamera.getYaw(),
      cycle
    );
    this.emitInteractionState();
  }

  public clearLockOn(): void {
    if (this.lockOnSystem.getLockedTarget()) {
      this.lockOnSystem.clearLock();
      this.emitInteractionState();
    }
  }

  public selectCameraPreset(presetId: string): void {
    // Allow all 5 camera presets to work seamlessly from either Player or Free-Fly mode
    if (this.cameraMode === 'player') {
      this.setCameraMode('freefly', { syncCamera: true });
    }
    this.cameraController.transitionToPreset(presetId);
  }

  public selectCameraPresetByIndex(index: number): void {
    if (index >= 0 && index < CAMERA_PRESETS.length) {
      this.selectCameraPreset(CAMERA_PRESETS[index].id);
    }
  }

  public restartEncounter(): void {
    this.exitInspection();
    this.lockOnSystem.clearLock();
    this.bossIntroWasActive = false;
    this.playerController.setBenchmarkMoveOverride(null);
    this.playerController.resetToCourtyardStart(false);
    this.boss.resetBoss(false);
    this.magic.reset();
    this.character.setSoulFlameBoost(0);
    this.blueFlames.setBossIntensity(0);
    this.levelProgression.reset(true);
    if (this.cameraMode === 'player') {
      this.thirdPersonCamera.snapBehindPlayer(
        this.playerController.position,
        this.playerController.yaw
      );
    }
    this.emitInteractionState(true);
  }

  /** Unlocks the North Gate cleanly and launches The Skeletal King encounter at Boss Approach. */
  public startBossEncounter(skipIntro = false): void {
    this.exitInspection();
    this.lockOnSystem.clearLock();
    if (this.cameraMode !== 'player') {
      this.setCameraMode('player');
    }
    this.enemies.resetAll(true);
    this.levelProgression.unlockGateForBossEncounter();
    this.playerController.setBenchmarkMoveOverride(null);
    this.playerController.setBenchmarkPose(0, -10.4, Math.PI);
    this.thirdPersonCamera.snapBehindPlayer(
      this.playerController.position,
      this.playerController.yaw
    );
    this.blueFlames.setBossIntensity(0.45);
    if (skipIntro) {
      this.boss.startImmediateBattle();
      this.lockOnSystem.toggleOrCycle(
        this.playerController.position,
        this.thirdPersonCamera.getYaw(),
        false
      );
    } else {
      this.boss.startIntro();
    }
    this.emitInteractionState(true);
  }

  public skipBossIntro(): boolean {
    const skipped = this.boss.skipIntro();
    if (skipped) {
      this.playerController.setBenchmarkMoveOverride(null);
      this.bossIntroWasActive = false;
      this.emitInteractionState(true);
    }
    return skipped;
  }

  public restartBossEncounter(): void {
    this.exitInspection();
    this.lockOnSystem.clearLock();
    this.bossIntroWasActive = false;
    this.playerController.setBenchmarkMoveOverride(null);
    if (this.cameraMode !== 'player') {
      this.setCameraMode('player');
    }
    this.enemies.resetAll(true);
    this.levelProgression.unlockGateForBossEncounter();
    this.playerController.setBenchmarkPose(0, -10.4, Math.PI);
    this.thirdPersonCamera.snapBehindPlayer(
      this.playerController.position,
      this.playerController.yaw
    );
    this.blueFlames.setBossIntensity(0.45);
    this.magic.reset();
    this.character.setSoulFlameBoost(0);
    this.boss.startImmediateBattle();
    this.lockOnSystem.toggleOrCycle(
      this.playerController.position,
      this.thirdPersonCamera.getYaw(),
      false
    );
    this.emitInteractionState(true);
  }

  /** Casts one of the equipped Elemental Magic abilities in Player mode. */
  public castMagicAbility(id: MagicAbilityId): boolean {
    if (this.cameraMode !== 'player' || this.playerController.isPlayerDead() || this.inspectingPoi) {
      return false;
    }
    if (this.boss.getStatus() === 'intro') return false;
    const locked = this.lockOnSystem.getLockedTarget();
    const ok = this.magic.castAbility(
      id,
      this.playerController.position,
      this.playerController.yaw,
      this.thirdPersonCamera.getYaw(),
      locked ? locked.position : null
    );
    if (ok) {
      this.emitInteractionState(true);
    }
    return ok;
  }

  public setAutoRespawnTestMode(enabled: boolean): void {
    this.enemies.setAutoRespawnTestMode(enabled);
    this.emitInteractionState();
  }

  public resetView(): void {
    if (this.cameraMode === 'player') {
      this.restartEncounter();
    } else {
      this.selectCameraPreset('vista');
    }
  }

  public getPointsOfInterest(): readonly PointOfInterest[] {
    return this.storytelling.pointsOfInterest;
  }

  public focusPointOfInterest(poiId: string): void {
    const poi = this.storytelling.pointsOfInterest.find((p) => p.id === poiId);
    if (!poi) return;

    if (this.cameraMode === 'player') {
      this.exitInspection();
      this.playerController.moveToVantage(poi.viewPosition, poi.viewLookAt);
      this.thirdPersonCamera.snapBehindPlayer(
        this.playerController.position,
        this.playerController.yaw
      );
      this.enterInspection(poi);
    } else {
      this.cameraController.transitionToView(poi.viewPosition, poi.viewLookAt);
    }
  }

  /** Contextual relic interaction triggered by E or clicking the interaction prompt. */
  public triggerContextualInteraction(): boolean {
    if (this.cameraMode !== 'player') return false;

    if (this.inspectingPoi) {
      this.exitInspection();
      return true;
    }

    if (!this.promptPoiId) return false;
    const poi = this.storytelling.pointsOfInterest.find((p) => p.id === this.promptPoiId);
    if (!poi) return false;

    this.enterInspection(poi);
    return true;
  }

  public exitInspection(): void {
    if (!this.inspectingPoi) return;
    this.inspectingPoi = null;
    this.playerController.setInspectingPoi(null);
    this.thirdPersonCamera.setInspectingPoi(null);
    this.emitInteractionState();
  }

  private enterInspection(poi: PointOfInterest): void {
    this.inspectingPoi = poi;
    this.playerController.setInspectingPoi(poi);
    this.thirdPersonCamera.setInspectingPoi(poi);

    if (!this.discoveredPoiIds.has(poi.id)) {
      this.discoveredPoiIds.add(poi.id);
      this.storytelling.setDiscoveredIds(this.discoveredPoiIds);
      this.activeToastPoi = poi;
      this.toastRemaining = 5.5;
      this.callbacks?.onNewDiscovery?.(poi);
      this.emitDiscoveryState();
    }
    this.emitInteractionState();
  }

  private emitInteractionState(force = false): void {
    if (!this.playerController || !this.lockOnSystem) return;
    const now = performance.now();
    if (!force && now - this.lastInteractionEmitAt < 75) {
      this.interactionEmitPending = true;
      return;
    }
    this.interactionEmitPending = false;
    this.lastInteractionEmitAt = now;

    const pois = this.storytelling.pointsOfInterest;
    const promptPoi =
      this.cameraMode === 'player' && !this.inspectingPoi && this.promptPoiId
        ? pois.find((p) => p.id === this.promptPoiId) ?? null
        : null;
    const lockedTarget = this.lockOnSystem.getLockedTarget();
    const encounter = this.enemies
      ? this.enemies.getEncounterSnapshot(this.playerController.isPlayerDead())
      : undefined;
    const combat = this.playerController.getCombatSnapshot(
      lockedTarget ? lockedTarget.label : null,
      encounter
    );
    const level = this.levelProgression.getSnapshot();
    const boss = this.boss.getSnapshot();
    const magic = this.magic.getSnapshot();
    const promptDiscovered = promptPoi ? this.discoveredPoiIds.has(promptPoi.id) : false;
    const isWalkToggle = this.playerController.isWalkToggled();

    // Format magic slots inline without allocating temporary mapped arrays
    const s0 = magic.slots[0];
    const s1 = magic.slots[1];
    const s2 = magic.slots[2];
    const magicSlotSig =
      (s0 ? `${Math.ceil(s0.cooldownRemaining * 10)}:${s0.canCast ? 1 : 0}` : '') +
      ',' +
      (s1 ? `${Math.ceil(s1.cooldownRemaining * 10)}:${s1.canCast ? 1 : 0}` : '') +
      ',' +
      (s2 ? `${Math.ceil(s2.cooldownRemaining * 10)}:${s2.canCast ? 1 : 0}` : '');

    // Diff strictly HUD-visible fields so internal animation/swing transitions never trigger React re-renders
    const def = combat.defense;
    const sig = [
      promptPoi ? promptPoi.id : '',
      promptDiscovered ? 1 : 0,
      this.inspectingPoi ? this.inspectingPoi.id : '',
      isWalkToggle ? 1 : 0,
      combat.inCombatStance ? 1 : 0,
      combat.lockedTargetLabel ?? '',
      combat.vitality.hp,
      combat.vitality.isDead ? 1 : 0,
      combat.vitality.hitCounter,
      def.isGuarding ? 1 : 0,
      def.isGuardBroken ? 1 : 0,
      def.guardStamina === def.guardMaxStamina ? 1 : 0,
      def.guardStamina <= 0 ? 1 : 0,
      Math.round(def.guardStamina / 4),
      def.parryCounter,
      def.parryCounterWindow > 0 ? 1 : 0,
      def.shadowDashCooldown > 0 ? Math.ceil(def.shadowDashCooldown * 10) : 0,
      def.isShadowDashing ? 1 : 0,
      combat.encounter.status,
      combat.encounter.aliveEnemies,
      combat.encounter.autoRespawnTestMode ? 1 : 0,
      level.areaId,
      level.objectiveText,
      level.encounter1Status,
      level.encounter2Status,
      level.activeEncounterAlive,
      level.gateUnlocked ? 1 : 0,
      level.levelCompleted ? 1 : 0,
      level.bannerEvent ? level.bannerEvent.id : 0,
      boss.status,
      boss.phase,
      Math.ceil(boss.hp),
      boss.mounted ? 1 : 0,
      boss.isStaggered ? 1 : 0,
      boss.activeAttackLabel ?? '',
      boss.bannerText ?? '',
      magic.energy,
      magic.soulFlameActive ? Math.ceil(magic.soulFlameRemaining * 10) : 0,
      magic.insufficientFlashTimer > 0 ? 1 : 0,
      magicSlotSig,
    ].join('|');

    if (!force && sig === this.lastInteractionSignature) {
      return;
    }
    this.lastInteractionSignature = sig;

    this.callbacks?.onInteractionUpdate?.({
      promptPoi,
      promptDiscovered,
      inspectingPoi: this.inspectingPoi,
      isWalkToggle,
      combat,
      level,
      boss,
      magic,
    });
  }

  private emitDiscoveryState(): void {
    const pois = this.storytelling.pointsOfInterest;
    const nearbyPoi = this.nearbyPoiId
      ? pois.find((p) => p.id === this.nearbyPoiId) ?? null
      : null;
    this.callbacks?.onDiscoveryUpdate?.({
      discoveredIds: Array.from(this.discoveredPoiIds),
      nearbyPoi,
      activeToastPoi: this.activeToastPoi,
      totalCount: pois.length,
    });
  }

  private updateDiscoveryProximity(dt: number): void {
    const pois = this.storytelling.pointsOfInterest;

    if (this.toastRemaining > 0) {
      this.toastRemaining -= dt;
      if (this.toastRemaining <= 0 && this.activeToastPoi) {
        this.activeToastPoi = null;
        this.emitDiscoveryState();
      }
    }

    if (this.cameraMode === 'player') {
      const pPos = this.playerController.position;
      let closestPoi: PointOfInterest | null = null;
      let closestDistSq = Infinity;
      const interactRadius = 4.35;
      const interactRadiusSq = interactRadius * interactRadius;

      for (let i = 0; i < pois.length; i++) {
        const poi = pois[i];
        const dx = pPos.x - poi.position.x;
        const dz = pPos.z - poi.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq <= interactRadiusSq && distSq < closestDistSq) {
          closestDistSq = distSq;
          closestPoi = poi;
        }
      }

      const nextPromptId = closestPoi ? closestPoi.id : null;
      if (nextPromptId !== this.promptPoiId) {
        this.promptPoiId = nextPromptId;
        this.emitInteractionState();
      }
      return;
    }

    if (this.cameraMode !== 'freefly') return;
    const camPos = this.camera.position;

    let closestPoi: PointOfInterest | null = null;
    let closestDistSq = Infinity;

    for (let i = 0; i < pois.length; i++) {
      const poi = pois[i];
      const distSq = camPos.distanceToSquared(poi.position);
      const rSq = poi.discoveryRadius * poi.discoveryRadius;
      if (distSq <= rSq && distSq < closestDistSq) {
        closestDistSq = distSq;
        closestPoi = poi;
      }
    }

    let stateChanged = false;
    const nextNearbyId = closestPoi ? closestPoi.id : null;
    if (nextNearbyId !== this.nearbyPoiId) {
      this.nearbyPoiId = nextNearbyId;
      stateChanged = true;
    }

    if (closestPoi && !this.discoveredPoiIds.has(closestPoi.id)) {
      this.discoveredPoiIds.add(closestPoi.id);
      this.storytelling.setDiscoveredIds(this.discoveredPoiIds);
      this.activeToastPoi = closestPoi;
      this.toastRemaining = 6.5;
      this.callbacks?.onNewDiscovery?.(closestPoi);
      stateChanged = true;
    }

    if (stateChanged) {
      this.emitDiscoveryState();
    }
  }

  public setFogEnabled(enabled: boolean): void {
    this.atmosphere.setFogEnabled(enabled);
  }

  public setCollisionDebugVisible(visible: boolean): void {
    if (this.collisionDebugGroup) {
      this.collisionDebugGroup.visible = visible;
    }
  }

  public setStatsEnabled(enabled: boolean): void {
    this.statsEnabled = enabled;
    this.resetPerformanceStats();
    if (enabled) {
      this.emitPerformanceStats();
    }
  }

  /**
   * Stores permanent campaign progression for future level scaling without mutating
   * Level 1 baseline player vitality, stamina, or spell energy.
   */
  public applyPermanentProgression(progression: PermanentPlayerProgression): void {
    this.permanentProgression = {
      unlockedAbilities: [...progression.unlockedAbilities],
      maxHpBonus: progression.maxHpBonus,
      maxSoulEnergyBonus: progression.maxSoulEnergyBonus,
      weaponUpgrades: [...progression.weaponUpgrades],
      unlockedRelicCount: progression.unlockedRelicCount,
    };
  }

  public getPermanentProgression(): PermanentPlayerProgression | null {
    return this.permanentProgression
      ? {
          ...this.permanentProgression,
          unlockedAbilities: [...this.permanentProgression.unlockedAbilities],
          weaponUpgrades: [...this.permanentProgression.weaponUpgrades],
        }
      : null;
  }

  /** Resets rolling FPS, frame-time average, and worst-spike counters cleanly. */
  public resetPerformanceStats(skipFrames = 1): void {
    this.statsFrameCount = 0;
    this.statsAccumTime = 0;
    this.statsWorstWindowTime = 0;
    this.statsWorstFrameMs = 0;
    this.statsCurrentWindowWorstMs = 0;
    this.lastFps = 0;
    this.lastAvgFrameMs = 0;
    this.lastFrameMs = 0;
    this.lastInstantFps = 0;
    this.skipStatFrames = Math.max(this.skipStatFrames, skipFrames);
    if (this.statsEnabled || this.statsListeners.size > 0) {
      this.emitPerformanceStats();
    }
  }

  /** Subscribes direct DOM-ref performance listeners without triggering React state re-renders. */
  public subscribeStats(listener: (snapshot: WorldSnapshot) => void): () => void {
    this.statsListeners.add(listener);
    listener(this.getPerformanceSnapshot());
    return () => {
      this.statsListeners.delete(listener);
    };
  }

  private emitPerformanceStats(): void {
    const snap = this.getPerformanceSnapshot();
    this.callbacks?.onStatsUpdate?.(snap);
    this.statsListeners.forEach((fn) => fn(snap));
  }

  // --- Phase 2 Gameplay & Navigation Integration Hooks ---

  public getGroundHeight(x: number, z: number): number {
    return walkableSurfaceHeightAt(x, z);
  }

  public getCollisionVolumes(): readonly CollisionVolume[] {
    return this.colliders;
  }

  public getArenaBounds(): ArenaBounds {
    return ARENA_BOUNDS;
  }

  public getPerformanceSnapshot(): WorldSnapshot {
    const activeParticles =
      this.character.getActiveParticleCount() +
      this.enemies.getActiveParticleCount() +
      this.boss.getActiveParticleCount() +
      this.magic.getActiveParticleCount() +
      this.levelProgression.getActiveParticleCount() +
      this.blueFlames.getActiveParticleCount() +
      this.blueFlames.getActiveWispCount();
    const s = this.statsSnapshot;
    s.fps = this.lastFps;
    s.frameTimeMs = this.lastAvgFrameMs;
    s.latestFps = this.lastInstantFps;
    s.latestFrameTimeMs = this.lastFrameMs;
    s.worstFrameTimeMs = Math.max(this.statsWorstFrameMs, this.statsCurrentWindowWorstMs);
    s.activeEnemies = this.enemies.getActiveAliveCount() + (this.boss.isActiveOrIntro() ? 1 : 0);
    s.activeParticles = activeParticles;
    s.drawCalls = this.renderer.info.render.calls;
    s.triangles = this.renderer.info.render.triangles;
    s.geometries = this.renderer.info.memory.geometries;
    s.textures = this.renderer.info.memory.textures;
    s.collisionCount = this.colliders.length;
    s.pixelRatio = Number(this.renderer.getPixelRatio().toFixed(2));
    s.renderScale = Number((this.isSoftwareGl ? 1 : this.dynamicRenderScale).toFixed(2));
    s.canvasWidth = this.renderer.domElement.width;
    s.canvasHeight = this.renderer.domElement.height;
    s.graphicsQuality = this.graphicsQuality;
    s.rendererName = this.rendererName;
    s.rawRenderer = this.rawRenderer;
    s.webglVersion = this.webglVersion;
    s.isSoftwareGl = this.isSoftwareGl;
    return s;
  }

  // =========================================================================
  // TEMPORARY INTEL MAC PERFORMANCE TESTING BENCH (NON-DESTRUCTIVE)
  // =========================================================================

  public subscribePerfTest(listener: (state: PerfTestRunnerState) => void): () => void {
    this.perfListeners.add(listener);
    listener(this.getPerfTestState());
    return () => {
      this.perfListeners.delete(listener);
    };
  }

  public getPerfTestState(): PerfTestRunnerState {
    const active = this.perfActiveItem;
    const targetSec = active
      ? this.perfPhase === 'warmup'
        ? active.scenario.warmupSec
        : this.perfDurationOverrideSec ?? active.scenario.measureSec
      : 1;
    const liveAvgFps =
      this.perfSampleWallSec > 0 ? this.perfSampleFrames / this.perfSampleWallSec : 0;
    const liveAvgFrameMs =
      this.perfSampleFrames > 0 ? (this.perfSampleWallSec * 1000) / this.perfSampleFrames : 0;

    return {
      running: this.perfPhase !== 'idle',
      phase: this.perfPhase,
      activeScenarioId: active ? active.scenario.id : null,
      activeScenarioLabel: active ? active.scenario.label : '',
      activePreset: active ? active.preset : this.graphicsQuality,
      queueRemaining: this.perfQueue.length + (active ? 1 : 0),
      queueTotal: this.perfQueueTotal,
      progress: active ? Math.min(1, this.perfPhaseWallElapsed / Math.max(0.1, targetSec)) : 0,
      liveFrames: this.perfSampleFrames,
      liveAvgFps: Number(liveAvgFps.toFixed(1)),
      liveAvgFrameMs: Number(liveAvgFrameMs.toFixed(1)),
      liveWorstFrameMs: Number(this.perfSampleWorstMs.toFixed(1)),
      results: [...this.perfResults],
    };
  }

  private emitPerfTestState(): void {
    if (this.perfListeners.size === 0) return;
    const state = this.getPerfTestState();
    this.perfListeners.forEach((fn) => fn(state));
  }

  public clearPerfTestResults(): void {
    this.perfResults = [];
    this.emitPerfTestState();
  }

  public startPerfTest(
    scenarioIds: readonly PerfTestScenarioId[],
    presets: readonly GraphicsQualityPreset[],
    durationOverrideSec: number | null = null
  ): void {
    this.stopPerfTest(false);
    const queue: Array<{ scenario: PerfTestScenarioDef; preset: GraphicsQualityPreset }> = [];
    for (const preset of presets) {
      for (const id of scenarioIds) {
        const scenario = PERF_TEST_SCENARIOS.find((s) => s.id === id);
        if (scenario) queue.push({ scenario, preset });
      }
    }
    if (queue.length === 0) return;

    this.perfPrevQuality = this.graphicsQuality;
    this.perfQueue = queue;
    this.perfQueueTotal = queue.length;
    this.perfDurationOverrideSec = durationOverrideSec;
    if (this.cameraMode !== 'player') {
      this.setCameraMode('player');
    }
    this.advancePerfTestQueue();
  }

  public stopPerfTest(restorePlayState = true): void {
    this.perfQueue = [];
    this.perfActiveItem = null;
    this.perfPhase = 'idle';
    this.perfPhaseWallElapsed = 0;
    this.playerController.setBenchmarkMoveOverride(null);
    this.playerController.setGuardHeld(false, false);
    this.enemies.setMaxSimultaneousAttackersOverride(null);

    if (restorePlayState) {
      if (this.perfPrevQuality && this.perfPrevQuality !== this.graphicsQuality) {
        this.setGraphicsQuality(this.perfPrevQuality, false);
      }
      this.perfPrevQuality = null;
      this.restartEncounter();
    }
    this.emitPerfTestState();
  }

  private advancePerfTestQueue(): void {
    const next = this.perfQueue.shift() ?? null;
    if (!next) {
      this.stopPerfTest(true);
      return;
    }

    this.perfActiveItem = next;
    if (next.preset !== this.graphicsQuality) {
      this.setGraphicsQuality(next.preset, false);
    }

    this.perfPhase = 'warmup';
    this.perfPhaseWallElapsed = 0;
    this.perfActionTimer = 0;
    this.perfStepIdx = 0;
    this.resetPerfScenarioAccumulators();
    this.setupBenchmarkScenario(next.scenario.id);
    this.emitPerfTestState();
  }

  private resetPerfScenarioAccumulators(): void {
    this.perfSampleFrames = 0;
    this.perfSampleWallSec = 0;
    this.perfSampleWorstMs = 0;
    this.perfSampleMinFps = Infinity;
    this.perfSampleDrawsSum = 0;
    this.perfSampleTrisSum = 0;
    this.perfSampleParticlesSum = 0;
    this.perfSampleEnemiesMax = 0;
    this.perfSampleGeometries = 0;
    this.perfSampleTextures = 0;
    this.perfUiEmitTimer = 0;
  }

  private setupBenchmarkScenario(id: PerfTestScenarioId): void {
    this.exitInspection();
    this.lockOnSystem.clearLock();
    this.bossIntroWasActive = false;
    this.playerController.setBenchmarkMoveOverride(null);
    this.playerController.setGuardHeld(false, false);
    this.enemies.setMaxSimultaneousAttackersOverride(null);
    this.boss.resetBoss(false);
    this.magic.reset();
    this.character.setSoulFlameBoost(0);
    this.blueFlames.setBossIntensity(0);
    this.levelProgression.reset(true);

    switch (id) {
      case 'courtyard_idle':
        this.playerController.setBenchmarkPose(0, 6.2, Math.PI);
        break;
      case 'walk_sprint':
        this.playerController.setBenchmarkPose(-3.5, 11.8, Math.PI);
        break;
      case 'vegetation_run':
        // West maple grove, bushes & arching grass tufts along western courtyard perimeter
        this.playerController.setBenchmarkPose(-11.4, 13.5, Math.PI);
        break;
      case 'three_enemies_active':
        this.playerController.setBenchmarkPose(0, 3.2, Math.PI);
        this.enemies.activateAllForBenchmark();
        break;
      case 'combat_all_enemies':
        this.playerController.setBenchmarkPose(0, 1.5, Math.PI);
        this.enemies.activateAllForBenchmark();
        this.thirdPersonCamera.snapBehindPlayer(
          this.playerController.position,
          this.playerController.yaw
        );
        this.lockOnSystem.toggleOrCycle(
          this.playerController.position,
          this.thirdPersonCamera.getYaw(),
          false
        );
        break;
      case 'three_enemies_attacking':
        this.playerController.setBenchmarkPose(0, 2.2, Math.PI);
        this.enemies.activateAllForBenchmark();
        this.enemies.setMaxSimultaneousAttackersOverride(3);
        this.thirdPersonCamera.snapBehindPlayer(
          this.playerController.position,
          this.playerController.yaw
        );
        this.lockOnSystem.toggleOrCycle(
          this.playerController.position,
          this.thirdPersonCamera.getYaw(),
          false
        );
        break;
      case 'sword_attacks_vfx':
        this.playerController.setBenchmarkPose(0, -1.5, Math.PI);
        break;
      case 'guard_parry_dash':
        this.playerController.setBenchmarkPose(0, 1.8, Math.PI);
        this.enemies.activateAllForBenchmark();
        this.thirdPersonCamera.snapBehindPlayer(
          this.playerController.position,
          this.playerController.yaw
        );
        this.lockOnSystem.toggleOrCycle(
          this.playerController.position,
          this.thirdPersonCamera.getYaw(),
          false
        );
        break;
      case 'blue_flames_visible':
        // Faces North Gate crimson braziers, glowing lantern flames, distant Vista altars & Blood Moon
        this.playerController.setBenchmarkPose(-2.0, -15.8, Math.PI + 0.14);
        break;
      case 'magic_combat':
        this.playerController.setBenchmarkPose(0, 2.0, Math.PI);
        this.enemies.activateAllForBenchmark();
        this.thirdPersonCamera.snapBehindPlayer(
          this.playerController.position,
          this.playerController.yaw
        );
        this.lockOnSystem.toggleOrCycle(
          this.playerController.position,
          this.thirdPersonCamera.getYaw(),
          false
        );
        break;
      case 'boss_phase1':
        this.enemies.resetAll(true);
        this.levelProgression.unlockGateForBossEncounter();
        this.playerController.setBenchmarkPose(0, -10.4, Math.PI);
        this.blueFlames.setBossIntensity(0.85);
        this.boss.startImmediateBattle();
        this.thirdPersonCamera.snapBehindPlayer(
          this.playerController.position,
          this.playerController.yaw
        );
        this.lockOnSystem.toggleOrCycle(
          this.playerController.position,
          this.thirdPersonCamera.getYaw(),
          false
        );
        break;
      case 'boss_phase2':
      case 'max_combat_load':
        this.enemies.resetAll(true);
        this.levelProgression.unlockGateForBossEncounter();
        this.playerController.setBenchmarkPose(0, -10.4, Math.PI);
        this.blueFlames.setBossIntensity(1.0);
        this.boss.startImmediatePhase2();
        this.thirdPersonCamera.snapBehindPlayer(
          this.playerController.position,
          this.playerController.yaw
        );
        this.lockOnSystem.toggleOrCycle(
          this.playerController.position,
          this.thirdPersonCamera.getYaw(),
          false
        );
        break;
    }

    this.thirdPersonCamera.snapBehindPlayer(
      this.playerController.position,
      this.playerController.yaw
    );
    this.emitInteractionState(true);
  }

  private driveBenchmarkScenario(dt: number): void {
    if (!this.perfActiveItem) return;
    const id = this.perfActiveItem.scenario.id;
    this.perfActionTimer += dt;

    switch (id) {
      case 'courtyard_idle':
        this.playerController.setBenchmarkMoveOverride(null);
        break;

      case 'walk_sprint': {
        // Alternate 3.5s walking + 4.5s sprinting along curved courtyard loop
        const phase = this.perfStepIdx % 4;
        if (this.perfActionTimer >= 2.2) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
        }
        const isWalk = phase === 0;
        const fwd = phase === 2 ? -0.6 : 1;
        const right = phase % 2 === 0 ? 0.55 : -0.55;
        this.playerController.setBenchmarkMoveOverride({
          forward: fwd,
          right,
          sprint: !isWalk,
          walk: isWalk,
        });
        break;
      }

      case 'vegetation_run': {
        // Loop north-south along x = -11..-14 through maple roots, shrubs, grass tufts & fallen leaves
        if (this.perfActionTimer >= 3.2) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
        }
        const goingNorth = this.perfStepIdx % 2 === 0;
        this.playerController.setBenchmarkMoveOverride({
          forward: goingNorth ? 1 : -1,
          right: goingNorth ? -0.18 : 0.18,
          sprint: true,
          walk: false,
        });
        break;
      }

      case 'three_enemies_active': {
        // Strafe & evade while keeping all 3 Shadow-Oni active in AI pursuit/telegraph
        if (this.enemies.getActiveAliveCount() === 0) {
          this.enemies.activateAllForBenchmark();
        }
        if (this.perfActionTimer >= 1.7) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          if (this.perfStepIdx % 2 === 0) {
            this.playerController.triggerDodge(this.lockOnSystem.getLockedTarget());
          }
        }
        const side = this.perfStepIdx % 2 === 0 ? 1 : -1;
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.35,
          right: side,
          sprint: true,
          walk: false,
        });
        break;
      }

      case 'combat_all_enemies': {
        if (this.enemies.getActiveAliveCount() === 0) {
          this.enemies.activateAllForBenchmark();
        }
        if (!this.lockOnSystem.getLockedTarget()) {
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.65,
          right: this.perfStepIdx % 2 === 0 ? 0.35 : -0.35,
          sprint: false,
          walk: false,
        });
        if (this.perfActionTimer >= 0.44) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const slot = this.perfStepIdx % 6;
          if (slot <= 2) {
            this.playerController.triggerLightCombo();
          } else if (slot === 3) {
            this.playerController.triggerAttack('vertical');
          } else if (slot === 4) {
            this.playerController.triggerAttack('heavy_finisher');
          } else {
            this.playerController.triggerDodge(this.lockOnSystem.getLockedTarget());
          }
        }
        break;
      }

      case 'three_enemies_attacking': {
        // Keep all 3 Shadow-Oni alive & permitted to attack simultaneously for Phase 5 stress profiling
        if (this.enemies.getActiveAliveCount() < 3) {
          this.enemies.activateAllForBenchmark();
        }
        this.enemies.setMaxSimultaneousAttackersOverride(3);
        if (!this.lockOnSystem.getLockedTarget()) {
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.25,
          right: this.perfStepIdx % 2 === 0 ? 0.3 : -0.3,
          sprint: false,
          walk: true,
        });
        if (this.perfActionTimer >= 0.48) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const slot = this.perfStepIdx % 5;
          if (slot === 0) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.setGuardHeld(true, true);
          } else if (slot === 1 || slot === 2) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerLightCombo();
          } else if (slot === 3) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerAttack('heavy_finisher');
          } else {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerShadowDash(
              this.perfStepIdx % 2 === 0 ? 'left' : 'right',
              this.lockOnSystem.getLockedTarget()
            );
          }
        }
        break;
      }

      case 'sword_attacks_vfx': {
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.3,
          right: this.perfStepIdx % 2 === 0 ? 0.2 : -0.2,
          sprint: false,
          walk: false,
        });
        if (this.perfActionTimer >= 0.42) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const moves = [
            () => this.playerController.triggerLightCombo(),
            () => this.playerController.triggerLightCombo(),
            () => this.playerController.triggerLightCombo(),
            () => this.playerController.triggerAttack('heavy_finisher'),
            () => this.playerController.triggerAttack('double_slash'),
            () => this.playerController.triggerAttack('dash_attack'),
            () => this.playerController.triggerAttack('thrust'),
          ];
          moves[this.perfStepIdx % moves.length]();
        }
        break;
      }

      case 'guard_parry_dash': {
        if (this.enemies.getActiveAliveCount() === 0) {
          this.enemies.activateAllForBenchmark();
        }
        if (!this.lockOnSystem.getLockedTarget()) {
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.25,
          right: this.perfStepIdx % 2 === 0 ? 0.45 : -0.45,
          sprint: false,
          walk: true,
        });
        if (this.perfActionTimer >= 0.55) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const cycle = this.perfStepIdx % 5;
          if (cycle === 0 || cycle === 2) {
            // Release then crisp guard press to exercise fresh Parry window + active Guard stance
            this.playerController.setGuardHeld(false, false);
            this.playerController.setGuardHeld(true, true);
          } else if (cycle === 4) {
            this.playerController.setGuardHeld(false, false);
            const dirs = ['left', 'right', 'forward', 'back'] as const;
            this.playerController.triggerShadowDash(
              dirs[Math.floor(this.perfStepIdx / 5) % dirs.length],
              this.lockOnSystem.getLockedTarget()
            );
          }
        }
        break;
      }

      case 'blue_flames_visible': {
        // Gentle lateral sway facing North Shrine Gate, Vista overlooks & crimson spiritual flames
        if (this.perfActionTimer >= 2.5) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0,
          right: this.perfStepIdx % 2 === 0 ? 0.45 : -0.45,
          sprint: false,
          walk: true,
        });
        break;
      }

      case 'magic_combat': {
        // Cast Soul Flame, Crimson Fireball, and Frost Seal sequentially using normal energy & cooldowns
        if (this.enemies.getActiveAliveCount() === 0) {
          this.enemies.activateAllForBenchmark();
        }
        if (!this.lockOnSystem.getLockedTarget()) {
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.35,
          right: this.perfStepIdx % 2 === 0 ? 0.4 : -0.4,
          sprint: false,
          walk: false,
        });
        if (this.perfActionTimer >= 0.55) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const slot = this.perfStepIdx % 5;
          if (slot === 0) {
            this.castMagicAbility('soul_flame');
          } else if (slot === 1) {
            this.castMagicAbility('crimson_fireball');
          } else if (slot === 2) {
            this.castMagicAbility('frost_seal');
          } else if (slot === 3) {
            this.playerController.triggerLightCombo();
          } else {
            this.playerController.triggerDodge(this.lockOnSystem.getLockedTarget());
          }
        }
        break;
      }

      case 'boss_phase1': {
        if (!this.boss.isActiveOrIntro()) {
          this.boss.startImmediateBattle();
        }
        if (!this.lockOnSystem.getLockedTarget()) {
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.5,
          right: this.perfStepIdx % 2 === 0 ? 0.45 : -0.45,
          sprint: false,
          walk: false,
        });
        if (this.perfActionTimer >= 0.55) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const slot = this.perfStepIdx % 5;
          if (slot === 0 || slot === 1) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerLightCombo();
          } else if (slot === 2) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerDodge(this.lockOnSystem.getLockedTarget());
          } else if (slot === 3) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.setGuardHeld(true, true);
          } else {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerAttack('vertical');
          }
        }
        break;
      }

      case 'boss_phase2': {
        if (!this.boss.isActiveOrIntro()) {
          this.boss.startImmediatePhase2();
        }
        if (!this.lockOnSystem.getLockedTarget()) {
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.55,
          right: this.perfStepIdx % 2 === 0 ? -0.45 : 0.45,
          sprint: false,
          walk: false,
        });
        if (this.perfActionTimer >= 0.5) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const slot = this.perfStepIdx % 5;
          if (slot <= 1) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerLightCombo();
          } else if (slot === 2) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerShadowDash(
              this.perfStepIdx % 2 === 0 ? 'left' : 'right',
              this.lockOnSystem.getLockedTarget()
            );
          } else if (slot === 3) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.setGuardHeld(true, true);
          } else {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerAttack('heavy_finisher');
          }
        }
        break;
      }

      case 'max_combat_load': {
        // Skeletal King Phase 2 + sequential Soul Flame / Fireball / Frost Seal + combos under normal energy/cooldowns
        if (!this.boss.isActiveOrIntro()) {
          this.boss.startImmediatePhase2();
        }
        if (!this.lockOnSystem.getLockedTarget()) {
          this.lockOnSystem.toggleOrCycle(
            this.playerController.position,
            this.thirdPersonCamera.getYaw(),
            false
          );
        }
        this.playerController.setBenchmarkMoveOverride({
          forward: 0.55,
          right: this.perfStepIdx % 2 === 0 ? 0.5 : -0.5,
          sprint: false,
          walk: false,
        });
        if (this.perfActionTimer >= 0.45) {
          this.perfActionTimer = 0;
          this.perfStepIdx++;
          const slot = this.perfStepIdx % 7;
          if (slot === 0) {
            this.playerController.setGuardHeld(false, false);
            this.castMagicAbility('soul_flame');
          } else if (slot === 1) {
            this.playerController.setGuardHeld(false, false);
            this.castMagicAbility('crimson_fireball');
          } else if (slot === 2) {
            this.playerController.setGuardHeld(false, false);
            this.castMagicAbility('frost_seal');
          } else if (slot === 3 || slot === 4) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerLightCombo();
          } else if (slot === 5) {
            this.playerController.setGuardHeld(false, false);
            this.playerController.triggerShadowDash(
              this.perfStepIdx % 2 === 0 ? 'left' : 'right',
              this.lockOnSystem.getLockedTarget()
            );
          } else {
            this.playerController.setGuardHeld(false, false);
            this.playerController.setGuardHeld(true, true);
          }
        }
        break;
      }
    }
  }

  private recordPerfBenchmarkFrame(rawDt: number, frameMs: number): void {
    if (!this.perfActiveItem || this.perfPhase === 'idle') return;
    if (this.skipStatFrames > 0 || rawDt > 15.0) return;

    this.perfPhaseWallElapsed += Math.max(rawDt, 0.001);

    if (this.perfPhase === 'warmup') {
      if (this.perfPhaseWallElapsed >= this.perfActiveItem.scenario.warmupSec) {
        this.perfPhase = 'measuring';
        this.perfPhaseWallElapsed = 0;
        this.resetPerfScenarioAccumulators();
        this.emitPerfTestState();
      }
      return;
    }

    // Measuring phase: collect exact frame-by-frame metrics
    const snap = this.getPerformanceSnapshot();
    const instFps = 1000 / Math.max(1, frameMs);
    this.perfSampleFrames++;
    this.perfSampleWallSec += Math.max(rawDt, 0.001);
    if (frameMs > this.perfSampleWorstMs) this.perfSampleWorstMs = frameMs;
    if (instFps < this.perfSampleMinFps) this.perfSampleMinFps = instFps;
    this.perfSampleDrawsSum += snap.drawCalls;
    this.perfSampleTrisSum += snap.triangles;
    this.perfSampleParticlesSum += snap.activeParticles;
    if (snap.activeEnemies > this.perfSampleEnemiesMax) {
      this.perfSampleEnemiesMax = snap.activeEnemies;
    }
    this.perfSampleGeometries = snap.geometries;
    this.perfSampleTextures = snap.textures;

    const targetMeasureSec = this.perfDurationOverrideSec ?? this.perfActiveItem.scenario.measureSec;
    this.perfUiEmitTimer += Math.max(rawDt, 0.001);

    if (this.perfSampleWallSec >= targetMeasureSec) {
      const avgFps = this.perfSampleFrames / Math.max(0.001, this.perfSampleWallSec);
      const avgFrameMs = (this.perfSampleWallSec * 1000) / Math.max(1, this.perfSampleFrames);
      const entry: PerfTestRunResult = {
        id: `${this.perfActiveItem.preset}_${this.perfActiveItem.scenario.id}_${Date.now()}`,
        scenarioId: this.perfActiveItem.scenario.id,
        scenarioLabel: this.perfActiveItem.scenario.label,
        preset: this.perfActiveItem.preset,
        avgFps: Number(avgFps.toFixed(1)),
        avgFrameMs: Number(avgFrameMs.toFixed(1)),
        worstFrameMs: Number(this.perfSampleWorstMs.toFixed(1)),
        minFps: Number((Number.isFinite(this.perfSampleMinFps) ? this.perfSampleMinFps : avgFps).toFixed(1)),
        drawCalls: Math.round(this.perfSampleDrawsSum / Math.max(1, this.perfSampleFrames)),
        triangles: Math.round(this.perfSampleTrisSum / Math.max(1, this.perfSampleFrames)),
        geometries: this.perfSampleGeometries,
        textures: this.perfSampleTextures,
        activeParticles: Math.round(this.perfSampleParticlesSum / Math.max(1, this.perfSampleFrames)),
        activeEnemies: this.perfSampleEnemiesMax,
        pixelRatio: snap.pixelRatio,
        renderScale: snap.renderScale,
        canvasWidth: snap.canvasWidth,
        canvasHeight: snap.canvasHeight,
        sampleFrames: this.perfSampleFrames,
        measuredSec: Number(this.perfSampleWallSec.toFixed(2)),
        rendererName: snap.rendererName,
        rawRenderer: snap.rawRenderer,
        webglVersion: snap.webglVersion,
        isSoftwareGl: snap.isSoftwareGl,
        timestampIso: new Date().toISOString(),
      };
      // Replace any earlier result for the same (preset, scenarioId) pair so tables stay clean & comparable
      const existingIdx = this.perfResults.findIndex(
        (r) => r.preset === entry.preset && r.scenarioId === entry.scenarioId
      );
      if (existingIdx !== -1) {
        this.perfResults[existingIdx] = entry;
      } else {
        this.perfResults.push(entry);
      }
      this.advancePerfTestQueue();
      return;
    }

    if (this.perfUiEmitTimer >= 0.25) {
      this.perfUiEmitTimer = 0;
      this.emitPerfTestState();
    }
  }

  private buildCollisionDebugGroup(): THREE.Group {
    const debugGroup = new THREE.Group();
    debugGroup.name = 'Phase2CollisionNavDebug';

    const wireMat = new THREE.LineBasicMaterial({
      color: 0xd94b5b,
      transparent: true,
      opacity: 0.72,
    });
    const arenaRingMat = new THREE.LineBasicMaterial({
      color: 0xe69f48,
      transparent: true,
      opacity: 0.8,
    });

    const ringPts: THREE.Vector3[] = [];
    const segs = 48;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      ringPts.push(
        new THREE.Vector3(
          ARENA_BOUNDS.centralPlazaCenter.x + Math.cos(a) * ARENA_BOUNDS.centralPlazaRadius,
          0.18,
          ARENA_BOUNDS.centralPlazaCenter.z + Math.sin(a) * ARENA_BOUNDS.centralPlazaRadius
        )
      );
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    debugGroup.add(new THREE.Line(ringGeo, arenaRingMat));

    for (const c of this.colliders) {
      let baseGeo: THREE.BufferGeometry;
      if (c.kind === 'box') {
        baseGeo = new THREE.BoxGeometry(
          c.halfExtents.x * 2,
          c.halfExtents.y * 2,
          c.halfExtents.z * 2
        );
      } else {
        baseGeo = new THREE.CylinderGeometry(c.radius, c.radius, c.height, 12);
      }
      const edges = new THREE.EdgesGeometry(baseGeo);
      baseGeo.dispose();
      const lines = new THREE.LineSegments(edges, wireMat);
      lines.position.copy(c.center);
      if (c.kind === 'box' && c.rotationY) {
        lines.rotation.y = c.rotationY;
      }
      debugGroup.add(lines);
    }

    return debugGroup;
  }

  private handleResize = () => {
    if (this.isDisposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (width <= 0 || height <= 0) return;

    const targetPr = this.computeTargetPixelRatio();
    if (width === this.lastResizeW && height === this.lastResizeH && targetPr === this.lastPixelRatio) {
      return;
    }
    this.lastResizeW = width;
    this.lastResizeH = height;
    this.lastPixelRatio = targetPr;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(targetPr);
    this.renderer.setSize(width, height);
    this.atmosphere.syncPointScale(height, targetPr);
  };

  /**
   * Pauses rendering and simulation completely when the browser tab is hidden so
   * laptop GPUs and fans stay quiet in background tabs, and prevents huge multi-second
   * resume deltas from distorting frame-time spike telemetry.
   */
  private handleVisibilityChange = () => {
    if (this.isDisposed) return;
    if (document.hidden) {
      this.isTabHidden = true;
      this.stopLoop();
    } else if (this.isTabHidden) {
      this.isTabHidden = false;
      this.skipStatFrames = Math.max(this.skipStatFrames, 1);
      this.lastTimestamp = 0;
      if (!this.isRenderPaused && !this.isWebGlContextLost && !this.renderer.getContext().isContextLost()) {
        this.renderer.shadowMap.needsUpdate = true;
        this.startLoop();
      }
    }
  };

  /**
   * Conservative dynamic resolution scaling with wide hysteresis:
   * - Steps down slowly only after 4.0s continuously over 26ms frame time.
   * - Steps back up slowly only after 8.0s continuously under 14ms frame time.
   * - Active on all presets where minDynamicScale < baseRenderScale (including HIGH floor 0.75).
   */
  private updateDynamicResolution(frameMs: number, sampleSec: number): void {
    if (this.isSoftwareGl) return;
    const minScale = this.qualityProfile.minDynamicScale;
    const maxScale = this.qualityProfile.baseRenderScale;
    if (minScale >= maxScale) return;

    this.drsSmoothedMs = this.drsSmoothedMs * 0.92 + Math.min(frameMs, 60) * 0.08;

    if (this.drsSmoothedMs > 26.0 && this.dynamicRenderScale > minScale + 0.005) {
      this.drsOverBudgetTime += sampleSec;
      this.drsUnderBudgetTime = 0;
      if (this.drsOverBudgetTime >= 4.0) {
        this.drsOverBudgetTime = 0;
        const nextScale = Math.max(minScale, Number((this.dynamicRenderScale - 0.08).toFixed(2)));
        if (Math.abs(nextScale - this.dynamicRenderScale) > 0.005) {
          this.dynamicRenderScale = nextScale;
          const targetPr = this.computeTargetPixelRatio();
          if (Math.abs(targetPr - this.lastPixelRatio) > 0.005) {
            this.lastPixelRatio = targetPr;
            this.renderer.setPixelRatio(targetPr);
            this.atmosphere.syncPointScale(this.lastResizeH || window.innerHeight, targetPr);
          }
        }
      }
    } else if (this.drsSmoothedMs < 14.0 && this.dynamicRenderScale < maxScale - 0.005) {
      this.drsUnderBudgetTime += sampleSec;
      this.drsOverBudgetTime = 0;
      if (this.drsUnderBudgetTime >= 8.0) {
        this.drsUnderBudgetTime = 0;
        const nextScale = Math.min(maxScale, Number((this.dynamicRenderScale + 0.06).toFixed(2)));
        if (Math.abs(nextScale - this.dynamicRenderScale) > 0.005) {
          this.dynamicRenderScale = nextScale;
          const targetPr = this.computeTargetPixelRatio();
          if (Math.abs(targetPr - this.lastPixelRatio) > 0.005) {
            this.lastPixelRatio = targetPr;
            this.renderer.setPixelRatio(targetPr);
            this.atmosphere.syncPointScale(this.lastResizeH || window.innerHeight, targetPr);
          }
        }
      }
    } else {
      this.drsOverBudgetTime = Math.max(0, this.drsOverBudgetTime - sampleSec * 0.5);
      this.drsUnderBudgetTime = Math.max(0, this.drsUnderBudgetTime - sampleSec * 0.5);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || gl.isContextLost() || this.isWebGlContextLost || this.isTabHidden) {
      return;
    }
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.isDisposed || this.isTabHidden || this.isWebGlContextLost || gl.isContextLost()) {
        if (sync && !gl.isContextLost()) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    if (this.isDisposed || this.isTabHidden || this.isRenderPaused || this.isWebGlContextLost) return;
    if (this.renderer.getContext().isContextLost()) {
      this.isWebGlContextLost = true;
      this.callbacks?.onContextLost?.();
      return;
    }
    this.lastTimestamp = performance.now();
    this.skipStatFrames = Math.max(this.skipStatFrames, 1);
    this.tick();
  }

  private stopLoop(): void {
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
  }

  private tick = () => {
    if (this.isDisposed || this.isTabHidden || this.isRenderPaused || this.isWebGlContextLost) return;
    if (this.renderer.getContext().isContextLost()) {
      this.isWebGlContextLost = true;
      this.stopLoop();
      this.callbacks?.onContextLost?.();
      return;
    }

    this.inRenderTick = true;
    const now = performance.now();
    const rawDt = this.lastTimestamp > 0 ? (now - this.lastTimestamp) / 1000 : 1 / 60;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsed += dt;

    if (this.drsWarmupFrames > 0) {
      this.drsWarmupFrames--;
    }

    // Single uniform update animates all maples, bushes, talismans, and arching grass on GPU
    this.materials.windTimeUniform.value = this.elapsed;
    const windGust =
      1.0 +
      Math.sin(this.elapsed * 0.27) * 0.24 +
      Math.sin(this.elapsed * 0.63 + 1.4) * 0.14;
    this.materials.windGustUniform.value = windGust;

    if (this.perfPhase !== 'idle' && this.cameraMode === 'player') {
      this.driveBenchmarkScenario(dt);
    }

    // Update lock-on target tracking, playable character, & active camera controller
    const isPlayerActive = this.cameraMode === 'player';
    let lockedTarget = this.lockOnSystem.getLockedTarget();
    if (isPlayerActive) {
      const lockDropped = this.lockOnSystem.update(
        this.elapsed,
        this.playerController.position,
        this.camera.position,
        true
      );
      if (lockDropped) {
        this.emitInteractionState(true);
      }
      lockedTarget = this.lockOnSystem.getLockedTarget();
    }

    this.playerController.update(
      dt,
      this.elapsed,
      this.thirdPersonCamera.getYaw(),
      windGust,
      this.camera.position,
      lockedTarget
    );

    this.playerController.fillEnemyPlayerQuery(this.enemyPlayerQuery);
    this.enemyPlayerQuery.combatActive = isPlayerActive && !this.inspectingPoi;

    const timeScale = this.playerController.getCombatTimeScale();
    this.enemies.update(
      dt * timeScale,
      this.elapsed,
      this.enemyPlayerQuery,
      this.camera.position
    );

    this.boss.update(dt * timeScale, this.elapsed, this.enemyPlayerQuery);

    if (this.cameraMode !== 'title') {
      this.character.getBladeSegmentWorld(this.magicBladeBase, this.magicBladeTip);
      this.character.setSoulFlameBoost(this.magic.getSoulFlameIntensity());
      this.magic.update({
        dt: dt * timeScale,
        elapsed: this.elapsed,
        playerPos: this.playerController.position,
        playerYaw: this.playerController.yaw,
        cameraYaw: this.thirdPersonCamera.getYaw(),
        cameraPos: this.camera.position,
        weaponDrawn: this.character.isWeaponDrawn(),
        bladeBase: this.magicBladeBase,
        bladeTip: this.magicBladeTip,
        lockedTargetPos: lockedTarget ? lockedTarget.position : null,
        enemies: this.enemies,
        boss: this.boss,
        colliders: this.colliders,
      });

      this.levelProgression.update(
        dt,
        this.elapsed,
        this.playerController.position,
        isPlayerActive && !this.inspectingPoi && !this.playerController.isPlayerDead()
      );
    }

    if (this.interactionEmitPending && now - this.lastInteractionEmitAt >= 75) {
      this.emitInteractionState(false);
    }

    const bossIntroActive =
      isPlayerActive &&
      this.boss.getIntroCameraPose(this.bossIntroEye, this.bossIntroLook);

    if (bossIntroActive && !this.bossIntroWasActive && this.perfPhase === 'idle') {
      this.playerController.setBenchmarkMoveOverride({
        forward: 0,
        right: 0,
        sprint: false,
        walk: false,
      });
    } else if (!bossIntroActive && this.bossIntroWasActive && this.perfPhase === 'idle') {
      this.playerController.setBenchmarkMoveOverride(null);
    }
    const justEnteredIntro = bossIntroActive && !this.bossIntroWasActive;
    this.bossIntroWasActive = bossIntroActive;

    // Shadow update cadence: keep shadow center sync & shadowMap.needsUpdate strictly on the SAME frame
    // to eliminate 1-frame shadow-frustum phase lag. Throttle to every 6 frames when completely idle
    // (player stationary, no active enemies/boss) to cut sustained GPU load and Intel Mac fan noise.
    const isWorldDynamic =
      this.playerController.getHorizontalSpeed() > 0.05 ||
      this.playerController.isBusyInCombat() ||
      this.enemies.hasActiveCombatOrMotion() ||
      this.boss.isActiveOrIntro();
    const effectiveShadowInterval = isWorldDynamic
      ? this.qualityProfile.shadowUpdateInterval
      : Math.max(this.qualityProfile.shadowUpdateInterval, 6);

    let shouldSyncShadow = false;
    if (this.renderer.shadowMap.enabled) {
      if (effectiveShadowInterval <= 1) {
        shouldSyncShadow = true;
      } else {
        this.shadowFrameCounter++;
        if (this.shadowFrameCounter >= effectiveShadowInterval) {
          this.shadowFrameCounter = 0;
          shouldSyncShadow = true;
        }
      }
    }

    if (bossIntroActive) {
      if (justEnteredIntro) {
        this.camera.position.copy(this.bossIntroEye);
      } else {
        const blend = 1 - Math.exp(-dt * 6.5);
        this.camera.position.lerp(this.bossIntroEye, blend);
      }
      this.camera.lookAt(this.bossIntroLook);
      if (shouldSyncShadow) {
        this.lighting.syncShadowCenter(this.boss.position);
      }
      this.lighting.syncHeroFocus(this.boss.position, this.camera.position);
    } else if (isPlayerActive) {
      this.thirdPersonCamera.update(
        dt,
        this.playerController.position,
        lockedTarget,
        this.playerController.getHorizontalSpeed()
      );
      if (shouldSyncShadow) {
        this.lighting.syncShadowCenter(this.playerController.position);
      }
      this.lighting.syncHeroFocus(this.playerController.position, this.camera.position);
    } else {
      this.cameraController.update(dt, this.elapsed);
      if (this.cameraMode === 'title' && shouldSyncShadow) {
        this.lighting.syncShadowCenter(this.playerController.position);
      }
      this.lighting.syncHeroFocus(this.playerController.position, this.camera.position);
    }

    this.updateDiscoveryProximity(dt);
    for (let i = 0; i < this.modules.length; i++) {
      this.modules[i].update?.(dt, this.elapsed);
    }

    if (shouldSyncShadow && this.qualityProfile.shadowUpdateInterval > 1) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    if (this.isWebGlContextLost || this.renderer.getContext().isContextLost()) {
      this.isWebGlContextLost = true;
      this.stopLoop();
      this.callbacks?.onContextLost?.();
      return;
    }
    this.renderer.render(this.scene, this.camera);

    const frameMs = Math.max(rawDt, 0.001) * 1000;
    // Record benchmark frame BEFORE decrementing skipStatFrames so warmup skips preset transition frames cleanly
    this.recordPerfBenchmarkFrame(rawDt, frameMs);

    // Skip only explicit tab-resume / preset-transition frames or multi-second OS suspend pauses (>15s);
    // slow real GPU / SwiftShader frames (e.g. 2-6s) remain visible in Worst spike & FPS telemetry.
    const isResumeOutlier = this.skipStatFrames > 0 || rawDt > 15.0;
    if (this.skipStatFrames > 0) {
      this.skipStatFrames--;
    }

    if (!isResumeOutlier) {
      this.lastFrameMs = frameMs;
      const instFps = 1000 / Math.max(1, frameMs);
      this.lastInstantFps = instFps < 10 ? Number(instFps.toFixed(1)) : Math.round(instFps);

      if (this.drsWarmupFrames <= 0) {
        this.updateDynamicResolution(frameMs, Math.min(rawDt, 0.1));
      }

      // Optional throttled performance telemetry (runs when Stats panel [P] or Perf Bench [F8] is active)
      if (this.statsEnabled || this.statsListeners.size > 0) {
        this.statsFrameCount++;
        this.statsAccumTime += Math.max(rawDt, 0.001);
        this.statsWorstWindowTime += Math.max(rawDt, 0.001);
        if (frameMs > this.statsCurrentWindowWorstMs) {
          this.statsCurrentWindowWorstMs = frameMs;
        }
        if (this.statsWorstWindowTime >= 3.0) {
          this.statsWorstFrameMs = this.statsCurrentWindowWorstMs;
          this.statsCurrentWindowWorstMs = frameMs;
          this.statsWorstWindowTime = 0;
        }
        const isFirstSample = this.lastFps <= 0;
        if (this.statsAccumTime >= 0.3 || isFirstSample) {
          const rawFps = this.statsFrameCount / this.statsAccumTime;
          this.lastFps = rawFps < 10 ? Number(rawFps.toFixed(1)) : Math.round(rawFps);
          this.lastAvgFrameMs = (this.statsAccumTime / this.statsFrameCount) * 1000;
          this.statsFrameCount = 0;
          this.statsAccumTime = 0;
          this.emitPerformanceStats();
        }
      }
    }

    this.inRenderTick = false;
    if (this.pendingQualityPreset) {
      const pending = this.pendingQualityPreset;
      this.pendingQualityPreset = null;
      this.applyQualityNow(pending.preset, pending.persist);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private readonly handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.isWebGlContextLost = true;
    this.stopLoop();
    this.callbacks?.onContextLost?.();
  };

  private readonly handleContextRestored = (): void => {
    if (this.isDisposed) return;
    if (this.renderer.getContext().isContextLost()) return;
    this.isWebGlContextLost = false;
    this.skipStatFrames = Math.max(this.skipStatFrames, 2);
    this.drsWarmupFrames = Math.max(this.drsWarmupFrames, 2);
    this.lighting.rebuildEnvironment();
    this.applyGraphicsQualityProfile(this.qualityProfile);
    this.renderer.shadowMap.needsUpdate = true;
    this.callbacks?.onContextRestored?.();
    if (!this.isTabHidden && !this.isRenderPaused) {
      this.startLoop();
    }
  };

  public dispose(): void {
    this.isDisposed = true;
    this.stopLoop();
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.cameraController.dispose();
    this.thirdPersonCamera.dispose();
    this.playerController.dispose();
    this.lockOnSystem.dispose();
    this.levelProgression.dispose();
    this.boss.dispose();
    this.magic.dispose();
    this.enemies.dispose();
    this.character.dispose();
    this.modules.forEach((m) => m.dispose());
    this.materials.dispose();
    this.textures.dispose();

    if (this.collisionDebugGroup) {
      this.collisionDebugGroup.traverse((obj) => {
        if (obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    }

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
