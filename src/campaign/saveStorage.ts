import type { GraphicsQualityPreset } from '../world/graphicsQuality';
import type { MagicAbilityId } from '../world/types';
import { CAMPAIGN_LEVELS, DEFAULT_LEVEL_ID, isValidCampaignLevelId } from './levelRegistry';
import type {
  CampaignLevelId,
  CampaignSaveData,
  CampaignSettingsSnapshot,
  PermanentPlayerProgression,
} from './types';

export const CAMPAIGN_SAVE_STORAGE_KEY = 'inkbound.campaignSave.v1';
export const CAMPAIGN_SAVE_VERSION = 1;

const VALID_ABILITIES = new Set<MagicAbilityId>([
  'soul_flame',
  'crimson_fireball',
  'frost_seal',
]);

const VALID_BOSS_IDS = new Set<string>(CAMPAIGN_LEVELS.map((l) => l.boss.id));

export function createDefaultPermanentProgression(): PermanentPlayerProgression {
  return {
    unlockedAbilities: ['soul_flame', 'crimson_fireball', 'frost_seal'],
    maxHpBonus: 0,
    maxSoulEnergyBonus: 0,
    weaponUpgrades: [],
    unlockedRelicCount: 0,
  };
}

export function createDefaultCampaignSave(
  settings: CampaignSettingsSnapshot = {}
): CampaignSaveData {
  return {
    version: CAMPAIGN_SAVE_VERSION,
    updatedAtIso: new Date().toISOString(),
    currentLevelId: DEFAULT_LEVEL_ID,
    unlockedLevelIds: [DEFAULT_LEVEL_ID],
    completedLevelIds: [],
    defeatedBossIds: [],
    permanentProgression: createDefaultPermanentProgression(),
    settings: sanitizeSettings(settings),
  };
}

function sanitizeLevelIdList(value: unknown, fallback: CampaignLevelId[]): CampaignLevelId[] {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<CampaignLevelId>();
  for (const item of value) {
    if (isValidCampaignLevelId(item)) {
      seen.add(item);
    }
  }
  return Array.from(seen);
}

function sanitizeStringList(value: unknown, maxLen = 64): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && item.trim().length > 0 && item.length <= maxLen) {
      seen.add(item);
    }
  }
  return Array.from(seen);
}

function sanitizeNonNegativeInt(value: unknown, max = 9999): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

function sanitizeSettings(value: unknown): CampaignSettingsSnapshot {
  if (!value || typeof value !== 'object') return {};
  const obj = value as Record<string, unknown>;
  const out: CampaignSettingsSnapshot = {};
  if (
    obj.graphicsQuality === 'low' ||
    obj.graphicsQuality === 'medium' ||
    obj.graphicsQuality === 'high'
  ) {
    out.graphicsQuality = obj.graphicsQuality as GraphicsQualityPreset;
  }
  if (typeof obj.audioVolume === 'number' && Number.isFinite(obj.audioVolume)) {
    out.audioVolume = Math.max(0, Math.min(1, obj.audioVolume));
  }
  if (typeof obj.audioMuted === 'boolean') {
    out.audioMuted = obj.audioMuted;
  }
  return out;
}

function sanitizeProgression(value: unknown): PermanentPlayerProgression {
  const defaults = createDefaultPermanentProgression();
  if (!value || typeof value !== 'object') return defaults;
  const obj = value as Record<string, unknown>;

  const rawAbilities = Array.isArray(obj.unlockedAbilities) ? obj.unlockedAbilities : [];
  const abilitySet = new Set<MagicAbilityId>(defaults.unlockedAbilities);
  for (const a of rawAbilities) {
    if (typeof a === 'string' && VALID_ABILITIES.has(a as MagicAbilityId)) {
      abilitySet.add(a as MagicAbilityId);
    }
  }

  return {
    unlockedAbilities: Array.from(abilitySet),
    maxHpBonus: sanitizeNonNegativeInt(obj.maxHpBonus, 500),
    maxSoulEnergyBonus: sanitizeNonNegativeInt(obj.maxSoulEnergyBonus, 300),
    weaponUpgrades: sanitizeStringList(obj.weaponUpgrades, 48),
    unlockedRelicCount: sanitizeNonNegativeInt(obj.unlockedRelicCount, 200),
  };
}

