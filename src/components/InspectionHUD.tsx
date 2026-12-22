import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Crown,
  Eye,
  Heart,
  Layers,
  Lock,
  LockOpen,
  MapPin,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  Skull,
  Sparkles,
  Swords,
  User,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { CAMERA_PRESETS, CameraMode } from '../world/cameraController';
import { GraphicsQualityPreset } from '../world/graphicsQuality';
import {
  DiscoveryState,
  InteractionState,
  PointOfInterest,
} from '../world/types';

interface InspectionHUDProps {
  mode: CameraMode;
  activePreset: string;
  graphicsQuality: GraphicsQualityPreset;
  dockCollapsed: boolean;
  fogEnabled: boolean;
  boundsVisible: boolean;
  audioEnabled: boolean;
  audioVolume: number;
  statsVisible: boolean;
  chronicleOpen: boolean;
  pointsOfInterest: readonly PointOfInterest[];
  discoveryState: DiscoveryState;
  interactionState: InteractionState;
  contextLost: boolean;
  onStartPlayer: () => void;
  onStartFreeFly: () => void;
  onSwitchMode: (mode: 'player' | 'freefly') => void;
  onReturnTitle: () => void;
  onSelectPreset: (presetId: string) => void;
  onChangeGraphicsQuality: (preset: GraphicsQualityPreset) => void;
  onToggleDock: () => void;
  onToggleFog: () => void;
  onToggleBounds: () => void;
  onToggleAudio: () => void;
  onChangeVolume: (volume: number) => void;
  onToggleStats: () => void;
  onToggleChronicle: () => void;
  onFocusPoi: (poiId: string) => void;
  onInteractRelic: () => void;
  onExitInspect: () => void;
  onToggleCombatStance: () => void;
  onToggleLockOn: () => void;
  onResetView: () => void;
  onRestartEncounter: () => void;
  onToggleAutoRespawn: () => void;
  onStartBoss: () => void;
  hasExistingSave?: boolean;
  continueLabel?: string;
  campaignProgressLabel?: string;
  onContinueCampaign?: () => void;
  onNewGame?: () => void;
  onOpenLevelSelect?: () => void;
}

