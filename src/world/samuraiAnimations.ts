import * as THREE from 'three';
import { InkTrailStyle } from './combatVfx';
import { CombatMoveId } from './types';

export const SAMURAI_BONE_NAMES = [
  'Hips',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForearm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForearm',
  'RightHand',
  'WeaponSocket',
  'LeftThigh',
  'LeftShin',
  'LeftFoot',
  'RightThigh',
  'RightShin',
  'RightFoot',
  'ScabbardBone',
] as const;

export type SamuraiBoneName = (typeof SAMURAI_BONE_NAMES)[number];

export type SamuraiClipName =
  | 'idle_explore'
  | 'combat_idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'strafe_left'
  | 'strafe_right'
  | 'walk_back'
  | 'jump_rise'
  | 'jump_fall'
  | 'inspect'
  | 'draw'
  | 'sheathe'
  | 'guard_enter'
  | 'guard_hold'
  | 'guard_release'
  | 'parry'
  | 'guard_break'
  | 'combo_1'
  | 'combo_2'
  | 'combo_3'
  | 'horizontal'
  | 'diagonal'
  | 'vertical'
  | 'double_slash'
  | 'heavy_finisher'
  | 'dash_attack'
  | 'thrust'
  | 'dodge_forward'
  | 'dodge_back'
  | 'dodge_left'
  | 'dodge_right'
  | 'shadow_dash_forward'
  | 'shadow_dash_back'
  | 'shadow_dash_left'
  | 'shadow_dash_right';

export interface CombatMoveSpec {
  id: CombatMoveId;
  clip: SamuraiClipName;
  duration: number;
  fadeIn: number;
  fadeOut: number;
  /** Normalized [start, end] time window during which blade motion ribbon renders */
  trailWindow: [number, number];
  /** Optional multiple separated trail windows (e.g. Double Slash twin strokes without mid-chamber ribbon tangling) */
  trailWindows?: Array<[number, number]>;
  /** Normalized [start, end] active sword hit-detection windows synchronized to blade motion */
  hitWindows?: Array<[number, number]>;
  /** Base damage per hit window */
  damage: number;
  /** Heavy impact classification (stronger stagger, hit-stop, & camera kick) */
  heavy: boolean;
  /** Horizontal knockback velocity imparted to struck enemies (m/s) */
  knockbackSpeed: number;
  /** Enemy hit/stagger reaction duration (seconds) */
  staggerDuration: number;
  /** Brief hit-stop micro-freeze when the blade visibly connects with an enemy (seconds) */
  hitstopOnContact: number;
  /** Subtle camera kick impulse on meaningful blade contact */
  cameraKickOnHit: number;
  /** Normalized [start, end] window where buffered combo follow-up transitions cleanly */
  comboWindow?: [number, number];
  /** Next combo move if user presses Light Attack inside comboWindow */
  nextCombo?: CombatMoveId;
  /** Normalized time after which player movement can cancel recovery smoothly */
  moveCancelAt?: number;
  /** Normalized time after which dodge can safely cancel recovery (prevents accidental mid-swing cancel) */
  dodgeCancelAt?: number;
  /** Normalized time to trigger blade audio whoosh / impact cue */
  audioAt: number;
  /** Optional second audio cue for multi-hit attacks (Double Slash) */
  secondAudioAt?: number;
  audioKind:
    | 'draw'
    | 'sheathe'
    | 'slash_light'
    | 'slash_heavy'
    | 'thrust'
    | 'dodge'
    | 'shadow_dash'
    | 'block'
    | 'parry'
    | 'guard_break';
  /** Optional normalized time for impact spark */
  sparkAt?: number;
  /** Optional normalized time for brief hitstop on heavy ground cleave */
  hitstopAt?: number;
  hitstopDuration?: number;
  /** Optional normalized time to stamp a transient ground decal */
  groundInkAt?: number;
  /** Optional subtle camera micro-impulse at swing apex for heavy moves */
  cameraShakeAt?: number;
  cameraShakeStrength?: number;
  /** Forward / directional velocity burst curve during [start, end] normalized time (m/s) */
  impulseWindow: [number, number];
  impulseSpeed: number;
  /** Local impulse direction: +Z forward, -Z back, +X left, -X right */
  impulseDir: [number, number];
  /** Normalized time when katana transfers between Saya and RightHand (draw/sheathe only) */
  weaponSwapAt?: number;
  /** Whether move leaves character in combat stance afterward */
  endsInCombatStance: boolean;
  /** Blade motion ribbon reach scale */
  trailWidthScale: number;
  /** Crimson accent mix on ribbon (0..1) */
  crimsonMix: number;
  /** Visual sumi-e ink tier (normal single stroke, heavy multi-layered cleave, or dash streak) */
  trailStyle: InkTrailStyle;
  /** How long each sumi-e brush slice lingers before dissolving (seconds) */
  trailLifetime: number;
  /** Normalized times along dash/dodge clips to leave black-and-crimson samurai afterimages */
  afterimageTimes?: number[];
}

export const COMBAT_MOVE_SPECS: Record<CombatMoveId, CombatMoveSpec> = {
  draw: {
    id: 'draw',
    clip: 'draw',
    duration: 0.44,
    fadeIn: 0.09,
    fadeOut: 0.2,
    trailWindow: [0.3, 0.72],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.8,
    dodgeCancelAt: 0.4,
    audioAt: 0.24,
    audioKind: 'draw',
    impulseWindow: [0.18, 0.44],
    impulseSpeed: 1.35,
    impulseDir: [0, 1],
    weaponSwapAt: 0.28,
    endsInCombatStance: true,
    trailWidthScale: 1.18,
    crimsonMix: 0.24,
    trailStyle: 'normal',
    trailLifetime: 0.28,
  },
  sheathe: {
    id: 'sheathe',
    clip: 'sheathe',
    duration: 0.5,
    fadeIn: 0.1,
    fadeOut: 0.22,
    trailWindow: [0.08, 0.24],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.82,
    dodgeCancelAt: 0.28,
    audioAt: 0.58,
    audioKind: 'sheathe',
    impulseWindow: [0, 0],
    impulseSpeed: 0,
    impulseDir: [0, 1],
    weaponSwapAt: 0.64,
    endsInCombatStance: false,
    trailWidthScale: 1.08,
    crimsonMix: 0.14,
    trailStyle: 'normal',
    trailLifetime: 0.22,
  },
  combo_1: {
    id: 'combo_1',
    clip: 'combo_1',
    duration: 0.54,
    fadeIn: 0.085,
    fadeOut: 0.23,
    trailWindow: [0.2, 0.58],
    hitWindows: [[0.22, 0.52]],
    damage: 24,
    heavy: false,
    knockbackSpeed: 3.1,
    staggerDuration: 0.3,
    hitstopOnContact: 0.028,
    cameraKickOnHit: 0.011,
    comboWindow: [0.5, 0.94],
    nextCombo: 'combo_2',
    moveCancelAt: 0.8,
    dodgeCancelAt: 0.44,
    audioAt: 0.22,
    audioKind: 'slash_light',
    sparkAt: 0.36,
    impulseWindow: [0.14, 0.44],
    impulseSpeed: 3.8,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.32,
    crimsonMix: 0.22,
    trailStyle: 'normal',
    trailLifetime: 0.36,
  },
  combo_2: {
    id: 'combo_2',
    clip: 'combo_2',
    duration: 0.58,
    fadeIn: 0.085,
    fadeOut: 0.23,
    trailWindow: [0.2, 0.6],
    hitWindows: [[0.22, 0.54]],
    damage: 28,
    heavy: false,
    knockbackSpeed: 3.7,
    staggerDuration: 0.34,
    hitstopOnContact: 0.032,
    cameraKickOnHit: 0.014,
    comboWindow: [0.52, 0.95],
    nextCombo: 'combo_3',
    moveCancelAt: 0.82,
    dodgeCancelAt: 0.46,
    audioAt: 0.22,
    audioKind: 'slash_light',
    sparkAt: 0.37,
    impulseWindow: [0.14, 0.46],
    impulseSpeed: 4.1,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.38,
    crimsonMix: 0.28,
    trailStyle: 'normal',
    trailLifetime: 0.38,
  },
  combo_3: {
    id: 'combo_3',
    clip: 'heavy_finisher',
    duration: 0.98,
    fadeIn: 0.11,
    fadeOut: 0.29,
    trailWindow: [0.32, 0.66],
    hitWindows: [[0.36, 0.58]],
    damage: 52,
    heavy: true,
    knockbackSpeed: 7.8,
    staggerDuration: 0.68,
    hitstopOnContact: 0.084,
    cameraKickOnHit: 0.042,
    moveCancelAt: 0.86,
    dodgeCancelAt: 0.56,
    audioAt: 0.35,
    audioKind: 'slash_heavy',
    sparkAt: 0.49,
    groundInkAt: 0.49,
    cameraShakeAt: 0.49,
    cameraShakeStrength: 0.013,
    impulseWindow: [0.18, 0.5],
    impulseSpeed: 4.9,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.68,
    crimsonMix: 0.7,
    trailStyle: 'heavy',
    trailLifetime: 0.52,
  },
  horizontal: {
    id: 'horizontal',
    clip: 'horizontal',
    duration: 0.54,
    fadeIn: 0.085,
    fadeOut: 0.23,
    trailWindow: [0.2, 0.58],
    hitWindows: [[0.22, 0.52]],
    damage: 24,
    heavy: false,
    knockbackSpeed: 3.1,
    staggerDuration: 0.3,
    hitstopOnContact: 0.028,
    cameraKickOnHit: 0.011,
    comboWindow: [0.5, 0.94],
    nextCombo: 'diagonal',
    moveCancelAt: 0.8,
    dodgeCancelAt: 0.44,
    audioAt: 0.22,
    audioKind: 'slash_light',
    sparkAt: 0.36,
    impulseWindow: [0.14, 0.44],
    impulseSpeed: 3.8,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.32,
    crimsonMix: 0.22,
    trailStyle: 'normal',
    trailLifetime: 0.36,
  },
  diagonal: {
    id: 'diagonal',
    clip: 'diagonal',
    duration: 0.58,
    fadeIn: 0.085,
    fadeOut: 0.23,
    trailWindow: [0.2, 0.6],
    hitWindows: [[0.22, 0.54]],
    damage: 28,
    heavy: false,
    knockbackSpeed: 3.7,
    staggerDuration: 0.34,
    hitstopOnContact: 0.032,
    cameraKickOnHit: 0.014,
    comboWindow: [0.52, 0.95],
    nextCombo: 'heavy_finisher',
    moveCancelAt: 0.82,
    dodgeCancelAt: 0.46,
    audioAt: 0.22,
    audioKind: 'slash_light',
    sparkAt: 0.37,
    impulseWindow: [0.14, 0.46],
    impulseSpeed: 4.1,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.38,
    crimsonMix: 0.28,
    trailStyle: 'normal',
    trailLifetime: 0.38,
  },
  vertical: {
    id: 'vertical',
    clip: 'vertical',
    duration: 0.8,
    fadeIn: 0.1,
    fadeOut: 0.27,
    trailWindow: [0.26, 0.62],
    hitWindows: [[0.3, 0.54]],
    damage: 38,
    heavy: true,
    knockbackSpeed: 5.4,
    staggerDuration: 0.52,
    hitstopOnContact: 0.064,
    cameraKickOnHit: 0.032,
    moveCancelAt: 0.84,
    dodgeCancelAt: 0.54,
    audioAt: 0.29,
    audioKind: 'slash_heavy',
    sparkAt: 0.49,
    groundInkAt: 0.49,
    cameraShakeAt: 0.49,
    cameraShakeStrength: 0.01,
    impulseWindow: [0.16, 0.48],
    impulseSpeed: 4.3,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.56,
    crimsonMix: 0.62,
    trailStyle: 'heavy',
    trailLifetime: 0.48,
  },
  double_slash: {
    id: 'double_slash',
    clip: 'double_slash',
    duration: 0.88,
    fadeIn: 0.085,
    fadeOut: 0.25,
    trailWindow: [0.15, 0.7],
    trailWindows: [
      [0.15, 0.34],
      [0.45, 0.7],
    ],
    hitWindows: [
      [0.18, 0.33],
      [0.46, 0.66],
    ],
    damage: 20,
    heavy: false,
    knockbackSpeed: 3.6,
    staggerDuration: 0.36,
    hitstopOnContact: 0.03,
    cameraKickOnHit: 0.014,
    comboWindow: [0.66, 0.96],
    nextCombo: 'heavy_finisher',
    moveCancelAt: 0.86,
    dodgeCancelAt: 0.58,
    audioAt: 0.17,
    secondAudioAt: 0.45,
    audioKind: 'slash_light',
    sparkAt: 0.57,
    impulseWindow: [0.12, 0.62],
    impulseSpeed: 3.9,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.4,
    crimsonMix: 0.36,
    trailStyle: 'normal',
    trailLifetime: 0.4,
  },
  heavy_finisher: {
    id: 'heavy_finisher',
    clip: 'heavy_finisher',
    duration: 0.98,
    fadeIn: 0.11,
    fadeOut: 0.29,
    trailWindow: [0.32, 0.66],
    hitWindows: [[0.36, 0.58]],
    damage: 52,
    heavy: true,
    knockbackSpeed: 7.8,
    staggerDuration: 0.68,
    hitstopOnContact: 0.084,
    cameraKickOnHit: 0.042,
    moveCancelAt: 0.86,
    dodgeCancelAt: 0.56,
    audioAt: 0.35,
    audioKind: 'slash_heavy',
    sparkAt: 0.49,
    groundInkAt: 0.49,
    cameraShakeAt: 0.49,
    cameraShakeStrength: 0.013,
    impulseWindow: [0.18, 0.5],
    impulseSpeed: 4.9,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.68,
    crimsonMix: 0.7,
    trailStyle: 'heavy',
    trailLifetime: 0.52,
  },
  dash_attack: {
    id: 'dash_attack',
    clip: 'dash_attack',
    duration: 0.74,
    fadeIn: 0.09,
    fadeOut: 0.25,
    trailWindow: [0.18, 0.6],
    hitWindows: [[0.22, 0.54]],
    damage: 34,
    heavy: true,
    knockbackSpeed: 6.2,
    staggerDuration: 0.48,
    hitstopOnContact: 0.054,
    cameraKickOnHit: 0.028,
    comboWindow: [0.58, 0.95],
    nextCombo: 'combo_2',
    moveCancelAt: 0.82,
    dodgeCancelAt: 0.52,
    audioAt: 0.2,
    audioKind: 'thrust',
    sparkAt: 0.32,
    cameraShakeAt: 0.32,
    cameraShakeStrength: 0.009,
    impulseWindow: [0.06, 0.44],
    impulseSpeed: 10.6,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.46,
    crimsonMix: 0.66,
    trailStyle: 'dash',
    trailLifetime: 0.44,
    afterimageTimes: [0.1, 0.24, 0.38],
  },
  thrust: {
    id: 'thrust',
    clip: 'thrust',
    duration: 0.58,
    fadeIn: 0.085,
    fadeOut: 0.24,
    trailWindow: [0.18, 0.56],
    hitWindows: [[0.2, 0.48]],
    damage: 30,
    heavy: false,
    knockbackSpeed: 4.8,
    staggerDuration: 0.38,
    hitstopOnContact: 0.036,
    cameraKickOnHit: 0.016,
    moveCancelAt: 0.8,
    dodgeCancelAt: 0.44,
    audioAt: 0.18,
    audioKind: 'thrust',
    sparkAt: 0.36,
    impulseWindow: [0.1, 0.44],
    impulseSpeed: 6.4,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.28,
    crimsonMix: 0.42,
    trailStyle: 'normal',
    trailLifetime: 0.36,
  },
  dodge_forward: {
    id: 'dodge_forward',
    clip: 'dodge_forward',
    duration: 0.56,
    fadeIn: 0.06,
    fadeOut: 0.16,
    trailWindow: [0, 0],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.78,
    dodgeCancelAt: 0.92,
    audioAt: 0.04,
    audioKind: 'dodge',
    impulseWindow: [0.02, 0.8],
    impulseSpeed: 13.8,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 0,
    crimsonMix: 0,
    trailStyle: 'dash',
    trailLifetime: 0.34,
    afterimageTimes: [0.04, 0.22, 0.42],
  },
  dodge_back: {
    id: 'dodge_back',
    clip: 'dodge_back',
    duration: 0.5,
    fadeIn: 0.06,
    fadeOut: 0.16,
    trailWindow: [0, 0],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.76,
    dodgeCancelAt: 0.92,
    audioAt: 0.04,
    audioKind: 'dodge',
    impulseWindow: [0.02, 0.78],
    impulseSpeed: 14.2,
    impulseDir: [0, -1],
    endsInCombatStance: true,
    trailWidthScale: 0,
    crimsonMix: 0,
    trailStyle: 'dash',
    trailLifetime: 0.34,
    afterimageTimes: [0.04, 0.22, 0.4],
  },
  dodge_left: {
    id: 'dodge_left',
    clip: 'dodge_left',
    duration: 0.5,
    fadeIn: 0.06,
    fadeOut: 0.16,
    trailWindow: [0, 0],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.76,
    dodgeCancelAt: 0.92,
    audioAt: 0.04,
    audioKind: 'dodge',
    impulseWindow: [0.02, 0.78],
    impulseSpeed: 14.5,
    impulseDir: [1, 0],
    endsInCombatStance: true,
    trailWidthScale: 0,
    crimsonMix: 0,
    trailStyle: 'dash',
    trailLifetime: 0.34,
    afterimageTimes: [0.04, 0.22, 0.4],
  },
  dodge_right: {
    id: 'dodge_right',
    clip: 'dodge_right',
    duration: 0.5,
    fadeIn: 0.06,
    fadeOut: 0.16,
    trailWindow: [0, 0],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.76,
    dodgeCancelAt: 0.92,
    audioAt: 0.04,
    audioKind: 'dodge',
    impulseWindow: [0.02, 0.78],
    impulseSpeed: 14.5,
    impulseDir: [-1, 0],
    endsInCombatStance: true,
    trailWidthScale: 0,
    crimsonMix: 0,
    trailStyle: 'dash',
    trailLifetime: 0.34,
    afterimageTimes: [0.04, 0.22, 0.4],
  },
  guard_enter: {
    id: 'guard_enter',
    clip: 'guard_enter',
    duration: 0.14,
    fadeIn: 0.05,
    fadeOut: 0.09,
    trailWindow: [0, 0],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.0,
    dodgeCancelAt: 0.0,
    audioAt: 0.15,
    audioKind: 'draw',
    impulseWindow: [0, 0],
    impulseSpeed: 0,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 0,
    crimsonMix: 0,
    trailStyle: 'normal',
    trailLifetime: 0.2,
  },
  guard_release: {
    id: 'guard_release',
    clip: 'guard_release',
    duration: 0.16,
    fadeIn: 0.05,
    fadeOut: 0.1,
    trailWindow: [0, 0],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.0,
    dodgeCancelAt: 0.0,
    audioAt: 1.1,
    audioKind: 'sheathe',
    impulseWindow: [0, 0],
    impulseSpeed: 0,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 0,
    crimsonMix: 0,
    trailStyle: 'normal',
    trailLifetime: 0.2,
  },
  parry: {
    id: 'parry',
    clip: 'parry',
    duration: 0.28,
    fadeIn: 0.04,
    fadeOut: 0.14,
    trailWindow: [0.04, 0.56],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.65,
    dodgeCancelAt: 0.35,
    audioAt: 0.02,
    audioKind: 'parry',
    impulseWindow: [0.04, 0.34],
    impulseSpeed: 1.6,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.24,
    crimsonMix: 0.18,
    trailStyle: 'normal',
    trailLifetime: 0.26,
  },
  guard_break: {
    id: 'guard_break',
    clip: 'guard_break',
    duration: 0.72,
    fadeIn: 0.05,
    fadeOut: 0.2,
    trailWindow: [0, 0],
    damage: 0,
    heavy: true,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.96,
    dodgeCancelAt: 0.92,
    audioAt: 1.1,
    audioKind: 'guard_break',
    impulseWindow: [0.02, 0.42],
    impulseSpeed: 4.8,
    impulseDir: [0, -1],
    endsInCombatStance: true,
    trailWidthScale: 0,
    crimsonMix: 0,
    trailStyle: 'normal',
    trailLifetime: 0.24,
  },
  shadow_dash_forward: {
    id: 'shadow_dash_forward',
    clip: 'shadow_dash_forward',
    duration: 0.25,
    fadeIn: 0.035,
    fadeOut: 0.12,
    trailWindow: [0.04, 0.75],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.84,
    dodgeCancelAt: 0.78,
    audioAt: 0.02,
    audioKind: 'shadow_dash',
    impulseWindow: [0.0, 0.86],
    impulseSpeed: 15.8,
    impulseDir: [0, 1],
    endsInCombatStance: true,
    trailWidthScale: 1.25,
    crimsonMix: 0.72,
    trailStyle: 'dash',
    trailLifetime: 0.28,
    afterimageTimes: [0.06, 0.34, 0.64],
  },
  shadow_dash_back: {
    id: 'shadow_dash_back',
    clip: 'shadow_dash_back',
    duration: 0.25,
    fadeIn: 0.035,
    fadeOut: 0.12,
    trailWindow: [0.04, 0.72],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.84,
    dodgeCancelAt: 0.78,
    audioAt: 0.02,
    audioKind: 'shadow_dash',
    impulseWindow: [0.0, 0.86],
    impulseSpeed: 15.2,
    impulseDir: [0, -1],
    endsInCombatStance: true,
    trailWidthScale: 1.22,
    crimsonMix: 0.72,
    trailStyle: 'dash',
    trailLifetime: 0.28,
    afterimageTimes: [0.06, 0.34, 0.64],
  },
  shadow_dash_left: {
    id: 'shadow_dash_left',
    clip: 'shadow_dash_left',
    duration: 0.25,
    fadeIn: 0.035,
    fadeOut: 0.12,
    trailWindow: [0.04, 0.72],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.84,
    dodgeCancelAt: 0.78,
    audioAt: 0.02,
    audioKind: 'shadow_dash',
    impulseWindow: [0.0, 0.86],
    impulseSpeed: 15.4,
    impulseDir: [1, 0],
    endsInCombatStance: true,
    trailWidthScale: 1.22,
    crimsonMix: 0.72,
    trailStyle: 'dash',
    trailLifetime: 0.28,
    afterimageTimes: [0.06, 0.34, 0.64],
  },
  shadow_dash_right: {
    id: 'shadow_dash_right',
    clip: 'shadow_dash_right',
    duration: 0.25,
    fadeIn: 0.035,
    fadeOut: 0.12,
    trailWindow: [0.04, 0.72],
    damage: 0,
    heavy: false,
    knockbackSpeed: 0,
    staggerDuration: 0,
    hitstopOnContact: 0,
    cameraKickOnHit: 0,
    moveCancelAt: 0.84,
    dodgeCancelAt: 0.78,
    audioAt: 0.02,
    audioKind: 'shadow_dash',
    impulseWindow: [0.0, 0.86],
    impulseSpeed: 15.4,
    impulseDir: [-1, 0],
    endsInCombatStance: true,
    trailWidthScale: 1.22,
    crimsonMix: 0.72,
    trailStyle: 'dash',
    trailLifetime: 0.28,
    afterimageTimes: [0.06, 0.34, 0.64],
  },
};

