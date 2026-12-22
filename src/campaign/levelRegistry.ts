import { BOSS_ID, BOSS_NAME, BOSS_TITLE } from '../world/bossSkeletalKing';
import type { CampaignLevelId, LevelManifest } from './types';

/**
 * Authoritative five-level campaign manifest registry.
 * Level 1 reuses the existing Forgotten Shrine courtyard and Skeletal King encounter.
 * Levels 2-5 are locked placeholder entries ready for independent future scene adapters.
 */
export const CAMPAIGN_LEVELS: readonly LevelManifest[] = [
  {
    id: 'forgotten_shrine',
    order: 1,
    displayName: 'The Forgotten Shrine',
    subtitle: 'Act I · Courtyard of the Crimson Moon',
    description:
      'Break the crimson ink seal guarding the ruined shrine courtyard, defeat the Shadow-Oni sentinels, and face The Skeletal King beneath the Blood-Red Moon.',
    artworkKey: 'forgotten_shrine',
    implemented: true,
    unlockRequiresLevelId: null,
    environment: {
      sceneKey: 'shrine_courtyard',
      defaultCameraPreset: 'vista',
      areaCount: 5,
    },
    spawn: { x: 0, y: 0, z: 18.8, yaw: Math.PI },
    enemyGroups: [
      {
        id: 'outer_courtyard_sentinels',
        label: 'Outer Courtyard Sentinels',
        archetype: 'shadow_oni',
        count: 2,
        triggerArea: 'first_encounter',
      },
      {
        id: 'main_courtyard_warden',
        label: 'Ashen Courtyard Oni',
        archetype: 'shadow_oni',
        count: 1,
        triggerArea: 'main_courtyard',
      },
    ],
    objectives: [
      { id: 'shrine_obj_1', text: 'Advance north along the lantern-lit shrine approach' },
      { id: 'shrine_obj_2', text: 'Defeat the courtyard Shadow-Oni to break the northern seal' },
      { id: 'shrine_obj_3', text: 'Ascend to Boss Approach and defeat The Skeletal King' },
    ],
    boss: {
      id: BOSS_ID,
      name: BOSS_NAME,
      title: BOSS_TITLE,
      phases: 2,
      knownAtStart: true,
    },
    completion: {
      type: 'defeat_boss',
      bossId: BOSS_ID,
    },
    atmosphereAudio: {
      ambienceKey: 'shrine_nocturne',
      fogHex: '#101521',
      moonColor: '#c94a58',
      flameTint: '#c93446',
      windIntensity: 1.0,
    },
    rewards: {
      // Zero stat bonus on Level 1 to preserve existing balanced player combat unchanged.
      maxHpBonus: 0,
      maxSoulEnergyBonus: 0,
      unlockAbilities: ['soul_flame', 'crimson_fireball', 'frost_seal'],
      weaponUpgradeId: null,
    },
  },
  {
    id: 'cursed_bamboo_forest',
    order: 2,
    displayName: 'The Cursed Bamboo Forest',
    subtitle: 'Act II · Whispering Mist Grove',
    description:
      'A mist-choked bamboo labyrinth north of the fallen shrine where lantern paths shift and restless ink spirits stalk intruders in silence.',
    artworkKey: 'cursed_bamboo_forest',
    implemented: false,
    unlockRequiresLevelId: 'forgotten_shrine',
    environment: {
      sceneKey: 'bamboo_forest',
      defaultCameraPreset: 'grove_entry',
      areaCount: 5,
    },
    spawn: { x: 0, y: 0, z: 22.0, yaw: Math.PI },
    enemyGroups: [
      {
        id: 'bamboo_stalkers',
        label: 'Mist Stalkers (Planned)',
        archetype: 'bamboo_wraith',
        count: 3,
        triggerArea: 'outer_grove',
      },
    ],
    objectives: [
      { id: 'bamboo_obj_1', text: 'Follow the pale shrine lanterns through the cursed mist' },
      { id: 'bamboo_obj_2', text: 'Confront the guardian of the silent grove' },
    ],
    boss: {
      id: 'boss-whispering-warden',
      name: 'The Whispering Warden',
      title: 'Keeper of the Inkbound Grove',
      phases: 2,
      knownAtStart: true,
    },
    completion: {
      type: 'defeat_boss',
      bossId: 'boss-whispering-warden',
    },
    atmosphereAudio: {
      ambienceKey: 'bamboo_wind',
      fogHex: '#101d22',
      moonColor: '#8cb3ba',
      flameTint: '#d6a366',
      windIntensity: 1.35,
    },
    rewards: {
      maxHpBonus: 20,
      maxSoulEnergyBonus: 15,
      unlockAbilities: [],
      weaponUpgradeId: 'tempered_jade_edge',
    },
  },
  {
    id: 'frozen_temple',
    order: 3,
    displayName: 'The Frozen Temple',
    subtitle: 'Act III · Glacial Peak Sanctuary',
    description:
      'An abandoned mountain temple entombed in ancient frost seals, battered by night blizzards and guarded by silent ice-bound sentries.',
    artworkKey: 'frozen_temple',
    implemented: false,
    unlockRequiresLevelId: 'cursed_bamboo_forest',
    environment: {
      sceneKey: 'frozen_temple',
      defaultCameraPreset: 'summit_steps',
      areaCount: 5,
    },
    spawn: { x: 0, y: 0, z: 20.0, yaw: Math.PI },
    enemyGroups: [
      {
        id: 'frost_sentries',
        label: 'Frostbound Sentries (Planned)',
        archetype: 'frost_oni',
        count: 3,
        triggerArea: 'lower_terrace',
      },
    ],
    objectives: [
      { id: 'frozen_obj_1', text: 'Break the glacial wards along the temple steps' },
      { id: 'frozen_obj_2', text: 'Defeat the sovereign of the frozen sanctum' },
    ],
    boss: {
      id: 'boss-rime-oracle',
      name: 'The Rime Oracle',
      title: 'Herald of Eternal Winter',
      phases: 2,
      knownAtStart: true,
    },
    completion: {
      type: 'defeat_boss',
      bossId: 'boss-rime-oracle',
    },
    atmosphereAudio: {
      ambienceKey: 'mountain_gale',
      fogHex: '#121a28',
      moonColor: '#b7d4ec',
      flameTint: '#5fb4e6',
      windIntensity: 1.6,
    },
    rewards: {
      maxHpBonus: 25,
      maxSoulEnergyBonus: 20,
      unlockAbilities: [],
      weaponUpgradeId: 'frostbite_hamon',
    },
  },
  {
    id: 'crimson_fortress',
    order: 4,
    displayName: 'The Crimson Fortress',
    subtitle: 'Act IV · Citadel of Ash & Embers',
    description:
      'Storm-swept blackened ramparts crowning the ruined capital, lit by roaring crimson braziers and haunted by the last warlord’s honor guard.',
    artworkKey: 'crimson_fortress',
    implemented: false,
    unlockRequiresLevelId: 'frozen_temple',
    environment: {
      sceneKey: 'crimson_fortress',
      defaultCameraPreset: 'rampart_gate',
      areaCount: 5,
    },
    spawn: { x: 0, y: 0, z: 24.0, yaw: Math.PI },
    enemyGroups: [
      {
        id: 'citadel_guard',
        label: 'Crimson Vanguard (Planned)',
        archetype: 'ember_samurai',
        count: 4,
        triggerArea: 'inner_rampart',
      },
    ],
    objectives: [
      { id: 'fortress_obj_1', text: 'Breach the burning castle keep' },
      { id: 'fortress_obj_2', text: 'Overcome the general of the Crimson Fortress' },
    ],
    boss: {
      id: 'boss-ash-shogun',
      name: 'The Ash Shogun',
      title: 'Commander of the Broken Banner',
      phases: 2,
      knownAtStart: true,
    },
    completion: {
      type: 'defeat_boss',
      bossId: 'boss-ash-shogun',
    },
    atmosphereAudio: {
      ambienceKey: 'fortress_storm',
      fogHex: '#1b1115',
      moonColor: '#c94a58',
      flameTint: '#e0483e',
      windIntensity: 1.45,
    },
    rewards: {
      maxHpBonus: 30,
      maxSoulEnergyBonus: 25,
      unlockAbilities: [],
      weaponUpgradeId: 'crimson_fold_blade',
    },
  },
  {
    id: 'realm_of_dark_soul',
    order: 5,
    displayName: 'The Realm of the Dark Soul',
    subtitle: 'Act V · Eclipse of the Forgotten Kingdom',
    description:
      'Beyond the fractured horizon floats an obsidian sanctum suspended in living black ink, awaiting the final reckoning beneath an eclipsed blood moon.',
    artworkKey: 'realm_of_dark_soul',
    implemented: false,
    unlockRequiresLevelId: 'crimson_fortress',
    environment: {
      sceneKey: 'dark_soul_realm',
      defaultCameraPreset: 'eclipse_bridge',
      areaCount: 4,
    },
    spawn: { x: 0, y: 0, z: 20.0, yaw: Math.PI },
    enemyGroups: [
      {
        id: 'eclipse_echoes',
        label: 'Ink Echoes (Planned)',
        archetype: 'soul_echo',
        count: 2,
        triggerArea: 'eclipse_bridge',
      },
    ],
    objectives: [
      { id: 'realm_obj_1', text: 'Cross the fractured bridge beneath the eclipse' },
      { id: 'realm_obj_2', text: 'Claim the heart of the Dark Soul' },
    ],
    boss: {
      id: 'boss-ink-sovereign',
      name: 'Unknown Sovereign',
      title: 'Heart of the Forgotten Kingdom',
      phases: 3,
      knownAtStart: false,
    },
    completion: {
      type: 'defeat_boss',
      bossId: 'boss-ink-sovereign',
    },
    atmosphereAudio: {
      ambienceKey: 'eclipse_void',
      fogHex: '#0b0a12',
      moonColor: '#d94854',
      flameTint: '#d8ab72',
      windIntensity: 0.9,
    },
    rewards: {
      maxHpBonus: 40,
      maxSoulEnergyBonus: 30,
      unlockAbilities: [],
      weaponUpgradeId: 'inkbound_sovereign_katana',
    },
  },
];

export const DEFAULT_LEVEL_ID: CampaignLevelId = 'forgotten_shrine';

const LEVEL_MAP = new Map<CampaignLevelId, LevelManifest>(
  CAMPAIGN_LEVELS.map((level) => [level.id, level])
);

export function isValidCampaignLevelId(value: unknown): value is CampaignLevelId {
  return typeof value === 'string' && LEVEL_MAP.has(value as CampaignLevelId);
}

export function getLevelManifest(id: CampaignLevelId): LevelManifest {
  return LEVEL_MAP.get(id) ?? CAMPAIGN_LEVELS[0];
}

export function getNextLevelId(id: CampaignLevelId): CampaignLevelId | null {
  const idx = CAMPAIGN_LEVELS.findIndex((level) => level.id === id);
  if (idx === -1 || idx + 1 >= CAMPAIGN_LEVELS.length) return null;
  return CAMPAIGN_LEVELS[idx + 1].id;
}

export function isLevelImplemented(id: CampaignLevelId): boolean {
  return LEVEL_MAP.get(id)?.implemented ?? false;
}
