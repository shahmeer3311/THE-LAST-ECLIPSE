import { getLevelManifest, isLevelImplemented } from './levelRegistry';
import type { CampaignLevelId, LevelManifest, PermanentPlayerProgression } from './types';

/**
 * Runtime contract implemented by every playable 3D level adapter.
 * Ensures LevelManager can mount, reset, apply permanent upgrades, and fully dispose
 * any level independently without leaving duplicate listeners or animation loops active.
 */
export interface LevelInstanceAdapter<TCallbacks = unknown> {
  readonly levelId: CampaignLevelId;
  mount(container: HTMLElement, callbacks: TCallbacks): void;
  applyPermanentProgression(progression: PermanentPlayerProgression): void;
  resetEncounter(): void;
  dispose(): void;
}

export type LevelAdapterFactory<TAdapter extends LevelInstanceAdapter<TCallbacks>, TCallbacks> = (
  manifest: LevelManifest
) => TAdapter;

export interface LevelLoadResult<TAdapter> {
  ok: boolean;
  reason?: 'not_implemented' | 'missing_loader' | 'already_active';
  adapter: TAdapter | null;
  manifest: LevelManifest;
}

/**
 * Single-active-level host managing loading, unloading, and disposal across campaign levels.
 * Guarantees two levels can never remain active simultaneously and prevents leaked loops/listeners.
 */
export class LevelManager<
  TAdapter extends LevelInstanceAdapter<TCallbacks> = LevelInstanceAdapter<unknown>,
  TCallbacks = unknown,
> {
  private readonly factories = new Map<CampaignLevelId, LevelAdapterFactory<TAdapter, TCallbacks>>();
  private activeAdapter: TAdapter | null = null;
  private activeLevelId: CampaignLevelId | null = null;
  private activeContainer: HTMLElement | null = null;
  private activeCallbacks: TCallbacks | null = null;
  private isTransitioning = false;
  public loadCount = 0;
  public unloadCount = 0;

  public registerLevel(
    levelId: CampaignLevelId,
    factory: LevelAdapterFactory<TAdapter, TCallbacks>
  ): void {
    this.factories.set(levelId, factory);
  }

  public hasLoader(levelId: CampaignLevelId): boolean {
    return this.factories.has(levelId);
  }

  public getActiveLevelId(): CampaignLevelId | null {
    return this.activeLevelId;
  }

  public getActiveAdapter(): TAdapter | null {
    return this.activeAdapter;
  }

  /**
   * Unloads any currently active level, disposing all level-specific geometries,
   * materials, textures, event listeners, and animation loops.
   */
  public unloadCurrentLevel(): void {
    if (!this.activeAdapter) return;
    const prev = this.activeAdapter;
    this.activeAdapter = null;
    this.activeLevelId = null;
    try {
      prev.dispose();
    } finally {
      this.unloadCount++;
    }
  }

  /**
   * Loads the requested campaign level exclusively.
   * Always disposes any previously active level before mounting the next.
   */
  public loadLevel(
    levelId: CampaignLevelId,
    container: HTMLElement,
    callbacks: TCallbacks,
    progression: PermanentPlayerProgression,
    options?: { forceReload?: boolean }
  ): LevelLoadResult<TAdapter> {
    const manifest = getLevelManifest(levelId);

    if (!isLevelImplemented(levelId)) {
      return { ok: false, reason: 'not_implemented', adapter: null, manifest };
    }

    const factory = this.factories.get(levelId);
    if (!factory) {
      return { ok: false, reason: 'missing_loader', adapter: null, manifest };
    }

    // Reuse active instance cleanly when re-entering the same level unless forced reload is requested
    if (
      !options?.forceReload &&
      this.activeAdapter &&
      this.activeLevelId === levelId &&
      this.activeContainer === container
    ) {
      this.activeAdapter.applyPermanentProgression(progression);
      return { ok: true, reason: 'already_active', adapter: this.activeAdapter, manifest };
    }

    if (this.isTransitioning) {
      return { ok: false, reason: 'already_active', adapter: this.activeAdapter, manifest };
    }

    this.isTransitioning = true;
    try {
      // Strictly guarantee only one level is active at any time
      this.unloadCurrentLevel();

      const adapter = factory(manifest);
      adapter.mount(container, callbacks);
      adapter.applyPermanentProgression(progression);

      this.activeAdapter = adapter;
      this.activeLevelId = levelId;
      this.activeContainer = container;
      this.activeCallbacks = callbacks;
      this.loadCount++;

      return { ok: true, adapter, manifest };
    } finally {
      this.isTransitioning = false;
    }
  }

  /** Forces a clean unload -> reload cycle of the current level (useful for stability verification). */
  public reloadCurrentLevel(progression: PermanentPlayerProgression): LevelLoadResult<TAdapter> | null {
    if (!this.activeLevelId || !this.activeContainer || this.activeCallbacks === null) {
      return null;
    }
    return this.loadLevel(
      this.activeLevelId,
      this.activeContainer,
      this.activeCallbacks,
      progression,
      { forceReload: true }
    );
  }

  public dispose(): void {
    this.unloadCurrentLevel();
    this.activeContainer = null;
    this.activeCallbacks = null;
    this.factories.clear();
  }
}
