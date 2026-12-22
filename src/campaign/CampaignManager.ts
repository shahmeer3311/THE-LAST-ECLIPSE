import {
  CAMPAIGN_LEVELS,
  DEFAULT_LEVEL_ID,
  getLevelManifest,
  getNextLevelId,
  isValidCampaignLevelId,
} from './levelRegistry';
import {
  type CampaignStorageAdapter,
  clearCampaignSave,
  createDefaultCampaignSave,
  createDefaultPermanentProgression,
  loadCampaignSave,
  writeCampaignSave,
} from './saveStorage';
import type {
  CampaignLevelEntryState,
  CampaignLevelId,
  CampaignSaveData,
  CampaignSettingsSnapshot,
  CampaignSnapshot,
  PermanentPlayerProgression,
} from './types';

/**
 * Central campaign progression controller.
 * Owns unlocked levels, completed levels, defeated bosses, overall progress,
 * permanent player progression, and safe localStorage persistence.
 */
export class CampaignManager {
  private readonly storage?: CampaignStorageAdapter | null;
  private save: CampaignSaveData;
  private hasExistingSave: boolean;
  private selectedLevelId: CampaignLevelId;
  private activeLoadedLevelId: CampaignLevelId | null = null;
  private lastUnlockedLevelId: CampaignLevelId | null = null;
  private readonly listeners = new Set<(snapshot: CampaignSnapshot) => void>();

  constructor(storage?: CampaignStorageAdapter | null) {
    this.storage = storage;
    const loaded = loadCampaignSave(storage);
    if (loaded) {
      this.save = loaded;
      this.hasExistingSave = true;
    } else {
      this.save = createDefaultCampaignSave();
      this.hasExistingSave = false;
    }
    this.selectedLevelId = this.save.currentLevelId;
  }