export const InspectionHUD = React.memo<InspectionHUDProps>(function InspectionHUD({
  mode,
  activePreset,
  graphicsQuality,
  dockCollapsed,
  fogEnabled,
  boundsVisible,
  audioEnabled,
  audioVolume,
  statsVisible,
  chronicleOpen,
  pointsOfInterest,
  discoveryState,
  interactionState,
  contextLost,
  onStartPlayer,
  onStartFreeFly,
  onSwitchMode,
  onReturnTitle,
  onSelectPreset,
  onChangeGraphicsQuality,
  onToggleDock,
  onToggleFog,
  onToggleBounds,
  onToggleAudio,
  onChangeVolume,
  onToggleStats,
  onToggleChronicle,
  onFocusPoi,
  onInteractRelic,
  onExitInspect,
  onToggleCombatStance,
  onToggleLockOn,
  onResetView,
  onRestartEncounter,
  onToggleAutoRespawn,
  onStartBoss,
  hasExistingSave = false,
  continueLabel,
  campaignProgressLabel,
  onContinueCampaign,
  onNewGame,
  onOpenLevelSelect,
}) {
  const [damageFlashActive, setDamageFlashActive] = useState(false);
  const [parryFlashActive, setParryFlashActive] = useState(false);
  const [completeDismissed, setCompleteDismissed] = useState(false);
  const [confirmNewGameOpen, setConfirmNewGameOpen] = useState(false);
  const hitCounter = interactionState.combat.vitality.hitCounter;
  const parryCounter = interactionState.combat.defense.parryCounter;
  const levelCompleted = interactionState.level.levelCompleted;

  useEffect(() => {
    if (hitCounter <= 0) return;
    setDamageFlashActive(true);
    const id = window.setTimeout(() => setDamageFlashActive(false), 240);
    return () => window.clearTimeout(id);
  }, [hitCounter]);

  useEffect(() => {
    if (parryCounter <= 0) return;
    setParryFlashActive(true);
    const id = window.setTimeout(() => setParryFlashActive(false), 380);
    return () => window.clearTimeout(id);
  }, [parryCounter]);

  useEffect(() => {
    if (!levelCompleted) {
      setCompleteDismissed(false);
    }
  }, [levelCompleted]);

  if (contextLost) {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090c12]/95 px-6 text-center">
        <div className="max-w-sm border border-[#3a4658]/50 bg-[#101622] px-6 py-5">
          <p className="font-display text-lg text-[#e6e2da]">Graphics Context Interrupted</p>
          <p className="mt-2 text-sm text-[#9aa6b8]">
            The browser paused WebGL rendering. Reload or wait a moment for the 3D scene to restore.
          </p>
        </div>
      </div>
    );
  }

  // Atmospheric Title Screen over the live blood-red moon shrine vista & samurai silhouette
  if (mode === 'title') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-end pb-12 sm:pb-16">
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[52%]"
          style={{
            background:
              'linear-gradient(to top, rgba(7, 10, 16, 0.92) 0%, rgba(7, 10, 16, 0.54) 58%, rgba(7, 10, 16, 0) 100%)',
          }}
        />

        <div className="relative mx-auto flex w-full max-w-xl flex-col items-center px-6 text-center">
          <svg
            width="124"
            height="32"
            viewBox="0 0 124 32"
            fill="none"
            aria-hidden="true"
            className="mb-3"
          >
            <path
              d="M6 20C28 11 45 14 62 16C79 18 96 11 118 19"
              stroke="#c94a58"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx="62" cy="14" r="6.5" fill="#b83444" fillOpacity="0.88" />
            <circle cx="64.5" cy="12.5" r="5" fill="#090c12" />
            <path
              d="M34 25C48 22 76 22 90 25"
              stroke="#7e8ea3"
              strokeOpacity="0.55"
              strokeWidth="1"
              strokeLinecap="round"
            />
          </svg>

          <h1 className="font-display text-4xl font-semibold tracking-[0.22em] text-[#f0ebe2] sm:text-5xl">
            INKBOUND
          </h1>
          <div className="my-2 h-px w-40 bg-gradient-to-r from-transparent via-[#c94a58]/80 to-transparent" aria-hidden="true" />
          <p className="font-display text-sm tracking-[0.28em] text-[#d29b4a] sm:text-base">
            THE FORGOTTEN KINGDOM
          </p>

          <p className="mt-3 text-xs tracking-wide text-[#9aa7b8]">
            {campaignProgressLabel
              ? campaignProgressLabel
              : 'Shrine Courtyard · Samurai Katana Combat & Exploration'}
          </p>

          <div className="pointer-events-auto mt-7 flex flex-wrap items-center justify-center gap-3">
            {hasExistingSave && onContinueCampaign ? (
              <button
                type="button"
                onClick={onContinueCampaign}
                className="cursor-pointer border border-[#c94a58]/80 bg-[#8d2431] px-7 py-3 text-sm font-medium tracking-wider text-[#f7f2ec] transition-colors duration-150 hover:bg-[#a62d3c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e27b86] whitespace-nowrap shrink-0"
              >
                Continue
              </button>
            ) : (
              <button
                type="button"
                onClick={onNewGame ?? onStartPlayer}
                className="cursor-pointer border border-[#c94a58]/80 bg-[#8d2431] px-8 py-3 text-sm font-medium tracking-wider text-[#f7f2ec] transition-colors duration-150 hover:bg-[#a62d3c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e27b86] whitespace-nowrap shrink-0"
              >
                New Game
              </button>
            )}
            {hasExistingSave && onNewGame && (
              <button
                type="button"
                onClick={() => setConfirmNewGameOpen(true)}
                className="cursor-pointer border border-[#4a576a]/70 bg-[#0e1420]/90 px-5 py-3 text-sm font-medium tracking-wider text-[#dbe3ee] transition-colors duration-150 hover:border-[#c94a58] hover:text-[#ffffff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c94a58] whitespace-nowrap shrink-0"
              >
                New Game
              </button>
            )}
            {onOpenLevelSelect && (
              <button
                type="button"
                onClick={onOpenLevelSelect}
                className="cursor-pointer border border-[#4a576a]/70 bg-[#0e1420]/90 px-5 py-3 text-sm font-medium tracking-wider text-[#dbe3ee] transition-colors duration-150 hover:border-[#c94a58] hover:text-[#ffffff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c94a58] whitespace-nowrap shrink-0"
              >
                Level Select
              </button>
            )}
            <button
              type="button"
              onClick={onStartFreeFly}
              className="cursor-pointer border border-[#4a576a]/65 bg-[#0e1420]/88 px-5 py-3 text-sm font-medium tracking-wider text-[#c5d0de] transition-colors duration-150 hover:border-[#7687a0] hover:text-[#f0ebe2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c94a58] whitespace-nowrap shrink-0"
            >
              Free-Fly Camera
            </button>
          </div>

          {hasExistingSave && continueLabel && (
            <p className="mt-2.5 text-[11px] tracking-wide text-[#c7a06d]">
              Saved Chapter: {continueLabel}
            </p>
          )}

          {confirmNewGameOpen && (
            <div
              className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#05070b]/85 px-6"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="confirm-new-game-title"
            >
              <div className="w-full max-w-md border border-[#c94a58]/70 bg-[#0d121b] p-6 text-left">
                <h2
                  id="confirm-new-game-title"
                  className="font-display text-lg font-semibold tracking-[0.14em] text-[#f3eee5]"
                >
                  START NEW GAME?
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#b8c3d3]">
                  Starting a new campaign resets your unlocked chapters, defeated bosses, and saved
                  upgrades back to Level 1. Graphics and audio settings are preserved.
                </p>
                <div className="mt-5 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setConfirmNewGameOpen(false)}
                    className="cursor-pointer border border-[#4a576a]/70 bg-[#141c29] px-4 py-2 text-xs font-medium tracking-wider text-[#cfd8e5] hover:border-[#788aa4] hover:text-[#ffffff]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmNewGameOpen(false);
                      onNewGame?.();
                    }}
                    className="cursor-pointer border border-[#c94a58] bg-[#8d2431] px-4 py-2 text-xs font-medium tracking-wider text-[#f7f2ec] hover:bg-[#a62d3c]"
                  >
                    Start Over
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="pointer-events-auto mt-5 flex items-center justify-center gap-2 text-[11px] text-[#95a4b8]">
            <span className="uppercase tracking-wider text-[#7f8ea3]">Graphics</span>
            <div
              className="flex items-center border border-[#3a4658]/60 bg-[#0e1420]/90 p-0.5"
              role="group"
              aria-label="Graphics quality preset"
            >
              {(['low', 'medium', 'high'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => onChangeGraphicsQuality(tier)}
                  aria-pressed={graphicsQuality === tier}
                  className={`cursor-pointer px-2.5 py-1 text-[11px] font-medium uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    graphicsQuality === tier
                      ? 'bg-[#8d2431] text-[#f7f2ec]'
                      : 'text-[#95a4b8] hover:text-[#ece7de]'
                  }`}
                >
                  {tier === 'medium' ? 'Med' : tier}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 space-y-0.5 text-[11px] leading-relaxed text-[#8d9bad]">
            <p>
              WASD Move · LMB/K Combo · Shift+LMB/Q Dash Slash · RMB/L Vertical · U Double · O Finisher
            </p>
            <p>
              G Guard / Parry · F Dodge · 2x Shift Shadow Dash · R Stance · Tab Lock-On · 1–3 Magic
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Active HUD (Player Mode & Free-Fly Mode)
  const isPlayerMode = mode === 'player';
  const activeInspectPoi = isPlayerMode ? interactionState.inspectingPoi : null;
  const freeFlyWhisperPoi = !isPlayerMode
    ? discoveryState.activeToastPoi ?? discoveryState.nearbyPoi
    : null;
  const freshPlayerToastPoi =
    isPlayerMode && !activeInspectPoi ? discoveryState.activeToastPoi : null;
  const vitality = interactionState.combat.vitality;
  const defense = interactionState.combat.defense;
  const encounter = interactionState.combat.encounter;
  const level = interactionState.level;
  const hpPercent = Math.max(0, Math.min(100, Math.round((vitality.hp / Math.max(1, vitality.maxHp)) * 100)));
  const isBossIntro = isPlayerMode && interactionState.boss.status === 'intro';
  const isBossDefeated = interactionState.boss.status === 'defeated';
  const guardPercent = Math.max(
    0,
    Math.min(100, Math.round((defense.guardStamina / Math.max(1, defense.guardMaxStamina)) * 100))
  );
  const dashReady = defense.shadowDashCooldown <= 0;

  if (isBossIntro) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-5">
      {/* Brief crimson damage / steel-ice Perfect Parry edge flashes (zero backdrop-filter) */}
      {isPlayerMode && (
        <>
          <div
            aria-hidden="true"
            className={`pointer-events-none fixed inset-0 transition-opacity duration-200 will-change-[opacity] ${
              damageFlashActive ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background:
                'radial-gradient(ellipse at center, transparent 58%, rgba(176, 30, 44, 0.48) 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none fixed inset-0 transition-opacity duration-200 will-change-[opacity] ${
              parryFlashActive ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background:
                'radial-gradient(ellipse at center, transparent 60%, rgba(140, 214, 255, 0.34) 100%)',
            }}
          />
          {parryFlashActive && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed left-1/2 top-28 z-30 -translate-x-1/2 border border-[#8ad8ff]/70 bg-[#0b1320]/90 px-4 py-1"
            >
              <span className="font-display text-xs font-semibold uppercase tracking-[0.26em] text-[#b8e8ff]">
                Perfect Parry
              </span>
            </div>
          )}
        </>
      )}

      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col items-start gap-2">
          {/* Minimal Top-Left Brand + Character/Free-Fly Mode Switcher */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-2.5 border border-[#3a4658]/40 bg-[#0b0f17]/88 px-3.5 py-2">
            <span className="font-display text-xs font-semibold tracking-[0.2em] text-[#ece7de] whitespace-nowrap shrink-0">
              INKBOUND
            </span>
            <span className="text-[#4a576a]" aria-hidden="true">
              /
            </span>
            <button
              type="button"
              onClick={onReturnTitle}
              className="cursor-pointer text-xs text-[#a5b2c4] transition-colors duration-150 hover:text-[#f0ebe2] focus-visible:outline-2 focus-visible:outline-[#c94a58] whitespace-nowrap shrink-0"
            >
              Title
            </button>

            <div
              className="ml-1 flex items-center border border-[#2d384a]/70 bg-[#121826] p-0.5"
              role="group"
              aria-label="Exploration mode"
            >
              <button
                type="button"
                onClick={() => onSwitchMode('player')}
                aria-pressed={isPlayerMode}
                title="Playable Character mode (V)"
                className={`flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isPlayerMode
                    ? 'bg-[#8d2431] text-[#f7f2ec]'
                    : 'text-[#95a4b8] hover:text-[#ece7de]'
                }`}
              >
                <User className="h-3 w-3" aria-hidden="true" />
                <span>Character</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchMode('freefly')}
                aria-pressed={!isPlayerMode}
                title="Free-Fly Camera mode (V)"
                className={`flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  !isPlayerMode
                    ? 'bg-[#2a3950] text-[#f0ebe2]'
                    : 'text-[#95a4b8] hover:text-[#ece7de]'
                }`}
              >
                <Camera className="h-3 w-3" aria-hidden="true" />
                <span>Free-Fly</span>
              </button>
            </div>

            {isPlayerMode && (
              <div className="flex items-center gap-1.5 border-l border-[#2d384a]/70 pl-2">
                <button
                  type="button"
                  onClick={onToggleCombatStance}
                  aria-pressed={interactionState.combat.inCombatStance}
                  title="Draw / Sheathe Katana (R)"
                  className={`flex cursor-pointer items-center gap-1.5 border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    interactionState.combat.inCombatStance
                      ? 'border-[#c94a58]/70 bg-[#3a161e] text-[#f5dce0]'
                      : 'border-[#2f3b4d]/60 bg-[#111724] text-[#95a4b8] hover:text-[#ece7de]'
                  }`}
                >
                  <Swords className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {interactionState.combat.inCombatStance ? 'Katana Drawn' : 'Sheathed'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onToggleLockOn}
                  aria-pressed={Boolean(interactionState.combat.lockedTargetLabel)}
                  title="Toggle / Cycle Lock-On Target (Tab or Middle Click)"
                  className={`flex cursor-pointer items-center gap-1.5 border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    interactionState.combat.lockedTargetLabel
                      ? 'border-[#d29b4a]/75 bg-[#2e2214] text-[#f3dfb8]'
                      : 'border-[#2f3b4d]/60 bg-[#111724] text-[#95a4b8] hover:text-[#ece7de]'
                  }`}
                >
                  <Crosshair className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {interactionState.combat.lockedTargetLabel
                      ? interactionState.combat.lockedTargetLabel
                      : 'Lock-On'}
                  </span>
                </button>

                {interactionState.boss.status === 'dormant' && (
                  <button
                    type="button"
                    onClick={onStartBoss}
                    title="Challenge The Skeletal King at the North Terrace Altar"
                    className="flex cursor-pointer items-center gap-1.5 border border-[#c94a58]/65 bg-[#2e141b] px-2 py-1 text-[11px] font-medium text-[#f2d0d4] transition-colors hover:border-[#e36875] hover:bg-[#491c27] whitespace-nowrap shrink-0"
                  >
                    <Crown className="h-3 w-3 text-[#d6a366]" aria-hidden="true" />
                    <span>Boss</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Compact Samurai Vitality, Guard Stamina, Shadow Dash & Encounter Strip */}
          {isPlayerMode && (
            <div
              aria-label="Samurai vitality and encounter status"
              className="pointer-events-auto flex flex-wrap items-center gap-3 border border-[#3a4658]/40 bg-[#0b0f17]/88 px-3 py-1.5"
            >
              <div className="flex items-center gap-2">
                <Heart className="h-3.5 w-3.5 text-[#c94a58]" aria-hidden="true" />
                <div className="h-2 w-24 overflow-hidden border border-[#3a4658]/60 bg-[#131824]">
                  <div
                    className={`h-full transition-[width,background-color] duration-150 ${
                      hpPercent <= 30 ? 'bg-[#e03e48]' : 'bg-[#b32d3b]'
                    }`}
                    style={{ width: `${hpPercent}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-[#e6e2da]">
                  {vitality.hp}/{vitality.maxHp}
                </span>
              </div>

              <div
                className="flex items-center gap-2 border-l border-[#2d384a]/70 pl-2.5"
                title="Katana Guard Stamina (Hold G to Block, tap G right before impact to Parry)"
              >
                {defense.isGuardBroken ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-[#e66844]" aria-hidden="true" />
                ) : (
                  <Shield
                    className={`h-3.5 w-3.5 ${
                      defense.isGuarding ? 'text-[#8ad8ff]' : 'text-[#5ea8d8]'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <div className="h-2 w-20 overflow-hidden border border-[#3a4658]/60 bg-[#131824]">
                  <div
                    className={`h-full transition-[width,background-color] duration-100 ${
                      defense.isGuardBroken
                        ? 'bg-[#d95236]'
                        : defense.isGuarding
                          ? 'bg-[#7cd4ff]'
                          : 'bg-[#4f8fb8]'
                    }`}
                    style={{ width: `${guardPercent}%` }}
                  />
                </div>
                <span
                  className={`font-mono text-[10px] uppercase tracking-wider ${
                    defense.isGuardBroken
                      ? 'text-[#f08368]'
                      : defense.parryCounterWindow > 0
                        ? 'text-[#9ce2ff]'
                        : defense.isGuarding
                          ? 'text-[#cdefff]'
                          : 'text-[#95a6bd]'
                  }`}
                >
                  {defense.isGuardBroken
                    ? 'Broken'
                    : defense.parryCounterWindow > 0
                      ? `Parry! ${defense.guardStamina}`
                      : defense.isGuarding
                        ? `Guard ${defense.guardStamina}`
                        : `${defense.guardStamina}`}
                </span>
              </div>

              <div
                className="flex items-center gap-1.5 border-l border-[#2d384a]/70 pl-2.5 text-[11px]"
                title="Shadow Dash (Double-tap Shift in any direction)"
              >
                <Wind
                  className={`h-3.5 w-3.5 ${
                    defense.isShadowDashing
                      ? 'text-[#e05264]'
                      : dashReady
                        ? 'text-[#c94a58]'
                        : 'text-[#5b687c]'
                  }`}
                  aria-hidden="true"
                />
                <span
                  className={`text-[10px] uppercase tracking-wider ${
                    defense.isShadowDashing
                      ? 'text-[#f4a4ae]'
                      : dashReady
                        ? 'text-[#d8c8ca]'
                        : 'text-[#6c7a8e]'
                  }`}
                >
                  {defense.isShadowDashing
                    ? 'Dash'
                    : dashReady
                      ? 'Shadow Ready'
                      : `${defense.shadowDashCooldown.toFixed(1)}s`}
                </span>
              </div>

              <div className="flex items-center gap-1.5 border-l border-[#2d384a]/70 pl-2.5 text-[11px] text-[#aebbd0]">
                <Skull className="h-3.5 w-3.5 text-[#c78666]" aria-hidden="true" />
                <span className="tabular-nums">
                  Oni {encounter.aliveEnemies}/{encounter.totalEnemies}
                </span>
              </div>

              <div className="flex items-center gap-1 border-l border-[#2d384a]/70 pl-2.5 text-[11px]">
                {level.gateUnlocked ? (
                  <>
                    <LockOpen className="h-3 w-3 text-[#d6a366]" aria-hidden="true" />
                    <span className="text-[#e6c592]">Gate Open</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3 text-[#c94a58]" aria-hidden="true" />
                    <span className="text-[#c58c94]">Gate Sealed</span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Minimal Level Area & Objective Progression Indicator */}
          {isPlayerMode && (
            <div
              aria-label="Level progression"
              className="pointer-events-none flex flex-col gap-0.5 border border-[#3a4658]/35 bg-[#0b0f17]/84 px-3 py-1.5"
            >
              <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.2em]">
                <span className="text-[#c78666]">Area {level.areaIndex}/5</span>
                <span className="text-[#4a576a]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#ece7de]">{level.areaTitle}</span>
              </div>
              <p className="text-[11px] text-[#a6b3c5]">{level.objectiveText}</p>
            </div>
          )}
        </div>
      </div>

      {/* Transient Area / Encounter / Gate Unsealed Calligraphic Toast */}
      {isPlayerMode &&
        level.bannerEvent &&
        !level.levelCompleted &&
        encounter.status !== 'defeated' &&
        !activeInspectPoi && (
          <div className="pointer-events-none fixed left-1/2 top-20 z-20 w-[min(420px,90vw)] -translate-x-1/2 text-center">
            <div
              className={`border bg-[#0b0f17]/90 px-5 py-3 ${
                level.bannerEvent.tone === 'gate'
                  ? 'border-[#d29b4a]/70'
                  : level.bannerEvent.tone === 'encounter'
                    ? 'border-[#c94a58]/65'
                    : 'border-[#5a6c85]/55'
              }`}
            >
              <p
                className={`text-[10px] font-medium uppercase tracking-[0.26em] ${
                  level.bannerEvent.tone === 'gate'
                    ? 'text-[#d6a366]'
                    : level.bannerEvent.tone === 'encounter'
                      ? 'text-[#d8616e]'
                      : 'text-[#c78666]'
                }`}
              >
                {level.bannerEvent.eyebrow}
              </p>
              <h2 className="mt-1 font-display text-base font-semibold tracking-[0.15em] text-[#f2ede4]">
                {level.bannerEvent.title}
              </h2>
              <p className="mt-1 text-xs text-[#aeb8c8]">{level.bannerEvent.subtitle}</p>
            </div>
          </div>
        )}

      {/* Level Completed Banner (fallback only when not superseded by BossHUD) */}
      {isPlayerMode &&
        level.levelCompleted &&
        !isBossDefeated &&
        !completeDismissed &&
        encounter.status !== 'defeated' &&
        !activeInspectPoi && (
          <div className="pointer-events-auto fixed left-1/2 top-20 z-20 w-[min(440px,90vw)] -translate-x-1/2 text-center">
            <div className="border border-[#d29b4a]/75 bg-[#0b0f17]/94 px-6 py-4">
              <p className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#d6a366]">
                Shrine Courtyard · Level Complete
              </p>
              <h2 className="mt-1 font-display text-lg font-semibold tracking-[0.15em] text-[#f2ede4]">
                SANCTUARY THRESHOLD REACHED
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#adb8c8]">
                You have broken the northern seal and reached the Inkbound Altar. Beneath the
                Blood-Red Moon, an ancient sovereign waits beyond.
              </p>
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
                {onOpenLevelSelect && (
                  <button
                    type="button"
                    onClick={onOpenLevelSelect}
                    className="cursor-pointer border border-[#d29b4a]/75 bg-[#15120d] px-3.5 py-1.5 text-xs font-medium tracking-wider text-[#e6c48a] transition-colors hover:border-[#d6a366] hover:text-[#fff5e2]"
                  >
                    Level Select
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRestartEncounter}
                  className="flex cursor-pointer items-center gap-1.5 border border-[#c94a58]/80 bg-[#8d2431] px-4 py-1.5 text-xs font-medium tracking-wider text-[#f7f2ec] transition-colors hover:bg-[#a62d3c]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Replay Level [Enter]</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompleteDismissed(true)}
                  className="cursor-pointer border border-[#4a576a]/65 bg-[#131a27] px-3.5 py-1.5 text-xs font-medium text-[#cfd8e5] transition-colors hover:border-[#788aa4] hover:text-[#ffffff]"
                >
                  Continue Exploring
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Player Defeated Banner */}
      {isPlayerMode && encounter.status === 'defeated' && (
        <div className="pointer-events-auto fixed left-1/2 top-1/2 z-30 w-[min(420px,90vw)] -translate-x-1/2 -translate-y-1/2 text-center">
          <div className="border border-[#c94a58]/75 bg-[#0b0f17]/95 px-6 py-5">
            <p className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#c94a58]">
              Defeated
            </p>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-[0.18em] text-[#f2ede4]">
              FALLEN IN THE SHRINE
            </h2>
            <p className="mt-2 text-xs text-[#adb8c8]">
              Time your directional dodge (F) through red telegraphs and strike during enemy recovery.
            </p>
            <div className="mt-4 flex items-center justify-center">
              <button
                type="button"
                onClick={onRestartEncounter}
                className="flex cursor-pointer items-center gap-1.5 border border-[#c94a58]/80 bg-[#8d2431] px-5 py-2 text-xs font-medium tracking-wider text-[#f7f2ec] transition-colors hover:bg-[#a62d3c]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {interactionState.boss.status === 'active' ||
                  interactionState.boss.status === 'transition'
                    ? 'Retry Boss [Enter]'
                    : 'Rise & Restart [Enter]'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Relic Inspection Card (Player Mode) */}
      {activeInspectPoi && (
        <div className="pointer-events-auto fixed left-1/2 top-6 z-20 w-[min(450px,90vw)] -translate-x-1/2 text-center">
          <div className="border border-[#c94a58]/55 bg-[#0b0f17]/92 px-6 py-4">
            <p className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#d68c64]">
              {discoveryState.activeToastPoi?.id === activeInspectPoi.id
                ? 'Relic Discovered'
                : activeInspectPoi.subtitle}
            </p>
            <h2 className="mt-1 font-display text-lg font-semibold tracking-[0.12em] text-[#f2ede4]">
              {activeInspectPoi.title}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#b9c4d4]">
              {activeInspectPoi.lore}
            </p>
            <div className="mt-3.5 flex items-center justify-center gap-3 border-t border-[#2a3444]/60 pt-2.5">
              <button
                type="button"
                onClick={onExitInspect}
                className="cursor-pointer border border-[#4a576a]/65 bg-[#151c29] px-3.5 py-1 text-[11px] font-medium text-[#dce4ef] transition-colors hover:border-[#c94a58]/70 hover:text-[#ffffff]"
              >
                [E] Step Back
              </button>
              <span className="text-[11px] text-[#7c8ba0]">or move to resume exploring</span>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Upper-Center Discovery Whisper (Free-Fly Mode or brief Player toast) */}
      {!activeInspectPoi && (freeFlyWhisperPoi || freshPlayerToastPoi) && (() => {
        const displayPoi = freeFlyWhisperPoi ?? freshPlayerToastPoi!;
        const isFreshDiscovery = discoveryState.activeToastPoi?.id === displayPoi.id;
        return (
          <div className="pointer-events-none fixed left-1/2 top-5 z-20 w-[min(420px,88vw)] -translate-x-1/2 text-center">
            <div className="border border-[#c94a58]/40 bg-[#0b0f17]/88 px-5 py-3">
              <p className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#c78666]">
                {isFreshDiscovery ? 'Relic Discovered' : displayPoi.subtitle}
              </p>
              <h2 className="mt-1 font-display text-base font-semibold tracking-[0.12em] text-[#f0ebe2]">
                {displayPoi.title}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#adb8c8]">
                {displayPoi.lore}
              </p>
            </div>
          </div>
        );
      })()}

      {/* Contextual Player Interaction Prompt (Lower-Center above Dock) */}
      {isPlayerMode && !activeInspectPoi && interactionState.promptPoi && !chronicleOpen && (
        <div className="pointer-events-auto fixed bottom-28 left-1/2 z-20 -translate-x-1/2">
          <button
            type="button"
            onClick={onInteractRelic}
            className="flex cursor-pointer items-center gap-2.5 border border-[#c94a58]/60 bg-[#0b0f17]/92 px-4 py-2 text-xs text-[#f0ebe2] transition-colors hover:border-[#e06a76] hover:bg-[#171926]"
          >
            <span className="border border-[#c94a58]/80 bg-[#521a22] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#f8e7e9]">
              E
            </span>
            <Sparkles className="h-3.5 w-3.5 text-[#d98c5f]" aria-hidden="true" />
            <span className="font-display tracking-wider">
              {interactionState.promptDiscovered
                ? `Inspect · ${interactionState.promptPoi.title}`
                : 'Examine Unexplored Relic'}
            </span>
          </button>
        </div>
      )}

      {/* Collapsible Shrine Chronicle Drawer (Discoveries & Hints) */}
      {chronicleOpen && (
        <aside
          aria-label="Shrine chronicle"
          className="pointer-events-auto fixed bottom-28 left-1/2 z-20 w-[min(560px,92vw)] -translate-x-1/2 border border-[#3a4658]/55 bg-[#0b0f17]/94 p-4"
        >
          <div className="flex items-center justify-between border-b border-[#2b3545]/70 pb-2.5">
            <div>
              <h2 className="font-display text-sm font-semibold tracking-[0.16em] text-[#ece7de]">
                SHRINE CHRONICLE
              </h2>
              <p className="mt-0.5 text-[11px] text-[#8d9bad]">
                {isPlayerMode
                  ? `Approach glowing relics and press E to uncover inscriptions (${discoveryState.discoveredIds.length} of ${discoveryState.totalCount} found)`
                  : `Fly close to glowing shrine relics to uncover forgotten inscriptions (${discoveryState.discoveredIds.length} of ${discoveryState.totalCount} found)`}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleChronicle}
              aria-label="Close shrine chronicle"
              className="cursor-pointer p-1 text-[#8d9bad] transition-colors hover:text-[#f0ebe2]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 grid max-h-60 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {pointsOfInterest.map((poi) => {
              const found = discoveryState.discoveredIds.includes(poi.id);
              return (
                <div
                  key={poi.id}
                  className={`border px-3 py-2.5 text-left ${
                    found
                      ? 'border-[#5a4248]/70 bg-[#141722]'
                      : 'border-[#263041]/60 bg-[#0e131e]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-xs font-medium tracking-wider text-[#ece7de]">
                        {found ? poi.title : 'Unexplored Relic'}
                      </p>
                      <p className="mt-0.5 text-[10px] tracking-wide text-[#9e7c6a]">
                        {found ? poi.subtitle : 'Hidden within the courtyard'}
                      </p>
                    </div>
                    {found && (
                      <button
                        type="button"
                        onClick={() => onFocusPoi(poi.id)}
                        title={`Visit ${poi.title}`}
                        className="flex cursor-pointer items-center gap-1 border border-[#c94a58]/50 bg-[#3a1820]/70 px-2 py-0.5 text-[10px] font-medium text-[#f2d6d9] transition-colors hover:bg-[#5c202c] whitespace-nowrap shrink-0"
                      >
                        <MapPin className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>Visit</span>
                      </button>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-[#99a6b8]">
                    {found ? poi.lore : poi.hint}
                  </p>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="flex flex-col items-center">
        <div
          className="pointer-events-auto flex flex-col items-center transition-transform duration-200 ease-out"
          style={{
            transform: dockCollapsed ? 'translateY(calc(100% - 34px))' : 'translateY(0)',
          }}
        >
          <button
            type="button"
            onClick={onToggleDock}
            aria-expanded={!dockCollapsed}
            className="flex cursor-pointer items-center gap-1.5 border border-b-0 border-[#3a4658]/45 bg-[#0c1019]/90 px-3.5 py-1.5 text-xs font-medium text-[#b5c1d1] transition-colors duration-150 hover:text-[#f0ebe2] focus-visible:outline-2 focus-visible:outline-[#c94a58] whitespace-nowrap shrink-0"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Hide Controls</span>
              </>
            )}
          </button>

          <div
            aria-hidden={dockCollapsed}
            className={`w-full max-w-[min(940px,95vw)] border border-[#3a4658]/50 bg-[#0c1019]/92 px-3 py-2.5 transition-opacity duration-150 sm:px-4 ${
              dockCollapsed ? 'pointer-events-none invisible opacity-0' : 'opacity-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Camera View Presets (always available; selecting switches smoothly to Free-Fly) */}
              <div
                className="flex items-center gap-1 overflow-x-auto bg-[#131926] p-1"
                role="tablist"
                aria-label="Camera views"
              >
                {CAMERA_PRESETS.map((preset, index) => {
                  const isActive = !isPlayerMode && activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => onSelectPreset(preset.id)}
                      className={`cursor-pointer px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c94a58] ${
                        isActive
                          ? 'bg-[#8d2431] text-[#f7f2ec]'
                          : 'text-[#a2b0c2] hover:bg-[#1c2536] hover:text-[#ece7de]'
                      }`}
                    >
                      {index + 1}. {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Environment & Exploration Controls */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleFog}
                  aria-pressed={fogEnabled}
                  className={`flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c94a58] ${
                    fogEnabled
                      ? 'border-[#5a6c85]/60 bg-[#1a2232] text-[#e8e3da]'
                      : 'border-[#333f52]/50 bg-[#101520] text-[#7f8da1] hover:text-[#cfd7e2]'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Fog</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleBounds}
                  aria-pressed={boundsVisible}
                  className={`flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c94a58] ${
                    boundsVisible
                      ? 'border-[#c94a58]/70 bg-[#3a1820] text-[#f4d7da]'
                      : 'border-[#333f52]/50 bg-[#101520] text-[#98a6b8] hover:text-[#e6e2da]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Colliders</span>
                </button>

                <div
                  className={`flex items-center gap-1.5 border px-2 py-1 text-xs font-medium transition-colors duration-150 ${
                    audioEnabled
                      ? 'border-[#b97743]/70 bg-[#2e1e15] text-[#f0d2b6]'
                      : 'border-[#333f52]/50 bg-[#101520] text-[#98a6b8]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={onToggleAudio}
                    aria-pressed={audioEnabled}
                    title={audioEnabled ? 'Mute soundtrack & SFX' : 'Enable soundtrack & SFX'}
                    className="flex cursor-pointer items-center gap-1.5 py-0.5 hover:text-[#ffffff] focus-visible:outline-2 focus-visible:outline-[#c94a58] whitespace-nowrap shrink-0"
                  >
                    {audioEnabled ? (
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Audio</span>
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={audioEnabled ? Math.round(audioVolume * 100) : 0}
                    onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                    aria-label="Master audio volume"
                    title={`Volume ${audioEnabled ? Math.round(audioVolume * 100) : 0}%`}
                    className="h-1 w-14 cursor-pointer accent-[#c94a58]"
                  />
                </div>

                <button
                  type="button"
                  onClick={onToggleChronicle}
                  aria-pressed={chronicleOpen}
                  title="Toggle Shrine Chronicle (J)"
                  className={`flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c94a58] ${
                    chronicleOpen
                      ? 'border-[#c94a58]/75 bg-[#3a1820] text-[#f4d7da]'
                      : 'border-[#333f52]/50 bg-[#101520] text-[#98a6b8] hover:text-[#e6e2da]'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="tabular-nums">
                    Relics {discoveryState.discoveredIds.length}/{discoveryState.totalCount}
                  </span>
                </button>

                <div
                  className="flex items-center border border-[#333f52]/60 bg-[#101520] p-0.5 text-[11px] font-medium"
                  role="group"
                  aria-label="Graphics quality preset"
                  title="Graphics quality (LOW recommended for integrated GPUs)"
                >
                  {(['low', 'medium', 'high'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => onChangeGraphicsQuality(tier)}
                      aria-pressed={graphicsQuality === tier}
                      className={`cursor-pointer px-2 py-1 text-[11px] font-medium uppercase transition-colors whitespace-nowrap shrink-0 ${
                        graphicsQuality === tier
                          ? 'bg-[#8d2431] text-[#f7f2ec]'
                          : 'text-[#8f9eb3] hover:text-[#ece7de]'
                      }`}
                    >
                      {tier === 'medium' ? 'Med' : tier}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onToggleStats}
                  aria-pressed={statsVisible}
                  title="Toggle performance stats (P)"
                  className={`flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c94a58] ${
                    statsVisible
                      ? 'border-[#647b99]/70 bg-[#182436] text-[#e6e2da]'
                      : 'border-[#333f52]/50 bg-[#101520] text-[#98a6b8] hover:text-[#e6e2da]'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Stats</span>
                </button>

                {isPlayerMode && (
                  <button
                    type="button"
                    onClick={onToggleAutoRespawn}
                    aria-pressed={encounter.autoRespawnTestMode}
                    title="Optional test mode: automatically respawn defeated enemies after a delay"
                    className={`flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c94a58] ${
                      encounter.autoRespawnTestMode
                        ? 'border-[#d29b4a]/75 bg-[#2e2214] text-[#f3dfb8]'
                        : 'border-[#333f52]/50 bg-[#101520] text-[#98a6b8] hover:text-[#e6e2da]'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Respawn</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onResetView}
                  title={isPlayerMode ? 'Restart encounter & reset samurai' : 'Reset to Main Vista'}
                  className="flex cursor-pointer items-center gap-1 border border-[#333f52]/50 bg-[#101520] px-2.5 py-1.5 text-xs font-medium text-[#98a6b8] transition-colors duration-150 hover:text-[#f0ebe2] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#c94a58]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between gap-3 border-t border-[#2d3748]/50 pt-1.5 text-[11px] text-[#8391a5]">
              <span className="flex items-center gap-1.5 truncate">
                <Compass className="h-3 w-3 shrink-0 text-[#b46842]" aria-hidden="true" />
                {isPlayerMode ? (
                  <>
                    LMB/K Combo · Shift+LMB/Q Dash Slash · RMB/L Vertical · U Double · O Finisher ·
                    G Guard/Parry · F Dodge · 2x Shift Shadow Dash · R Stance · Tab Lock-On · E Inspect
                  </>
                ) : (
                  <>Drag Look · Scroll Zoom · WASD Fly · Q/E Altitude · Shift Boost</>
                )}
              </span>
              <span className="hidden shrink-0 whitespace-nowrap text-[#6e7c90] md:inline">
                V {isPlayerMode ? 'Free-Fly' : 'Character'} · J Relics · P Stats · H Hide · Esc
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
