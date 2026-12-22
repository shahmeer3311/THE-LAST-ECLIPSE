import type { GraphicsQualityPreset } from '../world/graphicsQuality';
import type { MagicAbilityId } from '../world/types';

/** Stable campaign level identifiers — never key logic or saves off display names. */
export type CampaignLevelId =
  | 'forgotten_shrine'
  | 'cursed_bamboo_forest'
  | 'frozen_temple'
  | 'crimson_fortress'
  | 'realm_of_dark_soul';

export interface LevelSpawnConfig {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface LevelEnemyGroupConfig {
  id: string;
  label: string;
  archetype: string;
  count: number;
  triggerArea: string;
}

export interface LevelObjectiveConfig {
  id: string;
  text: string;
}

export interface LevelBossConfig {
  id: string;
  name: string;
  title: string;
  phases: number;
  /** Whether the boss identity is revealed before the player unlocks this level. */
  knownAtStart: boolean;
}

export interface LevelCompletionConfig {
  type: 'defeat_boss';
  bossId: string;
}

export interface LevelAtmosphereAudioConfig {
  ambienceKey: string;
  fogHex: string;
  moonColor: string;
  flameTint: string;
  windIntensity: number;
}

export interface LevelEnvironmentConfig {
  sceneKey: string;
  defaultCameraPreset: string;
  areaCount: number;
}

/** Permanent upgrades granted on first completion of a level (0 / empty for Level 1 baseline). */
export interface LevelRewardConfig {
  maxHpBonus: number;
  maxSoulEnergyBonus: number;
  unlockAbilities: readonly MagicAbilityId[];
  weaponUpgradeId: string | null;
}

/** Self-contained declarative manifest defining a single campaign level. */
export interface LevelManifest {
  id: CampaignLevelId;
  order: number;
  displayName: string;
  subtitle: string;
  description: string;
  artworkKey: CampaignLevelId;
  /** True only for levels with a playable 3D runtime adapter wired into LevelManager. */
  implemented: boolean;
  /** Stable ID of the prerequisite level required to unlock this level, or null for Level 1. */
  unlockRequiresLevelId: CampaignLevelId | null;
  environment: LevelEnvironmentConfig;
  spawn: LevelSpawnConfig;
  enemyGroups: readonly LevelEnemyGroupConfig[];
  objectives: readonly LevelObjectiveConfig[];
  boss: LevelBossConfig;
  completion: LevelCompletionConfig;
  atmosphereAudio: LevelAtmosphereAudioConfig;
  rewards: LevelRewardConfig;
}

/**
 * Permanent player progression that survives level transitions and browser reloads.
 * Explicitly separated from temporary combat state (HP damage, positions, buffs, spell VFX).
 */
export interface PermanentPlayerProgression {
  unlockedAbilities: MagicAbilityId[];
  maxHpBonus: number;
  maxSoulEnergyBonus: number;
  weaponUpgrades: string[];
  unlockedRelicCount: number;
}

/** Persistent player preferences stored alongside the campaign save. */
export interface CampaignSettingsSnapshot {
  graphicsQuality?: GraphicsQualityPreset;
  audioVolume?: number;
  audioMuted?: boolean;
}

/** Current versioned save payload stored in browser localStorage. */
export interface CampaignSaveData {
  version: 1;
  updatedAtIso: string;
  currentLevelId: CampaignLevelId;
  unlockedLevelIds: CampaignLevelId[];
  completedLevelIds: CampaignLevelId[];
  defeatedBossIds: string[];
  permanentProgression: PermanentPlayerProgression;
  settings: CampaignSettingsSnapshot;
}

/** Per-level derived presentation state for the Level Select screen and HUD. */
export interface CampaignLevelEntryState {
  manifest: LevelManifest;
  isUnlocked: boolean;
  isCompleted: boolean;
  isBossDefeated: boolean;
  isCurrent: boolean;
  isSelected: boolean;
  isPlayable: boolean;
}

/** Read-only campaign snapshot emitted to React views. */
export interface CampaignSnapshot {
  levels: CampaignLevelEntryState[];
  currentLevelId: CampaignLevelId;
  selectedLevelId: CampaignLevelId;
  activeLoadedLevelId: CampaignLevelId | null;
  hasExistingSave: boolean;
  completedCount: number;
  totalLevels: number;
  defeatedBossCount: number;
  progressPercent: number;
  permanentProgression: PermanentPlayerProgression;
  settings: CampaignSettingsSnapshot;
  lastUnlockedLevelId: CampaignLevelId | null;
}
