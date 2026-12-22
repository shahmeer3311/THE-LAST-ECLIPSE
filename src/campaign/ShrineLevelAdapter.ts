import { ShrineWorld, type ShrineWorldCallbacks } from '../world/ShrineWorld';
import type { LevelInstanceAdapter } from './LevelManager';
import type { CampaignLevelId, LevelManifest, PermanentPlayerProgression } from './types';

/**
 * Runtime adapter wrapping the existing Level 1 ShrineWorld so LevelManager can
 * mount, reset, apply permanent progression, and fully dispose Level 1 without
 * altering existing combat, environment, or camera systems.
 */
export class ShrineLevelAdapter implements LevelInstanceAdapter<ShrineWorldCallbacks> {
  public readonly levelId: CampaignLevelId;
  private world: ShrineWorld | null = null;

  constructor(manifest: LevelManifest) {
    this.levelId = manifest.id;
  }

  public mount(container: HTMLElement, callbacks: ShrineWorldCallbacks): void {
    this.dispose();
    this.world = new ShrineWorld(container, callbacks);
  }

  public applyPermanentProgression(progression: PermanentPlayerProgression): void {
    this.world?.applyPermanentProgression(progression);
  }

  public resetEncounter(): void {
    this.world?.restartEncounter();
  }

  public getWorld(): ShrineWorld | null {
    return this.world;
  }

  public dispose(): void {
    if (!this.world) return;
    const prev = this.world;
    this.world = null;
    prev.dispose();
  }
}

export function createShrineLevelAdapter(manifest: LevelManifest): ShrineLevelAdapter {
  return new ShrineLevelAdapter(manifest);
}