  public subscribe(listener: (snapshot: CampaignSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private persist(): void {
    this.hasExistingSave = true;
    writeCampaignSave(this.save, this.storage);
  }

  public getSnapshot(): CampaignSnapshot {
    const totalLevels = CAMPAIGN_LEVELS.length;
    const completedSet = new Set(this.save.completedLevelIds);
    const unlockedSet = new Set(this.save.unlockedLevelIds);
    const defeatedBossSet = new Set(this.save.defeatedBossIds);

    const levels: CampaignLevelEntryState[] = CAMPAIGN_LEVELS.map((manifest) => {
      const isUnlocked = unlockedSet.has(manifest.id);
      const isCompleted = completedSet.has(manifest.id);
      const isBossDefeated = defeatedBossSet.has(manifest.boss.id);
      return {
        manifest,
        isUnlocked,
        isCompleted,
        isBossDefeated,
        isCurrent: this.save.currentLevelId === manifest.id,
        isSelected: this.selectedLevelId === manifest.id,
        isPlayable: isUnlocked && manifest.implemented,
      };
    });

    const completedCount = this.save.completedLevelIds.length;
    const defeatedBossCount = this.save.defeatedBossIds.length;
    const progressPercent = Math.round((completedCount / Math.max(1, totalLevels)) * 100);

    return {
      levels,
      currentLevelId: this.save.currentLevelId,
      selectedLevelId: this.selectedLevelId,
      activeLoadedLevelId: this.activeLoadedLevelId,
      hasExistingSave: this.hasExistingSave,
      completedCount,
      totalLevels,
      defeatedBossCount,
      progressPercent,
      permanentProgression: {
        ...this.save.permanentProgression,
        unlockedAbilities: [...this.save.permanentProgression.unlockedAbilities],
        weaponUpgrades: [...this.save.permanentProgression.weaponUpgrades],
      },
      settings: { ...this.save.settings },
      lastUnlockedLevelId: this.lastUnlockedLevelId,
    };
  }

  public getPermanentProgression(): PermanentPlayerProgression {
    return {
      ...this.save.permanentProgression,
      unlockedAbilities: [...this.save.permanentProgression.unlockedAbilities],
      weaponUpgrades: [...this.save.permanentProgression.weaponUpgrades],
    };
  }

  public isLevelUnlocked(levelId: CampaignLevelId): boolean {
    return this.save.unlockedLevelIds.includes(levelId);
  }

  public isLevelCompleted(levelId: CampaignLevelId): boolean {
    return this.save.completedLevelIds.includes(levelId);
  }

  public canEnterLevel(levelId: CampaignLevelId): boolean {
    if (!isValidCampaignLevelId(levelId)) return false;
    return this.isLevelUnlocked(levelId) && getLevelManifest(levelId).implemented;
  }

  public setActiveLoadedLevel(levelId: CampaignLevelId | null): void {
    this.activeLoadedLevelId = levelId;
    this.emit();
  }

  public selectLevel(levelId: CampaignLevelId): void {
    if (!isValidCampaignLevelId(levelId)) return;
    this.selectedLevelId = levelId;
    this.emit();
  }

  /**
   * Starts a brand-new campaign at Level 1, preserving player hardware/audio settings
   * while clearing prior unlocks, completions, defeated bosses, and upgrades.
   */
  public startNewGame(): CampaignLevelId {
    const preservedSettings = { ...this.save.settings };
    this.save = createDefaultCampaignSave(preservedSettings);
    this.selectedLevelId = DEFAULT_LEVEL_ID;
    this.lastUnlockedLevelId = null;
    this.persist();
    this.emit();
    return DEFAULT_LEVEL_ID;
  }

  /**
   * Explicitly wipes campaign save data and resets state back to fresh Level 1 defaults.
   */
  public resetCampaign(): void {
    const preservedSettings = { ...this.save.settings };
    clearCampaignSave(this.storage);
    this.save = createDefaultCampaignSave(preservedSettings);
    this.hasExistingSave = false;
    this.selectedLevelId = DEFAULT_LEVEL_ID;
    this.lastUnlockedLevelId = null;
    this.emit();
  }

  /**
   * Resolves the level to launch for Continue.
   * Returns `{ levelId, isPlaceholder }` so UI can open Level Select gracefully if the
   * player's next unlocked level is upcoming content (e.g. Level 2 before Act II is built).
   */
  public resolveContinueTarget(): { levelId: CampaignLevelId; isPlaceholder: boolean } {
    const current = getLevelManifest(this.save.currentLevelId);
    if (this.isLevelUnlocked(current.id) && current.implemented) {
      return { levelId: current.id, isPlaceholder: false };
    }
    return { levelId: current.id, isPlaceholder: true };
  }

  /** Switches active campaign pointer to an unlocked level (playable or previewable). */
  public setCurrentLevel(levelId: CampaignLevelId): boolean {
    if (!isValidCampaignLevelId(levelId) || !this.isLevelUnlocked(levelId)) {
      return false;
    }
    this.save.currentLevelId = levelId;
    this.selectedLevelId = levelId;
    this.persist();
    this.emit();
    return true;
  }

  /**
   * Marks a campaign level completed, records its defeated boss, unlocks the next level
   * in the sequence, grants first-time permanent rewards, and persists immediately.
   */
  public markLevelCompleted(
    levelId: CampaignLevelId,
    defeatedBossId?: string
  ): { newlyCompleted: boolean; unlockedNextLevelId: CampaignLevelId | null } {
    if (!isValidCampaignLevelId(levelId)) {
      return { newlyCompleted: false, unlockedNextLevelId: null };
    }
    const manifest = getLevelManifest(levelId);
    const newlyCompleted = !this.save.completedLevelIds.includes(levelId);
    let dirty = false;

    if (newlyCompleted) {
      this.save.completedLevelIds.push(levelId);
      dirty = true;

      // Apply permanent level completion rewards exactly once on first clear
      const rewards = manifest.rewards;
      this.save.permanentProgression.maxHpBonus += rewards.maxHpBonus;
      this.save.permanentProgression.maxSoulEnergyBonus += rewards.maxSoulEnergyBonus;
      for (const ability of rewards.unlockAbilities) {
        if (!this.save.permanentProgression.unlockedAbilities.includes(ability)) {
          this.save.permanentProgression.unlockedAbilities.push(ability);
        }
      }
      if (
        rewards.weaponUpgradeId &&
        !this.save.permanentProgression.weaponUpgrades.includes(rewards.weaponUpgradeId)
      ) {
        this.save.permanentProgression.weaponUpgrades.push(rewards.weaponUpgradeId);
      }
    }

    const bossToRecord = defeatedBossId ?? manifest.boss.id;
    if (bossToRecord && !this.save.defeatedBossIds.includes(bossToRecord)) {
      this.save.defeatedBossIds.push(bossToRecord);
      dirty = true;
    }

    let unlockedNextLevelId: CampaignLevelId | null = null;
    const nextId = getNextLevelId(levelId);
    if (nextId && !this.save.unlockedLevelIds.includes(nextId)) {
      this.save.unlockedLevelIds.push(nextId);
      unlockedNextLevelId = nextId;
      this.lastUnlockedLevelId = nextId;
      dirty = true;
    }

    if (dirty) {
      this.persist();
      this.emit();
    }

    return { newlyCompleted, unlockedNextLevelId };
  }

  /** Safely updates permanent progression values without touching temporary combat state. */
  public updatePermanentProgression(
    updater: (current: PermanentPlayerProgression) => PermanentPlayerProgression
  ): void {
    const next = updater(this.getPermanentProgression());
    this.save.permanentProgression = {
      unlockedAbilities: Array.from(new Set(next.unlockedAbilities)),
      maxHpBonus: Math.max(0, Math.floor(next.maxHpBonus)),
      maxSoulEnergyBonus: Math.max(0, Math.floor(next.maxSoulEnergyBonus)),
      weaponUpgrades: Array.from(new Set(next.weaponUpgrades)),
      unlockedRelicCount: Math.max(0, Math.floor(next.unlockedRelicCount)),
    };
    this.persist();
    this.emit();
  }

  public updateSettings(partial: CampaignSettingsSnapshot): void {
    this.save.settings = {
      ...this.save.settings,
      ...partial,
    };
    if (this.hasExistingSave) {
      writeCampaignSave(this.save, this.storage);
    }
    this.emit();
  }

  public resetPermanentProgressionOnly(): void {
    this.save.permanentProgression = createDefaultPermanentProgression();
    if (this.hasExistingSave) {
      writeCampaignSave(this.save, this.storage);
    }
    this.emit();
  }
}
