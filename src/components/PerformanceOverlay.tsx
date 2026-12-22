import { useEffect, useRef } from 'react';
import { WorldSnapshot } from '../world/types';

interface PerformanceOverlayProps {
  visible: boolean;
  subscribe: (listener: (snapshot: WorldSnapshot) => void) => () => void;
  onReset: () => void;
}

/**
 * Lightweight dev performance readout updated via direct DOM textContent refs
 * at ~3-4 Hz so toggling the overlay (P) never triggers React re-renders of
 * App or InspectionHUD during combat.
 *
 * Clearly distinguishes Three.js object counts (Geometries, Textures) from VRAM
 * and includes a Reset control so startup shader compile spikes never stick.
 */
export function PerformanceOverlay({ visible, subscribe, onReset }: PerformanceOverlayProps) {
  const fpsRef = useRef<HTMLSpanElement | null>(null);
  const latestRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLElement | null>(null);
  const worstRef = useRef<HTMLElement | null>(null);
  const qualityRef = useRef<HTMLElement | null>(null);
  const enemiesRef = useRef<HTMLElement | null>(null);
  const particlesRef = useRef<HTMLElement | null>(null);
  const drawCallsRef = useRef<HTMLElement | null>(null);
  const trianglesRef = useRef<HTMLElement | null>(null);
  const geometriesRef = useRef<HTMLElement | null>(null);
  const texturesRef = useRef<HTMLElement | null>(null);
  const pixelRatioRef = useRef<HTMLElement | null>(null);
  const rendererRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!visible) return;
    return subscribe((s) => {
      if (fpsRef.current) fpsRef.current.textContent = s.fps > 0 ? `${s.fps} FPS` : '-- FPS';
      if (latestRef.current) {
        latestRef.current.textContent =
          s.latestFrameTimeMs > 0
            ? `${s.latestFps} FPS · ${s.latestFrameTimeMs.toFixed(1)} ms`
            : '--';
      }
      if (frameRef.current) {
        frameRef.current.textContent =
          s.frameTimeMs > 0 ? `${s.frameTimeMs.toFixed(1)} ms` : '-- ms';
      }
      if (worstRef.current) {
        worstRef.current.textContent =
          s.worstFrameTimeMs > 0 ? `${s.worstFrameTimeMs.toFixed(1)} ms` : '-- ms';
        worstRef.current.style.color =
          s.worstFrameTimeMs >= 33 ? '#e0606e' : s.worstFrameTimeMs >= 20 ? '#d89452' : '#e6e2da';
      }
      if (qualityRef.current) {
        qualityRef.current.textContent = s.graphicsQuality.toUpperCase();
      }
      if (enemiesRef.current) enemiesRef.current.textContent = String(s.activeEnemies);
      if (particlesRef.current) particlesRef.current.textContent = String(s.activeParticles);
      if (drawCallsRef.current) drawCallsRef.current.textContent = String(s.drawCalls);
      if (trianglesRef.current) trianglesRef.current.textContent = s.triangles.toLocaleString();
      if (geometriesRef.current) geometriesRef.current.textContent = `${s.geometries} objs`;
      if (texturesRef.current) texturesRef.current.textContent = `${s.textures} objs`;
      if (pixelRatioRef.current) {
        const scalePct = Math.round(s.renderScale * 100);
        pixelRatioRef.current.textContent =
          scalePct < 100 ? `${s.pixelRatio}x (${scalePct}%)` : `${s.pixelRatio}x`;
      }
      if (rendererRef.current) {
        rendererRef.current.textContent = s.rendererName;
        rendererRef.current.title = s.rendererName;
      }
    });
  }, [visible, subscribe]);

  if (!visible) return null;

  return (
    <aside
      aria-label="Performance readout"
      className="pointer-events-auto fixed right-4 top-4 z-20 w-68 border border-[#3a4658]/45 bg-[#0b0f17]/90 px-3.5 py-2.5 text-xs text-[#c7d1df] sm:right-5 sm:top-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#2b3545]/60 pb-1.5 text-[11px] font-medium text-[#e8e3da]">
        <span>Performance [P]</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReset}
            title="Reset frame average and worst-spike counters"
            className="cursor-pointer border border-[#3a4658]/60 bg-[#121926] px-1.5 py-0.5 text-[10px] font-medium text-[#9fb0c6] transition-colors hover:border-[#637896] hover:text-[#f0ebe2]"
          >
            Reset
          </button>
          <span ref={fpsRef} className="font-mono tabular-nums text-[#d89452]">
            -- FPS
          </span>
        </div>
      </div>
      <dl className="mt-2 space-y-1 text-[11px]">
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Quality preset</dt>
          <dd ref={qualityRef} className="font-mono tabular-nums text-[#e6c28b]">
            --
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Current frame</dt>
          <dd ref={latestRef} className="font-mono tabular-nums text-[#cfd8e3]">
            --
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Frame avg</dt>
          <dd ref={frameRef} className="font-mono tabular-nums text-[#e6e2da]">
            -- ms
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Worst spike (3s)</dt>
          <dd ref={worstRef} className="font-mono tabular-nums text-[#e6e2da]">
            -- ms
          </dd>
        </div>
        <div className="flex items-center justify-between border-t border-[#2b3545]/50 pt-1">
          <dt className="text-[#8896aa]">Draw calls</dt>
          <dd ref={drawCallsRef} className="font-mono tabular-nums text-[#e6e2da]">
            --
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Triangles</dt>
          <dd ref={trianglesRef} className="font-mono tabular-nums text-[#e6e2da]">
            --
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Active geometries</dt>
          <dd ref={geometriesRef} className="font-mono tabular-nums text-[#e6e2da]">
            --
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Active textures</dt>
          <dd ref={texturesRef} className="font-mono tabular-nums text-[#e6e2da]">
            --
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Pixel ratio</dt>
          <dd ref={pixelRatioRef} className="font-mono tabular-nums text-[#e6e2da]">
            --
          </dd>
        </div>
        <div className="flex items-center justify-between border-t border-[#2b3545]/50 pt-1">
          <dt className="text-[#8896aa]">Active enemies</dt>
          <dd ref={enemiesRef} className="font-mono tabular-nums text-[#e6e2da]">
            0
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-[#8896aa]">Active particles</dt>
          <dd ref={particlesRef} className="font-mono tabular-nums text-[#e6e2da]">
            0
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-[#2b3545]/50 pt-1">
          <dt className="shrink-0 text-[#8896aa]">Renderer</dt>
          <dd ref={rendererRef} className="truncate font-mono text-[10px] text-[#aebbd0]">
            --
          </dd>
        </div>
      </dl>
    </aside>
  );
}
