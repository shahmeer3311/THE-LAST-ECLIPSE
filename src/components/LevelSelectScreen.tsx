import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  Play,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Swords,
} from 'lucide-react';
import level1Art from '../assets/images/level_1_forgotten_shrine_1797761523480.jpg';
import level2Art from '../assets/images/level_2_cursed_bamboo_1797761523455.jpg';
import level3Art from '../assets/images/level_3_frozen_temple_1797761523833.jpg';
import level4Art from '../assets/images/level_4_crimson_fortress_1797761523172.jpg';
import level5Art from '../assets/images/level_5_dark_soul_realm_1797761524174.jpg';
import type { CampaignLevelEntryState, CampaignLevelId, CampaignSnapshot } from '../campaign/types';

const LEVEL_ARTWORK: Record<CampaignLevelId, { src: string; alt: string; scaleClass: string; fallback: string }> = {
  forgotten_shrine: {
    src: level1Art,
    alt: 'The Forgotten Shrine courtyard under a blood-red moon',
    scaleClass: 'scale-[1.07]',
    fallback: 'linear-gradient(135deg, #1b1116 0%, #0d121d 60%, #2a1019 100%)',
  },
  cursed_bamboo_forest: {
    src: level2Art,
    alt: 'The Cursed Bamboo Forest shrouded in dark mist',
    scaleClass: 'scale-[1.03]',
    fallback: 'linear-gradient(135deg, #0d1816 0%, #090e14 60%, #1d2624 100%)',
  },
  frozen_temple: {
    src: level3Art,
    alt: 'The Frozen Temple perched above pale ice cliffs',
    scaleClass: 'scale-[1.03]',
    fallback: 'linear-gradient(135deg, #0f1a28 0%, #0a1019 60%, #1e2f44 100%)',
  },
  crimson_fortress: {
    src: level4Art,
    alt: 'The Crimson Fortress glowing beneath ember clouds',
    scaleClass: 'scale-[1.03]',
    fallback: 'linear-gradient(135deg, #270e14 0%, #110c12 60%, #3a141c 100%)',
  },
  realm_of_dark_soul: {
    src: level5Art,
    alt: 'The Realm of the Dark Soul fractured in shadow and crimson ink',
    scaleClass: 'scale-[1.03]',
    fallback: 'linear-gradient(135deg, #120d1b 0%, #08090f 60%, #261224 100%)',
  },
};

function formatAbilityLabel(id: string): string {
  switch (id) {
    case 'soul_flame':
      return 'Soul Flame';
    case 'crimson_fireball':
      return 'Crimson Fireball';
    case 'frost_seal':
      return 'Frost Seal';
    default:
      return id.replace(/_/g, ' ');
  }
}

function getLevelStatusMeta(entry: CampaignLevelEntryState): {
  label: string;
  compactLabel: string;
  colorClass: string;
  icon: 'completed' | 'playable' | 'upcoming' | 'locked';
} {
  if (entry.isCompleted) {
    return {
      label: 'Completed',
      compactLabel: 'Completed',
      colorClass: 'text-[#d6a366]',
      icon: 'completed',
    };
  }
  if (entry.isUnlocked && !entry.manifest.implemented) {
    return {
      label: 'Unlocked · Coming Soon',
      compactLabel: 'Coming Soon',
      colorClass: 'text-[#c7a06d]',
      icon: 'upcoming',
    };
  }
  if (entry.isPlayable) {
    return {
      label: 'Available',
      compactLabel: 'Available',
      colorClass: 'text-[#d8616e]',
      icon: 'playable',
    };
  }
  return {
    label: 'Locked',
    compactLabel: 'Locked',
    colorClass: 'text-[#7f8ea3]',
    icon: 'locked',
  };
}

interface LevelSelectScreenProps {
  snapshot: CampaignSnapshot;
  onSelectLevel: (levelId: CampaignLevelId) => void;
  onEnterLevel: (levelId: CampaignLevelId) => void;
  onBack: () => void;
  onResetCampaign: () => void;
}

/**
 * Campaign Level Select overlay.
 * Uses static bundled artwork with zero backdrop-blur to preserve Intel integrated GPU headroom.
 */
