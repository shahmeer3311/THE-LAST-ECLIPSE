import { GraphicsQualityPreset } from './graphicsQuality';
import { WorldSnapshot } from './types';

export type PerfTestScenarioId =
  | 'courtyard_idle'
  | 'walk_sprint'
  | 'vegetation_run'
  | 'three_enemies_active'
  | 'combat_all_enemies'
  | 'three_enemies_attacking'
  | 'magic_combat'
  | 'boss_phase1'
  | 'boss_phase2'
  | 'max_combat_load'
  | 'sword_attacks_vfx'
  | 'guard_parry_dash'
  | 'blue_flames_visible';

export interface PerfTestScenarioDef {
  id: PerfTestScenarioId;
  label: string;
  shortLabel: string;
  description: string;
  /** Default measurement duration in seconds (excluding settle warmup). */
  measureSec: number;
  /** Brief initial settle window before collecting scenario metrics. */
  warmupSec: number;
}

export const PERF_TEST_SCENARIOS: readonly PerfTestScenarioDef[] = [
  {
    id: 'courtyard_idle',
    label: 'Scenario A — Empty Shrine (Idle)',
    shortLabel: 'A. Empty Shrine',
    description: '0 active enemies. Baseline idle samurai in central courtyard facing the shrine & crimson moon.',
    warmupSec: 1.5,
    measureSec: 8.0,
  },
  {
    id: 'three_enemies_attacking',
    label: 'Scenario B — Three Shadow-Oni',
    shortLabel: 'B. 3 Shadow-Oni',
    description: 'All 3 Shadow-Oni active and attacking simultaneously with normal VFX, telegraphs, and AI.',
    warmupSec: 1.5,
    measureSec: 9.0,
  },
  {
    id: 'magic_combat',
    label: 'Scenario C — Magic Combat',
    shortLabel: 'C. Magic Combat',
    description: '3 Shadow-Oni active while casting Soul Flame, Crimson Fireball, and Frost Seal under normal cooldowns & energy.',
    warmupSec: 1.5,
    measureSec: 10.0,
  },
  {
    id: 'boss_phase1',
    label: 'Scenario D — Skeletal King Phase 1',
    shortLabel: 'D. Boss Phase 1',
    description: 'Mounted Skeletal King active at Boss Approach (horse charge, sweeps, ground impact & normal VFX).',
    warmupSec: 1.5,
    measureSec: 10.0,
  },
  {
    id: 'boss_phase2',
    label: 'Scenario E — Skeletal King Phase 2',
    shortLabel: 'E. Boss Phase 2',
    description: 'Dismounted Skeletal King on foot (evasion, 3-strike combo, execution, player combat & normal VFX).',
    warmupSec: 1.5,
    measureSec: 10.0,
  },
  {
    id: 'max_combat_load',
    label: 'Scenario F — Maximum Combat Load',
    shortLabel: 'F. Max Combat Load',
    description: 'Skeletal King Phase 2 + sequential Soul Flame, Fireball, Frost Seal, sword combos, dodge & parry under normal caps.',
    warmupSec: 1.5,
    measureSec: 12.0,
  },
  {
    id: 'walk_sprint',
    label: 'Walking & Sprinting',
    shortLabel: 'Walk / Sprint',
    description: 'Walks and sprints smoothly across courtyard flagstones and turns continuously.',
    warmupSec: 1.5,
    measureSec: 8.0,
  },
  {
    id: 'vegetation_run',
    label: 'Running Through Vegetation',
    shortLabel: 'Vegetation Run',
    description: 'Sprints through west/north maple groves, arching grass tufts, shrubs, and fallen leaves.',
    warmupSec: 1.5,
    measureSec: 8.0,
  },
  {
    id: 'three_enemies_active',
    label: 'Three Enemies Active',
    shortLabel: '3 Enemies Active',
    description: 'All 3 Shadow-Oni awakened and pursuing/circling while protagonist evades cleanly.',
    warmupSec: 1.5,
    measureSec: 8.0,
  },
  {
    id: 'combat_all_enemies',
    label: 'Combat With All Enemies',
    shortLabel: 'Full 3-Enemy Combat',
    description: 'Active locked-on combat exchange (combos, heavy strikes, dodges, ink & hit sparks) vs all 3 Oni.',
    warmupSec: 1.5,
    measureSec: 10.0,
  },
  {
    id: 'sword_attacks_vfx',
    label: 'Repeated Sword Attacks & VFX',
    shortLabel: 'Sword Combos & VFX',
    description: 'Continuous light/heavy/finisher/dash-slash combos driving ink trails, sparks, and ground decals.',
    warmupSec: 1.5,
    measureSec: 8.0,
  },
  {
    id: 'guard_parry_dash',
    label: 'Guard, Perfect Parry & Shadow Dash',
    shortLabel: 'Guard / Parry / Dash',
    description: 'Exercises Katana Guard, timed Parry windows, block sparks, and 4-way Shadow Dash afterimages.',
    warmupSec: 1.5,
    measureSec: 9.0,
  },
  {
    id: 'blue_flames_visible',
    label: 'Crimson Spiritual Flames Visible',
    shortLabel: 'Crimson Flames & Vista',
    description: 'Faces North Shrine Gate, West Ruins, and distant Vista crimson flame altars, embers, and surface washes.',
    warmupSec: 1.5,
    measureSec: 8.0,
  },
];

