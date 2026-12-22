import { useEffect, useRef, useState } from 'react';
import { GraphicsQualityPreset } from '../world/graphicsQuality';
import {
  classifyHardwareAcceleration,
  formatPerfComparisonMarkdown,
  PERF_TEST_SCENARIOS,
  PerfTestRunnerState,
  PerfTestScenarioId,
} from '../world/perfBenchmark';
import { WorldSnapshot } from '../world/types';

interface PerfTestPanelProps {
  visible: boolean;
  graphicsQuality: GraphicsQualityPreset;
  subscribeStats: (listener: (snapshot: WorldSnapshot) => void) => () => void;
  subscribePerfTest: (listener: (state: PerfTestRunnerState) => void) => () => void;
  onSelectQuality: (preset: GraphicsQualityPreset) => void;
  onStartScenario: (scenarioId: PerfTestScenarioId, durationSec: number) => void;
  onStartSuite: (presets: GraphicsQualityPreset[], durationSec: number) => void;
  onStop: () => void;
  onClearResults: () => void;
  onResetLiveStats: () => void;
  onDisable: () => void;
}

const QUALITY_OPTIONS: readonly GraphicsQualityPreset[] = ['low', 'medium', 'high'];
const DURATION_OPTIONS = [
  { label: '3s Quick', sec: 3 },
  { label: '8s Std', sec: 8 },
  { label: '12s Long', sec: 12 },
] as const;

const INITIAL_RUNNER_STATE: PerfTestRunnerState = {
  running: false,
  phase: 'idle',
  activeScenarioId: null,
  activeScenarioLabel: '',
  activePreset: 'medium',
  queueRemaining: 0,
  queueTotal: 0,
  progress: 0,
  liveFrames: 0,
  liveAvgFps: 0,
  liveAvgFrameMs: 0,
  liveWorstFrameMs: 0,
  results: [],
};

/**
 * Isolated Intel Mac Performance Testing Panel (?perftest=1 or F8).
 * Kept cleanly separated from normal gameplay InspectionHUD so testing instrumentation
 * never pollutes gameplay UX and can be disabled cleanly at any time.
 */