export function LevelSelectScreen({
  snapshot,
  onSelectLevel,
  onEnterLevel,
  onBack,
  onResetCampaign,
}: LevelSelectScreenProps) {
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Partial<Record<CampaignLevelId, boolean>>>({});

  const selectedEntry =
    snapshot.levels.find((lvl) => lvl.manifest.id === snapshot.selectedLevelId) ?? snapshot.levels[0];
  const selectedStatus = getLevelStatusMeta(selectedEntry);
  const selectedArt = LEVEL_ARTWORK[selectedEntry.manifest.id];
  const showBossName =
    selectedEntry.manifest.boss.knownAtStart ||
    selectedEntry.isUnlocked ||
    selectedEntry.isBossDefeated;
  const prerequisiteEntry = selectedEntry.manifest.unlockRequiresLevelId
    ? snapshot.levels.find((l) => l.manifest.id === selectedEntry.manifest.unlockRequiresLevelId)
    : null;

  const permanent = snapshot.permanentProgression;
  const abilitiesSummary =
    permanent.unlockedAbilities.length > 0
      ? permanent.unlockedAbilities.map(formatAbilityLabel).join(' · ')
      : 'None';

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[#090c12]/96 text-[#e8e3da]"
      role="dialog"
      aria-modal="true"
      aria-label="Campaign Level Select"
    >
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2e3848]/70 bg-[#0b0f17] px-5 py-3.5 sm:px-8">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="flex cursor-pointer items-center gap-1.5 border border-[#3d4a5e]/70 bg-[#121824] px-3 py-1.5 text-xs font-medium tracking-wider text-[#cfd8e5] transition-colors hover:border-[#c94a58] hover:text-[#ffffff]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.26em] text-[#c78666]">
              Inkbound · Five-Act Campaign
            </p>
            <h1 className="font-display text-lg font-semibold tracking-[0.18em] text-[#f3eee5] sm:text-xl">
              THE FORGOTTEN KINGDOM
            </h1>
          </div>
        </div>

        {/* Campaign Overall Progress */}
        <div className="flex flex-wrap items-center gap-5">
          <div className="min-w-[180px]">
            <div className="flex items-center justify-between gap-3 text-[11px] text-[#aab6c7]">
              <span>
                {snapshot.completedCount} / {snapshot.totalLevels} Levels ·{' '}
                {snapshot.defeatedBossCount} / {snapshot.totalLevels} Bosses
              </span>
              <span className="font-mono tabular-nums text-[#d6a366]">
                {snapshot.progressPercent}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden border border-[#364152] bg-[#141a25]">
              <div
                className="h-full bg-[#b83444] transition-[width] duration-300"
                style={{ width: `${snapshot.progressPercent}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="flex cursor-pointer items-center gap-1.5 border border-[#4a353b]/80 bg-[#171115] px-3 py-1.5 text-xs font-medium tracking-wider text-[#c89a9f] transition-colors hover:border-[#c94a58] hover:text-[#f7d8dc]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Campaign</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* Left: Five Campaign Entries */}
        <nav
          aria-label="Campaign chapters"
          className="flex w-full shrink-0 flex-col gap-2 border-b border-[#2a3444]/70 bg-[#0b0f17]/80 p-4 sm:p-5 lg:w-[412px] lg:overflow-y-auto lg:border-b-0 lg:border-r"
        >
          <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.24em] text-[#7f8ea3]">
            Chapters
          </p>
          {snapshot.levels.map((entry) => {
            const status = getLevelStatusMeta(entry);
            const art = LEVEL_ARTWORK[entry.manifest.id];
            const isSelected = entry.isSelected;
            const bossKnown =
              entry.manifest.boss.knownAtStart || entry.isUnlocked || entry.isBossDefeated;
            return (
              <button
                key={entry.manifest.id}
                type="button"
                onClick={() => onSelectLevel(entry.manifest.id)}
                aria-pressed={isSelected}
                className={`group flex w-full min-w-0 cursor-pointer items-center gap-3 overflow-hidden border p-2.5 text-left transition-colors ${
                  isSelected
                    ? 'border-[#c94a58] bg-[#161a26]'
                    : entry.isUnlocked
                      ? 'border-[#333f52] bg-[#0f141e] hover:border-[#63748c]'
                      : 'border-[#252e3c] bg-[#0b0f16] opacity-78 hover:border-[#49566a]'
                }`}
              >
                <div
                  className="relative h-[52px] w-[84px] shrink-0 overflow-hidden border border-[#2f3949]"
                  style={{ background: art.fallback }}
                >
                  {!brokenImages[entry.manifest.id] && (
                    <img
                      src={art.src}
                      alt={art.alt}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [entry.manifest.id]: true }))
                      }
                      className={`h-full w-full object-cover ${art.scaleClass} ${
                        entry.isUnlocked ? '' : 'grayscale brightness-50'
                      }`}
                    />
                  )}
                  {!entry.isUnlocked && (
                    <div className="absolute inset-0 flex items-center justify-center bg-[#070a10]/55">
                      <Lock className="h-4 w-4 text-[#9aa8bc]" aria-hidden="true" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em]">
                    <span className="shrink-0 whitespace-nowrap text-[#8e9db2]">
                      Act {entry.manifest.order}
                    </span>
                    <span className="shrink-0 text-[#4c5a6e]">·</span>
                    <span className={`inline-flex min-w-0 items-center gap-1 whitespace-nowrap ${status.colorClass}`}>
                      {status.icon === 'completed' && (
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      {status.icon === 'upcoming' && (
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      {status.icon === 'locked' && (
                        <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      {status.icon === 'playable' && (
                        <Swords className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{status.compactLabel}</span>
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-display text-[13px] font-semibold tracking-[0.04em] text-[#f0ebe2]">
                    {entry.manifest.displayName}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[#8d9bad]">
                    {bossKnown ? entry.manifest.boss.name : 'Unknown Sovereign'}
                  </p>
                </div>
              </button>
            );
          })}

          {/* Permanent Progression Summary */}
          <div className="mt-auto border-t border-[#2a3444]/70 pt-4 text-[11px]">
            <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#c78666]">
              Permanent Progression
            </p>
            <div className="mt-2 space-y-1.5 text-[#aab6c7]">
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c94a58]" aria-hidden="true" />
                <span>{abilitiesSummary}</span>
              </div>
              <div className="flex items-center gap-2">
                <Shield className="h-3.5 w-3.5 shrink-0 text-[#d6a366]" aria-hidden="true" />
                <span>
                  HP Bonus +{permanent.maxHpBonus} · Soul Energy +{permanent.maxSoulEnergyBonus}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Crown className="h-3.5 w-3.5 shrink-0 text-[#9aa8bc]" aria-hidden="true" />
                <span>
                  {permanent.weaponUpgrades.length} Weapon Upgrades · {permanent.unlockedRelicCount}{' '}
                  Relics
                </span>
              </div>
            </div>
          </div>
        </nav>

        {/* Right: Selected Level Artwork & Details */}
        <section className="flex min-w-0 flex-1 flex-col bg-[#090c12]">
          <div
            className="relative h-56 w-full shrink-0 overflow-hidden border-b border-[#2a3444]/70 sm:h-72 lg:h-[46%]"
            style={{ background: selectedArt.fallback }}
          >
            {!brokenImages[selectedEntry.manifest.id] && (
              <img
                src={selectedArt.src}
                alt={selectedArt.alt}
                referrerPolicy="no-referrer"
                onError={() =>
                  setBrokenImages((prev) => ({ ...prev, [selectedEntry.manifest.id]: true }))
                }
                className={`h-full w-full object-cover ${selectedArt.scaleClass} ${
                  selectedEntry.isUnlocked ? '' : 'grayscale brightness-[0.42]'
                }`}
              />
            )}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(to top, rgba(9, 12, 18, 0.98) 0%, rgba(9, 12, 18, 0.42) 55%, rgba(9, 12, 18, 0.25) 100%)',
              }}
            />

            <div className="absolute inset-x-0 bottom-0 px-6 pb-5 sm:px-8">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em]">
                <span className="text-[#c78666]">Level {selectedEntry.manifest.order}</span>
                <span className="text-[#566478]">·</span>
                <span className={selectedStatus.colorClass}>{selectedStatus.label}</span>
                {selectedEntry.isCurrent && (
                  <>
                    <span className="text-[#566478]">·</span>
                    <span className="text-[#e8e3da]">Current Chapter</span>
                  </>
                )}
              </div>
              <h2 className="mt-1 font-display text-2xl font-semibold tracking-[0.14em] text-[#f5f0e7] sm:text-3xl">
                {selectedEntry.manifest.displayName}
              </h2>
              <p className="mt-0.5 text-xs tracking-wide text-[#aab6c7]">
                {selectedEntry.manifest.subtitle}
              </p>
            </div>
          </div>

          {/* Details Body */}
          <div className="flex flex-1 flex-col justify-between gap-5 px-6 py-5 sm:px-8">
            <div className="max-w-2xl space-y-4">
              <p className="text-sm leading-relaxed text-[#c6d0de]">
                {selectedEntry.manifest.description}
              </p>

              {/* Unboxed Metadata Row */}
              <div className="grid gap-3 border-t border-[#26303f] pt-4 text-xs sm:grid-cols-2">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#7f8ea3]">
                    Guardian Boss
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 font-display text-sm tracking-wider text-[#f0ebe2]">
                    <Skull className="h-3.5 w-3.5 text-[#c94a58]" aria-hidden="true" />
                    <span>{showBossName ? selectedEntry.manifest.boss.name : 'Unknown Sovereign'}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#95a4b8]">
                    {selectedEntry.isBossDefeated
                      ? 'Defeated'
                      : showBossName
                        ? `${selectedEntry.manifest.boss.title} · ${selectedEntry.manifest.boss.phases} Phases`
                        : 'Unlock this chapter to reveal its guardian'}
                  </p>
                </div>

                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#7f8ea3]">
                    Objectives
                  </p>
                  <ul className="mt-1 space-y-1 text-[12px] text-[#b8c3d3]">
                    {selectedEntry.manifest.objectives.map((obj) => (
                      <li key={obj.id}>· {obj.text}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Contextual Notice for Upcoming or Locked Chapters */}
              {selectedEntry.isUnlocked && !selectedEntry.manifest.implemented && (
                <div className="border border-[#d29b4a]/50 bg-[#15120d] px-4 py-3 text-xs text-[#e0c8a4]">
                  <p className="font-medium uppercase tracking-[0.18em] text-[#d6a366]">
                    Unlocked — Coming in a Future Update
                  </p>
                  <p className="mt-1 text-[#c2b299]">
                    Your victory at The Forgotten Shrine has opened the path to{' '}
                    {selectedEntry.manifest.displayName}. This chapter&apos;s 3D world is registered
                    in the campaign manifest and awaits future construction.
                  </p>
                </div>
              )}

              {!selectedEntry.isUnlocked && (
                <div className="flex items-start gap-2.5 border border-[#323d4f] bg-[#0e131d] px-4 py-3 text-xs text-[#9aa8bc]">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#7f8ea3]" aria-hidden="true" />
                  <p>
                    Locked. Complete{' '}
                    <span className="font-medium text-[#e6dfd4]">
                      {prerequisiteEntry?.manifest.displayName ?? 'the previous chapter'}
                    </span>{' '}
                    to break the seal and unlock this act.
                  </p>
                </div>
              )}
            </div>

            {/* Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#26303f] pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!selectedEntry.isPlayable}
                  onClick={() => onEnterLevel(selectedEntry.manifest.id)}
                  className={`flex items-center gap-2 border px-6 py-2.5 text-sm font-medium tracking-wider transition-colors ${
                    selectedEntry.isPlayable
                      ? 'cursor-pointer border-[#c94a58]/85 bg-[#8d2431] text-[#f7f2ec] hover:bg-[#a62d3c]'
                      : 'cursor-not-allowed border-[#313b4b] bg-[#141923] text-[#6d7b90]'
                  }`}
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {selectedEntry.isCompleted
                      ? 'Replay Level'
                      : selectedEntry.isPlayable
                        ? 'Enter Level'
                        : selectedEntry.isUnlocked
                          ? 'Coming Soon'
                          : 'Locked'}
                  </span>
                </button>

                {selectedEntry.isUnlocked && !selectedEntry.manifest.implemented && (
                  <button
                    type="button"
                    onClick={() => onEnterLevel('forgotten_shrine')}
                    className="cursor-pointer border border-[#4a576a]/70 bg-[#121824] px-4 py-2.5 text-xs font-medium tracking-wider text-[#cfd8e5] transition-colors hover:border-[#c94a58] hover:text-[#ffffff]"
                  >
                    Replay Level 1
                  </button>
                )}
              </div>

              <span className="text-[11px] text-[#7c8ba0]">
                Esc returns · Progress saves automatically in this browser
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Explicit Inline Reset Campaign Confirmation Modal */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#05070b]/85 px-6"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="reset-campaign-title"
        >
          <div className="w-full max-w-md border border-[#c94a58]/70 bg-[#0d121b] p-6">
            <div className="flex items-center gap-2.5 text-[#d8616e]">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h2
                id="reset-campaign-title"
                className="font-display text-lg font-semibold tracking-[0.14em] text-[#f3eee5]"
              >
                RESET CAMPAIGN
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#b8c3d3]">
              This will permanently erase your unlocked chapters, completed levels, defeated bosses,
              and permanent upgrades saved in this browser. Graphics and audio settings are kept.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="cursor-pointer border border-[#4a576a]/70 bg-[#141c29] px-4 py-2 text-xs font-medium tracking-wider text-[#cfd8e5] hover:border-[#788aa4] hover:text-[#ffffff]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmResetOpen(false);
                  onResetCampaign();
                }}
                className="cursor-pointer border border-[#c94a58] bg-[#8d2431] px-4 py-2 text-xs font-medium tracking-wider text-[#f7f2ec] hover:bg-[#a62d3c]"
              >
                Erase &amp; Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