type Vec3Tuple = [number, number, number];
type SegmentEase = 'smooth' | 'whip' | 'decel' | 'linear';
type BonePose = Partial<Record<SamuraiBoneName, Vec3Tuple>> & {
  hipsPos?: Vec3Tuple;
  /** Special blade-roll-aware quaternion helper: [pitchX, yawY, bladeRollY] */
  weaponAim?: Vec3Tuple;
};

interface PoseKeyframe {
  t: number; // 0..1 normalized
  pose: BonePose;
  /** Easing profile for the interval LEADING INTO this keyframe (used by smooth slerp resampling) */
  easeIn?: SegmentEase;
}

const _e = new THREE.Euler();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);

const BASE_HIPS_Y = 0.96;

function poseEulerToQuat(rot: Vec3Tuple, out: THREE.Quaternion): THREE.Quaternion {
  _e.set(rot[0], rot[1], rot[2], 'YXZ');
  return out.setFromEuler(_e);
}

/**
 * Computes exact WeaponSocket quaternion so cutting edge (+Z local) leads every slash:
 * pitchX = forward tilt from hand (+PI/2 = straight forward),
 * yawY = lateral sweep angle,
 * bladeRoll = twist around blade spine (+Y local) to align cutting edge.
 */
function weaponAimToQuat(aim: Vec3Tuple, out: THREE.Quaternion): THREE.Quaternion {
  _e.set(aim[0], aim[1], 0, 'YXZ');
  _qA.setFromEuler(_e);
  _qB.setFromAxisAngle(_axisY, aim[2]);
  return out.copy(_qA).multiply(_qB);
}

function evalSegmentEase(u: number, mode: SegmentEase): number {
  if (mode === 'linear') return u;
  if (mode === 'whip') {
    // Slow-out coil release accelerating explosively into impact apex
    const s = u * u * (3 - 2 * u);
    return THREE.MathUtils.lerp(u * u * u, s, 0.45);
  }
  if (mode === 'decel') {
    // Fast entry that settles naturally into weighted follow-through
    const inv = 1 - u;
    return 1 - inv * inv * inv;
  }
  // Organic S-curve cubic smoothstep (eliminates robotic linear-slerp velocity corners)
  return u * u * (3 - 2 * u);
}

function evalPeriodicHermite(
  vPrev: number,
  v0: number,
  v1: number,
  vNext: number,
  dtPrev: number,
  h: number,
  dtNext: number,
  u: number
): number {
  const safePrev = Math.max(1e-4, dtPrev);
  const safeH = Math.max(1e-4, h);
  const safeNext = Math.max(1e-4, dtNext);
  const m0 = 0.5 * ((v1 - v0) / safeH + (v0 - vPrev) / safePrev) * safeH;
  const m1 = 0.5 * ((vNext - v1) / safeNext + (v1 - v0) / safeH) * safeH;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * v0 +
    (u3 - 2 * u2 + u) * m0 +
    (-2 * u3 + 3 * u2) * v1 +
    (u3 - u2) * m1
  );
}

/**
 * Compiles a list of keyframe poses into a Three.js AnimationClip.
 * When `loopSpline = true` (with `easedSubsteps > 1`), evaluates periodic C1 cubic Hermite
 * splines across unique loop frames for both root hips translation and hemisphere-aligned
 * quaternions so walk/run/sprint/idle cycles have smooth acceleration and zero loop seams.
 */
function buildClip(
  name: SamuraiClipName,
  duration: number,
  frames: PoseKeyframe[],
  useSmooth = true,
  easedSubsteps = 1,
  loopSpline = false
): THREE.AnimationClip {
  const substeps = Math.max(1, easedSubsteps);
  const usePeriodicSpline = loopSpline && substeps > 1 && frames.length >= 4;
  const uniqueCount = usePeriodicSpline ? frames.length - 1 : frames.length;

  const sampleSpecs: Array<{
    k0: number;
    k1: number;
    kPrev: number;
    kNext: number;
    dtPrev: number;
    h: number;
    dtNext: number;
    u: number;
    time: number;
    ease: SegmentEase;
  }> = [];

  for (let k = 0; k < frames.length; k++) {
    sampleSpecs.push({
      k0: k,
      k1: k,
      kPrev: k,
      kNext: k,
      dtPrev: 0.1,
      h: 0.1,
      dtNext: 0.1,
      u: 0,
      time: frames[k].t * duration,
      ease: 'linear',
    });
    if (k < frames.length - 1 && substeps > 1) {
      const t0 = frames[k].t;
      const t1 = frames[k + 1].t;
      const h = t1 - t0;
      const kPrev = usePeriodicSpline ? (k - 1 + uniqueCount) % uniqueCount : Math.max(0, k - 1);
      const kNext = usePeriodicSpline ? (k + 2) % uniqueCount : Math.min(frames.length - 1, k + 2);
      const dtPrev = usePeriodicSpline
        ? k === 0
          ? 1 - frames[uniqueCount - 1].t
          : frames[k].t - frames[k - 1].t
        : h;
      const dtNext = usePeriodicSpline
        ? k + 1 === uniqueCount
          ? frames[1].t - frames[0].t
          : frames[k + 2].t - frames[k + 1].t
        : h;
      const segEase: SegmentEase = frames[k + 1].easeIn ?? 'smooth';
      for (let s = 1; s < substeps; s++) {
        const u = s / substeps;
        sampleSpecs.push({
          k0: k,
          k1: k + 1,
          kPrev,
          kNext,
          dtPrev,
          h,
          dtNext,
          u,
          time: (t0 + h * u) * duration,
          ease: segEase,
        });
      }
    }
  }

  const times = sampleSpecs.map((s) => s.time);
  const tracks: THREE.KeyframeTrack[] = [];

  // Hips root position track (always included so weight-drop, crouches, and rolls blend cleanly)
  const hipsPosValues: number[] = [];
  for (const sp of sampleSpecs) {
    const p0 = frames[sp.k0].pose.hipsPos ?? [0, BASE_HIPS_Y, 0];
    if (sp.k0 === sp.k1) {
      hipsPosValues.push(p0[0], p0[1], p0[2]);
    } else if (usePeriodicSpline) {
      const pPrev = frames[sp.kPrev].pose.hipsPos ?? [0, BASE_HIPS_Y, 0];
      const p1 = frames[sp.k1 % uniqueCount].pose.hipsPos ?? [0, BASE_HIPS_Y, 0];
      const pNext = frames[sp.kNext].pose.hipsPos ?? [0, BASE_HIPS_Y, 0];
      hipsPosValues.push(
        evalPeriodicHermite(pPrev[0], p0[0], p1[0], pNext[0], sp.dtPrev, sp.h, sp.dtNext, sp.u),
        evalPeriodicHermite(pPrev[1], p0[1], p1[1], pNext[1], sp.dtPrev, sp.h, sp.dtNext, sp.u),
        evalPeriodicHermite(pPrev[2], p0[2], p1[2], pNext[2], sp.dtPrev, sp.h, sp.dtNext, sp.u)
      );
    } else {
      const p1 = frames[sp.k1].pose.hipsPos ?? [0, BASE_HIPS_Y, 0];
      const eu = evalSegmentEase(sp.u, sp.ease);
      hipsPosValues.push(
        p0[0] + (p1[0] - p0[0]) * eu,
        p0[1] + (p1[1] - p0[1]) * eu,
        p0[2] + (p1[2] - p0[2]) * eu
      );
    }
  }
  const hipsPosTrack = new THREE.VectorKeyframeTrack('Hips.position', times, hipsPosValues);
  if (useSmooth && substeps === 1 && frames.length >= 3) {
    hipsPosTrack.setInterpolation(THREE.InterpolateSmooth);
  }
  tracks.push(hipsPosTrack);

  // Build QuaternionKeyframeTrack for every bone in the rig so crossfades never leave stale rotations
  const qPrev = new THREE.Quaternion();
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  const qNext = new THREE.Quaternion();
  const qOut = new THREE.Quaternion();
  const frameQuats: THREE.Quaternion[] = frames.map(() => new THREE.Quaternion());

  for (const boneName of SAMURAI_BONE_NAMES) {
    // Precompute keyframe quaternions for this bone with hemisphere continuity along the sequence
    for (let k = 0; k < frames.length; k++) {
      const f = frames[k];
      if (boneName === 'WeaponSocket' && f.pose.weaponAim) {
        weaponAimToQuat(f.pose.weaponAim, frameQuats[k]);
      } else {
        const rot = f.pose[boneName] ?? [0, 0, 0];
        poseEulerToQuat(rot, frameQuats[k]);
      }
      if (k > 0 && frameQuats[k - 1].dot(frameQuats[k]) < 0) {
        frameQuats[k].set(
          -frameQuats[k].x,
          -frameQuats[k].y,
          -frameQuats[k].z,
          -frameQuats[k].w
        );
      }
    }

    const values: number[] = [];
    for (const sp of sampleSpecs) {
      if (sp.k0 === sp.k1) {
        qOut.copy(frameQuats[sp.k0]);
      } else if (usePeriodicSpline) {
        q0.copy(frameQuats[sp.k0]);
        q1.copy(frameQuats[sp.k1]);
        qPrev.copy(frameQuats[sp.kPrev]);
        qNext.copy(frameQuats[sp.kNext]);
        if (qPrev.dot(q0) < 0) qPrev.set(-qPrev.x, -qPrev.y, -qPrev.z, -qPrev.w);
        if (q1.dot(q0) < 0) q1.set(-q1.x, -q1.y, -q1.z, -q1.w);
        if (qNext.dot(q1) < 0) qNext.set(-qNext.x, -qNext.y, -qNext.z, -qNext.w);
        qOut.set(
          evalPeriodicHermite(qPrev.x, q0.x, q1.x, qNext.x, sp.dtPrev, sp.h, sp.dtNext, sp.u),
          evalPeriodicHermite(qPrev.y, q0.y, q1.y, qNext.y, sp.dtPrev, sp.h, sp.dtNext, sp.u),
          evalPeriodicHermite(qPrev.z, q0.z, q1.z, qNext.z, sp.dtPrev, sp.h, sp.dtNext, sp.u),
          evalPeriodicHermite(qPrev.w, q0.w, q1.w, qNext.w, sp.dtPrev, sp.h, sp.dtNext, sp.u)
        ).normalize();
      } else {
        q0.copy(frameQuats[sp.k0]);
        q1.copy(frameQuats[sp.k1]);
        const eu = evalSegmentEase(sp.u, sp.ease);
        qOut.slerpQuaternions(q0, q1, eu);
      }
      values.push(qOut.x, qOut.y, qOut.z, qOut.w);
    }
    const track = new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
    tracks.push(track);
  }

  const clip = new THREE.AnimationClip(name, duration, tracks);
  if (substeps === 1) {
    clip.optimize();
  }
  return clip;
}

// Reusable combat guard base pose (Chūdan-no-kamae — low, balanced, coiled samurai ready stance)
const COMBAT_GUARD_POSE: BonePose = {
  hipsPos: [0, 0.87, 0.04],
  Hips: [0.06, -0.34, 0],
  Spine: [0.1, 0.14, 0],
  Chest: [0.06, 0.18, 0],
  Neck: [-0.06, 0.02, 0],
  Head: [-0.06, 0.04, 0],
  // Left hand poised forward-inward assisting hilt guard
  LeftShoulder: [0, 0.16, 0.04],
  LeftArm: [-0.66, 0.24, -0.34],
  LeftForearm: [-0.95, 0.16, 0.12],
  LeftHand: [0.1, 0.15, 0],
  // Right hand holding katana at mid-height forward guard
  RightShoulder: [0, -0.1, -0.04],
  RightArm: [-0.72, -0.12, 0.28],
  RightForearm: [-0.88, -0.12, -0.08],
  RightHand: [0.12, -0.06, 0],
  weaponAim: [1.14, 0.16, -0.18],
  // Wide warrior footing: left foot slightly back, right foot leading
  LeftThigh: [0.22, 0.12, 0.12],
  LeftShin: [0.34, 0, 0],
  LeftFoot: [-0.28, 0, 0],
  RightThigh: [-0.46, -0.06, -0.1],
  RightShin: [0.56, 0, 0],
  RightFoot: [-0.14, 0, 0],
  ScabbardBone: [0.22, -0.14, -0.08],
};

// Defensive Katana Guard Pose (Forward diagonal Chūdan-Kasumi guard across chest & lead shoulder)
const DEFENSIVE_GUARD_POSE: BonePose = {
  hipsPos: [0, 0.85, 0.04],
  Hips: [0.08, -0.34, 0.02],
  Spine: [0.08, 0.14, -0.02],
  Chest: [0.04, 0.2, -0.02],
  Neck: [-0.06, 0.02, 0],
  Head: [-0.06, 0.02, 0],
  // Left hand braces snugly against the lower tsuka/pommel in front of center chest
  LeftShoulder: [-0.02, 0.24, 0.04],
  LeftArm: [-0.84, -0.38, -0.22],
  LeftForearm: [-1.14, -0.18, 0.08],
  LeftHand: [0.1, 0.15, 0],
  // Right hand raises tsuba in front of upper chest, angling katana forward & diagonally upward
  RightShoulder: [-0.06, 0.04, -0.04],
  RightArm: [-0.94, 0.34, 0.28],
  RightForearm: [-0.98, 0.22, -0.08],
  RightHand: [0.1, -0.14, 0.08],
  weaponAim: [2.04, -0.6, 0.3],
  // Braced grounded defensive stance
  LeftThigh: [0.24, 0.14, 0.14],
  LeftShin: [0.38, 0, 0],
  LeftFoot: [-0.32, 0, 0],
  RightThigh: [-0.52, -0.08, -0.12],
  RightShin: [0.64, 0, 0],
  RightFoot: [-0.18, 0, 0],
  ScabbardBone: [0.24, -0.15, -0.08],
};

export const UPPER_GUARD_BONE_NAMES: readonly SamuraiBoneName[] = [
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForearm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForearm',
  'RightHand',
  'WeaponSocket',
] as const;

export const UPPER_GUARD_POSE_QUATS: Record<SamuraiBoneName, THREE.Quaternion> = (() => {
  const map = {} as Record<SamuraiBoneName, THREE.Quaternion>;
  for (const boneName of SAMURAI_BONE_NAMES) {
    const q = new THREE.Quaternion();
    if (boneName === 'WeaponSocket' && DEFENSIVE_GUARD_POSE.weaponAim) {
      weaponAimToQuat(DEFENSIVE_GUARD_POSE.weaponAim, q);
    } else {
      poseEulerToQuat(DEFENSIVE_GUARD_POSE[boneName] ?? [0, 0, 0], q);
    }
    map[boneName] = q;
  }
  return map;
})();

function mergePose(base: BonePose, overrides: BonePose): BonePose {
  return { ...base, ...overrides };
}

/**
 * Generates the complete library of keyframed skeletal AnimationClips for
 * exploration locomotion, combat stance, katana draw/sheathe, 3-hit combo,
 * directional slashes, thrust, and directional dodges/rolls.
 */
