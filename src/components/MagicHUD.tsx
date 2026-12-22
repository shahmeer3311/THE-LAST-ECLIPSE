import React from 'react';
import { Flame, Snowflake, Sparkles } from 'lucide-react';
import type { MagicAbilityId, MagicStateSnapshot } from '../world/types';

interface MagicHUDProps {
  magic: MagicStateSnapshot;
  dockCollapsed: boolean;
  onCast: (id: MagicAbilityId) => void;
}

const ABILITY_VISUALS: Record<
  MagicAbilityId,
  {
    accentBorder: string;
    activeBorder: string;
    activeBg: string;
    iconColor: string;
    barColor: string;
    Icon: typeof Flame;
  }
> = {
  soul_flame: {
    accentBorder: 'border-[#c94a58]/65',
    activeBorder: 'border-[#d29b4a]/85',
    activeBg: 'bg-[#231412]/95',
    iconColor: 'text-[#e8844c]',
    barColor: 'bg-[#d96130]',
    Icon: Flame,
  },
  crimson_fireball: {
    accentBorder: 'border-[#c94a58]/70',
    activeBorder: 'border-[#e04f5f]/90',
    activeBg: 'bg-[#261016]/95',
    iconColor: 'text-[#e05865]',
    barColor: 'bg-[#c93646]',
    Icon: Sparkles,
  },
  frost_seal: {
    accentBorder: 'border-[#5ea8d8]/65',
    activeBorder: 'border-[#8ad8ff]/90',
    activeBg: 'bg-[#101c28]/95',
    iconColor: 'text-[#7ec8f2]',
    barColor: 'bg-[#5ea8d8]',
    Icon: Snowflake,
  },
};

/**
 * Compact dark-obsidian Elemental Magic HUD matching INKBOUND's charcoal, crimson,
 * and antique-gold palette (zero backdrop-filter, zero glow shadows for Intel iGPUs).
 */
export const MagicHUD = React.memo<MagicHUDProps>(function MagicHUD({
  magic,
  dockCollapsed,
  onCast,
}) {
  const energyPct = Math.max(0, Math.min(100, (magic.energy / Math.max(1, magic.maxEnergy)) * 100));
  const energyLowFlash = magic.insufficientFlashTimer > 0;
  // Sit cleanly above the bottom dock when expanded, snug near bottom-left when collapsed
  const bottomClass = dockCollapsed ? 'bottom-12' : 'bottom-48';

  return (
    <div
      className={`fixed left-4 sm:left-5 ${bottomClass} z-20 select-none pointer-events-auto`}
      data-testid="magic-hud"
    >
      <div className="w-[188px] xl:w-[214px] border border-[#3a4658]/60 bg-[#0b0f17]/92 px-2.5 py-2">
        {/* Soul Energy Meter */}
        <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-[0.16em]">
          <span
            className={`font-medium transition-colors duration-150 ${
              energyLowFlash ? 'text-[#f06e7a]' : 'text-[#9ab8d4]'
            }`}
          >
            Soul Energy
          </span>
          <span
            className={`tabular-nums font-mono font-semibold ${
              energyLowFlash ? 'text-[#ff7e88]' : 'text-[#f0ebe2]'
            }`}
          >
            {magic.energy}/{magic.maxEnergy}
          </span>
        </div>
        <div className="mb-2 h-1.5 w-full overflow-hidden border border-[#2d384a]/85 bg-[#121722]">
          <div
            className={`h-full transition-[width,background-color] duration-100 ${
              energyLowFlash ? 'bg-[#d42c3e]' : 'bg-[#5ea8d8]'
            }`}
            style={{ width: `${energyPct}%` }}
          />
        </div>

        {/* Ability Slots (1 · 2 · 3) */}
        <div className="grid grid-cols-3 gap-1.5">
          {magic.slots.map((slot) => {
            const vis = ABILITY_VISUALS[slot.id];
            const Icon = vis.Icon;
            const onCooldown = slot.cooldownRemaining > 0;
            const cdRatio = onCooldown
              ? Math.max(0, Math.min(1, slot.cooldownRemaining / Math.max(0.1, slot.cooldownDuration)))
              : 0;
            const isBuffActive = slot.activeRemaining > 0;
            const buffRatio = isBuffActive
              ? Math.max(0, Math.min(1, slot.activeRemaining / Math.max(0.1, slot.activeDuration)))
              : 0;
            const isFlashing = slot.insufficientEnergyFlash;

            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => onCast(slot.id)}
                aria-label={`${slot.name} (${slot.keyHint}), ${slot.cost} Soul Energy`}
                title={`${slot.name} (${slot.keyHint}) · ${slot.cost} Soul Energy · ${slot.cooldownDuration}s CD`}
                data-testid={`magic-slot-${slot.id}`}
                className={`relative flex h-[54px] lg:h-[58px] cursor-pointer flex-col items-center justify-center overflow-hidden border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#c94a58] active:bg-[#231921] ${
                  isFlashing
                    ? 'border-[#e04856] bg-[#2a0e15]'
                    : isBuffActive
                      ? `${vis.activeBorder} ${vis.activeBg}`
                      : slot.canCast
                        ? `${vis.accentBorder} bg-[#111622] hover:border-[#d29b4a] hover:bg-[#192030]`
                        : 'border-[#2c3546] bg-[#0d1119] opacity-70 hover:border-[#414f66]'
                }`}
              >
                {/* Cooldown vertical sweep overlay */}
                {onCooldown && (
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#06090f]/84"
                    style={{ height: `${cdRatio * 100}%` }}
                  />
                )}

                {/* Active duration bottom strip */}
                {isBuffActive && (
                  <div
                    className={`pointer-events-none absolute bottom-0 left-0 h-[3px] ${vis.barColor}`}
                    style={{ width: `${buffRatio * 100}%` }}
                  />
                )}

                <Icon
                  className={`relative z-10 h-4 w-4 ${
                    onCooldown ? 'text-[#5b6677]' : vis.iconColor
                  }`}
                  aria-hidden="true"
                />

                {onCooldown ? (
                  <span className="relative z-10 mt-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-[#f0ebe2]">
                    {slot.cooldownRemaining.toFixed(slot.cooldownRemaining < 2 ? 1 : 0)}s
                  </span>
                ) : isBuffActive ? (
                  <span className="relative z-10 mt-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-[#e6c48a]">
                    {Math.ceil(slot.activeRemaining)}s
                  </span>
                ) : (
                  <span className="relative z-10 mt-0.5 font-mono text-[9px] leading-none tabular-nums text-[#aeb8c8]">
                    {slot.cost}
                  </span>
                )}

                {/* Keybind badge */}
                <span className="absolute left-1 top-0.5 z-10 font-mono text-[8px] font-semibold leading-none text-[#8d9bad]">
                  {slot.keyHint}
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact non-cluttering hint */}
        <div className="mt-1.5 flex items-center justify-between text-[8.5px] uppercase tracking-[0.06em] text-[#8391a5]">
          <span className="truncate">1 Flame · 2 Ball · 3 Frost</span>
          <span className="shrink-0 text-[#c7a06d]">F Evade</span>
        </div>
      </div>
    </div>
  );
});