export function PerfTestPanel({
  visible,
  graphicsQuality,
  subscribeStats,
  subscribePerfTest,
  onSelectQuality,
  onStartScenario,
  onStartSuite,
  onStop,
  onClearResults,
  onResetLiveStats,
  onDisable,
}: PerfTestPanelProps) {
  const [runner, setRunner] = useState<PerfTestRunnerState>(INITIAL_RUNNER_STATE);
  const [measureSec, setMeasureSec] = useState<number>(8);
  const [copiedNotice, setCopiedNotice] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const [markdownPreview, setMarkdownPreview] = useState<string>('');
  const [accelBadge, setAccelBadge] = useState<{
    isHw: boolean;
    badgeText: string;
    detailText: string;
    resolutionText: string;
  }>({
    isHw: false,
    badgeText: 'PROBING WEBGL RENDERER...',
    detailText: '--',
    resolutionText: '--',
  });

  const latestSnapshotRef = useRef<WorldSnapshot | null>(null);

  // Direct DOM refs for 3-4 Hz live telemetry without re-rendering scenario controls
  const curFpsRef = useRef<HTMLElement | null>(null);
  const curMsRef = useRef<HTMLElement | null>(null);
  const avgFpsRef = useRef<HTMLElement | null>(null);
  const avgMsRef = useRef<HTMLElement | null>(null);
  const worstMsRef = useRef<HTMLElement | null>(null);
  const drawsRef = useRef<HTMLElement | null>(null);
  const trisRef = useRef<HTMLElement | null>(null);
  const particlesRef = useRef<HTMLElement | null>(null);
  const enemiesRef = useRef<HTMLElement | null>(null);
  const presetScaleRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!visible) return;
    const unsubStats = subscribeStats((s) => {
      latestSnapshotRef.current = s;

      if (curFpsRef.current) {
        curFpsRef.current.textContent = s.latestFps > 0 ? `${s.latestFps}` : '--';
      }
      if (curMsRef.current) {
        curMsRef.current.textContent =
          s.latestFrameTimeMs > 0 ? `${s.latestFrameTimeMs.toFixed(1)} ms` : '-- ms';
      }
      if (avgFpsRef.current) {
        avgFpsRef.current.textContent = s.fps > 0 ? `${s.fps}` : '--';
      }
      if (avgMsRef.current) {
        avgMsRef.current.textContent =
          s.frameTimeMs > 0 ? `${s.frameTimeMs.toFixed(1)} ms` : '-- ms';
      }
      if (worstMsRef.current) {
        worstMsRef.current.textContent =
          s.worstFrameTimeMs > 0 ? `${s.worstFrameTimeMs.toFixed(1)} ms` : '-- ms';
        worstMsRef.current.style.color =
          s.worstFrameTimeMs >= 33 ? '#e0606e' : s.worstFrameTimeMs >= 20 ? '#d89452' : '#e8e3da';
      }
      if (drawsRef.current) drawsRef.current.textContent = String(s.drawCalls);
      if (trisRef.current) trisRef.current.textContent = s.triangles.toLocaleString();
      if (particlesRef.current) particlesRef.current.textContent = String(s.activeParticles);
      if (enemiesRef.current) enemiesRef.current.textContent = String(s.activeEnemies);
      if (presetScaleRef.current) {
        const pct = Math.round(s.renderScale * 100);
        presetScaleRef.current.textContent = `${s.graphicsQuality.toUpperCase()} · ${s.pixelRatio}x (${pct}%)`;
      }

      const gpu = classifyHardwareAcceleration(s);
      const nextRes = `${s.canvasWidth}x${s.canvasHeight} (${Math.round(s.renderScale * 100)}% scale)`;
      setAccelBadge((prev) => {
        if (
          prev.isHw === gpu.isHardwareAccelerated &&
          prev.badgeText === gpu.badgeText &&
          prev.detailText === gpu.detailText &&
          prev.resolutionText === nextRes
        ) {
          return prev;
        }
        return {
          isHw: gpu.isHardwareAccelerated,
          badgeText: gpu.badgeText,
          detailText: gpu.detailText,
          resolutionText: nextRes,
        };
      });
    });

    const unsubPerf = subscribePerfTest((state) => {
      setRunner(state);
    });

    return () => {
      unsubStats();
      unsubPerf();
    };
  }, [visible, subscribeStats, subscribePerfTest]);

  if (!visible) return null;

  const handleCopyMarkdown = async () => {
    if (!latestSnapshotRef.current || runner.results.length === 0) return;
    const md = formatPerfComparisonMarkdown(runner.results, latestSnapshotRef.current);
    setMarkdownPreview(md);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedNotice('copied');
    } catch {
      setCopiedNotice('fallback');
    }
    window.setTimeout(() => setCopiedNotice('idle'), 2600);
  };

  const completedIndex = Math.max(0, runner.queueTotal - runner.queueRemaining) + 1;

  return (
    <aside
      aria-label="Intel Mac Performance Testing Mode"
      data-testid="perf-test-panel"
      className="pointer-events-auto fixed left-3 top-3 z-30 flex max-h-[calc(100vh-24px)] w-[360px] flex-col border border-[#495b74]/70 bg-[#080c13]/92 text-[11px] text-[#cfd7e3] shadow-2xl sm:left-4 sm:top-4 sm:w-[430px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#2b3648] bg-[#0d131f] px-3 py-2">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7fb7e8]">
            Intel Mac Performance Bench
          </div>
          <div className="text-[10px] text-[#8d9cb0]">
            Non-destructive GPU profiler · Toggle F8 or ?perftest=1
          </div>
        </div>
        <button
          type="button"
          data-testid="perf-disable-btn"
          onClick={onDisable}
          className="cursor-pointer border border-[#5a3b45] bg-[#1b1216] px-2 py-1 text-[10px] font-medium text-[#e5a8b0] transition-colors hover:border-[#b05b67] hover:text-[#fff]"
        >
          Disable [F8]
        </button>
      </div>

      {/* Pinned Hardware Acceleration & Live Metrics so they never scroll out of view */}
      <div className="space-y-2 border-b border-[#243041] px-3 py-2">
        {/* Hardware Acceleration vs Software Rendering Indicator */}
        <section
          data-testid="perf-gpu-status"
          className={`border px-2.5 py-1.5 ${
            accelBadge.isHw
              ? 'border-[#336b54] bg-[#0c1d18]/90'
              : 'border-[#7c3d46] bg-[#1e1014]/90'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`font-mono text-[10px] font-semibold tracking-wider ${
                accelBadge.isHw ? 'text-[#7ae0b2]' : 'text-[#ef8e99]'
              }`}
            >
              {accelBadge.badgeText}
            </span>
            <span className="font-mono text-[10px] text-[#aebbd0]">{accelBadge.resolutionText}</span>
          </div>
          <div
            className="mt-0.5 truncate font-mono text-[10px] text-[#b9c6d8]"
            title={accelBadge.detailText}
          >
            {accelBadge.detailText}
          </div>
        </section>

        {/* Live Telemetry Readout */}
        <section className="border border-[#283344] bg-[#0b1019] px-2.5 py-2">
          <div className="mb-1 flex items-center justify-between border-b border-[#222c3c] pb-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#b7c5d8]">
              Live Frame Metrics
            </span>
            <button
              type="button"
              onClick={onResetLiveStats}
              className="cursor-pointer border border-[#364458] bg-[#121925] px-1.5 py-0.5 text-[9px] text-[#9cb0c9] hover:border-[#627999] hover:text-white"
            >
              Reset Worst
            </button>
          </div>
          <div className="grid grid-cols-3 gap-x-2 gap-y-1 font-mono text-[10px]">
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Current FPS</div>
              <div ref={curFpsRef as React.RefObject<HTMLDivElement>} className="text-xs font-semibold text-[#e8e3da]">
                --
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Current Frame</div>
              <div ref={curMsRef as React.RefObject<HTMLDivElement>} className="text-xs font-semibold text-[#e8e3da]">
                -- ms
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Average FPS</div>
              <div ref={avgFpsRef as React.RefObject<HTMLDivElement>} className="text-xs font-semibold text-[#7ec9e8]">
                --
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Average Frame</div>
              <div ref={avgMsRef as React.RefObject<HTMLDivElement>} className="text-xs text-[#e8e3da]">
                -- ms
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Worst Frame (3s)</div>
              <div ref={worstMsRef as React.RefObject<HTMLDivElement>} className="text-xs font-semibold text-[#e8e3da]">
                -- ms
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Active Enemies</div>
              <div ref={enemiesRef as React.RefObject<HTMLDivElement>} className="text-xs text-[#e8e3da]">
                0
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Draw Calls</div>
              <div ref={drawsRef as React.RefObject<HTMLDivElement>} className="text-xs text-[#e8e3da]">
                --
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Triangles</div>
              <div ref={trisRef as React.RefObject<HTMLDivElement>} className="text-xs text-[#e8e3da]">
                --
              </div>
            </div>
            <div>
              <div className="text-[9px] text-[#7f8ea3]">Active Particles</div>
              <div ref={particlesRef as React.RefObject<HTMLDivElement>} className="text-xs text-[#e8e3da]">
                0
              </div>
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between border-t border-[#222c3c] pt-1 font-mono text-[10px]">
            <span className="text-[#7f8ea3]">Preset & Render Scale</span>
            <span ref={presetScaleRef} className="text-[#e6c28b]">
              {graphicsQuality.toUpperCase()} · --
            </span>
          </div>
        </section>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-2">
        {/* Preset & Duration Controls */}
        <section className="space-y-1.5 border border-[#283344] bg-[#0b1019] p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#b7c5d8]">
              Quality Preset
            </span>
            <div className="flex gap-1">
              {QUALITY_OPTIONS.map((preset) => {
                const active = graphicsQuality === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={runner.running}
                    onClick={() => onSelectQuality(preset)}
                    className={`cursor-pointer border px-2 py-0.5 font-mono text-[10px] uppercase transition-colors disabled:opacity-50 ${
                      active
                        ? 'border-[#d89452] bg-[#2a1d12] text-[#f4d7b2]'
                        : 'border-[#334055] bg-[#111722] text-[#9cb0c9] hover:border-[#5b7191]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#b7c5d8]">
              Sample Window
            </span>
            <div className="flex gap-1">
              {DURATION_OPTIONS.map((opt) => {
                const active = measureSec === opt.sec;
                return (
                  <button
                    key={opt.sec}
                    type="button"
                    disabled={runner.running}
                    onClick={() => setMeasureSec(opt.sec)}
                    className={`cursor-pointer border px-2 py-0.5 font-mono text-[10px] transition-colors disabled:opacity-50 ${
                      active
                        ? 'border-[#5ea8df] bg-[#112438] text-[#bfe3ff]'
                        : 'border-[#334055] bg-[#111722] text-[#9cb0c9] hover:border-[#5b7191]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <button
              type="button"
              data-testid="perf-run-suite-btn"
              disabled={runner.running}
              onClick={() => onStartSuite([graphicsQuality], measureSec)}
              className="cursor-pointer border border-[#4a7ba8] bg-[#12263b] px-2 py-1 text-[10px] font-semibold text-[#d2ebff] transition-colors hover:bg-[#193450] disabled:opacity-45"
            >
              Run All {PERF_TEST_SCENARIOS.length} ({graphicsQuality.toUpperCase()})
            </button>
            <button
              type="button"
              data-testid="perf-run-matrix-btn"
              disabled={runner.running}
              onClick={() => onStartSuite(['low', 'medium', 'high'], measureSec)}
              className="cursor-pointer border border-[#a87542] bg-[#2a1d10] px-2 py-1 text-[10px] font-semibold text-[#f7dbb8] transition-colors hover:bg-[#3a2816] disabled:opacity-45"
            >
              Run Matrix (L → M → H)
            </button>
          </div>
        </section>

        {/* Active Runner Status Bar */}
        {runner.running && (
          <section
            data-testid="perf-runner-active"
            className="border border-[#4c86b8] bg-[#0e2033] p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-[#d7eeff]">
                [{completedIndex}/{runner.queueTotal}] {runner.activePreset.toUpperCase()} ·{' '}
                {runner.activeScenarioLabel}
              </div>
              <button
                type="button"
                data-testid="perf-stop-btn"
                onClick={onStop}
                className="cursor-pointer border border-[#b55562] bg-[#2d1318] px-2 py-0.5 text-[10px] font-semibold text-[#f3b6be] hover:bg-[#3f1a21]"
              >
                Stop & Restore
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#9ec4e6]">
              <span>
                Phase: <strong className="uppercase">{runner.phase}</strong> ({runner.liveFrames}{' '}
                frames)
              </span>
              <span>
                {runner.phase === 'measuring'
                  ? `Avg ${runner.liveAvgFps.toFixed(1)} FPS (${runner.liveAvgFrameMs.toFixed(1)} ms · worst ${runner.liveWorstFrameMs.toFixed(1)} ms)`
                  : 'Settling shaders & scene...'}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full bg-[#09131f]">
              <div
                className="h-full bg-[#5cb3f2] transition-[width] duration-150"
                style={{ width: `${Math.round(runner.progress * 100)}%` }}
              />
            </div>
          </section>
        )}

        {/* Repeatable Test Scenarios List */}
        <section className="border border-[#283344] bg-[#0b1019] p-2">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#b7c5d8]">
            Repeatable Test Scenarios ({PERF_TEST_SCENARIOS.length})
          </div>
          <div className="max-h-[175px] space-y-1 overflow-y-auto pr-0.5">
            {PERF_TEST_SCENARIOS.map((sc) => {
              const isCurrent = runner.running && runner.activeScenarioId === sc.id;
              return (
                <div
                  key={sc.id}
                  className={`flex items-center justify-between gap-2 border px-2 py-1 ${
                    isCurrent
                      ? 'border-[#5ea8df] bg-[#102438]'
                      : 'border-[#202a38] bg-[#0e1420]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#e6e1d7]">{sc.shortLabel}</div>
                    <div className="truncate text-[9px] text-[#8394ab]" title={sc.description}>
                      {sc.description}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`perf-run-${sc.id}`}
                    disabled={runner.running}
                    onClick={() => onStartScenario(sc.id, measureSec)}
                    className="shrink-0 cursor-pointer border border-[#3a4b63] bg-[#141d2b] px-2 py-0.5 font-mono text-[10px] text-[#c2d4ea] hover:border-[#6285b3] hover:text-white disabled:opacity-45"
                  >
                    Run
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Recorded Results & Markdown Export */}
        <section className="border border-[#283344] bg-[#0b1019] p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#b7c5d8]">
              Recorded Runs ({runner.results.length})
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                data-testid="perf-copy-md-btn"
                disabled={runner.results.length === 0}
                onClick={handleCopyMarkdown}
                className="cursor-pointer border border-[#3c5978] bg-[#102030] px-2 py-0.5 text-[10px] text-[#b6daf7] hover:border-[#6494c4] disabled:opacity-40"
              >
                {copiedNotice === 'copied'
                  ? 'Copied!'
                  : copiedNotice === 'fallback'
                    ? 'Shown Below'
                    : 'Copy Markdown'}
              </button>
              <button
                type="button"
                disabled={runner.results.length === 0 || runner.running}
                onClick={() => {
                  setMarkdownPreview('');
                  onClearResults();
                }}
                className="cursor-pointer border border-[#3b4556] bg-[#121822] px-2 py-0.5 text-[10px] text-[#9eb0c4] hover:border-[#63748f] disabled:opacity-40"
              >
                Clear
              </button>
            </div>
          </div>

          {runner.results.length === 0 ? (
            <div className="py-2 text-center text-[10px] text-[#7a8a9e]">
              Select a preset (LOW / MEDIUM / HIGH) and run any scenario or the full suite.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table
                data-testid="perf-results-table"
                className="w-full border-collapse font-mono text-[10px]"
              >
                <thead>
                  <tr className="border-b border-[#2c384a] text-left text-[9px] text-[#8797ad]">
                    <th className="py-1 pr-2">Preset</th>
                    <th className="py-1 pr-2">Scenario</th>
                    <th className="py-1 pr-2 text-right">FPS</th>
                    <th className="py-1 pr-2 text-right">Avg ms</th>
                    <th className="py-1 pr-2 text-right">Worst</th>
                    <th className="py-1 pr-2 text-right">Draws</th>
                    <th className="py-1 pr-2 text-right">Tris</th>
                    <th className="py-1 text-right" title="Active Three.js geometries / textures">
                      G/T
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {runner.results.map((r) => (
                    <tr key={r.id} className="border-b border-[#1c2533] text-[#dfe6ef]">
                      <td className="py-1 pr-2 uppercase text-[#e6c28b]">{r.preset}</td>
                      <td className="max-w-[120px] truncate py-1 pr-2" title={r.scenarioLabel}>
                        {r.scenarioLabel}
                      </td>
                      <td className="py-1 pr-2 text-right text-[#7ae0b2]">{r.avgFps.toFixed(1)}</td>
                      <td className="py-1 pr-2 text-right">{r.avgFrameMs.toFixed(1)}</td>
                      <td
                        className={`py-1 pr-2 text-right ${
                          r.worstFrameMs >= 33 ? 'text-[#ef8e99]' : ''
                        }`}
                      >
                        {r.worstFrameMs.toFixed(1)}
                      </td>
                      <td className="py-1 pr-2 text-right">{r.drawCalls}</td>
                      <td className="py-1 pr-2 text-right">{r.triangles.toLocaleString()}</td>
                      <td className="py-1 text-right text-[#9fb0c6]">
                        {r.geometries}/{r.textures}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {markdownPreview && (
            <textarea
              readOnly
              data-testid="perf-markdown-preview"
              value={markdownPreview}
              rows={5}
              onFocus={(e) => e.currentTarget.select()}
              className="mt-2 w-full border border-[#304055] bg-[#06090f] p-1.5 font-mono text-[9px] text-[#bfd2e8]"
            />
          )}
        </section>
      </div>
    </aside>
  );
}
