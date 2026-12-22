import { useCallback, useEffect, useRef, useState } from 'react';
import { CampaignManager } from './campaign/CampaignManager';
import { LevelManager } from './campaign/LevelManager';
import { DEFAULT_LEVEL_ID, getLevelManifest, getNextLevelId } from './campaign/levelRegistry';
import { createShrineLevelAdapter, ShrineLevelAdapter } from './campaign/ShrineLevelAdapter';
import type { CampaignLevelId, CampaignSnapshot } from './campaign/types';
import { BossHUD } from './components/BossHUD';
import { InspectionHUD } from './components/InspectionHUD';
import { LevelSelectScreen } from './components/LevelSelectScreen';
import { MagicHUD } from './components/MagicHUD';
import { PerformanceOverlay } from './components/PerformanceOverlay';
import { PerfTestPanel } from './components/PerfTestPanel';
import { ShrineAmbienceAudio } from './world/ambienceAudio';
import { CameraMode } from './world/cameraController';
import { GraphicsQualityPreset } from './world/graphicsQuality';
import { PerfTestRunnerState, PerfTestScenarioId } from './world/perfBenchmark';
import { ShrineWorld, type ShrineWorldCallbacks } from './world/ShrineWorld';
import {
  DiscoveryState,
  InteractionState,
  MagicAbilityId,
  PointOfInterest,
  WorldSnapshot,
} from './world/types';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<ShrineWorld | null>(null);
  const audioRef = useRef<ShrineAmbienceAudio | null>(null);
  const campaignManagerRef = useRef<CampaignManager | null>(null);
  if (!campaignManagerRef.current) {
    campaignManagerRef.current = new CampaignManager();
  }
  const levelManagerRef = useRef<LevelManager<ShrineLevelAdapter, ShrineWorldCallbacks> | null>(null);
  if (!levelManagerRef.current) {
    const lm = new LevelManager<ShrineLevelAdapter, ShrineWorldCallbacks>();
    lm.registerLevel(DEFAULT_LEVEL_ID, createShrineLevelAdapter);
    levelManagerRef.current = lm;
  }
  const worldCallbacksRef = useRef<ShrineWorldCallbacks | null>(null);

  const audioMutedByUserRef = useRef<boolean>(false);

  const [mode, setMode] = useState<CameraMode>('title');
  const [activePreset, setActivePreset] = useState<string>('vista');
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQualityPreset>('medium');
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [fogEnabled, setFogEnabled] = useState<boolean>(true);
  const [boundsVisible, setBoundsVisible] = useState<boolean>(false);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
  const [audioVolume, setAudioVolume] = useState<number>(0.72);
  const [statsVisible, setStatsVisible] = useState<boolean>(false);
  const [worldReady, setWorldReady] = useState<boolean>(false);
  const [perfBenchOpen, setPerfBenchOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return /[?&](perftest|bench)=1/i.test(window.location.search);
  });
  const [chronicleOpen, setChronicleOpen] = useState<boolean>(false);
  const [levelSelectOpen, setLevelSelectOpen] = useState<boolean>(false);
  const [campaignSnapshot, setCampaignSnapshot] = useState<CampaignSnapshot>(() =>
    campaignManagerRef.current!.getSnapshot()
  );
  const [unlockedNextLevelLabel, setUnlockedNextLevelLabel] = useState<string | null>(null);
  const [pointsOfInterest, setPointsOfInterest] = useState<readonly PointOfInterest[]>([]);
  const [discoveryState, setDiscoveryState] = useState<DiscoveryState>({
    discoveredIds: [],
    nearbyPoi: null,
    activeToastPoi: null,
    totalCount: 6,
  });
  const [interactionState, setInteractionState] = useState<InteractionState>({
    promptPoi: null,
    promptDiscovered: false,
    inspectingPoi: null,
    isWalkToggle: false,
    combat: {
      inCombatStance: false,
      activeMove: null,
      comboStep: 0,
      lockedTargetLabel: null,
      vitality: {
        hp: 100,
        maxHp: 100,
        isDead: false,
        invulnerable: false,
        hitCounter: 0,
      },
      defense: {
        isGuarding: false,
        isParryWindow: false,
        isGuardBroken: false,
        guardStamina: 100,
        guardMaxStamina: 100,
        parryCounter: 0,
        parryCounterWindow: 0,
        shadowDashCooldown: 0,
        shadowDashMaxCooldown: 1.15,
        isShadowDashing: false,
      },
      encounter: {
        status: 'active',
        aliveEnemies: 3,
        totalEnemies: 3,
        autoRespawnTestMode: false,
      },
    },
    level: {
      areaId: 'entrance',
      areaIndex: 1,
      areaTitle: 'Shrine Entrance',
      objectiveText: 'Advance north along the shrine approach',
      encounter1Status: 'pending',
      encounter2Status: 'pending',
      activeEncounterAlive: 0,
      activeEncounterTotal: 0,
      gateUnlocked: false,
      levelCompleted: false,
      bossApproachIntensity: 0,
      bannerEvent: null,
    },
    boss: {
      status: 'dormant',
      name: 'THE SKELETAL KING',
      title: 'THE LAST RULER OF THE FORGOTTEN KINGDOM',
      phase: 1,
      phaseLabel: 'Mounted King',
      hp: 520,
      maxHp: 520,
      mounted: true,
      isStaggered: false,
      activeAttackLabel: null,
      bannerText: null,
      bannerSubtext: null,
    },
    magic: {
      energy: 100,
      maxEnergy: 100,
      soulFlameActive: false,
      soulFlameRemaining: 0,
      soulFlameDuration: 12,
      insufficientFlashTimer: 0,
      slots: [
        {
          id: 'soul_flame',
          name: 'Soul Flame',
          keyHint: '1',
          cost: 25,
          cooldownRemaining: 0,
          cooldownDuration: 10,
          activeRemaining: 0,
          activeDuration: 12,
          canCast: true,
          insufficientEnergyFlash: false,
        },
        {
          id: 'crimson_fireball',
          name: 'Crimson Fireball',
          keyHint: '2',
          cost: 30,
          cooldownRemaining: 0,
          cooldownDuration: 6,
          activeRemaining: 0,
          activeDuration: 0,
          canCast: true,
          insufficientEnergyFlash: false,
        },
        {
          id: 'frost_seal',
          name: 'Frost Seal',
          keyHint: '3',
          cost: 35,
          cooldownRemaining: 0,
          cooldownDuration: 9,
          activeRemaining: 0,
          activeDuration: 5,
          canCast: true,
          insufficientEnergyFlash: false,
        },
      ],
    },
  });
  const [contextLost, setContextLost] = useState<boolean>(false);

  // Subscribe React state to CampaignManager updates
  useEffect(() => {
    const cm = campaignManagerRef.current;
    if (!cm) return;
    return cm.subscribe(setCampaignSnapshot);
  }, []);

  // Pause 3D simulation & rendering cleanly while opaque Level Select overlay is open
  useEffect(() => {
    worldRef.current?.setRenderPaused(levelSelectOpen);
  }, [levelSelectOpen]);

  // Mount Three.js Level 1 world exclusively via LevelManager so HUD updates never rebuild WebGL
  useEffect(() => {
    const mount = canvasMountRef.current;
    const cm = campaignManagerRef.current;
    const lm = levelManagerRef.current;
    if (!mount || !cm || !lm) return;

    const callbacks: ShrineWorldCallbacks = {
      onPresetChange: (presetId) => setActivePreset(presetId),
      onModeChange: (nextMode) => setMode(nextMode),
      onDiscoveryUpdate: (nextState) => setDiscoveryState(nextState),
      onInteractionUpdate: (nextInteraction) => setInteractionState(nextInteraction),
      onNewDiscovery: () => audioRef.current?.playDiscoveryChime(),
      onFootstep: (ev) => audioRef.current?.playFootstep(ev.type, ev.intensity),
      onCombatAudio: (ev) => audioRef.current?.playCombatSound(ev.kind, ev.intensity),
      onQualityChange: (preset) => {
        setGraphicsQuality(preset);
        cm.updateSettings({ graphicsQuality: preset });
      },
      onContextLost: () => setContextLost(true),
      onContextRestored: () => setContextLost(false),
      onLevelComplete: (levelId, defeatedBossId) => {
        const result = cm.markLevelCompleted(levelId, defeatedBossId);
        const nextId = result.unlockedNextLevelId ?? getNextLevelId(levelId);
        if (nextId) {
          setUnlockedNextLevelLabel(getLevelManifest(nextId).displayName);
        }
      },
    };
    worldCallbacksRef.current = callbacks;

    lm.registerLevel(DEFAULT_LEVEL_ID, createShrineLevelAdapter);
    const loadResult = lm.loadLevel(
      DEFAULT_LEVEL_ID,
      mount,
      callbacks,
      cm.getPermanentProgression()
    );
    const world = loadResult.adapter?.getWorld() ?? null;
    worldRef.current = world;
    cm.setActiveLoadedLevel(world ? DEFAULT_LEVEL_ID : null);
    audioRef.current = new ShrineAmbienceAudio();

    if (world) {
      const detectedQuality = world.getGraphicsQuality();
      setGraphicsQuality(detectedQuality);
      cm.updateSettings({ graphicsQuality: detectedQuality });

      const pois = world.getPointsOfInterest();
      setPointsOfInterest(pois);
      setDiscoveryState((prev) => ({ ...prev, totalCount: pois.length }));
      setWorldReady(true);
    }

    return () => {
      setWorldReady(false);
      audioRef.current?.dispose();
      audioRef.current = null;
      cm.setActiveLoadedLevel(null);
      lm.unloadCurrentLevel();
      worldRef.current = null;
      worldCallbacksRef.current = null;
    };
  }, []);

  const ensureAudioStartedOnGesture = useCallback(() => {
    if (!audioRef.current || audioMutedByUserRef.current || audioRef.current.isEnabled()) return;
    audioRef.current.setVolume(audioVolume);
    audioRef.current.start();
    setAudioEnabled(audioRef.current.isEnabled());
  }, [audioVolume]);

  const handleStartPlayer = useCallback(() => {
    ensureAudioStartedOnGesture();
    setLevelSelectOpen(false);
    setMode('player');
    worldRef.current?.setCameraMode('player');
  }, [ensureAudioStartedOnGesture]);

  const enterPlayableLevel = useCallback(
    (levelId: CampaignLevelId, resetEncounter: boolean) => {
      const cm = campaignManagerRef.current;
      const lm = levelManagerRef.current;
      const mount = canvasMountRef.current;
      const callbacks = worldCallbacksRef.current;
      if (!cm || !lm || !mount || !callbacks) return;
      if (!cm.canEnterLevel(levelId)) {
        cm.selectLevel(levelId);
        setLevelSelectOpen(true);
        return;
      }

      ensureAudioStartedOnGesture();
      cm.setCurrentLevel(levelId);
      const result = lm.loadLevel(levelId, mount, callbacks, cm.getPermanentProgression());
      const world = result.adapter?.getWorld() ?? null;
      worldRef.current = world;
      cm.setActiveLoadedLevel(world ? levelId : null);

      if (resetEncounter) {
        result.adapter?.resetEncounter();
        setUnlockedNextLevelLabel(null);
      }
      setChronicleOpen(false);
      setLevelSelectOpen(false);
      setMode('player');
      world?.setCameraMode('player');
    },
    [ensureAudioStartedOnGesture]
  );

  const handleNewGame = useCallback(() => {
    const cm = campaignManagerRef.current;
    if (!cm) return;
    const startId = cm.startNewGame();
    enterPlayableLevel(startId, true);
  }, [enterPlayableLevel]);

  const handleContinueCampaign = useCallback(() => {
    const cm = campaignManagerRef.current;
    if (!cm) return;
    const target = cm.resolveContinueTarget();
    if (target.isPlaceholder) {
      cm.selectLevel(target.levelId);
      setLevelSelectOpen(true);
      return;
    }
    enterPlayableLevel(target.levelId, false);
  }, [enterPlayableLevel]);

  const handleOpenLevelSelect = useCallback(() => {
    setChronicleOpen(false);
    setLevelSelectOpen(true);
  }, []);

  const handleSelectCampaignLevel = useCallback((levelId: CampaignLevelId) => {
    campaignManagerRef.current?.selectLevel(levelId);
  }, []);

  const handleEnterSelectedLevel = useCallback(
    (levelId: CampaignLevelId) => {
      const shouldReset =
        interactionState.boss.status === 'defeated' || interactionState.level.levelCompleted;
      enterPlayableLevel(levelId, shouldReset);
    },
    [enterPlayableLevel, interactionState.boss.status, interactionState.level.levelCompleted]
  );

  const handleResetCampaign = useCallback(() => {
    const cm = campaignManagerRef.current;
    const lm = levelManagerRef.current;
    if (!cm) return;
    cm.resetCampaign();
    lm?.getActiveAdapter()?.resetEncounter();
    setUnlockedNextLevelLabel(null);
  }, []);

  const handleContinueAfterVictory = useCallback(() => {
    const cm = campaignManagerRef.current;
    if (!cm) return;
    const nextId = getNextLevelId(DEFAULT_LEVEL_ID);
    if (nextId) {
      cm.selectLevel(nextId);
      setLevelSelectOpen(true);
    }
  }, []);

  const handleStartFreeFly = useCallback(() => {
    ensureAudioStartedOnGesture();
    setLevelSelectOpen(false);
    setMode('freefly');
    worldRef.current?.setCameraMode('freefly', { syncCamera: false });
  }, [ensureAudioStartedOnGesture]);

  const handleSwitchMode = useCallback((nextMode: 'player' | 'freefly') => {
    setMode(nextMode);
    worldRef.current?.setCameraMode(nextMode);
  }, []);

  const handleReturnTitle = useCallback(() => {
    setChronicleOpen(false);
    setLevelSelectOpen(false);
    setMode('title');
    worldRef.current?.setCameraMode('title');
  }, []);

  const handleSelectPreset = useCallback((presetId: string) => {
    setActivePreset(presetId);
    worldRef.current?.selectCameraPreset(presetId);
  }, []);

  const handleToggleDock = useCallback(() => {
    setDockCollapsed((prev) => !prev);
  }, []);

  const handleToggleFog = useCallback(() => {
    setFogEnabled((prev) => {
      const next = !prev;
      worldRef.current?.setFogEnabled(next);
      return next;
    });
  }, []);

  const handleToggleBounds = useCallback(() => {
    setBoundsVisible((prev) => {
      const next = !prev;
      worldRef.current?.setCollisionDebugVisible(next);
      return next;
    });
  }, []);

  const handleToggleAudio = useCallback(() => {
    if (!audioRef.current) return;
    const isNowOn = audioRef.current.toggle();
    audioMutedByUserRef.current = !isNowOn;
    setAudioEnabled(isNowOn);
    campaignManagerRef.current?.updateSettings({ audioMuted: !isNowOn });
  }, []);

  const handleChangeVolume = useCallback((nextVolume: number) => {
    const clamped = Math.max(0, Math.min(1, nextVolume));
    setAudioVolume(clamped);
    campaignManagerRef.current?.updateSettings({ audioVolume: clamped });
    if (!audioRef.current) return;
    audioRef.current.setVolume(clamped);
    if (clamped > 0 && !audioRef.current.isEnabled()) {
      audioMutedByUserRef.current = false;
      audioRef.current.start();
      setAudioEnabled(audioRef.current.isEnabled());
      campaignManagerRef.current?.updateSettings({ audioMuted: false });
    } else if (clamped === 0 && audioRef.current.isEnabled()) {
      audioMutedByUserRef.current = true;
      audioRef.current.stop();
      setAudioEnabled(false);
      campaignManagerRef.current?.updateSettings({ audioMuted: true });
    }
  }, []);

  const handleToggleStats = useCallback(() => {
    setStatsVisible((prev) => {
      const next = !prev;
      worldRef.current?.setStatsEnabled(next);
      return next;
    });
  }, []);

  const handleChangeGraphicsQuality = useCallback((preset: GraphicsQualityPreset) => {
    setGraphicsQuality(preset);
    worldRef.current?.setGraphicsQuality(preset, true);
    campaignManagerRef.current?.updateSettings({ graphicsQuality: preset });
  }, []);

  const handleResetStats = useCallback(() => {
    worldRef.current?.resetPerformanceStats();
  }, []);

  const subscribeStats = useCallback(
    (listener: (snapshot: WorldSnapshot) => void) => {
      if (!worldReady || !worldRef.current) return () => {};
      return worldRef.current.subscribeStats(listener);
    },
    [worldReady]
  );

  const subscribePerfTest = useCallback(
    (listener: (state: PerfTestRunnerState) => void) => {
      if (!worldReady || !worldRef.current) return () => {};
      return worldRef.current.subscribePerfTest(listener);
    },
    [worldReady]
  );

  const handleTogglePerfBench = useCallback(() => {
    setPerfBenchOpen((prev) => {
      const next = !prev;
      if (!next) {
        queueMicrotask(() => worldRef.current?.stopPerfTest(true));
      }
      return next;
    });
  }, []);

  const handleDisablePerfBench = useCallback(() => {
    worldRef.current?.stopPerfTest(true);
    setPerfBenchOpen(false);
  }, []);

  const handleSelectBenchQuality = useCallback((preset: GraphicsQualityPreset) => {
    setGraphicsQuality(preset);
    worldRef.current?.setGraphicsQuality(preset, false);
  }, []);

  const handleStartPerfScenario = useCallback(
    (scenarioId: PerfTestScenarioId, durationSec: number) => {
      ensureAudioStartedOnGesture();
      worldRef.current?.startPerfTest([scenarioId], [graphicsQuality], durationSec);
    },
    [ensureAudioStartedOnGesture, graphicsQuality]
  );

  const handleStartPerfSuite = useCallback(
    (presets: GraphicsQualityPreset[], durationSec: number) => {
      ensureAudioStartedOnGesture();
      const allIds: PerfTestScenarioId[] = [
        'courtyard_idle',
        'walk_sprint',
        'vegetation_run',
        'three_enemies_active',
        'combat_all_enemies',
        'sword_attacks_vfx',
        'guard_parry_dash',
        'blue_flames_visible',
        'three_enemies_attacking',
        'magic_combat',
        'boss_phase1',
        'boss_phase2',
        'max_combat_load',
      ];
      worldRef.current?.startPerfTest(allIds, presets, durationSec);
    },
    [ensureAudioStartedOnGesture]
  );

  const handleStopPerfTest = useCallback(() => {
    worldRef.current?.stopPerfTest(true);
  }, []);

  const handleClearPerfResults = useCallback(() => {
    worldRef.current?.clearPerfTestResults();
  }, []);

  const handleToggleChronicle = useCallback(() => {
    setChronicleOpen((prev) => !prev);
  }, []);

  const handleFocusPoi = useCallback((poiId: string) => {
    setChronicleOpen(false);
    worldRef.current?.focusPointOfInterest(poiId);
  }, []);

  const handleInteractRelic = useCallback(() => {
    worldRef.current?.triggerContextualInteraction();
  }, []);

  const handleExitInspect = useCallback(() => {
    worldRef.current?.exitInspection();
  }, []);

  const handleToggleCombatStance = useCallback(() => {
    worldRef.current?.toggleCombatStance();
  }, []);

  const handleToggleLockOn = useCallback(() => {
    worldRef.current?.toggleLockOn(true);
  }, []);

  const handleResetView = useCallback(() => {
    if (mode === 'freefly') {
      setActivePreset('vista');
    }
    worldRef.current?.resetView();
  }, [mode]);

  const handleRestartEncounter = useCallback(() => {
    worldRef.current?.restartEncounter();
  }, []);

  const handleStartBoss = useCallback(() => {
    ensureAudioStartedOnGesture();
    setChronicleOpen(false);
    setDockCollapsed(true);
    setMode('player');
    worldRef.current?.startBossEncounter(false);
  }, [ensureAudioStartedOnGesture]);

  const handleSkipBossIntro = useCallback(() => {
    worldRef.current?.skipBossIntro();
  }, []);

  const handleRestartBoss = useCallback(() => {
    ensureAudioStartedOnGesture();
    setDockCollapsed(true);
    worldRef.current?.restartBossEncounter();
  }, [ensureAudioStartedOnGesture]);

  const bossStatus = interactionState.boss.status;
  const handleRestartEncounterOrBoss = useCallback(() => {
    if (bossStatus === 'defeated' || bossStatus === 'active' || bossStatus === 'transition') {
      handleRestartBoss();
    } else {
      handleRestartEncounter();
    }
  }, [bossStatus, handleRestartBoss, handleRestartEncounter]);

  const handleContinueExploring = useCallback(() => {}, []);

  const handleToggleAutoRespawn = useCallback(() => {
    const next = !interactionState.combat.encounter.autoRespawnTestMode;
    worldRef.current?.setAutoRespawnTestMode(next);
  }, [interactionState.combat.encounter.autoRespawnTestMode]);

  const handleCastMagic = useCallback(
    (id: MagicAbilityId) => {
      ensureAudioStartedOnGesture();
      worldRef.current?.castMagicAbility(id);
    },
    [ensureAudioStartedOnGesture]
  );

  // Global keyboard shortcuts:
  // Title: Enter/Space enters Playable Samurai mode
  // Active: V switches Player/Free-Fly; E inspects relics in Player mode; 1-5 presets; J Relics; P Stats; H Dock; Esc steps back
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'F8' && !e.repeat) {
        e.preventDefault();
        handleTogglePerfBench();
        return;
      }

      if (levelSelectOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          setLevelSelectOpen(false);
        }
        return;
      }

      if (mode === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          if (campaignSnapshot.hasExistingSave) {
            handleContinueCampaign();
          } else {
            handleNewGame();
          }
        }
        return;
      }

      if (e.repeat) return;

      if (mode === 'player' && interactionState.boss.status === 'intro') {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
          e.preventDefault();
          handleSkipBossIntro();
        }
        return;
      }

      if (e.code === 'KeyV') {
        handleSwitchMode(mode === 'player' ? 'freefly' : 'player');
      } else if (e.code === 'KeyE' && mode === 'player') {
        worldRef.current?.triggerContextualInteraction();
      } else if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      } else if (e.code === 'KeyP') {
        handleToggleStats();
      } else if (e.code === 'KeyJ') {
        handleToggleChronicle();
      } else if (mode === 'player' && e.code === 'Digit1') {
        handleCastMagic('soul_flame');
      } else if (mode === 'player' && e.code === 'Digit2') {
        handleCastMagic('crimson_fireball');
      } else if (mode === 'player' && e.code === 'Digit3') {
        handleCastMagic('frost_seal');
      } else if (
        mode === 'player' &&
        (e.code === 'F1' || e.code === 'F2' || e.code === 'F3' || e.code === 'F4' || e.code === 'F5')
      ) {
        e.preventDefault();
        const idx = Number(e.code.replace('F', '')) - 1;
        if (idx >= 0 && idx < 5) {
          worldRef.current?.selectCameraPresetByIndex(idx);
        }
      } else if (
        mode === 'player' &&
        e.code === 'Enter' &&
        (interactionState.combat.encounter.status === 'defeated' ||
          interactionState.level.levelCompleted)
      ) {
        e.preventDefault();
        if (
          interactionState.boss.status === 'defeated' ||
          interactionState.boss.status === 'active' ||
          interactionState.boss.status === 'transition'
        ) {
          handleRestartBoss();
        } else {
          handleRestartEncounter();
        }
      } else if (e.code === 'Escape') {
        if (interactionState.inspectingPoi) {
          worldRef.current?.exitInspection();
        } else if (interactionState.combat.lockedTargetLabel) {
          worldRef.current?.clearLockOn();
        } else if (chronicleOpen) {
          setChronicleOpen(false);
        } else {
          handleReturnTitle();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    mode,
    levelSelectOpen,
    chronicleOpen,
    campaignSnapshot.hasExistingSave,
    interactionState.inspectingPoi,
    interactionState.combat.lockedTargetLabel,
    interactionState.combat.encounter.status,
    interactionState.level.levelCompleted,
    interactionState.boss.status,
    handleNewGame,
    handleContinueCampaign,
    handleSwitchMode,
    handleReturnTitle,
    handleRestartEncounter,
    handleSkipBossIntro,
    handleRestartBoss,
    handleToggleStats,
    handleToggleChronicle,
    handleTogglePerfBench,
    handleCastMagic,
  ]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#090c12]">
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Inkbound 3D Japanese dark fantasy shrine courtyard viewport"
      />

      <InspectionHUD
        mode={mode}
        activePreset={activePreset}
        graphicsQuality={graphicsQuality}
        dockCollapsed={dockCollapsed}
        fogEnabled={fogEnabled}
        boundsVisible={boundsVisible}
        audioEnabled={audioEnabled}
        audioVolume={audioVolume}
        statsVisible={statsVisible}
        chronicleOpen={chronicleOpen}
        pointsOfInterest={pointsOfInterest}
        discoveryState={discoveryState}
        interactionState={interactionState}
        contextLost={contextLost}
        onStartPlayer={handleStartPlayer}
        onStartFreeFly={handleStartFreeFly}
        onSwitchMode={handleSwitchMode}
        onReturnTitle={handleReturnTitle}
        onSelectPreset={handleSelectPreset}
        onChangeGraphicsQuality={handleChangeGraphicsQuality}
        onToggleDock={handleToggleDock}
        onToggleFog={handleToggleFog}
        onToggleBounds={handleToggleBounds}
        onToggleAudio={handleToggleAudio}
        onChangeVolume={handleChangeVolume}
        onToggleStats={handleToggleStats}
        onToggleChronicle={handleToggleChronicle}
        onFocusPoi={handleFocusPoi}
        onInteractRelic={handleInteractRelic}
        onExitInspect={handleExitInspect}
        onToggleCombatStance={handleToggleCombatStance}
        onToggleLockOn={handleToggleLockOn}
        onResetView={handleResetView}
        onRestartEncounter={handleRestartEncounterOrBoss}
        onToggleAutoRespawn={handleToggleAutoRespawn}
        onStartBoss={handleStartBoss}
        hasExistingSave={campaignSnapshot.hasExistingSave}
        continueLabel={getLevelManifest(campaignSnapshot.currentLevelId).displayName}
        campaignProgressLabel={`Level ${getLevelManifest(campaignSnapshot.currentLevelId).order} of ${campaignSnapshot.totalLevels} · ${campaignSnapshot.completedCount} / ${campaignSnapshot.totalLevels} Completed`}
        onContinueCampaign={handleContinueCampaign}
        onNewGame={handleNewGame}
        onOpenLevelSelect={handleOpenLevelSelect}
      />

      <BossHUD
        visible={mode === 'player' && !interactionState.inspectingPoi && !levelSelectOpen}
        boss={interactionState.boss}
        playerDead={interactionState.combat.vitality.isDead}
        dockCollapsed={dockCollapsed}
        onSkipIntro={handleSkipBossIntro}
        onRestartBoss={handleRestartBoss}
        onContinueExploring={handleContinueExploring}
        unlockedNextLevelLabel={unlockedNextLevelLabel}
        onOpenLevelSelect={handleOpenLevelSelect}
        onContinueNextLevel={handleContinueAfterVictory}
      />

      {levelSelectOpen && (
        <LevelSelectScreen
          snapshot={campaignSnapshot}
          onSelectLevel={handleSelectCampaignLevel}
          onEnterLevel={handleEnterSelectedLevel}
          onBack={() => setLevelSelectOpen(false)}
          onResetCampaign={handleResetCampaign}
        />
      )}

      {mode === 'player' &&
        !levelSelectOpen &&
        !interactionState.inspectingPoi &&
        interactionState.boss.status !== 'intro' &&
        !interactionState.combat.vitality.isDead && (
          <MagicHUD
            magic={interactionState.magic}
            dockCollapsed={dockCollapsed}
            onCast={handleCastMagic}
          />
        )}

      <PerformanceOverlay
        visible={statsVisible}
        subscribe={subscribeStats}
        onReset={handleResetStats}
      />

      <PerfTestPanel
        visible={perfBenchOpen}
        graphicsQuality={graphicsQuality}
        subscribeStats={subscribeStats}
        subscribePerfTest={subscribePerfTest}
        onSelectQuality={handleSelectBenchQuality}
        onStartScenario={handleStartPerfScenario}
        onStartSuite={handleStartPerfSuite}
        onStop={handleStopPerfTest}
        onClearResults={handleClearPerfResults}
        onResetLiveStats={handleResetStats}
        onDisable={handleDisablePerfBench}
      />
    </main>
  );
}
