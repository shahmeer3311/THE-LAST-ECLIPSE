import React, { useEffect, useState } from 'react';
import { ArrowRight, Crown, FastForward, Map, RotateCcw } from 'lucide-react';
import type { BossStateSnapshot } from '../world/types';

interface BossHUDProps {
  visible: boolean;
  boss: BossStateSnapshot;
  playerDead: boolean;
  dockCollapsed: boolean;
  onSkipIntro: () => void;
  onRestartBoss: () => void;
  onContinueExploring: () => void;
  unlockedNextLevelLabel?: string | null;
  onOpenLevelSelect?: () => void;
  onContinueNextLevel?: () => void;
}

/**
 * Diegetic dark-fantasy boss HUD for The Skeletal King encounter.
 * Strictly zero backdrop-filter / backdrop-blur for Intel integrated GPU performance.
 */
export const BossHUD = React.memo<BossHUDProps>(function BossHUD({
  visible,
  boss,
  playerDead,
  dockCollapsed,
  onSkipIntro,
  onRestartBoss,
  onContinueExploring,
  unlockedNextLevelLabel,
  onOpenLevelSelect,
  onContinueNextLevel,
}) {
  const [delayedPct, setDelayedPct] = useState(100);
  const [defeatDismissed, setDefeatDismissed] = useState(false);

  const hpPct = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100));

  useEffect(() => {
    if (boss.status === 'dormant' || boss.status === 'intro' || hpPct >= delayedPct) {
      setDelayedPct(hpPct);
      return;
    }
    const timer = window.setTimeout(() => {
      setDelayedPct(hpPct);
    }, 340);
    return () => window.clearTimeout(timer);
  }, [hpPct, delayedPct, boss.status]);

  useEffect(() => {
    if (boss.status !== 'defeated') {
      setDefeatDismissed(false);
    }
  }, [boss.status]);

  if (!visible || boss.status === 'dormant') {
    return null;
  }

  // Cinematic Boss Intro Letterbox & Title Card
  if (boss.status === 'intro') {
    return (
      <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between">
        <div
          className="h-[13vh] w-full"
          style={{
            background:
              'linear-gradient(to bottom, rgba(6, 8, 13, 0.96) 0%, rgba(6, 8, 13, 0.65) 72%, rgba(6, 8, 13, 0) 100%)',
          }}
        />

        <div className="relative flex flex-col items-center justify-end pb-14 text-center sm:pb-16">
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[38vh]"
            style={{
              background:
                'linear-gradient(to top, rgba(6, 8, 13, 0.96) 0%, rgba(6, 8, 13, 0.72) 55%, rgba(6, 8, 13, 0) 100%)',
            }}
          />

          <div className="relative mx-auto flex max-w-2xl flex-col items-center px-6">
            <Crown className="mb-2 h-6 w-6 text-[#d29b4a]" aria-hidden="true" />
            <div className="mb-2 h-px w-48 bg-gradient-to-r from-transparent via-[#c94a58] to-transparent" />
            <h2 className="font-display text-3xl font-semibold tracking-[0.22em] text-[#f4efe6] sm:text-5xl">
              {boss.name}
            </h2>
            <p className="mt-2 font-display text-xs tracking-[0.26em] text-[#c78666] sm:text-sm">
              {boss.title}
            </p>
            <div className="mt-2.5 h-px w-36 bg-gradient-to-r from-transparent via-[#d29b4a]/75 to-transparent" />

            <button
              type="button"
              onClick={onSkipIntro}
              className="pointer-events-auto mt-6 flex cursor-pointer items-center gap-2 border border-[#5a6678]/70 bg-[#0d121d]/92 px-4 py-1.5 text-xs font-medium tracking-wider text-[#dbe3ee] transition-colors hover:border-[#c94a58] hover:text-[#ffffff]"
            >
              <FastForward className="h-3.5 w-3.5 text-[#c94a58]" aria-hidden="true" />
              <span>Skip Intro [Space / Enter]</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Boss Defeated Victory Overlay
  if (boss.status === 'defeated') {
    if (defeatDismissed || playerDead) return null;
    return (
      <div className="pointer-events-auto fixed left-1/2 top-24 z-30 w-[min(480px,92vw)] -translate-x-1/2 text-center">
        <div className="border border-[#d29b4a]/80 bg-[#0b0f17]/95 px-6 py-5">
          <div className="mx-auto mb-2 flex items-center justify-center gap-2 text-[#d6a366]">
            <div className="h-px w-10 bg-[#d29b4a]/50" />
            <Crown className="h-4 w-4" aria-hidden="true" />
            <div className="h-px w-10 bg-[#d29b4a]/50" />
          </div>
          <p className="text-[10px] font-medium uppercase tracking-[0.28em] text-[#d6a366]">
            Encounter Complete
          </p>
          <h2 className="mt-1.5 font-display text-xl font-semibold tracking-[0.18em] text-[#f3eee5] sm:text-2xl">
            THE SKELETAL KING FALLEN
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-[#adb8c8]">
            The ancient sovereign dissolves into black ink and ember beneath the Blood-Red Moon.
            The Forgotten Kingdom remembers your blade.
          </p>
          {unlockedNextLevelLabel && (
            <p className="mt-3 border border-[#d29b4a]/45 bg-[#15120d] px-3 py-2 text-[11px] font-medium tracking-wide text-[#e6c48a]">
              Level 1 Complete · {unlockedNextLevelLabel} Unlocked
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {unlockedNextLevelLabel && onContinueNextLevel && (
              <button
                type="button"
                onClick={onContinueNextLevel}
                className="flex cursor-pointer items-center gap-1.5 border border-[#d29b4a]/85 bg-[#8d2431] px-4 py-2 text-xs font-medium tracking-wider text-[#f7f2ec] transition-colors hover:bg-[#a62d3c]"
              >
                <span>Continue</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {onOpenLevelSelect && (
              <button
                type="button"
                onClick={onOpenLevelSelect}
                className="flex cursor-pointer items-center gap-1.5 border border-[#4a576a]/75 bg-[#141c2a] px-4 py-2 text-xs font-medium tracking-wider text-[#dbe3ee] transition-colors hover:border-[#c94a58] hover:text-[#ffffff]"
              >
                <Map className="h-3.5 w-3.5 text-[#c94a58]" aria-hidden="true" />
                <span>Level Select</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRestartBoss}
              className="flex cursor-pointer items-center gap-1.5 border border-[#4a576a]/75 bg-[#141c2a] px-4 py-2 text-xs font-medium tracking-wider text-[#cfd8e5] transition-colors hover:border-[#c94a58] hover:text-[#ffffff]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restart Boss</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDefeatDismissed(true);
                onContinueExploring();
              }}
              className="cursor-pointer border border-[#4a576a]/70 bg-[#141c2a] px-4 py-2 text-xs font-medium tracking-wider text-[#cfd8e5] transition-colors hover:border-[#788aa4] hover:text-[#ffffff]"
            >
              Continue Exploring
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Active Battle, Phase Transition & Dissolve Health Bar
  const showPhaseBanner = Boolean(boss.bannerText) && boss.status !== 'defeating';

  return (
    <>
      {showPhaseBanner && (
        <div className="pointer-events-none fixed left-1/2 top-24 z-30 w-[min(440px,90vw)] -translate-x-1/2 text-center">
          <div className="border border-[#c94a58]/75 bg-[#0b0f17]/92 px-5 py-3">
            <p className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#d6a366]">
              Phase {boss.phase === 2 ? 'II' : 'I'}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-semibold tracking-[0.18em] text-[#f4efe6]">
              {boss.bannerText}
            </h2>
            {boss.bannerSubtext && (
              <p className="mt-1 text-xs text-[#b5c0cf]">{boss.bannerSubtext}</p>
            )}
          </div>
        </div>
      )}

      {/* Boss Bar positioned cleanly above the bottom dock and clear of MagicHUD down to 1024px */}
      <div
        aria-label="Boss health bar"
        data-testid="boss-hud"
        className={`pointer-events-none fixed left-1/2 z-20 w-[min(520px,calc(100vw-460px))] min-w-[260px] -translate-x-1/2 ${
          dockCollapsed ? 'bottom-14' : 'bottom-48'
        }`}
      >
        <div className="border border-[#3a4658]/60 bg-[#0b0f17]/92 px-3.5 py-2.5 sm:px-4">
          <div className="flex items-end justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Crown
                className={`h-4 w-4 shrink-0 ${boss.phase === 2 ? 'text-[#e04856]' : 'text-[#d29b4a]'}`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h3 className="truncate font-display text-xs font-semibold tracking-[0.18em] text-[#f0ebe2] sm:text-sm">
                  {boss.name}
                </h3>
                <p className="truncate text-[10px] uppercase tracking-[0.16em] text-[#c78666]">
                  {boss.phaseLabel}
                  {boss.isStaggered ? ' · Staggered' : ''}
                  {!boss.isStaggered && boss.activeAttackLabel
                    ? ` · ${boss.activeAttackLabel}`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="font-mono text-[11px] tabular-nums text-[#e6dfd4] sm:text-xs">
                {Math.max(0, Math.ceil(boss.hp))} / {boss.maxHp}
              </span>
              <button
                type="button"
                onClick={onRestartBoss}
                title="Restart Skeletal King battle"
                className="pointer-events-auto flex cursor-pointer items-center gap-1 border border-[#3a4658]/70 bg-[#141b27] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#aeb9ca] transition-colors duration-150 hover:border-[#c94a58] hover:text-[#ffffff] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#c94a58]"
              >
                <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                <span>Restart</span>
              </button>
            </div>
          </div>

          {/* Health gauge with delayed trailing gold damage drain + Phase II threshold tick at 55% */}
          <div className="relative mt-2 h-2.5 w-full overflow-hidden border border-[#4a353b]/85 bg-[#140d11]">
            <div
              className="absolute inset-y-0 left-0 bg-[#d8ab72]/85 transition-[width] duration-300 ease-out"
              style={{ width: `${delayedPct}%` }}
            />
            <div
              className={`absolute inset-y-0 left-0 transition-[width,background-color] duration-100 ${
                boss.phase === 2 ? 'bg-[#d42c3e]' : 'bg-[#9f2331]'
              }`}
              style={{ width: `${hpPct}%` }}
            />
            {/* Phase II transition marker (55% HP) */}
            <div
              aria-hidden="true"
              className="absolute inset-y-0 w-px bg-[#f2d69f]/70"
              style={{ left: '55%' }}
            />
          </div>
        </div>
      </div>
    </>
  );
});