export function createSamuraiAnimationClips(): Record<SamuraiClipName, THREE.AnimationClip> {
  const clips = {} as Record<SamuraiClipName, THREE.AnimationClip>;

  // 1. Calm Exploration Idle (organic warrior breath, subtle weight shift, relaxed head scan & shoulders)
  clips.idle_explore = buildClip(
    'idle_explore',
    3.8,
    [
      {
        t: 0,
        pose: {
          hipsPos: [-0.008, 0.938, 0],
          Hips: [0.024, -0.095, 0.018],
          Spine: [0.03, 0.05, -0.015],
          Chest: [0.022, 0.05, 0],
          Neck: [-0.018, 0.012, 0],
          Head: [-0.022, 0.035, 0.006],
          LeftShoulder: [0.012, 0.035, 0.015],
          LeftArm: [-0.16, 0.08, 0.1],
          LeftForearm: [-0.47, 0.14, 0],
          RightShoulder: [0.01, -0.025, -0.015],
          RightArm: [0.045, -0.045, -0.125],
          RightForearm: [-0.23, 0, 0],
          LeftThigh: [-0.075, 0.06, 0.065],
          LeftShin: [0.15, 0, 0],
          LeftFoot: [-0.099, 0, 0],
          RightThigh: [0.055, -0.06, -0.065],
          RightShin: [0.11, 0, 0],
          RightFoot: [-0.189, 0, 0],
          ScabbardBone: [0.24, -0.12, -0.08],
        },
      },
      {
        t: 0.27,
        pose: {
          hipsPos: [0.012, 0.956, 0.005],
          Hips: [0.012, -0.072, 0.002],
          Spine: [-0.002, 0.035, -0.004],
          Chest: [-0.024, 0.035, 0],
          Neck: [0.008, -0.012, 0],
          Head: [0.004, -0.022, 0.012],
          LeftShoulder: [-0.018, 0.03, 0.038],
          LeftArm: [-0.185, 0.085, 0.125],
          LeftForearm: [-0.5, 0.15, 0],
          RightShoulder: [-0.018, -0.02, -0.038],
          RightArm: [0.015, -0.04, -0.15],
          RightForearm: [-0.26, 0, 0],
          LeftThigh: [-0.045, 0.06, 0.065],
          LeftShin: [0.095, 0, 0],
          LeftFoot: [-0.062, 0, 0],
          RightThigh: [0.035, -0.06, -0.065],
          RightShin: [0.08, 0, 0],
          RightFoot: [-0.127, 0, 0],
          ScabbardBone: [0.26, -0.12, -0.08],
        },
      },
      {
        t: 0.55,
        pose: {
          hipsPos: [0.01, 0.942, -0.002],
          Hips: [0.022, -0.055, -0.018],
          Spine: [0.024, 0.025, 0.014],
          Chest: [0.014, 0.022, 0],
          Neck: [-0.012, -0.025, 0],
          Head: [0.006, -0.065, -0.01],
          LeftShoulder: [0.008, 0.025, 0.016],
          LeftArm: [-0.145, 0.08, 0.105],
          LeftForearm: [-0.45, 0.13, 0],
          RightShoulder: [0.008, -0.028, -0.016],
          RightArm: [0.055, -0.045, -0.13],
          RightForearm: [-0.21, 0, 0],
          LeftThigh: [-0.06, 0.06, 0.065],
          LeftShin: [0.125, 0, 0],
          LeftFoot: [-0.087, 0, 0],
          RightThigh: [0.06, -0.06, -0.065],
          RightShin: [0.12, 0, 0],
          RightFoot: [-0.202, 0, 0],
          ScabbardBone: [0.245, -0.12, -0.08],
        },
      },
      {
        t: 0.8,
        pose: {
          hipsPos: [-0.006, 0.953, 0.003],
          Hips: [0.015, -0.082, 0.008],
          Spine: [0.004, 0.042, -0.006],
          Chest: [-0.016, 0.04, 0],
          Neck: [-0.004, 0.012, 0],
          Head: [-0.008, 0.02, 0.004],
          LeftShoulder: [-0.012, 0.032, 0.032],
          LeftArm: [-0.175, 0.082, 0.118],
          LeftForearm: [-0.485, 0.145, 0],
          RightShoulder: [-0.012, -0.022, -0.032],
          RightArm: [0.025, -0.042, -0.142],
          RightForearm: [-0.245, 0, 0],
          LeftThigh: [-0.05, 0.06, 0.065],
          LeftShin: [0.105, 0, 0],
          LeftFoot: [-0.07, 0, 0],
          RightThigh: [0.042, -0.06, -0.065],
          RightShin: [0.09, 0, 0],
          RightFoot: [-0.147, 0, 0],
          ScabbardBone: [0.255, -0.12, -0.08],
        },
      },
      {
        t: 1,
        pose: {
          hipsPos: [-0.008, 0.938, 0],
          Hips: [0.024, -0.095, 0.018],
          Spine: [0.03, 0.05, -0.015],
          Chest: [0.022, 0.05, 0],
          Neck: [-0.018, 0.012, 0],
          Head: [-0.022, 0.035, 0.006],
          LeftShoulder: [0.012, 0.035, 0.015],
          LeftArm: [-0.16, 0.08, 0.1],
          LeftForearm: [-0.47, 0.14, 0],
          RightShoulder: [0.01, -0.025, -0.015],
          RightArm: [0.045, -0.045, -0.125],
          RightForearm: [-0.23, 0, 0],
          LeftThigh: [-0.075, 0.06, 0.065],
          LeftShin: [0.15, 0, 0],
          LeftFoot: [-0.099, 0, 0],
          RightThigh: [0.055, -0.06, -0.065],
          RightShin: [0.11, 0, 0],
          RightFoot: [-0.189, 0, 0],
          ScabbardBone: [0.24, -0.12, -0.08],
        },
      },
    ],
    true,
    4,
    true
  );

  // 2. Combat Idle (Chūdan-no-kamae — taut warrior readiness with organic breath, weight pulse & blade poise)
  clips.combat_idle = buildClip(
    'combat_idle',
    2.6,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.3,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.012, 0.892, 0.032],
          Hips: [0.048, -0.32, -0.01],
          Spine: [0.075, 0.16, -0.01],
          Chest: [0.032, 0.2, 0],
          Neck: [-0.045, 0.01, 0],
          Head: [-0.045, 0.02, 0.008],
          LeftShoulder: [-0.015, 0.17, 0.055],
          LeftArm: [-0.695, 0.22, -0.32],
          RightShoulder: [-0.015, -0.11, -0.055],
          RightArm: [-0.755, -0.1, 0.26],
          RightForearm: [-0.92, -0.1, -0.08],
          weaponAim: [1.06, 0.18, -0.14],
          LeftThigh: [0.19, 0.12, 0.12],
          LeftShin: [0.29, 0, 0],
          LeftFoot: [-0.26, 0, 0],
          RightThigh: [-0.42, -0.06, -0.1],
          RightShin: [0.5, 0, 0],
          RightFoot: [-0.128, 0, 0],
        }),
      },
      {
        t: 0.62,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.01, 0.864, 0.045],
          Hips: [0.068, -0.36, 0.01],
          Spine: [0.11, 0.135, 0.008],
          Chest: [0.07, 0.17, 0],
          Neck: [-0.065, 0.03, 0],
          Head: [-0.06, 0.055, -0.006],
          LeftShoulder: [0.01, 0.155, 0.035],
          LeftArm: [-0.645, 0.245, -0.345],
          RightShoulder: [0.01, -0.095, -0.035],
          RightArm: [-0.705, -0.125, 0.285],
          RightForearm: [-0.865, -0.125, -0.08],
          weaponAim: [1.16, 0.15, -0.19],
          LeftThigh: [0.24, 0.12, 0.12],
          LeftShin: [0.36, 0, 0],
          LeftFoot: [-0.32, 0, 0],
          RightThigh: [-0.48, -0.06, -0.1],
          RightShin: [0.58, 0, 0],
          RightFoot: [-0.168, 0, 0],
        }),
      },
      { t: 1, pose: COMBAT_GUARD_POSE },
    ],
    true,
    4,
    true
  );

  // 3. Natural 8-Phase Samurai Walk Cycle (Contact -> Weight-Drop -> Passing -> Push-Off)
  // Calibrated to actual sole travel so planted boots never slide across stone
  clips.walk = buildClip(
    'walk',
    0.94,
    [
      // 0.000: Left Heel-Strike Contact / Right Toe Push-Off
      {
        t: 0,
        pose: {
          hipsPos: [0, 0.936, 0],
          Hips: [0.045, 0.095, 0.024],
          Spine: [0.045, -0.065, -0.018],
          Chest: [0.025, -0.075, -0.008],
          Head: [-0.045, 0.045, 0],
          LeftShoulder: [0.015, 0.06, 0.012],
          LeftArm: [0.24, 0, 0.095],
          LeftForearm: [-0.36, 0.06, 0],
          RightShoulder: [-0.015, -0.06, -0.012],
          RightArm: [-0.26, -0.02, -0.11],
          RightForearm: [-0.38, 0, 0],
          weaponAim: [1.34, -0.08, -0.1],
          LeftThigh: [-0.38, 0, 0.042],
          LeftShin: [0.1, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [0.3, 0, -0.042],
          RightShin: [0.22, 0, 0],
          RightFoot: [0.06, 0, 0],
          ScabbardBone: [0.25, -0.12, -0.08],
        },
      },
      // 0.125: Down / Weight Acceptance on Left Foot (sole flat, knee absorbs load)
      {
        t: 0.125,
        pose: {
          hipsPos: [0.016, 0.914, 0.006],
          Hips: [0.055, 0.06, 0.034],
          Spine: [0.05, -0.04, -0.024],
          Chest: [0.03, -0.045, -0.012],
          Head: [-0.05, 0.025, 0],
          LeftShoulder: [0.012, 0.04, 0.01],
          LeftArm: [0.18, 0, 0.095],
          LeftForearm: [-0.34, 0.05, 0],
          RightShoulder: [-0.012, -0.04, -0.01],
          RightArm: [-0.18, -0.02, -0.11],
          RightForearm: [-0.34, 0, 0],
          weaponAim: [1.36, -0.04, -0.1],
          LeftThigh: [-0.24, 0, 0.045],
          LeftShin: [0.24, 0, 0],
          LeftFoot: [-0.055, 0, 0],
          RightThigh: [0.22, 0, -0.045],
          RightShin: [0.54, 0, 0],
          RightFoot: [0.12, 0, 0],
          ScabbardBone: [0.26, -0.12, -0.08],
        },
      },
      // 0.250: Passing on Left Stance Leg (right knee folds cleanly through mid-swing)
      {
        t: 0.25,
        pose: {
          hipsPos: [0.02, 0.956, 0.004],
          Hips: [0.04, 0, 0.012],
          Spine: [0.035, 0, -0.008],
          Chest: [0.02, 0, 0],
          Head: [-0.035, 0, 0],
          LeftShoulder: [0, 0, 0.008],
          LeftArm: [0.01, 0, 0.095],
          LeftForearm: [-0.32, 0.05, 0],
          RightShoulder: [0, 0, -0.008],
          RightArm: [-0.01, -0.02, -0.11],
          RightForearm: [-0.28, 0, 0],
          weaponAim: [1.39, 0, -0.1],
          LeftThigh: [-0.04, 0, 0.042],
          LeftShin: [0.1, 0, 0],
          LeftFoot: [-0.1, 0, 0],
          RightThigh: [-0.16, 0, -0.042],
          RightShin: [0.64, 0, 0],
          RightFoot: [-0.12, 0, 0],
          ScabbardBone: [0.24, -0.12, -0.08],
        },
      },
      // 0.375: High Point / Left Ankle Push-Off & Right Leg Reaching Forward
      {
        t: 0.375,
        pose: {
          hipsPos: [0.008, 0.97, 0.004],
          Hips: [0.04, -0.055, -0.014],
          Spine: [0.04, 0.04, 0.01],
          Chest: [0.02, 0.045, 0.006],
          Head: [-0.04, -0.025, 0],
          LeftShoulder: [-0.012, -0.04, 0.01],
          LeftArm: [-0.16, 0, 0.095],
          LeftForearm: [-0.38, 0.06, 0],
          RightShoulder: [0.012, 0.04, -0.01],
          RightArm: [0.16, -0.02, -0.11],
          RightForearm: [-0.26, 0, 0],
          weaponAim: [1.43, 0.05, -0.1],
          LeftThigh: [0.16, 0, 0.042],
          LeftShin: [0.14, 0, 0],
          LeftFoot: [0.06, 0, 0],
          RightThigh: [-0.42, 0, -0.042],
          RightShin: [0.28, 0, 0],
          RightFoot: [-0.12, 0, 0],
          ScabbardBone: [0.25, -0.12, -0.08],
        },
      },
      // 0.500: Right Heel-Strike Contact / Left Toe Push-Off
      {
        t: 0.5,
        pose: {
          hipsPos: [0, 0.936, 0],
          Hips: [0.045, -0.095, -0.024],
          Spine: [0.045, 0.065, 0.018],
          Chest: [0.025, 0.075, 0.008],
          Head: [-0.045, -0.045, 0],
          LeftShoulder: [-0.015, -0.06, 0.012],
          LeftArm: [-0.26, 0, 0.095],
          LeftForearm: [-0.42, 0.06, 0],
          RightShoulder: [0.015, 0.06, -0.012],
          RightArm: [0.24, -0.02, -0.11],
          RightForearm: [-0.28, 0, 0],
          weaponAim: [1.45, 0.08, -0.1],
          LeftThigh: [0.3, 0, 0.042],
          LeftShin: [0.22, 0, 0],
          LeftFoot: [0.06, 0, 0],
          RightThigh: [-0.38, 0, -0.042],
          RightShin: [0.1, 0, 0],
          RightFoot: [-0.12, 0, 0],
          ScabbardBone: [0.27, -0.12, -0.08],
        },
      },
      // 0.625: Down / Weight Acceptance on Right Foot
      {
        t: 0.625,
        pose: {
          hipsPos: [-0.016, 0.914, 0.006],
          Hips: [0.055, -0.06, -0.034],
          Spine: [0.05, 0.04, 0.024],
          Chest: [0.03, 0.045, 0.012],
          Head: [-0.05, -0.025, 0],
          LeftShoulder: [-0.012, -0.04, 0.01],
          LeftArm: [-0.18, 0, 0.095],
          LeftForearm: [-0.38, 0.05, 0],
          RightShoulder: [0.012, 0.04, -0.01],
          RightArm: [0.18, -0.02, -0.11],
          RightForearm: [-0.28, 0, 0],
          weaponAim: [1.42, 0.04, -0.1],
          LeftThigh: [0.22, 0, 0.045],
          LeftShin: [0.54, 0, 0],
          LeftFoot: [0.12, 0, 0],
          RightThigh: [-0.24, 0, -0.045],
          RightShin: [0.24, 0, 0],
          RightFoot: [-0.055, 0, 0],
          ScabbardBone: [0.26, -0.12, -0.08],
        },
      },
      // 0.750: Passing on Right Stance Leg (left knee folds cleanly through mid-swing)
      {
        t: 0.75,
        pose: {
          hipsPos: [-0.02, 0.956, 0.004],
          Hips: [0.04, 0, -0.012],
          Spine: [0.035, 0, 0.008],
          Chest: [0.02, 0, 0],
          Head: [-0.035, 0, 0],
          LeftShoulder: [0, 0, 0.008],
          LeftArm: [-0.01, 0, 0.095],
          LeftForearm: [-0.32, 0.05, 0],
          RightShoulder: [0, 0, -0.008],
          RightArm: [0.01, -0.02, -0.11],
          RightForearm: [-0.3, 0, 0],
          weaponAim: [1.39, 0, -0.1],
          LeftThigh: [-0.16, 0, 0.042],
          LeftShin: [0.64, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [-0.04, 0, -0.042],
          RightShin: [0.1, 0, 0],
          RightFoot: [-0.1, 0, 0],
          ScabbardBone: [0.24, -0.12, -0.08],
        },
      },
      // 0.875: High Point / Right Ankle Push-Off & Left Leg Reaching Forward
      {
        t: 0.875,
        pose: {
          hipsPos: [-0.008, 0.97, 0.004],
          Hips: [0.04, 0.055, 0.014],
          Spine: [0.04, -0.04, -0.01],
          Chest: [0.02, -0.045, -0.006],
          Head: [-0.04, 0.025, 0],
          LeftShoulder: [0.012, 0.04, 0.01],
          LeftArm: [0.16, 0, 0.095],
          LeftForearm: [-0.34, 0.06, 0],
          RightShoulder: [-0.012, -0.04, -0.01],
          RightArm: [-0.16, -0.02, -0.11],
          RightForearm: [-0.35, 0, 0],
          weaponAim: [1.36, -0.05, -0.1],
          LeftThigh: [-0.42, 0, 0.042],
          LeftShin: [0.28, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [0.16, 0, -0.042],
          RightShin: [0.14, 0, 0],
          RightFoot: [0.06, 0, 0],
          ScabbardBone: [0.25, -0.12, -0.08],
        },
      },
      {
        t: 1,
        pose: {
          hipsPos: [0, 0.936, 0],
          Hips: [0.045, 0.095, 0.024],
          Spine: [0.045, -0.065, -0.018],
          Chest: [0.025, -0.075, -0.008],
          Head: [-0.045, 0.045, 0],
          LeftShoulder: [0.015, 0.06, 0.012],
          LeftArm: [0.24, 0, 0.095],
          LeftForearm: [-0.36, 0.06, 0],
          RightShoulder: [-0.015, -0.06, -0.012],
          RightArm: [-0.26, -0.02, -0.11],
          RightForearm: [-0.38, 0, 0],
          weaponAim: [1.34, -0.08, -0.1],
          LeftThigh: [-0.38, 0, 0.042],
          LeftShin: [0.1, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [0.3, 0, -0.042],
          RightShin: [0.22, 0, 0],
          RightFoot: [0.06, 0, 0],
          ScabbardBone: [0.25, -0.12, -0.08],
        },
      },
    ],
    true,
    4,
    true
  );

  // 4. Athletic 8-Phase Samurai Run Cycle (grounded, fluid, articulated shoulders, trailing katana clearance)
  clips.run = buildClip(
    'run',
    0.64,
    [
      // 0.000: Left Foot Strike / Right Leg Extending Behind
      {
        t: 0,
        pose: {
          hipsPos: [0, 0.892, 0.035],
          Hips: [0.13, 0.14, 0.028],
          Spine: [0.095, -0.11, -0.018],
          Chest: [0.065, -0.12, -0.01],
          Head: [-0.14, 0.075, 0],
          LeftShoulder: [0.03, 0.12, 0.03],
          LeftArm: [0.56, 0, 0.14],
          LeftForearm: [-0.94, 0, 0],
          RightShoulder: [-0.03, -0.12, -0.04],
          RightArm: [-0.46, -0.12, -0.18],
          RightForearm: [-0.66, 0, 0],
          weaponAim: [2.04, -0.34, -0.24],
          LeftThigh: [-0.68, 0, 0.048],
          LeftShin: [0.22, 0, 0],
          LeftFoot: [-0.1, 0, 0],
          RightThigh: [0.54, 0, -0.048],
          RightShin: [0.62, 0, 0],
          RightFoot: [0.14, 0, 0],
          ScabbardBone: [0.36, -0.16, -0.08],
        },
      },
      // 0.125: Left Mid-Stance Compression
      {
        t: 0.125,
        pose: {
          hipsPos: [0.015, 0.86, 0.04],
          Hips: [0.14, 0.06, 0.032],
          Spine: [0.1, -0.05, -0.02],
          Chest: [0.065, -0.055, -0.01],
          Head: [-0.145, 0.035, 0],
          LeftShoulder: [0.02, 0.07, 0.025],
          LeftArm: [0.32, 0, 0.14],
          LeftForearm: [-0.9, 0, 0],
          RightShoulder: [-0.02, -0.08, -0.035],
          RightArm: [-0.18, -0.12, -0.19],
          RightForearm: [-0.58, 0, 0],
          weaponAim: [2.1, -0.32, -0.24],
          LeftThigh: [-0.34, 0, 0.05],
          LeftShin: [0.46, 0, 0],
          LeftFoot: [-0.18, 0, 0],
          RightThigh: [0.26, 0, -0.05],
          RightShin: [1.14, 0, 0],
          RightFoot: [0.14, 0, 0],
          ScabbardBone: [0.38, -0.16, -0.08],
        },
      },
      // 0.250: Left Push-Off Drive / Right Knee Driving Forward
      {
        t: 0.25,
        pose: {
          hipsPos: [0.012, 0.935, 0.045],
          Hips: [0.125, -0.02, 0.008],
          Spine: [0.095, 0.015, -0.005],
          Chest: [0.06, 0.02, 0],
          Head: [-0.135, -0.01, 0],
          LeftShoulder: [0, 0, 0.02],
          LeftArm: [-0.04, 0, 0.14],
          LeftForearm: [-0.86, 0, 0],
          RightShoulder: [0, -0.04, -0.03],
          RightArm: [0.16, -0.14, -0.2],
          RightForearm: [-0.52, 0, 0],
          weaponAim: [2.16, -0.3, -0.24],
          LeftThigh: [0.08, 0, 0.048],
          LeftShin: [0.24, 0, 0],
          LeftFoot: [0.1, 0, 0],
          RightThigh: [-0.42, 0, -0.048],
          RightShin: [1.18, 0, 0],
          RightFoot: [-0.14, 0, 0],
          ScabbardBone: [0.34, -0.16, -0.08],
        },
      },
      // 0.375: Brief Flight / Right Leg Unfolding Forward for Landing
      {
        t: 0.375,
        pose: {
          hipsPos: [0, 0.966, 0.042],
          Hips: [0.12, -0.09, -0.015],
          Spine: [0.09, 0.07, 0.01],
          Chest: [0.06, 0.075, 0.006],
          Head: [-0.13, -0.045, 0],
          LeftShoulder: [-0.025, -0.08, 0.02],
          LeftArm: [-0.36, 0, 0.14],
          LeftForearm: [-0.92, 0, 0],
          RightShoulder: [0.025, 0.04, -0.025],
          RightArm: [0.38, -0.16, -0.21],
          RightForearm: [-0.46, 0, 0],
          weaponAim: [2.22, -0.26, -0.24],
          LeftThigh: [0.46, 0, 0.048],
          LeftShin: [0.36, 0, 0],
          LeftFoot: [0.12, 0, 0],
          RightThigh: [-0.74, 0, -0.048],
          RightShin: [0.44, 0, 0],
          RightFoot: [-0.14, 0, 0],
          ScabbardBone: [0.38, -0.16, -0.08],
        },
      },
      // 0.500: Right Foot Strike / Left Leg Extending Behind
      {
        t: 0.5,
        pose: {
          hipsPos: [0, 0.892, 0.035],
          Hips: [0.13, -0.14, -0.028],
          Spine: [0.095, 0.11, 0.018],
          Chest: [0.065, 0.12, 0.01],
          Head: [-0.14, -0.075, 0],
          LeftShoulder: [-0.03, -0.12, 0.03],
          LeftArm: [-0.56, 0, 0.14],
          LeftForearm: [-0.94, 0, 0],
          RightShoulder: [0.03, 0.08, -0.03],
          RightArm: [0.48, -0.18, -0.22],
          RightForearm: [-0.44, 0, 0],
          weaponAim: [2.26, -0.24, -0.24],
          LeftThigh: [0.54, 0, 0.048],
          LeftShin: [0.62, 0, 0],
          LeftFoot: [0.14, 0, 0],
          RightThigh: [-0.68, 0, -0.048],
          RightShin: [0.22, 0, 0],
          RightFoot: [-0.1, 0, 0],
          ScabbardBone: [0.42, -0.16, -0.08],
        },
      },
      // 0.625: Right Mid-Stance Compression
      {
        t: 0.625,
        pose: {
          hipsPos: [-0.015, 0.86, 0.04],
          Hips: [0.14, -0.06, -0.032],
          Spine: [0.1, 0.05, 0.02],
          Chest: [0.065, 0.055, 0.01],
          Head: [-0.145, -0.035, 0],
          LeftShoulder: [-0.02, -0.07, 0.025],
          LeftArm: [-0.3, 0, 0.14],
          LeftForearm: [-0.9, 0, 0],
          RightShoulder: [0.02, 0.04, -0.03],
          RightArm: [0.26, -0.16, -0.2],
          RightForearm: [-0.5, 0, 0],
          weaponAim: [2.18, -0.28, -0.24],
          LeftThigh: [0.26, 0, 0.05],
          LeftShin: [1.14, 0, 0],
          LeftFoot: [0.14, 0, 0],
          RightThigh: [-0.34, 0, -0.05],
          RightShin: [0.46, 0, 0],
          RightFoot: [-0.18, 0, 0],
          ScabbardBone: [0.39, -0.16, -0.08],
        },
      },
      // 0.750: Right Push-Off Drive / Left Knee Driving Forward
      {
        t: 0.75,
        pose: {
          hipsPos: [-0.012, 0.935, 0.045],
          Hips: [0.125, 0.02, -0.008],
          Spine: [0.095, -0.015, 0.005],
          Chest: [0.06, -0.02, 0],
          Head: [-0.135, 0.01, 0],
          LeftShoulder: [0, 0, 0.02],
          LeftArm: [0.06, 0, 0.14],
          LeftForearm: [-0.86, 0, 0],
          RightShoulder: [0, -0.04, -0.03],
          RightArm: [-0.06, -0.14, -0.19],
          RightForearm: [-0.56, 0, 0],
          weaponAim: [2.12, -0.32, -0.24],
          LeftThigh: [-0.42, 0, 0.048],
          LeftShin: [1.18, 0, 0],
          LeftFoot: [-0.14, 0, 0],
          RightThigh: [0.08, 0, -0.048],
          RightShin: [0.24, 0, 0],
          RightFoot: [0.1, 0, 0],
          ScabbardBone: [0.34, -0.16, -0.08],
        },
      },
      // 0.875: Brief Flight / Left Leg Unfolding Forward for Landing
      {
        t: 0.875,
        pose: {
          hipsPos: [0, 0.966, 0.042],
          Hips: [0.12, 0.09, 0.015],
          Spine: [0.09, -0.07, -0.01],
          Chest: [0.06, -0.075, -0.006],
          Head: [-0.13, 0.045, 0],
          LeftShoulder: [0.025, 0.08, 0.025],
          LeftArm: [0.36, 0, 0.14],
          LeftForearm: [-0.92, 0, 0],
          RightShoulder: [-0.025, -0.08, -0.035],
          RightArm: [-0.32, -0.12, -0.18],
          RightForearm: [-0.62, 0, 0],
          weaponAim: [2.06, -0.34, -0.24],
          LeftThigh: [-0.74, 0, 0.048],
          LeftShin: [0.44, 0, 0],
          LeftFoot: [-0.14, 0, 0],
          RightThigh: [0.46, 0, -0.048],
          RightShin: [0.36, 0, 0],
          RightFoot: [0.12, 0, 0],
          ScabbardBone: [0.35, -0.16, -0.08],
        },
      },
      {
        t: 1,
        pose: {
          hipsPos: [0, 0.892, 0.035],
          Hips: [0.13, 0.14, 0.028],
          Spine: [0.095, -0.11, -0.018],
          Chest: [0.065, -0.12, -0.01],
          Head: [-0.14, 0.075, 0],
          LeftShoulder: [0.03, 0.12, 0.03],
          LeftArm: [0.56, 0, 0.14],
          LeftForearm: [-0.94, 0, 0],
          RightShoulder: [-0.03, -0.12, -0.04],
          RightArm: [-0.46, -0.12, -0.18],
          RightForearm: [-0.66, 0, 0],
          weaponAim: [2.04, -0.34, -0.24],
          LeftThigh: [-0.68, 0, 0.048],
          LeftShin: [0.22, 0, 0],
          LeftFoot: [-0.1, 0, 0],
          RightThigh: [0.54, 0, -0.048],
          RightShin: [0.62, 0, 0],
          RightFoot: [0.14, 0, 0],
          ScabbardBone: [0.36, -0.16, -0.08],
        },
      },
    ],
    true,
    4,
    true
  );

  // 5. Aggressive Low-Leaning 8-Phase Sprint (active shoulders & dynamic trailing sword-arm counter-swing)
  clips.sprint = buildClip(
    'sprint',
    0.48,
    [
      {
        t: 0,
        pose: {
          hipsPos: [0, 0.842, 0.07],
          Hips: [0.24, 0.2, 0.035],
          Spine: [0.14, -0.15, -0.022],
          Chest: [0.1, -0.15, -0.012],
          Head: [-0.28, 0.095, 0],
          LeftShoulder: [0.045, 0.16, 0.04],
          LeftArm: [0.84, 0, 0.18],
          LeftForearm: [-1.18, 0, 0],
          RightShoulder: [-0.04, -0.14, -0.05],
          RightArm: [0.46, -0.22, -0.26],
          RightForearm: [-0.44, 0, 0],
          weaponAim: [2.36, -0.26, -0.22],
          LeftThigh: [-0.96, 0, 0.05],
          LeftShin: [0.28, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [0.74, 0, -0.05],
          RightShin: [0.92, 0, 0],
          RightFoot: [0.12, 0, 0],
          ScabbardBone: [0.5, -0.2, -0.1],
        },
      },
      {
        t: 0.125,
        pose: {
          hipsPos: [0.016, 0.812, 0.078],
          Hips: [0.25, 0.08, 0.038],
          Spine: [0.145, -0.06, -0.022],
          Chest: [0.1, -0.065, -0.01],
          Head: [-0.29, 0.04, 0],
          LeftShoulder: [0.025, 0.09, 0.03],
          LeftArm: [0.46, 0, 0.18],
          LeftForearm: [-1.12, 0, 0],
          RightShoulder: [-0.02, -0.09, -0.045],
          RightArm: [0.54, -0.24, -0.28],
          RightForearm: [-0.38, 0, 0],
          weaponAim: [2.42, -0.26, -0.22],
          LeftThigh: [-0.46, 0, 0.052],
          LeftShin: [0.58, 0, 0],
          LeftFoot: [-0.22, 0, 0],
          RightThigh: [0.34, 0, -0.052],
          RightShin: [1.42, 0, 0],
          RightFoot: [0.12, 0, 0],
          ScabbardBone: [0.52, -0.2, -0.1],
        },
      },
      {
        t: 0.25,
        pose: {
          hipsPos: [0.014, 0.902, 0.082],
          Hips: [0.23, -0.02, 0.008],
          Spine: [0.135, 0.02, -0.005],
          Chest: [0.095, 0.02, 0],
          Head: [-0.27, -0.01, 0],
          LeftShoulder: [0, 0, 0.025],
          LeftArm: [0.02, 0, 0.18],
          LeftForearm: [-1.08, 0, 0],
          RightShoulder: [0.01, -0.05, -0.04],
          RightArm: [0.64, -0.26, -0.3],
          RightForearm: [-0.32, 0, 0],
          weaponAim: [2.48, -0.25, -0.22],
          LeftThigh: [0.14, 0, 0.05],
          LeftShin: [0.26, 0, 0],
          LeftFoot: [0.1, 0, 0],
          RightThigh: [-0.62, 0, -0.05],
          RightShin: [1.46, 0, 0],
          RightFoot: [-0.14, 0, 0],
          ScabbardBone: [0.48, -0.2, -0.1],
        },
      },
      {
        t: 0.375,
        pose: {
          hipsPos: [0, 0.946, 0.078],
          Hips: [0.225, -0.12, -0.018],
          Spine: [0.135, 0.09, 0.012],
          Chest: [0.095, 0.095, 0.008],
          Head: [-0.265, -0.055, 0],
          LeftShoulder: [-0.035, -0.1, 0.025],
          LeftArm: [-0.48, 0, 0.18],
          LeftForearm: [-1.14, 0, 0],
          RightShoulder: [0.035, -0.02, -0.035],
          RightArm: [0.72, -0.28, -0.31],
          RightForearm: [-0.28, 0, 0],
          weaponAim: [2.52, -0.24, -0.22],
          LeftThigh: [0.64, 0, 0.05],
          LeftShin: [0.48, 0, 0],
          LeftFoot: [0.12, 0, 0],
          RightThigh: [-1.0, 0, -0.05],
          RightShin: [0.54, 0, 0],
          RightFoot: [-0.14, 0, 0],
          ScabbardBone: [0.52, -0.2, -0.1],
        },
      },
      {
        t: 0.5,
        pose: {
          hipsPos: [0, 0.842, 0.07],
          Hips: [0.24, -0.2, -0.035],
          Spine: [0.14, 0.15, 0.022],
          Chest: [0.1, 0.15, 0.012],
          Head: [-0.28, -0.095, 0],
          LeftShoulder: [-0.045, -0.14, 0.035],
          LeftArm: [-0.8, 0, 0.18],
          LeftForearm: [-1.18, 0, 0],
          RightShoulder: [0.045, 0.04, -0.035],
          RightArm: [0.74, -0.28, -0.32],
          RightForearm: [-0.26, 0, 0],
          weaponAim: [2.54, -0.23, -0.22],
          LeftThigh: [0.74, 0, 0.05],
          LeftShin: [0.92, 0, 0],
          LeftFoot: [0.12, 0, 0],
          RightThigh: [-0.96, 0, -0.05],
          RightShin: [0.28, 0, 0],
          RightFoot: [-0.12, 0, 0],
          ScabbardBone: [0.54, -0.2, -0.1],
        },
      },
      {
        t: 0.625,
        pose: {
          hipsPos: [-0.016, 0.812, 0.078],
          Hips: [0.25, -0.08, -0.038],
          Spine: [0.145, 0.06, 0.022],
          Chest: [0.1, 0.065, 0.01],
          Head: [-0.29, -0.04, 0],
          LeftShoulder: [-0.025, -0.08, 0.03],
          LeftArm: [-0.42, 0, 0.18],
          LeftForearm: [-1.12, 0, 0],
          RightShoulder: [0.025, -0.02, -0.04],
          RightArm: [0.68, -0.27, -0.3],
          RightForearm: [-0.3, 0, 0],
          weaponAim: [2.5, -0.25, -0.22],
          LeftThigh: [0.34, 0, 0.052],
          LeftShin: [1.42, 0, 0],
          LeftFoot: [0.12, 0, 0],
          RightThigh: [-0.46, 0, -0.052],
          RightShin: [0.58, 0, 0],
          RightFoot: [-0.22, 0, 0],
          ScabbardBone: [0.52, -0.2, -0.1],
        },
      },
      {
        t: 0.75,
        pose: {
          hipsPos: [-0.014, 0.902, 0.082],
          Hips: [0.23, 0.02, -0.008],
          Spine: [0.135, -0.02, 0.005],
          Chest: [0.095, -0.02, 0],
          Head: [-0.27, 0.01, 0],
          LeftShoulder: [0.01, 0.02, 0.025],
          LeftArm: [0.06, 0, 0.18],
          LeftForearm: [-1.08, 0, 0],
          RightShoulder: [-0.01, -0.08, -0.04],
          RightArm: [0.58, -0.25, -0.28],
          RightForearm: [-0.36, 0, 0],
          weaponAim: [2.44, -0.26, -0.22],
          LeftThigh: [-0.62, 0, 0.05],
          LeftShin: [1.46, 0, 0],
          LeftFoot: [-0.14, 0, 0],
          RightThigh: [0.14, 0, -0.05],
          RightShin: [0.26, 0, 0],
          RightFoot: [0.1, 0, 0],
          ScabbardBone: [0.48, -0.2, -0.1],
        },
      },
      {
        t: 0.875,
        pose: {
          hipsPos: [0, 0.946, 0.078],
          Hips: [0.225, 0.12, 0.018],
          Spine: [0.135, -0.09, -0.012],
          Chest: [0.095, -0.095, -0.008],
          Head: [-0.265, 0.055, 0],
          LeftShoulder: [0.035, 0.12, 0.035],
          LeftArm: [0.5, 0, 0.18],
          LeftForearm: [-1.14, 0, 0],
          RightShoulder: [-0.03, -0.12, -0.045],
          RightArm: [0.5, -0.24, -0.27],
          RightForearm: [-0.41, 0, 0],
          weaponAim: [2.4, -0.27, -0.22],
          LeftThigh: [-1.0, 0, 0.05],
          LeftShin: [0.54, 0, 0],
          LeftFoot: [-0.14, 0, 0],
          RightThigh: [0.64, 0, -0.05],
          RightShin: [0.48, 0, 0],
          RightFoot: [0.12, 0, 0],
          ScabbardBone: [0.49, -0.2, -0.1],
        },
      },
      {
        t: 1,
        pose: {
          hipsPos: [0, 0.842, 0.07],
          Hips: [0.24, 0.2, 0.035],
          Spine: [0.14, -0.15, -0.022],
          Chest: [0.1, -0.15, -0.012],
          Head: [-0.28, 0.095, 0],
          LeftShoulder: [0.045, 0.16, 0.04],
          LeftArm: [0.84, 0, 0.18],
          LeftForearm: [-1.18, 0, 0],
          RightShoulder: [-0.04, -0.14, -0.05],
          RightArm: [0.46, -0.22, -0.26],
          RightForearm: [-0.44, 0, 0],
          weaponAim: [2.36, -0.26, -0.22],
          LeftThigh: [-0.96, 0, 0.05],
          LeftShin: [0.28, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [0.74, 0, -0.05],
          RightShin: [0.92, 0, 0],
          RightFoot: [0.12, 0, 0],
          ScabbardBone: [0.5, -0.2, -0.1],
        },
      },
    ],
    true,
    4,
    true
  );

  // 6. Lock-On Combat Strafe Left, Right, and Backstep Walk (4-phase loops with grounded ankles)
  clips.strafe_left = buildClip(
    'strafe_left',
    0.64,
    [
      {
        t: 0,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.045, 0.845, 0.02],
          Hips: [0.08, -0.24, -0.075],
          LeftThigh: [-0.28, 0.18, 0.34],
          LeftShin: [0.46, 0, 0],
          LeftFoot: [-0.24, 0, -0.18],
          RightThigh: [-0.18, -0.08, 0.06],
          RightShin: [0.36, 0, 0],
          RightFoot: [-0.22, 0, -0.04],
        }),
      },
      {
        t: 0.25,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.01, 0.875, 0.025],
          Hips: [0.075, -0.29, -0.055],
          LeftThigh: [-0.22, 0.14, 0.18],
          LeftShin: [0.36, 0, 0],
          LeftFoot: [-0.2, 0, -0.08],
          RightThigh: [-0.28, -0.1, -0.1],
          RightShin: [0.64, 0, 0],
          RightFoot: [-0.28, 0, 0.06],
        }),
      },
      {
        t: 0.5,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.025, 0.896, 0.02],
          Hips: [0.08, -0.34, -0.035],
          LeftThigh: [-0.14, 0.1, 0.04],
          LeftShin: [0.28, 0, 0],
          LeftFoot: [-0.2, 0, -0.02],
          RightThigh: [-0.36, -0.12, -0.26],
          RightShin: [0.66, 0, 0],
          RightFoot: [-0.28, 0, 0.14],
        }),
      },
      {
        t: 0.75,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.015, 0.865, 0.025],
          Hips: [0.085, -0.29, -0.055],
          LeftThigh: [-0.34, 0.14, 0.22],
          LeftShin: [0.62, 0, 0],
          LeftFoot: [-0.28, 0, -0.12],
          RightThigh: [-0.24, -0.1, -0.08],
          RightShin: [0.42, 0, 0],
          RightFoot: [-0.24, 0, 0.04],
        }),
      },
      {
        t: 1,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.045, 0.845, 0.02],
          Hips: [0.08, -0.24, -0.075],
          LeftThigh: [-0.28, 0.18, 0.34],
          LeftShin: [0.46, 0, 0],
          LeftFoot: [-0.24, 0, -0.18],
          RightThigh: [-0.18, -0.08, 0.06],
          RightShin: [0.36, 0, 0],
          RightFoot: [-0.22, 0, -0.04],
        }),
      },
    ],
    true,
    4,
    true
  );

  clips.strafe_right = buildClip(
    'strafe_right',
    0.64,
    [
      {
        t: 0,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.045, 0.845, 0.02],
          Hips: [0.08, -0.42, 0.075],
          RightThigh: [-0.28, -0.18, -0.34],
          RightShin: [0.46, 0, 0],
          RightFoot: [-0.24, 0, 0.18],
          LeftThigh: [-0.18, 0.08, -0.06],
          LeftShin: [0.36, 0, 0],
          LeftFoot: [-0.22, 0, 0.04],
        }),
      },
      {
        t: 0.25,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.01, 0.875, 0.025],
          Hips: [0.075, -0.36, 0.055],
          RightThigh: [-0.22, -0.14, -0.18],
          RightShin: [0.36, 0, 0],
          RightFoot: [-0.2, 0, 0.08],
          LeftThigh: [-0.28, 0.1, 0.1],
          LeftShin: [0.64, 0, 0],
          LeftFoot: [-0.28, 0, -0.06],
        }),
      },
      {
        t: 0.5,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.025, 0.896, 0.02],
          Hips: [0.08, -0.3, 0.035],
          RightThigh: [-0.14, -0.1, -0.04],
          RightShin: [0.28, 0, 0],
          RightFoot: [-0.2, 0, 0.02],
          LeftThigh: [-0.36, 0.12, 0.26],
          LeftShin: [0.66, 0, 0],
          LeftFoot: [-0.28, 0, -0.14],
        }),
      },
      {
        t: 0.75,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.015, 0.865, 0.025],
          Hips: [0.085, -0.36, 0.055],
          RightThigh: [-0.34, -0.14, -0.22],
          RightShin: [0.62, 0, 0],
          RightFoot: [-0.28, 0, 0.12],
          LeftThigh: [-0.24, 0.1, 0.08],
          LeftShin: [0.42, 0, 0],
          LeftFoot: [-0.24, 0, -0.04],
        }),
      },
      {
        t: 1,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.045, 0.845, 0.02],
          Hips: [0.08, -0.42, 0.075],
          RightThigh: [-0.28, -0.18, -0.34],
          RightShin: [0.46, 0, 0],
          RightFoot: [-0.24, 0, 0.18],
          LeftThigh: [-0.18, 0.08, -0.06],
          LeftShin: [0.36, 0, 0],
          LeftFoot: [-0.22, 0, 0.04],
        }),
      },
    ],
    true,
    4,
    true
  );

  clips.walk_back = buildClip(
    'walk_back',
    0.72,
    [
      {
        t: 0,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.008, 0.855, -0.02],
          Hips: [0.06, -0.28, 0.015],
          LeftThigh: [0.42, 0.08, 0.1],
          LeftShin: [0.3, 0, 0],
          LeftFoot: [-0.36, 0, 0],
          RightThigh: [-0.3, -0.06, -0.08],
          RightShin: [0.52, 0, 0],
          RightFoot: [-0.22, 0, 0],
        }),
      },
      {
        t: 0.25,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.012, 0.892, -0.012],
          Hips: [0.055, -0.34, 0.0],
          LeftThigh: [0.08, 0.08, 0.1],
          LeftShin: [0.22, 0, 0],
          LeftFoot: [-0.22, 0, 0],
          RightThigh: [-0.08, -0.06, -0.08],
          RightShin: [0.66, 0, 0],
          RightFoot: [-0.18, 0, 0],
        }),
      },
      {
        t: 0.5,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.008, 0.855, -0.015],
          Hips: [0.06, -0.4, -0.015],
          LeftThigh: [-0.3, 0.08, 0.1],
          LeftShin: [0.52, 0, 0],
          LeftFoot: [-0.22, 0, 0],
          RightThigh: [0.42, -0.06, -0.08],
          RightShin: [0.3, 0, 0],
          RightFoot: [-0.36, 0, 0],
        }),
      },
      {
        t: 0.75,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.012, 0.892, -0.012],
          Hips: [0.055, -0.34, 0.0],
          LeftThigh: [-0.08, 0.08, 0.1],
          LeftShin: [0.66, 0, 0],
          LeftFoot: [-0.18, 0, 0],
          RightThigh: [0.08, -0.06, -0.08],
          RightShin: [0.22, 0, 0],
          RightFoot: [-0.22, 0, 0],
        }),
      },
      {
        t: 1,
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.008, 0.855, -0.02],
          Hips: [0.06, -0.28, 0.015],
          LeftThigh: [0.42, 0.08, 0.1],
          LeftShin: [0.3, 0, 0],
          LeftFoot: [-0.36, 0, 0],
          RightThigh: [-0.3, -0.06, -0.08],
          RightShin: [0.52, 0, 0],
          RightFoot: [-0.22, 0, 0],
        }),
      },
    ],
    true,
    4,
    true
  );

  // 7. Jump Rise, Jump Fall, & Relic Inspect
  clips.jump_rise = buildClip(
    'jump_rise',
    0.4,
    [
      {
        t: 0,
        pose: {
          hipsPos: [0, 0.98, 0],
          Hips: [0.1, -0.1, 0],
          Spine: [0.06, 0.08, 0],
          Chest: [0.04, 0.06, 0],
          Head: [-0.08, 0, 0],
          LeftShoulder: [-0.04, 0.04, 0.08],
          LeftArm: [-0.62, 0, 0.42],
          LeftForearm: [-0.72, 0, 0],
          RightShoulder: [-0.04, -0.04, -0.08],
          RightArm: [-0.5, -0.1, -0.38],
          RightForearm: [-0.68, 0, 0],
          weaponAim: [1.7, -0.25, -0.15],
          LeftThigh: [-0.88, 0, 0.08],
          LeftShin: [1.18, 0, 0],
          LeftFoot: [0.12, 0, 0],
          RightThigh: [0.32, 0, -0.08],
          RightShin: [0.68, 0, 0],
          RightFoot: [0.18, 0, 0],
          ScabbardBone: [0.44, -0.16, -0.08],
        },
      },
      {
        t: 1,
        easeIn: 'smooth',
        pose: {
          hipsPos: [0, 1.0, 0],
          Hips: [0.06, -0.08, 0],
          Spine: [0.04, 0.06, 0],
          LeftShoulder: [-0.04, 0.04, 0.08],
          LeftArm: [-0.52, 0, 0.48],
          LeftForearm: [-0.62, 0, 0],
          RightShoulder: [-0.04, -0.04, -0.08],
          RightArm: [-0.42, -0.1, -0.44],
          RightForearm: [-0.58, 0, 0],
          weaponAim: [1.62, -0.2, -0.15],
          LeftThigh: [-0.68, 0, 0.08],
          LeftShin: [0.92, 0, 0],
          LeftFoot: [0.14, 0, 0],
          RightThigh: [0.22, 0, -0.08],
          RightShin: [0.55, 0, 0],
          RightFoot: [0.16, 0, 0],
          ScabbardBone: [0.4, -0.16, -0.08],
        },
      },
    ],
    true,
    3
  );

  clips.jump_fall = buildClip(
    'jump_fall',
    0.4,
    [
      {
        t: 0,
        pose: {
          hipsPos: [0, 0.94, 0],
          Hips: [0.12, -0.12, 0],
          Spine: [0.08, 0.08, 0],
          Head: [0.06, 0, 0],
          LeftShoulder: [-0.04, 0.04, 0.1],
          LeftArm: [-0.4, 0, 0.55],
          LeftForearm: [-0.48, 0, 0],
          RightShoulder: [-0.04, -0.04, -0.1],
          RightArm: [-0.34, -0.12, -0.5],
          RightForearm: [-0.46, 0, 0],
          weaponAim: [1.85, -0.25, -0.18],
          LeftThigh: [-0.45, 0, 0.1],
          LeftShin: [0.58, 0, 0],
          LeftFoot: [-0.14, 0, 0],
          RightThigh: [-0.22, 0, -0.1],
          RightShin: [0.42, 0, 0],
          RightFoot: [-0.12, 0, 0],
          ScabbardBone: [0.46, -0.16, -0.08],
        },
      },
      {
        t: 1,
        easeIn: 'smooth',
        pose: {
          hipsPos: [0, 0.92, 0],
          Hips: [0.14, -0.12, 0],
          Spine: [0.1, 0.08, 0],
          Head: [0.08, 0, 0],
          LeftShoulder: [-0.04, 0.04, 0.12],
          LeftArm: [-0.34, 0, 0.62],
          LeftForearm: [-0.44, 0, 0],
          RightShoulder: [-0.04, -0.04, -0.12],
          RightArm: [-0.28, -0.12, -0.56],
          RightForearm: [-0.42, 0, 0],
          weaponAim: [1.9, -0.25, -0.18],
          LeftThigh: [-0.4, 0, 0.1],
          LeftShin: [0.48, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [-0.18, 0, -0.1],
          RightShin: [0.36, 0, 0],
          RightFoot: [-0.1, 0, 0],
          ScabbardBone: [0.5, -0.16, -0.08],
        },
      },
    ],
    true,
    3
  );

  clips.inspect = buildClip(
    'inspect',
    2.4,
    [
      {
        t: 0,
        pose: {
          hipsPos: [0, 0.82, 0.06],
          Hips: [0.14, -0.12, 0],
          Spine: [0.16, 0.06, 0],
          Chest: [0.1, 0.04, 0],
          Head: [0.22, 0.02, 0],
          LeftArm: [-0.34, 0.12, 0.08],
          LeftForearm: [-0.62, 0.1, 0],
          RightArm: [-0.46, -0.08, 0.1],
          RightForearm: [-0.52, 0, 0],
          weaponAim: [1.85, 0.1, -0.12],
          LeftThigh: [-0.56, 0.08, 0.08],
          LeftShin: [0.74, 0, 0],
          LeftFoot: [-0.32, 0, 0],
          RightThigh: [-0.2, -0.06, -0.08],
          RightShin: [0.38, 0, 0],
          RightFoot: [-0.3, 0, 0],
          ScabbardBone: [0.32, -0.12, -0.08],
        },
      },
      {
        t: 0.5,
        pose: {
          hipsPos: [0, 0.832, 0.06],
          Hips: [0.13, -0.12, 0],
          Spine: [0.15, 0.06, 0],
          Chest: [0.09, 0.04, 0],
          Head: [0.24, -0.04, 0],
          LeftArm: [-0.36, 0.12, 0.08],
          LeftForearm: [-0.64, 0.1, 0],
          RightArm: [-0.48, -0.08, 0.1],
          RightForearm: [-0.54, 0, 0],
          weaponAim: [1.85, 0.1, -0.12],
          LeftThigh: [-0.54, 0.08, 0.08],
          LeftShin: [0.72, 0, 0],
          LeftFoot: [-0.31, 0, 0],
          RightThigh: [-0.19, -0.06, -0.08],
          RightShin: [0.36, 0, 0],
          RightFoot: [-0.29, 0, 0],
          ScabbardBone: [0.32, -0.12, -0.08],
        },
      },
      {
        t: 1,
        pose: {
          hipsPos: [0, 0.82, 0.06],
          Hips: [0.14, -0.12, 0],
          Spine: [0.16, 0.06, 0],
          Chest: [0.1, 0.04, 0],
          Head: [0.22, 0.02, 0],
          LeftArm: [-0.34, 0.12, 0.08],
          LeftForearm: [-0.62, 0.1, 0],
          RightArm: [-0.46, -0.08, 0.1],
          RightForearm: [-0.52, 0, 0],
          weaponAim: [1.85, 0.1, -0.12],
          LeftThigh: [-0.56, 0.08, 0.08],
          LeftShin: [0.74, 0, 0],
          LeftFoot: [-0.32, 0, 0],
          RightThigh: [-0.2, -0.06, -0.08],
          RightShin: [0.38, 0, 0],
          RightFoot: [-0.3, 0, 0],
          ScabbardBone: [0.32, -0.12, -0.08],
        },
      },
    ],
    true,
    4,
    true
  );

  // =========================================================================
  // KATANA DRAW & SHEATHE (Authentic Iaijutsu Draw + Chiburi/Nōtō Sheathe)
  // =========================================================================

  clips.draw = buildClip(
    'draw',
    COMBAT_MOVE_SPECS.draw.duration,
    [
      // 0.00: Drop center of gravity, left hand grips saya, right hand reaches across to tsuka
      {
        t: 0,
        pose: {
          hipsPos: [0, 0.94, 0],
          Hips: [0.04, 0.08, 0],
          Spine: [0.06, 0.08, 0],
          Chest: [0.04, 0.12, 0],
          Head: [-0.04, -0.14, 0],
          LeftArm: [-0.24, 0.18, 0.04],
          LeftForearm: [-0.68, 0.2, 0],
          RightArm: [-0.48, 0.42, 0.42],
          RightForearm: [-0.85, 0.25, 0],
          weaponAim: [1.35, 0.6, 0.3],
          LeftThigh: [-0.12, 0.06, 0.08],
          LeftShin: [0.2, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [-0.08, -0.06, -0.08],
          RightShin: [0.16, 0, 0],
          RightFoot: [-0.12, 0, 0],
          ScabbardBone: [0.18, -0.18, -0.1],
        },
      },
      // 0.32: Deep coil as thumb breaks koiguchi seal — right hand pulls hilt forward from left hip
      {
        t: 0.32,
        easeIn: 'smooth',
        pose: {
          hipsPos: [0, 0.81, 0.06],
          Hips: [0.12, 0.32, 0],
          Spine: [0.14, 0.24, 0],
          Chest: [0.1, 0.28, 0],
          Head: [-0.14, -0.52, 0],
          LeftArm: [-0.36, 0.26, -0.04],
          LeftForearm: [-0.95, 0.35, 0],
          RightArm: [-0.68, 0.56, 0.58],
          RightForearm: [-1.18, 0.3, 0],
          weaponAim: [1.45, 0.72, -1.35],
          LeftThigh: [0.16, 0.1, 0.12],
          LeftShin: [0.44, 0, 0],
          LeftFoot: [-0.42, 0, 0],
          RightThigh: [-0.56, -0.08, -0.12],
          RightShin: [0.68, 0, 0],
          RightFoot: [-0.24, 0, 0],
          ScabbardBone: [0.42, -0.22, -0.14],
        },
      },
      // 0.64: Crisp flash unsheathe sweep outward to right-front with dramatic chest opening!
      {
        t: 0.64,
        easeIn: 'whip',
        pose: {
          hipsPos: [0, 0.85, 0.1],
          Hips: [0.08, -0.46, 0],
          Spine: [0.08, -0.22, 0],
          Chest: [0.04, -0.26, 0],
          Head: [-0.06, 0.52, 0],
          LeftArm: [-0.42, 0.16, -0.18],
          LeftForearm: [-0.82, 0.1, 0],
          RightShoulder: [0, -0.28, -0.1],
          RightArm: [-0.92, -0.58, -0.56],
          RightForearm: [-0.32, -0.18, 0],
          weaponAim: [1.48, -0.42, -1.45],
          LeftThigh: [0.24, 0.1, 0.14],
          LeftShin: [0.34, 0, 0],
          LeftFoot: [-0.36, 0, 0],
          RightThigh: [-0.52, -0.08, -0.12],
          RightShin: [0.58, 0, 0],
          RightFoot: [-0.14, 0, 0],
          ScabbardBone: [0.16, -0.08, -0.06],
        },
      },
      // 1.00: Settle cleanly into Chūdan combat guard
      { t: 1, easeIn: 'decel', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  clips.sheathe = buildClip(
    'sheathe',
    COMBAT_MOVE_SPECS.sheathe.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      // 0.24: Chiburi — sharp angled outward flick to clear the blade
      {
        t: 0.24,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.9, 0.02],
          Hips: [0.04, -0.42, 0],
          Chest: [0.02, -0.24, 0],
          Head: [-0.02, 0.4, 0],
          RightArm: [-0.48, -0.48, -0.52],
          RightForearm: [-0.28, -0.15, 0],
          weaponAim: [2.05, -0.35, -0.75],
        }),
      },
      // 0.58: Nōtō — left hand angles saya forward, right hand brings blade spine to koiguchi
      {
        t: 0.58,
        easeIn: 'smooth',
        pose: {
          hipsPos: [0, 0.92, 0],
          Hips: [0.04, 0.16, 0],
          Spine: [0.06, 0.12, 0],
          Chest: [0.05, 0.14, 0],
          Head: [0.08, -0.18, 0],
          LeftArm: [-0.36, 0.24, 0.04],
          LeftForearm: [-0.94, 0.3, 0],
          RightArm: [-0.66, 0.44, 0.48],
          RightForearm: [-1.05, 0.25, 0],
          weaponAim: [1.55, 0.65, 0.4],
          LeftThigh: [-0.1, 0.06, 0.08],
          LeftShin: [0.18, 0, 0],
          LeftFoot: [-0.12, 0, 0],
          RightThigh: [0.04, -0.06, -0.08],
          RightShin: [0.12, 0, 0],
          RightFoot: [-0.2, 0, 0],
          ScabbardBone: [0.36, -0.2, -0.12],
        },
      },
      // 0.78: Click home into saya
      {
        t: 0.78,
        easeIn: 'smooth',
        pose: {
          hipsPos: [0, 0.94, 0],
          Hips: [0.02, 0.06, 0],
          Spine: [0.04, 0.06, 0],
          Chest: [0.02, 0.06, 0],
          Head: [0.04, -0.06, 0],
          LeftArm: [-0.24, 0.14, 0.06],
          LeftForearm: [-0.64, 0.18, 0],
          RightArm: [-0.42, 0.34, 0.34],
          RightForearm: [-0.82, 0.2, 0],
          LeftThigh: [-0.06, 0.05, 0.06],
          LeftShin: [0.1, 0, 0],
          LeftFoot: [-0.06, 0, 0],
          RightThigh: [0.05, -0.05, -0.06],
          RightShin: [0.08, 0, 0],
          RightFoot: [-0.15, 0, 0],
          ScabbardBone: [0.24, -0.12, -0.08],
        },
      },
      // 1.00: Relaxed exploration stance
      {
        t: 1,
        easeIn: 'decel',
        pose: {
          hipsPos: [0, 0.955, 0],
          Hips: [0.02, -0.08, 0],
          Spine: [0.02, 0.04, 0],
          Chest: [0.01, 0.04, 0],
          Head: [-0.02, 0.02, 0],
          LeftArm: [-0.14, 0.08, 0.08],
          LeftForearm: [-0.44, 0.12, 0],
          RightArm: [0.04, -0.04, -0.11],
          RightForearm: [-0.18, 0, 0],
          LeftThigh: [-0.04, 0.05, 0.06],
          LeftShin: [0.08, 0, 0],
          LeftFoot: [-0.06, 0, 0],
          RightThigh: [0.05, -0.05, -0.06],
          RightShin: [0.07, 0, 0],
          RightFoot: [-0.14, 0, 0],
          ScabbardBone: [0.24, -0.12, -0.08],
        },
      },
    ],
    true,
    4
  );

  // =========================================================================
  // COMBO HIT 1 & STANDALONE HORIZONTAL SLASH (Crisp, Precise Level Cut)
  // =========================================================================
  const horizontalFrames: PoseKeyframe[] = [
    { t: 0, pose: COMBAT_GUARD_POSE },
    // 0.21: READABLE ANTICIPATION — drop weight onto right foot, coil torso & blade cleanly back-right
    {
      t: 0.21,
      easeIn: 'smooth',
      pose: {
        hipsPos: [-0.07, 0.82, -0.04],
        Hips: [0.12, -0.88, 0.06],
        Spine: [0.12, -0.38, 0.04],
        Chest: [0.08, -0.42, 0],
        Neck: [-0.06, 0.48, 0],
        Head: [-0.06, 0.7, 0],
        LeftShoulder: [0, -0.16, 0],
        LeftArm: [-0.54, -0.38, -0.52],
        LeftForearm: [-0.95, -0.1, 0],
        RightShoulder: [0, -0.34, -0.16],
        RightArm: [-0.66, -0.78, -0.82],
        RightForearm: [-0.46, -0.22, 0],
        RightHand: [0.1, -0.18, 0],
        weaponAim: [1.56, -0.56, 1.52], // Wide right horizontal coil, cutting edge leading left (+X)
        LeftThigh: [-0.28, 0.12, 0.16],
        LeftShin: [0.46, 0, 0],
        LeftFoot: [-0.28, 0, 0],
        RightThigh: [-0.58, -0.14, -0.16],
        RightShin: [0.76, 0, 0],
        RightFoot: [-0.3, 0, 0],
        ScabbardBone: [0.34, -0.16, -0.1],
      },
    },
    // 0.36: DECISIVE STRIKE — explosive hip-driven whip across centerline, arm cleanly extended
    {
      t: 0.36,
      easeIn: 'whip',
      pose: {
        hipsPos: [0.02, 0.84, 0.15],
        Hips: [0.14, 0.24, -0.05],
        Spine: [0.12, 0.26, -0.04],
        Chest: [0.08, 0.32, 0],
        Neck: [-0.06, -0.24, 0],
        Head: [-0.06, -0.38, 0],
        LeftShoulder: [0, 0.24, 0.1],
        LeftArm: [-0.46, 0.34, 0.4],
        LeftForearm: [-0.82, 0.12, 0],
        RightShoulder: [0, 0.26, 0.12],
        RightArm: [-1.24, 0.24, 0.22],
        RightForearm: [-0.1, 0.1, 0],
        RightHand: [0.08, 0.16, 0],
        weaponAim: [1.58, 0.28, 1.56],
        LeftThigh: [-0.68, 0.08, 0.14],
        LeftShin: [0.68, 0, 0],
        LeftFoot: [-0.14, 0, 0],
        RightThigh: [0.42, -0.08, -0.12],
        RightShin: [0.32, 0, 0],
        RightFoot: [-0.56, 0, 0],
        ScabbardBone: [0.48, -0.22, -0.12],
      },
    },
    // 0.54: NATURAL FOLLOW-THROUGH — decelerates cleanly past left shoulder with composed balance
    {
      t: 0.54,
      easeIn: 'decel',
      pose: {
        hipsPos: [0.06, 0.85, 0.17],
        Hips: [0.12, 0.72, -0.06],
        Spine: [0.1, 0.38, -0.05],
        Chest: [0.08, 0.44, 0],
        Neck: [-0.05, -0.5, 0],
        Head: [-0.05, -0.74, 0],
        LeftShoulder: [0, 0.3, 0.14],
        LeftArm: [0.18, 0.38, 0.56],
        LeftForearm: [-0.72, 0, 0],
        RightShoulder: [0, 0.4, 0.14],
        RightArm: [-0.92, 0.78, 0.82],
        RightForearm: [-0.42, 0.26, 0],
        RightHand: [0.12, 0.32, 0],
        weaponAim: [1.52, 0.68, 1.48],
        LeftThigh: [-0.62, 0.1, 0.14],
        LeftShin: [0.66, 0, 0],
        LeftFoot: [-0.16, 0, 0],
        RightThigh: [0.46, -0.08, -0.14],
        RightShin: [0.34, 0, 0],
        RightFoot: [-0.6, 0, 0],
        ScabbardBone: [0.44, -0.18, -0.1],
      },
    },
    // 0.79: Smooth stance recovery
    {
      t: 0.79,
      easeIn: 'smooth',
      pose: mergePose(COMBAT_GUARD_POSE, {
        hipsPos: [0.02, 0.87, 0.08],
        Hips: [0.08, 0.12, 0],
        Chest: [0.06, 0.16, 0],
        RightArm: [-0.78, 0.18, 0.38],
        RightForearm: [-0.78, 0.08, 0],
        weaponAim: [1.26, 0.26, 0.4],
      }),
    },
    { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
  ];

  clips.combo_1 = buildClip('combo_1', COMBAT_MOVE_SPECS.combo_1.duration, horizontalFrames, true, 4);
  clips.horizontal = buildClip('horizontal', COMBAT_MOVE_SPECS.horizontal.duration, horizontalFrames, true, 4);

  // =========================================================================
  // COMBO HIT 2 & STANDALONE DIAGONAL SLASH (Upper-Left to Lower-Right Kesa-giri)
  // =========================================================================
  const diagonalFrames: PoseKeyframe[] = [
    // 0.00: Flows seamlessly from Combo 1's left follow-through OR combat guard
    {
      t: 0,
      pose: mergePose(COMBAT_GUARD_POSE, {
        Hips: [0.1, 0.4, -0.04],
        Chest: [0.06, 0.32, 0],
        RightArm: [-0.95, 0.52, 0.6],
        RightForearm: [-0.62, 0.2, 0],
        weaponAim: [1.18, 0.48, 0.75],
      }),
    },
    // 0.21: READABLE ANTICIPATION — lift blade high above left shoulder, coil chest +Y
    {
      t: 0.21,
      easeIn: 'smooth',
      pose: {
        hipsPos: [0.06, 0.87, -0.02],
        Hips: [0.08, 0.74, -0.08],
        Spine: [-0.04, 0.38, -0.08],
        Chest: [-0.08, 0.4, -0.06],
        Neck: [0.06, -0.46, 0],
        Head: [0.04, -0.66, 0],
        LeftShoulder: [0, 0.18, 0.12],
        LeftArm: [-1.48, 0.32, 0.3],
        LeftForearm: [-1.05, 0.12, 0],
        RightShoulder: [0, 0.32, 0.16],
        RightArm: [-1.96, 0.5, 0.68],
        RightForearm: [-0.68, 0.18, 0],
        RightHand: [-0.14, 0.24, 0],
        weaponAim: [0.88, 0.42, -0.88], // High left 45° diagonal launch
        LeftThigh: [-0.52, 0.12, 0.14],
        LeftShin: [0.58, 0, 0],
        LeftFoot: [-0.14, 0, 0],
        RightThigh: [0.24, -0.1, -0.14],
        RightShin: [0.42, 0, 0],
        RightFoot: [-0.46, 0, 0],
        ScabbardBone: [0.36, -0.18, -0.1],
      },
    },
    // 0.37: DECISIVE STRIKE — driving diagonal Kesa-giri cleave across chest toward lower-right
    {
      t: 0.37,
      easeIn: 'whip',
      pose: {
        hipsPos: [-0.03, 0.8, 0.17],
        Hips: [0.2, -0.32, 0.08],
        Spine: [0.18, -0.26, 0.08],
        Chest: [0.14, -0.3, 0.06],
        Neck: [-0.14, 0.28, 0],
        Head: [-0.12, 0.42, 0],
        LeftShoulder: [0, -0.08, 0.06],
        LeftArm: [-0.62, -0.12, -0.32],
        LeftForearm: [-0.88, 0, 0],
        RightShoulder: [0, -0.24, -0.14],
        RightArm: [-0.98, -0.3, -0.28],
        RightForearm: [-0.12, -0.12, 0],
        RightHand: [0.22, -0.18, 0],
        weaponAim: [1.74, -0.32, -0.85],
        LeftThigh: [0.42, 0.08, 0.14],
        LeftShin: [0.34, 0, 0],
        LeftFoot: [-0.62, 0, 0],
        RightThigh: [-0.76, -0.08, -0.14],
        RightShin: [0.84, 0, 0],
        RightFoot: [-0.28, 0, 0],
        ScabbardBone: [0.46, -0.16, -0.1],
      },
    },
    // 0.56: WEIGHTED FOLLOW-THROUGH — blade cuts cleanly low-right past knee, hips planted
    {
      t: 0.56,
      easeIn: 'decel',
      pose: {
        hipsPos: [-0.05, 0.79, 0.19],
        Hips: [0.22, -0.74, 0.1],
        Spine: [0.18, -0.38, 0.08],
        Chest: [0.16, -0.38, 0.06],
        Neck: [-0.16, 0.48, 0],
        Head: [-0.14, 0.68, 0],
        LeftShoulder: [0, 0.12, 0.12],
        LeftArm: [0.24, 0.18, 0.44],
        LeftForearm: [-0.78, 0, 0],
        RightShoulder: [0, -0.36, -0.2],
        RightArm: [-0.32, -0.66, -0.64],
        RightForearm: [-0.22, -0.16, 0],
        RightHand: [0.28, -0.24, 0],
        weaponAim: [2.24, -0.52, -0.78],
        LeftThigh: [0.48, 0.08, 0.16],
        LeftShin: [0.38, 0, 0],
        LeftFoot: [-0.72, 0, 0],
        RightThigh: [-0.78, -0.08, -0.14],
        RightShin: [0.88, 0, 0],
        RightFoot: [-0.32, 0, 0],
        ScabbardBone: [0.44, -0.14, -0.08],
      },
    },
    // 0.80: Smooth recovery lift
    {
      t: 0.8,
      easeIn: 'smooth',
      pose: mergePose(COMBAT_GUARD_POSE, {
        hipsPos: [-0.02, 0.85, 0.08],
        Hips: [0.1, -0.46, 0.03],
        RightArm: [-0.58, -0.28, -0.05],
        weaponAim: [1.46, -0.08, -0.4],
      }),
    },
    { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
  ];

  clips.combo_2 = buildClip('combo_2', COMBAT_MOVE_SPECS.combo_2.duration, diagonalFrames, true, 4);
  clips.diagonal = buildClip('diagonal', COMBAT_MOVE_SPECS.diagonal.duration, diagonalFrames, true, 4);

  // =========================================================================
  // VERTICAL DOWNWARD SLASH (Kabutowari — Committed Overhead Raise & Heavy Cleave)
  // =========================================================================
  const verticalFrames: PoseKeyframe[] = [
    { t: 0, pose: COMBAT_GUARD_POSE },
    // 0.27: COMMITTED JŌDAN ANTICIPATION — draw blade high above kabuto crest with poised balance
    {
      t: 0.27,
      easeIn: 'smooth',
      pose: {
        hipsPos: [0, 0.95, -0.06],
        Hips: [-0.08, -0.24, 0],
        Spine: [-0.2, 0.08, 0],
        Chest: [-0.2, 0.12, 0],
        Neck: [0.18, 0.04, 0],
        Head: [0.16, 0.04, 0],
        LeftShoulder: [-0.14, 0.16, 0.18],
        LeftArm: [-2.54, 0.16, -0.26],
        LeftForearm: [-0.84, 0.12, 0],
        RightShoulder: [-0.16, -0.12, -0.18],
        RightArm: [-2.66, -0.1, 0.22],
        RightForearm: [-0.78, -0.1, 0],
        RightHand: [-0.38, 0, 0],
        weaponAim: [0.18, 0.04, 0.0],
        LeftThigh: [0.14, 0.08, 0.12],
        LeftShin: [0.22, 0, 0],
        LeftFoot: [-0.26, 0, 0],
        RightThigh: [-0.34, -0.06, -0.1],
        RightShin: [0.42, 0, 0],
        RightFoot: [0, 0, 0],
        ScabbardBone: [0.16, -0.12, -0.08],
      },
    },
    // 0.39: ACCELERATING MID-CLEAVE — torso drives forward, katana whips vertically downward
    {
      t: 0.39,
      easeIn: 'whip',
      pose: {
        hipsPos: [0, 0.83, 0.16],
        Hips: [0.24, -0.08, 0],
        Spine: [0.26, 0.04, 0],
        Chest: [0.24, 0.06, 0],
        Neck: [-0.2, 0, 0],
        Head: [-0.22, 0, 0],
        LeftShoulder: [0.1, 0.16, 0.08],
        LeftArm: [-1.22, 0.22, -0.34],
        LeftForearm: [-0.38, 0.08, 0],
        RightShoulder: [0.12, -0.12, -0.06],
        RightArm: [-1.28, -0.08, 0.24],
        RightForearm: [-0.12, 0, 0],
        RightHand: [0.26, 0, 0],
        weaponAim: [1.58, 0.02, 0.0],
        LeftThigh: [0.42, 0.08, 0.14],
        LeftShin: [0.36, 0, 0],
        LeftFoot: [-0.66, 0, 0],
        RightThigh: [-0.82, -0.06, -0.14],
        RightShin: [0.88, 0, 0],
        RightFoot: [-0.3, 0, 0],
        ScabbardBone: [0.54, -0.14, -0.08],
      },
    },
    // 0.49: COMMITTED IMPACT BOTTOM — deep warrior lunge, downward force driven into stone
    {
      t: 0.49,
      easeIn: 'decel',
      pose: {
        hipsPos: [0, 0.74, 0.24],
        Hips: [0.34, -0.04, 0],
        Spine: [0.3, 0.02, 0],
        Chest: [0.28, 0.04, 0],
        Neck: [-0.24, 0, 0],
        Head: [-0.26, 0, 0],
        LeftShoulder: [0.14, 0.18, 0.06],
        LeftArm: [-0.52, 0.26, -0.36],
        LeftForearm: [-0.58, 0.1, 0],
        RightShoulder: [0.16, -0.14, -0.04],
        RightArm: [-0.46, -0.1, 0.24],
        RightForearm: [-0.2, 0, 0],
        RightHand: [0.4, 0, 0],
        weaponAim: [2.28, 0.02, 0.0],
        LeftThigh: [0.56, 0.08, 0.14],
        LeftShin: [0.52, 0, 0],
        LeftFoot: [-0.98, 0, 0],
        RightThigh: [-0.94, -0.06, -0.14],
        RightShin: [1.04, 0, 0],
        RightFoot: [-0.44, 0, 0],
        ScabbardBone: [0.62, -0.14, -0.08],
      },
    },
    // 0.66: Grounded weight settle (sells real mass before recovering)
    {
      t: 0.66,
      easeIn: 'smooth',
      pose: {
        hipsPos: [0, 0.76, 0.21],
        Hips: [0.3, -0.08, 0],
        Spine: [0.24, 0.04, 0],
        Chest: [0.22, 0.06, 0],
        Neck: [-0.2, 0, 0],
        Head: [-0.22, 0, 0],
        LeftShoulder: [0.12, 0.16, 0.06],
        LeftArm: [-0.56, 0.24, -0.34],
        LeftForearm: [-0.64, 0.1, 0],
        RightShoulder: [0.12, -0.12, -0.04],
        RightArm: [-0.52, -0.1, 0.24],
        RightForearm: [-0.34, 0, 0],
        RightHand: [0.32, 0, 0],
        weaponAim: [2.06, 0.06, -0.06],
        LeftThigh: [0.5, 0.08, 0.14],
        LeftShin: [0.48, 0, 0],
        LeftFoot: [-0.92, 0, 0],
        RightThigh: [-0.88, -0.06, -0.14],
        RightShin: [1.0, 0, 0],
        RightFoot: [-0.42, 0, 0],
        ScabbardBone: [0.56, -0.14, -0.08],
      },
    },
    // 0.86: Composed rise back toward guard
    {
      t: 0.86,
      easeIn: 'smooth',
      pose: mergePose(COMBAT_GUARD_POSE, {
        hipsPos: [0, 0.83, 0.1],
        Spine: [0.16, 0.1, 0],
        weaponAim: [1.45, 0.12, -0.12],
      }),
    },
    { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
  ];

  clips.vertical = buildClip('vertical', COMBAT_MOVE_SPECS.vertical.duration, verticalFrames, true, 4);

  // =========================================================================
  // DOUBLE SLASH COMBO (Two Clearly Separated Cuts with Distinct Mid-Combo Beat)
  // =========================================================================
  clips.double_slash = buildClip(
    'double_slash',
    COMBAT_MOVE_SPECS.double_slash.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      // 0.14: Low-left coil — drop hilt cleanly at left hip for upward backhand cut
      {
        t: 0.14,
        easeIn: 'smooth',
        pose: {
          hipsPos: [0.06, 0.81, -0.02],
          Hips: [0.16, 0.72, -0.06],
          Spine: [0.14, 0.36, -0.05],
          Chest: [0.1, 0.4, 0],
          Neck: [-0.08, -0.44, 0],
          Head: [-0.08, -0.62, 0],
          LeftShoulder: [0, 0.22, 0.08],
          LeftArm: [-0.36, 0.3, 0.34],
          LeftForearm: [-0.95, 0.12, 0],
          RightShoulder: [0, 0.34, 0.12],
          RightArm: [-0.44, 0.72, 0.68],
          RightForearm: [-0.62, 0.22, 0],
          RightHand: [0.22, 0.18, 0],
          weaponAim: [2.02, 0.56, -1.35],
          LeftThigh: [-0.54, 0.12, 0.14],
          LeftShin: [0.64, 0, 0],
          LeftFoot: [-0.26, 0, 0],
          RightThigh: [0.24, -0.1, -0.14],
          RightShin: [0.42, 0, 0],
          RightFoot: [-0.52, 0, 0],
          ScabbardBone: [0.36, -0.18, -0.1],
        },
      },
      // 0.27: CUT 1 APEX — crisp rising backhand left-to-right cut
      {
        t: 0.27,
        easeIn: 'whip',
        pose: {
          hipsPos: [-0.03, 0.87, 0.13],
          Hips: [0.08, -0.58, 0.06],
          Spine: [0.04, -0.34, 0.05],
          Chest: [-0.02, -0.36, 0.04],
          Neck: [0.02, 0.36, 0],
          Head: [0.0, 0.54, 0],
          LeftShoulder: [0, -0.14, -0.04],
          LeftArm: [-0.52, -0.22, -0.42],
          LeftForearm: [-0.88, 0, 0],
          RightShoulder: [-0.1, -0.34, -0.18],
          RightArm: [-1.48, -0.64, -0.62],
          RightForearm: [-0.16, -0.18, 0],
          RightHand: [-0.16, -0.22, 0],
          weaponAim: [1.08, -0.48, -1.48],
          LeftThigh: [0.32, 0.08, 0.14],
          LeftShin: [0.36, 0, 0],
          LeftFoot: [-0.44, 0, 0],
          RightThigh: [-0.62, -0.08, -0.14],
          RightShin: [0.68, 0, 0],
          RightFoot: [-0.14, 0, 0],
          ScabbardBone: [0.42, -0.16, -0.1],
        },
      },
      // 0.42: DISTINCT MID-COMBO CHAMBER BEAT — wrist rolls cutting edge over high-right before Cut 2
      {
        t: 0.42,
        easeIn: 'smooth',
        pose: {
          hipsPos: [-0.07, 0.85, 0.07],
          Hips: [0.1, -0.88, 0.08],
          Spine: [0.06, -0.44, 0.06],
          Chest: [0.02, -0.46, 0.04],
          Neck: [-0.02, 0.5, 0],
          Head: [-0.04, 0.7, 0],
          LeftShoulder: [0, -0.16, 0],
          LeftArm: [-0.62, -0.32, -0.48],
          LeftForearm: [-0.94, 0, 0],
          RightShoulder: [-0.08, -0.38, -0.18],
          RightArm: [-1.24, -0.8, -0.86],
          RightForearm: [-0.48, -0.2, 0],
          RightHand: [0.06, -0.18, 0],
          weaponAim: [1.34, -0.6, 1.54],
          LeftThigh: [0.24, 0.1, 0.14],
          LeftShin: [0.42, 0, 0],
          LeftFoot: [-0.44, 0, 0],
          RightThigh: [-0.62, -0.1, -0.14],
          RightShin: [0.76, 0, 0],
          RightFoot: [-0.24, 0, 0],
          ScabbardBone: [0.38, -0.16, -0.1],
        },
      },
      // 0.57: CUT 2 APEX — decisive full-torque cross cut right-to-left!
      {
        t: 0.57,
        easeIn: 'whip',
        pose: {
          hipsPos: [0.04, 0.82, 0.22],
          Hips: [0.16, 0.44, -0.07],
          Spine: [0.14, 0.34, -0.06],
          Chest: [0.1, 0.38, -0.04],
          Neck: [-0.08, -0.36, 0],
          Head: [-0.08, -0.56, 0],
          LeftShoulder: [0, 0.28, 0.12],
          LeftArm: [-0.22, 0.38, 0.5],
          LeftForearm: [-0.76, 0.08, 0],
          RightShoulder: [0.06, 0.34, 0.14],
          RightArm: [-1.18, 0.44, 0.44],
          RightForearm: [-0.1, 0.14, 0],
          RightHand: [0.14, 0.22, 0],
          weaponAim: [1.62, 0.44, 1.54],
          LeftThigh: [-0.74, 0.08, 0.14],
          LeftShin: [0.76, 0, 0],
          LeftFoot: [-0.18, 0, 0],
          RightThigh: [0.48, -0.08, -0.12],
          RightShin: [0.34, 0, 0],
          RightFoot: [-0.66, 0, 0],
          ScabbardBone: [0.5, -0.22, -0.12],
        },
      },
      // 0.72: Sweeping left follow-through settle
      {
        t: 0.72,
        easeIn: 'decel',
        pose: {
          hipsPos: [0.06, 0.84, 0.21],
          Hips: [0.12, 0.78, -0.06],
          Spine: [0.1, 0.4, -0.04],
          Chest: [0.08, 0.44, 0],
          Neck: [-0.06, -0.5, 0],
          Head: [-0.06, -0.74, 0],
          LeftShoulder: [0, 0.32, 0.14],
          LeftArm: [0.22, 0.38, 0.58],
          LeftForearm: [-0.7, 0, 0],
          RightShoulder: [0, 0.42, 0.14],
          RightArm: [-0.86, 0.82, 0.84],
          RightForearm: [-0.42, 0.26, 0],
          RightHand: [0.16, 0.3, 0],
          weaponAim: [1.58, 0.72, 1.46],
          LeftThigh: [-0.66, 0.1, 0.14],
          LeftShin: [0.7, 0, 0],
          LeftFoot: [-0.16, 0, 0],
          RightThigh: [0.46, -0.08, -0.14],
          RightShin: [0.36, 0, 0],
          RightFoot: [-0.62, 0, 0],
          ScabbardBone: [0.44, -0.18, -0.1],
        },
      },
      // 0.88: Composed return
      {
        t: 0.88,
        easeIn: 'smooth',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.02, 0.86, 0.08],
          Hips: [0.08, 0.08, 0],
          RightArm: [-0.78, 0.14, 0.36],
          weaponAim: [1.28, 0.24, 0.32],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  // =========================================================================
  // HEAVY FINISHING ATTACK (Combo 3 & Standalone: Deliberate Prep -> Devastating Cleave -> Weighty Recovery)
  // =========================================================================
  const heavyFinisherFrames: PoseKeyframe[] = [
    // 0.00: Flows cleanly out of Combo 2's low-right finish or combat guard
    {
      t: 0,
      pose: mergePose(COMBAT_GUARD_POSE, {
        Hips: [0.12, -0.52, 0.05],
        Chest: [0.08, -0.26, 0.04],
        RightArm: [-0.52, -0.4, -0.22],
        weaponAim: [1.85, -0.28, -0.52],
      }),
    },
    // 0.20: DELIBERATE SPIN-STEP PREPARATION — coil torso deeply right, gathering full-body momentum
    {
      t: 0.2,
      easeIn: 'smooth',
      pose: {
        hipsPos: [-0.06, 0.83, 0.04],
        Hips: [0.14, -1.42, 0.08],
        Spine: [0.08, -0.48, 0.06],
        Chest: [0.02, -0.52, 0.04],
        Neck: [-0.04, 0.56, 0],
        Head: [-0.06, 0.84, 0],
        LeftShoulder: [0, -0.18, 0.08],
        LeftArm: [-1.18, -0.22, -0.48],
        LeftForearm: [-0.92, 0.08, 0],
        RightShoulder: [-0.14, -0.34, -0.22],
        RightArm: [-1.92, -0.62, -0.66],
        RightForearm: [-0.54, -0.16, 0],
        RightHand: [-0.26, -0.14, 0],
        weaponAim: [0.58, -0.42, -0.36],
        LeftThigh: [-0.36, 0.16, 0.16],
        LeftShin: [0.56, 0, 0],
        LeftFoot: [-0.34, 0, 0],
        RightThigh: [-0.58, -0.16, -0.14],
        RightShin: [0.74, 0, 0],
        RightFoot: [-0.3, 0, 0],
        ScabbardBone: [0.34, -0.16, -0.1],
      },
    },
    // 0.35: DRAMATIC OVERHEAD APEX HANG — blade crests above kabuto horns before committing downward
    {
      t: 0.35,
      easeIn: 'smooth',
      pose: {
        hipsPos: [0.02, 0.98, 0.12],
        Hips: [-0.08, 0.34, -0.05],
        Spine: [-0.22, 0.24, -0.04],
        Chest: [-0.24, 0.26, 0],
        Neck: [0.18, -0.16, 0],
        Head: [0.16, -0.24, 0],
        LeftShoulder: [-0.18, 0.2, 0.22],
        LeftArm: [-2.62, 0.18, -0.22],
        LeftForearm: [-0.74, 0.1, 0],
        RightShoulder: [-0.2, -0.1, -0.22],
        RightArm: [-2.76, 0.06, 0.24],
        RightForearm: [-0.66, -0.06, 0],
        RightHand: [-0.42, 0, 0],
        weaponAim: [0.12, 0.14, 0.18],
        LeftThigh: [-0.62, 0.08, 0.12],
        LeftShin: [0.72, 0, 0],
        LeftFoot: [-0.02, 0, 0],
        RightThigh: [0.22, -0.08, -0.1],
        RightShin: [0.36, 0, 0],
        RightFoot: [-0.26, 0, 0],
        ScabbardBone: [0.18, -0.14, -0.08],
      },
    },
    // 0.49: DEVASTATING EXECUTION CLEAVE — full-body weight crashes forward into crushing cleave
    {
      t: 0.49,
      easeIn: 'whip',
      pose: {
        hipsPos: [0.02, 0.72, 0.28],
        Hips: [0.36, 0.22, -0.06],
        Spine: [0.32, 0.16, -0.04],
        Chest: [0.3, 0.18, 0],
        Neck: [-0.26, -0.12, 0],
        Head: [-0.28, -0.16, 0],
        LeftShoulder: [0.16, 0.24, 0.08],
        LeftArm: [-0.46, 0.32, -0.28],
        LeftForearm: [-0.52, 0.1, 0],
        RightShoulder: [0.18, 0.14, -0.02],
        RightArm: [-0.4, 0.14, 0.3],
        RightForearm: [-0.14, 0, 0],
        RightHand: [0.44, 0.08, 0],
        weaponAim: [2.32, 0.18, 0.22],
        LeftThigh: [-0.96, 0.08, 0.14],
        LeftShin: [1.06, 0, 0],
        LeftFoot: [-0.46, 0, 0],
        RightThigh: [0.58, -0.06, -0.14],
        RightShin: [0.54, 0, 0],
        RightFoot: [-1.04, 0, 0],
        ScabbardBone: [0.64, -0.18, -0.1],
      },
    },
    // 0.68: Heavy grounded recovery hold — absorbs momentum with unmistakable samurai gravitas
    {
      t: 0.68,
      easeIn: 'decel',
      pose: {
        hipsPos: [0.02, 0.75, 0.24],
        Hips: [0.32, 0.16, -0.04],
        Spine: [0.26, 0.12, -0.02],
        Chest: [0.24, 0.14, 0],
        Neck: [-0.22, -0.08, 0],
        Head: [-0.24, -0.12, 0],
        LeftShoulder: [0.14, 0.2, 0.06],
        LeftArm: [-0.52, 0.28, -0.3],
        LeftForearm: [-0.6, 0.1, 0],
        RightShoulder: [0.14, 0.1, -0.02],
        RightArm: [-0.48, 0.1, 0.28],
        RightForearm: [-0.28, 0, 0],
        RightHand: [0.34, 0.06, 0],
        weaponAim: [2.08, 0.14, 0.12],
        LeftThigh: [-0.88, 0.08, 0.14],
        LeftShin: [0.98, 0, 0],
        LeftFoot: [-0.42, 0, 0],
        RightThigh: [0.5, -0.06, -0.14],
        RightShin: [0.48, 0, 0],
        RightFoot: [-0.94, 0, 0],
        ScabbardBone: [0.58, -0.16, -0.08],
      },
    },
    // 0.87: Dignified rise back into balanced guard
    {
      t: 0.87,
      easeIn: 'smooth',
      pose: mergePose(COMBAT_GUARD_POSE, {
        hipsPos: [0, 0.83, 0.1],
        Spine: [0.16, 0.1, 0],
        weaponAim: [1.46, 0.14, -0.1],
      }),
    },
    { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
  ];

  clips.heavy_finisher = buildClip(
    'heavy_finisher',
    COMBAT_MOVE_SPECS.heavy_finisher.duration,
    heavyFinisherFrames,
    true,
    4
  );
  clips.combo_3 = buildClip('combo_3', COMBAT_MOVE_SPECS.combo_3.duration, heavyFinisherFrames, true, 4);

  // =========================================================================
  // DASH ATTACK (Controlled Forward Drive -> Strong Finishing Draw-Cut)
  // =========================================================================
  clips.dash_attack = buildClip(
    'dash_attack',
    COMBAT_MOVE_SPECS.dash_attack.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      // 0.16: LOW FORWARD CROUCH-DRIVE — coiled right flank, katana poised edge-out
      {
        t: 0.16,
        easeIn: 'smooth',
        pose: {
          hipsPos: [-0.06, 0.72, 0.08],
          Hips: [0.36, -0.82, 0.08],
          Spine: [0.22, -0.34, 0.04],
          Chest: [0.18, -0.38, 0],
          Neck: [-0.26, 0.42, 0],
          Head: [-0.28, 0.62, 0],
          LeftShoulder: [0, 0.12, 0.08],
          LeftArm: [-0.56, 0.18, -0.26],
          LeftForearm: [-1.08, 0.12, 0],
          RightShoulder: [0, -0.34, -0.16],
          RightArm: [0.42, -0.48, -0.62],
          RightForearm: [-0.88, -0.18, 0],
          RightHand: [0.16, -0.14, 0],
          weaponAim: [1.66, -0.54, 1.5],
          LeftThigh: [0.58, 0.08, 0.14],
          LeftShin: [0.76, 0, 0],
          LeftFoot: [-1.08, 0, 0],
          RightThigh: [-0.92, -0.08, -0.14],
          RightShin: [1.04, 0, 0],
          RightFoot: [-0.48, 0, 0],
          ScabbardBone: [0.54, -0.18, -0.1],
        },
      },
      // 0.32: STRONG FINISHING STRIKE — decisive sweeping cut through the forward drive
      {
        t: 0.32,
        easeIn: 'whip',
        pose: {
          hipsPos: [0.02, 0.75, 0.26],
          Hips: [0.28, 0.36, -0.08],
          Spine: [0.2, 0.32, -0.06],
          Chest: [0.16, 0.36, -0.04],
          Neck: [-0.22, -0.3, 0],
          Head: [-0.22, -0.46, 0],
          LeftShoulder: [0, 0.26, 0.14],
          LeftArm: [0.42, 0.32, 0.48],
          LeftForearm: [-0.68, 0, 0],
          RightShoulder: [0.08, 0.32, 0.12],
          RightArm: [-1.32, 0.36, 0.3],
          RightForearm: [-0.06, 0.08, 0],
          RightHand: [0.12, 0.18, 0],
          weaponAim: [1.56, 0.34, 1.56],
          LeftThigh: [-0.86, 0.08, 0.14],
          LeftShin: [0.92, 0, 0],
          LeftFoot: [-0.34, 0, 0],
          RightThigh: [0.62, -0.06, -0.12],
          RightShin: [0.44, 0, 0],
          RightFoot: [-0.92, 0, 0],
          ScabbardBone: [0.62, -0.22, -0.12],
        },
      },
      // 0.52: Grounded braking-brace follow-through past left hip
      {
        t: 0.52,
        easeIn: 'decel',
        pose: {
          hipsPos: [0.06, 0.77, 0.24],
          Hips: [0.22, 0.76, -0.08],
          Spine: [0.16, 0.42, -0.05],
          Chest: [0.12, 0.46, 0],
          Neck: [-0.14, -0.48, 0],
          Head: [-0.14, -0.7, 0],
          LeftShoulder: [0, 0.32, 0.14],
          LeftArm: [0.34, 0.38, 0.56],
          LeftForearm: [-0.66, 0, 0],
          RightShoulder: [0, 0.44, 0.14],
          RightArm: [-0.84, 0.84, 0.84],
          RightForearm: [-0.4, 0.28, 0],
          RightHand: [0.14, 0.32, 0],
          weaponAim: [1.54, 0.72, 1.48],
          LeftThigh: [-0.8, 0.1, 0.14],
          LeftShin: [0.86, 0, 0],
          LeftFoot: [-0.28, 0, 0],
          RightThigh: [0.56, -0.08, -0.14],
          RightShin: [0.46, 0, 0],
          RightFoot: [-0.84, 0, 0],
          ScabbardBone: [0.54, -0.2, -0.1],
        },
      },
      // 0.80: Smooth rise out of dash lunge
      {
        t: 0.8,
        easeIn: 'smooth',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.02, 0.84, 0.1],
          Hips: [0.12, 0.14, 0],
          RightArm: [-0.78, 0.18, 0.36],
          weaponAim: [1.28, 0.26, 0.34],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  // =========================================================================
  // FORWARD THRUST (Tsuki — Low Coiled Spring -> Piercing Lunge)
  // =========================================================================
  clips.thrust = buildClip(
    'thrust',
    COMBAT_MOVE_SPECS.thrust.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.19,
        easeIn: 'smooth',
        pose: {
          hipsPos: [-0.04, 0.78, -0.08],
          Hips: [0.16, -0.76, 0.04],
          Spine: [0.14, -0.24, 0],
          Chest: [0.12, -0.26, 0],
          Neck: [-0.12, 0.38, 0],
          Head: [-0.12, 0.56, 0],
          LeftShoulder: [0, 0.1, 0.06],
          LeftArm: [-0.42, 0.14, -0.24],
          LeftForearm: [-1.12, 0.1, 0],
          RightShoulder: [0, -0.28, -0.08],
          RightArm: [0.46, -0.18, -0.24],
          RightForearm: [-1.54, -0.08, 0],
          RightHand: [0.22, -0.06, 0],
          weaponAim: [1.54, -0.08, 0.0],
          LeftThigh: [-0.42, 0.1, 0.12],
          LeftShin: [0.58, 0, 0],
          LeftFoot: [-0.32, 0, 0],
          RightThigh: [-0.52, -0.12, -0.14],
          RightShin: [0.76, 0, 0],
          RightFoot: [-0.4, 0, 0],
          ScabbardBone: [0.36, -0.16, -0.08],
        },
      },
      {
        t: 0.37,
        easeIn: 'whip',
        pose: {
          hipsPos: [0.0, 0.77, 0.28],
          Hips: [0.22, -0.32, 0],
          Spine: [0.24, 0.3, 0],
          Chest: [0.2, 0.36, 0],
          Neck: [-0.22, -0.16, 0],
          Head: [-0.22, -0.18, 0],
          LeftShoulder: [0, 0.24, 0.16],
          LeftArm: [0.74, 0.22, 0.48],
          LeftForearm: [-0.54, 0, 0],
          RightShoulder: [0.06, 0.38, 0.04],
          RightArm: [-1.46, 0.14, 0.12],
          RightForearm: [-0.04, 0, 0],
          RightHand: [0.14, 0, 0],
          weaponAim: [1.56, 0.04, 0.0],
          LeftThigh: [0.64, 0.06, 0.12],
          LeftShin: [0.32, 0, 0],
          LeftFoot: [-0.82, 0, 0],
          RightThigh: [-0.94, -0.04, -0.12],
          RightShin: [0.96, 0, 0],
          RightFoot: [-0.24, 0, 0],
          ScabbardBone: [0.56, -0.18, -0.1],
        },
      },
      {
        t: 0.56,
        easeIn: 'decel',
        pose: {
          hipsPos: [0.0, 0.79, 0.23],
          Hips: [0.2, -0.34, 0],
          Spine: [0.2, 0.24, 0],
          Chest: [0.18, 0.28, 0],
          Neck: [-0.18, -0.12, 0],
          Head: [-0.18, -0.14, 0],
          LeftShoulder: [0, 0.2, 0.14],
          LeftArm: [0.52, 0.2, 0.38],
          LeftForearm: [-0.62, 0, 0],
          RightShoulder: [0.04, 0.26, 0.04],
          RightArm: [-1.32, 0.12, 0.14],
          RightForearm: [-0.16, 0, 0],
          RightHand: [0.14, 0, 0],
          weaponAim: [1.54, 0.06, -0.06],
          LeftThigh: [0.54, 0.06, 0.12],
          LeftShin: [0.34, 0, 0],
          LeftFoot: [-0.74, 0, 0],
          RightThigh: [-0.84, -0.04, -0.12],
          RightShin: [0.88, 0, 0],
          RightFoot: [-0.24, 0, 0],
          ScabbardBone: [0.5, -0.16, -0.08],
        },
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  // =========================================================================
  // DIRECTIONAL DODGE & ROLL ANIMATIONS (Athletic Initiation, Travel, & Grounded Recovery)
  // =========================================================================

  clips.dodge_forward = buildClip(
    'dodge_forward',
    COMBAT_MOVE_SPECS.dodge_forward.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.16,
        easeIn: 'smooth',
        pose: {
          hipsPos: [0, 0.66, 0.12],
          Hips: [1.32, 0, 0.12],
          Spine: [0.46, 0, 0],
          Chest: [0.4, 0, 0],
          Head: [0.5, 0, 0],
          LeftArm: [-1.18, 0.2, -0.35],
          LeftForearm: [-1.35, 0, 0],
          RightArm: [-0.74, -0.2, -0.35],
          RightForearm: [-1.25, 0, 0],
          weaponAim: [2.2, -0.3, -0.2],
          LeftThigh: [-1.25, 0, 0.08],
          LeftShin: [1.75, 0, 0],
          LeftFoot: [0.2, 0, 0],
          RightThigh: [-1.1, 0, -0.08],
          RightShin: [1.65, 0, 0],
          RightFoot: [0.2, 0, 0],
          ScabbardBone: [0.4, -0.12, -0.08],
        },
      },
      {
        t: 0.34,
        easeIn: 'linear',
        pose: {
          hipsPos: [0, 0.56, 0.1],
          Hips: [2.64, 0, 0.14],
          Spine: [0.52, 0, 0],
          Chest: [0.46, 0, 0],
          Head: [0.55, 0, 0],
          LeftArm: [-1.02, 0.2, -0.4],
          LeftForearm: [-1.45, 0, 0],
          RightArm: [-0.62, -0.2, -0.4],
          RightForearm: [-1.3, 0, 0],
          weaponAim: [2.32, -0.34, -0.2],
          LeftThigh: [-1.42, 0, 0.1],
          LeftShin: [2.0, 0, 0],
          LeftFoot: [0.24, 0, 0],
          RightThigh: [-1.32, 0, -0.1],
          RightShin: [1.92, 0, 0],
          RightFoot: [0.24, 0, 0],
          ScabbardBone: [0.36, -0.12, -0.08],
        },
      },
      {
        t: 0.52,
        easeIn: 'linear',
        pose: {
          hipsPos: [0, 0.58, 0.08],
          Hips: [3.96, 0, 0.12],
          Spine: [0.48, 0, 0],
          Chest: [0.42, 0, 0],
          Head: [0.46, 0, 0],
          LeftArm: [-0.96, 0.2, -0.36],
          LeftForearm: [-1.36, 0, 0],
          RightArm: [-0.6, -0.2, -0.32],
          RightForearm: [-1.22, 0, 0],
          weaponAim: [2.12, -0.24, -0.2],
          LeftThigh: [-1.32, 0, 0.1],
          LeftShin: [1.85, 0, 0],
          LeftFoot: [0.22, 0, 0],
          RightThigh: [-1.18, 0, -0.1],
          RightShin: [1.72, 0, 0],
          RightFoot: [0.22, 0, 0],
          ScabbardBone: [0.34, -0.12, -0.08],
        },
      },
      {
        t: 0.72,
        easeIn: 'decel',
        pose: {
          hipsPos: [0, 0.68, 0.06],
          Hips: [5.26, -0.16, 0.06],
          Spine: [0.32, 0.08, 0],
          Chest: [0.24, 0.12, 0],
          Head: [-0.12, 0, 0],
          LeftArm: [-0.72, 0.18, -0.24],
          LeftForearm: [-0.95, 0, 0],
          RightArm: [-0.54, -0.18, 0.12],
          RightForearm: [-0.84, 0, 0],
          weaponAim: [1.55, 0.1, -0.18],
          LeftThigh: [-0.92, 0.08, 0.12],
          LeftShin: [1.28, 0, 0],
          LeftFoot: [0.36, 0, 0],
          RightThigh: [-0.68, -0.08, -0.12],
          RightShin: [0.98, 0, 0],
          RightFoot: [0.36, 0, 0],
          ScabbardBone: [0.3, -0.12, -0.08],
        },
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  clips.dodge_back = buildClip(
    'dodge_back',
    COMBAT_MOVE_SPECS.dodge_back.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.25,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.84, -0.1],
          Hips: [0.24, -0.28, 0],
          Spine: [0.16, 0.14, 0],
          Chest: [0.14, 0.14, 0],
          Head: [-0.26, 0.06, 0],
          RightArm: [-0.88, -0.14, 0.28],
          RightForearm: [-0.92, 0, 0],
          weaponAim: [1.2, 0.14, -0.16],
          LeftThigh: [-0.66, 0.1, 0.12],
          LeftShin: [0.95, 0, 0],
          LeftFoot: [-0.45, 0, 0],
          RightThigh: [-0.44, -0.08, -0.12],
          RightShin: [0.68, 0, 0],
          RightFoot: [-0.4, 0, 0],
        }),
      },
      {
        t: 0.62,
        easeIn: 'decel',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.78, -0.05],
          Hips: [0.18, -0.38, 0],
          Spine: [0.14, 0.18, 0],
          LeftThigh: [0.36, 0.1, 0.14],
          LeftShin: [0.54, 0, 0],
          LeftFoot: [-0.68, 0, 0],
          RightThigh: [-0.72, -0.08, -0.12],
          RightShin: [0.84, 0, 0],
          RightFoot: [-0.3, 0, 0],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  clips.dodge_left = buildClip(
    'dodge_left',
    COMBAT_MOVE_SPECS.dodge_left.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.3,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.08, 0.76, 0.02],
          Hips: [0.16, -0.1, -0.34],
          Spine: [0.12, 0.12, -0.16],
          Chest: [0.08, 0.14, -0.12],
          Head: [-0.1, 0.08, 0.32],
          LeftArm: [-0.52, 0.26, 0.44],
          RightArm: [-0.74, -0.18, 0.42],
          weaponAim: [1.45, 0.22, -0.25],
          LeftThigh: [-0.56, 0.18, 0.48],
          LeftShin: [0.86, 0, 0],
          LeftFoot: [-0.42, 0, -0.14],
          RightThigh: [-0.32, -0.1, -0.36],
          RightShin: [0.64, 0, 0],
          RightFoot: [-0.38, 0, 0.12],
        }),
      },
      {
        t: 0.68,
        easeIn: 'decel',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.04, 0.8, 0.04],
          Hips: [0.12, -0.26, -0.14],
          LeftThigh: [-0.46, 0.12, 0.26],
          LeftShin: [0.68, 0, 0],
          LeftFoot: [-0.34, 0, -0.08],
          RightThigh: [-0.36, -0.08, -0.14],
          RightShin: [0.54, 0, 0],
          RightFoot: [-0.3, 0, 0.06],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  clips.dodge_right = buildClip(
    'dodge_right',
    COMBAT_MOVE_SPECS.dodge_right.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.3,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.08, 0.76, 0.02],
          Hips: [0.16, -0.56, 0.34],
          Spine: [0.12, 0.16, 0.16],
          Chest: [0.08, 0.22, 0.12],
          Head: [-0.1, 0.12, -0.32],
          LeftArm: [-0.62, 0.28, -0.44],
          RightArm: [-0.52, -0.34, -0.46],
          weaponAim: [1.62, -0.24, -0.22],
          RightThigh: [-0.56, -0.18, -0.48],
          RightShin: [0.86, 0, 0],
          RightFoot: [-0.42, 0, 0.14],
          LeftThigh: [-0.32, 0.1, 0.36],
          LeftShin: [0.64, 0, 0],
          LeftFoot: [-0.38, 0, -0.12],
        }),
      },
      {
        t: 0.68,
        easeIn: 'decel',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.04, 0.8, 0.04],
          Hips: [0.12, -0.42, 0.14],
          RightThigh: [-0.46, -0.12, -0.26],
          RightShin: [0.68, 0, 0],
          RightFoot: [-0.34, 0, 0.08],
          LeftThigh: [-0.36, 0.08, 0.14],
          LeftShin: [0.54, 0, 0],
          LeftFoot: [-0.3, 0, -0.06],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  // =========================================================================
  // DEFENSIVE GUARD ENTER, GUARD HOLD, GUARD RELEASE, PARRY & GUARD BREAK
  // =========================================================================
  clips.guard_enter = buildClip(
    'guard_enter',
    COMBAT_MOVE_SPECS.guard_enter.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.45,
        easeIn: 'smooth',
        pose: mergePose(DEFENSIVE_GUARD_POSE, {
          hipsPos: [0, 0.858, 0.04],
          RightArm: [-0.83, 0.11, 0.28],
          RightForearm: [-0.93, 0.05, -0.08],
          weaponAim: [1.6, -0.22, 0.06],
        }),
      },
      { t: 1, easeIn: 'decel', pose: DEFENSIVE_GUARD_POSE },
    ],
    true,
    3
  );

  clips.guard_hold = buildClip(
    'guard_hold',
    2.2,
    [
      { t: 0, pose: DEFENSIVE_GUARD_POSE },
      {
        t: 0.5,
        pose: mergePose(DEFENSIVE_GUARD_POSE, {
          hipsPos: [0, 0.86, 0.036],
          Spine: [0.068, 0.15, -0.02],
          Chest: [0.028, 0.21, -0.02],
          RightArm: [-0.96, 0.33, 0.27],
          weaponAim: [2.01, -0.58, 0.29],
        }),
      },
      { t: 1, pose: DEFENSIVE_GUARD_POSE },
    ],
    true,
    4,
    true
  );

  clips.guard_release = buildClip(
    'guard_release',
    COMBAT_MOVE_SPECS.guard_release.duration,
    [
      { t: 0, pose: DEFENSIVE_GUARD_POSE },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    3
  );

  clips.parry = buildClip(
    'parry',
    COMBAT_MOVE_SPECS.parry.duration,
    [
      { t: 0, pose: DEFENSIVE_GUARD_POSE },
      // 0.26: Crisp explosive wrist-and-shoulder deflection across incoming blade path
      {
        t: 0.26,
        easeIn: 'whip',
        pose: mergePose(DEFENSIVE_GUARD_POSE, {
          hipsPos: [-0.02, 0.86, 0.1],
          Hips: [0.08, 0.18, -0.04],
          Spine: [0.06, 0.28, -0.04],
          Chest: [0.02, 0.36, -0.04],
          Neck: [-0.04, -0.18, 0],
          Head: [-0.04, -0.26, 0],
          LeftShoulder: [0, 0.2, 0.06],
          LeftArm: [-0.46, 0.24, -0.4],
          LeftForearm: [-0.94, 0.12, 0.08],
          RightShoulder: [-0.04, 0.28, 0.1],
          RightArm: [-1.32, -0.46, 0.56],
          RightForearm: [-0.42, -0.18, -0.1],
          RightHand: [0.08, 0.36, 0.18],
          weaponAim: [0.92, -0.48, 0.68],
          LeftThigh: [-0.48, 0.1, 0.14],
          LeftShin: [0.56, 0, 0],
          RightThigh: [0.24, -0.08, -0.12],
          RightShin: [0.36, 0, 0],
        }),
      },
      // 0.58: Poised follow-through hold
      {
        t: 0.58,
        easeIn: 'decel',
        pose: mergePose(DEFENSIVE_GUARD_POSE, {
          hipsPos: [-0.01, 0.855, 0.08],
          Hips: [0.06, 0.08, 0],
          Chest: [0.04, 0.22, 0],
          RightArm: [-1.06, -0.24, 0.42],
          RightForearm: [-0.66, -0.08, -0.08],
          weaponAim: [0.96, -0.18, 0.32],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: DEFENSIVE_GUARD_POSE },
    ],
    true,
    4
  );

  clips.guard_break = buildClip(
    'guard_break',
    COMBAT_MOVE_SPECS.guard_break.duration,
    [
      { t: 0, pose: DEFENSIVE_GUARD_POSE },
      // 0.20: Heavy posture shatter — arms flung open, torso recoils back
      {
        t: 0.2,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.8, -0.14],
          Hips: [-0.14, 0.18, 0.06],
          Spine: [-0.24, 0.16, 0.06],
          Chest: [-0.26, 0.18, 0.06],
          Neck: [-0.18, -0.12, 0],
          Head: [-0.28, -0.14, 0],
          LeftShoulder: [-0.08, -0.16, 0.12],
          LeftArm: [-0.28, -0.44, 0.72],
          LeftForearm: [-0.42, 0.1, 0],
          RightShoulder: [-0.08, 0.28, -0.16],
          RightArm: [-0.22, 0.46, -0.84],
          RightForearm: [-0.36, -0.1, 0],
          weaponAim: [1.68, -0.62, -0.35],
          LeftThigh: [-0.38, 0.1, 0.16],
          LeftShin: [0.58, 0, 0],
          LeftFoot: [-0.22, 0, 0],
          RightThigh: [0.34, -0.1, -0.16],
          RightShin: [0.44, 0, 0],
          RightFoot: [-0.48, 0, 0],
        }),
      },
      // 0.56: Vulnerability hang while regaining footing
      {
        t: 0.56,
        easeIn: 'smooth',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.81, -0.09],
          Hips: [-0.06, 0.06, 0.03],
          Spine: [-0.12, 0.1, 0.03],
          Chest: [-0.12, 0.12, 0.02],
          Head: [-0.14, -0.06, 0],
          LeftArm: [-0.4, -0.22, 0.48],
          RightArm: [-0.38, 0.22, -0.52],
          weaponAim: [1.54, -0.36, -0.24],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  // =========================================================================
  // SHADOW DASH ANIMATIONS (4-Directional High-Speed Ink Burst)
  // =========================================================================
  clips.shadow_dash_forward = buildClip(
    'shadow_dash_forward',
    COMBAT_MOVE_SPECS.shadow_dash_forward.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.3,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.72, 0.22],
          Hips: [0.44, -0.42, 0],
          Spine: [0.28, 0.22, 0],
          Chest: [0.24, 0.24, 0],
          Neck: [-0.32, 0.08, 0],
          Head: [-0.3, 0.1, 0],
          LeftShoulder: [0.1, 0.18, 0.08],
          LeftArm: [0.54, 0.18, 0.32],
          LeftForearm: [-0.52, 0, 0],
          RightShoulder: [0.12, -0.18, -0.08],
          RightArm: [0.58, -0.24, -0.38],
          RightForearm: [-0.48, 0, 0],
          weaponAim: [2.18, -0.18, -0.24],
          LeftThigh: [0.62, 0.08, 0.14],
          LeftShin: [0.68, 0, 0],
          LeftFoot: [-0.95, 0, 0],
          RightThigh: [-0.92, -0.06, -0.14],
          RightShin: [1.02, 0, 0],
          RightFoot: [-0.46, 0, 0],
          ScabbardBone: [0.64, -0.18, -0.1],
        }),
      },
      {
        t: 0.7,
        easeIn: 'decel',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.77, 0.14],
          Hips: [0.26, -0.36, 0],
          Spine: [0.18, 0.18, 0],
          Chest: [0.14, 0.2, 0],
          Head: [-0.18, 0.06, 0],
          RightArm: [-0.28, -0.16, 0.18],
          weaponAim: [1.56, 0.08, -0.18],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  clips.shadow_dash_back = buildClip(
    'shadow_dash_back',
    COMBAT_MOVE_SPECS.shadow_dash_back.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.3,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.76, -0.18],
          Hips: [0.28, -0.32, 0],
          Spine: [0.18, 0.16, 0],
          Chest: [0.14, 0.18, 0],
          Head: [-0.24, 0.06, 0],
          LeftArm: [-0.82, 0.28, -0.36],
          RightArm: [-0.94, -0.12, 0.36],
          weaponAim: [1.1, 0.24, -0.28],
          LeftThigh: [-0.74, 0.1, 0.14],
          LeftShin: [1.02, 0, 0],
          LeftFoot: [-0.52, 0, 0],
          RightThigh: [-0.54, -0.08, -0.14],
          RightShin: [0.76, 0, 0],
          RightFoot: [-0.42, 0, 0],
        }),
      },
      {
        t: 0.7,
        easeIn: 'decel',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0, 0.8, -0.08],
          Hips: [0.18, -0.34, 0],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  clips.shadow_dash_left = buildClip(
    'shadow_dash_left',
    COMBAT_MOVE_SPECS.shadow_dash_left.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.32,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.14, 0.74, 0.04],
          Hips: [0.18, -0.14, -0.38],
          Spine: [0.14, 0.14, -0.18],
          Chest: [0.1, 0.18, -0.14],
          Head: [-0.14, 0.08, 0.34],
          LeftArm: [-0.56, 0.28, 0.46],
          RightArm: [-0.76, -0.22, 0.46],
          weaponAim: [1.48, 0.26, -0.28],
          LeftThigh: [-0.6, 0.18, 0.54],
          LeftShin: [0.92, 0, 0],
          LeftFoot: [-0.46, 0, -0.16],
          RightThigh: [-0.34, -0.1, -0.4],
          RightShin: [0.68, 0, 0],
          RightFoot: [-0.4, 0, 0.14],
        }),
      },
      {
        t: 0.72,
        easeIn: 'decel',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [0.06, 0.8, 0.04],
          Hips: [0.12, -0.28, -0.14],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  clips.shadow_dash_right = buildClip(
    'shadow_dash_right',
    COMBAT_MOVE_SPECS.shadow_dash_right.duration,
    [
      { t: 0, pose: COMBAT_GUARD_POSE },
      {
        t: 0.32,
        easeIn: 'whip',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.14, 0.74, 0.04],
          Hips: [0.18, -0.54, 0.38],
          Spine: [0.14, 0.18, 0.18],
          Chest: [0.1, 0.22, 0.14],
          Head: [-0.14, 0.12, -0.34],
          LeftArm: [-0.64, 0.28, -0.46],
          RightArm: [-0.52, -0.36, -0.48],
          weaponAim: [1.66, -0.28, -0.24],
          RightThigh: [-0.6, -0.18, -0.54],
          RightShin: [0.92, 0, 0],
          RightFoot: [-0.46, 0, 0.16],
          LeftThigh: [-0.34, 0.1, 0.4],
          LeftShin: [0.68, 0, 0],
          LeftFoot: [-0.4, 0, -0.14],
        }),
      },
      {
        t: 0.72,
        easeIn: 'decel',
        pose: mergePose(COMBAT_GUARD_POSE, {
          hipsPos: [-0.06, 0.8, 0.04],
          Hips: [0.12, -0.4, 0.14],
        }),
      },
      { t: 1, easeIn: 'smooth', pose: COMBAT_GUARD_POSE },
    ],
    true,
    4
  );

  return clips;
}