/**
 * Validates and migrates any parsed save payload safely.
 * Guarantees Level 1 is always unlocked, removes unknown/corrupted IDs,
 * and rejects malformed or incompatible schema payloads without throwing.
 */
export function sanitizeCampaignSave(raw: unknown): CampaignSaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  // Reject future / incompatible schema versions safely instead of crashing
  if (typeof obj.version !== 'number' || obj.version > CAMPAIGN_SAVE_VERSION || obj.version < 1) {
    return null;
  }

  const completed = sanitizeLevelIdList(obj.completedLevelIds, []);
  const unlockedSet = new Set<CampaignLevelId>(
    sanitizeLevelIdList(obj.unlockedLevelIds, [DEFAULT_LEVEL_ID])
  );
  // Level 1 is always unlocked
  unlockedSet.add(DEFAULT_LEVEL_ID);
  // Ensure progression chain consistency: completing level N always keeps level N & N+1 unlocked
  for (let i = 0; i < CAMPAIGN_LEVELS.length; i++) {
    const lvl = CAMPAIGN_LEVELS[i];
    if (completed.includes(lvl.id)) {
      unlockedSet.add(lvl.id);
      if (i + 1 < CAMPAIGN_LEVELS.length) {
        unlockedSet.add(CAMPAIGN_LEVELS[i + 1].id);
      }
    }
  }
  const unlockedLevelIds = CAMPAIGN_LEVELS.map((l) => l.id).filter((id) => unlockedSet.has(id));
  const completedLevelIds = CAMPAIGN_LEVELS.map((l) => l.id).filter((id) =>
    completed.includes(id)
  );

  const defeatedBossIds = sanitizeStringList(obj.defeatedBossIds, 64).filter((id) =>
    VALID_BOSS_IDS.has(id)
  );

  const currentLevelId: CampaignLevelId =
    isValidCampaignLevelId(obj.currentLevelId) && unlockedSet.has(obj.currentLevelId)
      ? obj.currentLevelId
      : DEFAULT_LEVEL_ID;

  const updatedAtIso =
    typeof obj.updatedAtIso === 'string' && !Number.isNaN(Date.parse(obj.updatedAtIso))
      ? obj.updatedAtIso
      : new Date().toISOString();

  return {
    version: CAMPAIGN_SAVE_VERSION,
    updatedAtIso,
    currentLevelId,
    unlockedLevelIds,
    completedLevelIds,
    defeatedBossIds,
    permanentProgression: sanitizeProgression(obj.permanentProgression),
    settings: sanitizeSettings(obj.settings),
  };
}

export interface CampaignStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getBrowserStorage(): CampaignStorageAdapter | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadCampaignSave(
  storage: CampaignStorageAdapter | null = getBrowserStorage()
): CampaignSaveData | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CAMPAIGN_SAVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return sanitizeCampaignSave(parsed);
  } catch {
    // Corrupted JSON or restricted storage — fail safely as "no valid save"
    return null;
  }
}

export function writeCampaignSave(
  save: CampaignSaveData,
  storage: CampaignStorageAdapter | null = getBrowserStorage()
): boolean {
  if (!storage) return false;
  try {
    const payload: CampaignSaveData = {
      ...save,
      version: CAMPAIGN_SAVE_VERSION,
      updatedAtIso: new Date().toISOString(),
    };
    storage.setItem(CAMPAIGN_SAVE_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearCampaignSave(
  storage: CampaignStorageAdapter | null = getBrowserStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(CAMPAIGN_SAVE_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