export interface PerfTestRunResult {
  id: string;
  scenarioId: PerfTestScenarioId;
  scenarioLabel: string;
  preset: GraphicsQualityPreset;
  avgFps: number;
  avgFrameMs: number;
  worstFrameMs: number;
  minFps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  activeParticles: number;
  activeEnemies: number;
  pixelRatio: number;
  renderScale: number;
  canvasWidth: number;
  canvasHeight: number;
  sampleFrames: number;
  measuredSec: number;
  rendererName: string;
  rawRenderer: string;
  webglVersion: string;
  isSoftwareGl: boolean;
  timestampIso: string;
}

export interface PerfTestRunnerState {
  running: boolean;
  phase: 'idle' | 'warmup' | 'measuring';
  activeScenarioId: PerfTestScenarioId | null;
  activeScenarioLabel: string;
  activePreset: GraphicsQualityPreset;
  queueRemaining: number;
  queueTotal: number;
  progress: number; // 0..1 within current scenario
  liveFrames: number;
  liveAvgFps: number;
  liveAvgFrameMs: number;
  liveWorstFrameMs: number;
  results: PerfTestRunResult[];
}

export interface GpuAccelerationClassification {
  isHardwareAccelerated: boolean;
  badgeText: string;
  detailText: string;
}

/**
 * Classifies whether WebGL rendering is running on physical GPU hardware vs CPU software emulation
 * directly from live WebGL renderer probe strings without guessing or hiding masked strings.
 */
export function classifyHardwareAcceleration(
  snapshot: Pick<WorldSnapshot, 'isSoftwareGl' | 'rawRenderer' | 'rendererName' | 'webglVersion'>
): GpuAccelerationClassification {
  if (snapshot.isSoftwareGl) {
    return {
      isHardwareAccelerated: false,
      badgeText: 'SOFTWARE RENDERING (CPU / SwiftShader)',
      detailText: snapshot.rawRenderer || snapshot.rendererName || 'Software WebGL rasterizer',
    };
  }

  const raw = snapshot.rawRenderer || snapshot.rendererName;
  if (/Intel|Iris|UHD|HD Graphics|Apple|Metal|AMD|Radeon|NVIDIA|GeForce|ANGLE/i.test(raw)) {
    return {
      isHardwareAccelerated: true,
      badgeText: 'HARDWARE ACCELERATED (GPU)',
      detailText: `${snapshot.webglVersion} · ${raw}`,
    };
  }

  return {
    isHardwareAccelerated: true,
    badgeText: 'WEBGL HARDWARE (UNMASKED STRING RESTRICTED)',
    detailText: `${snapshot.webglVersion} · ${raw || 'Default Browser GPU'}`,
  };
}

/** Formats collected benchmark runs into a clean Markdown comparison report. */
export function formatPerfComparisonMarkdown(
  results: readonly PerfTestRunResult[],
  snapshot: WorldSnapshot
): string {
  const gpu = classifyHardwareAcceleration(snapshot);
  const lines: string[] = [
    '# INKBOUND — Intel Mac Performance Benchmark Report',
    `- Date: ${new Date().toISOString()}`,
    `- Acceleration: ${gpu.badgeText}`,
    `- Renderer: ${gpu.detailText}`,
    `- Viewport / Scale: ${snapshot.canvasWidth}x${snapshot.canvasHeight} (DPR ${snapshot.pixelRatio}x, render scale ${Math.round(snapshot.renderScale * 100)}%)`,
    '- Threshold guide: <= 16.7 ms (~60 FPS) smooth · <= 33.3 ms (~30 FPS) playable · > 50 ms stutter/spike',
    '',
    '| Preset | Scenario | Avg FPS | Avg ms | Worst ms | Draws | Tris | Particles | Enemies | Geoms | Tex | Scale | Frames |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  for (const r of results) {
    lines.push(
      `| ${r.preset.toUpperCase()} | ${r.scenarioLabel} | ${r.avgFps.toFixed(1)} | ${r.avgFrameMs.toFixed(1)} | ${r.worstFrameMs.toFixed(1)} | ${r.drawCalls} | ${r.triangles.toLocaleString()} | ${r.activeParticles} | ${r.activeEnemies} | ${r.geometries} | ${r.textures} | ${Math.round(r.renderScale * 100)}% (${r.pixelRatio}x) | ${r.sampleFrames} |`
    );
  }

  return lines.join('\n');
}
