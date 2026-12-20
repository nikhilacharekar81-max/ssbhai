import type { CriticalHitType, LandingTier } from '../game/runnerPhysics';

export type TrackSurface = 'road' | 'roof';

export type GameEvents = {
  JumpStarted: { fastFromSlide: boolean };
  SlideStarted: { inAir: boolean };
  FastFallStarted: Record<string, never>;
  SlideTrail: { surface: TrackSurface };
  LaneChangeStarted: { fromLane: number; toLane: number; dir: -1 | 1 };
  EdgeBounce: { side: -1 | 1 };
  Footstep: { side: 'left' | 'right'; surface: TrackSurface };
  Landed: {
    fromFastFall: boolean;
    ySurface: number;
    surface: TrackSurface;
    impactDipM?: number;
    tier?: LandingTier;
    dustCount?: number;
    thudVolume?: number;
  };
  StumbleTriggered: {
    reason: 'sideswipe' | 'graze';
    pushLane: number;
    impactSide?: -1 | 0 | 1;
    burstKind?: 'diamond' | 'leaf' | 'paper';
  };
  StumbleRecovered: Record<string, never>;
  CrashTriggered: { caughtByInspector: boolean; reason: string; hitType: CriticalHitType };
  HoverboardShieldUsed: { reason: string };
  OnJumpOverVehicle: { worldX: number; worldY: number; worldZ: number };
  OnRollUnderArch: { worldX: number; worldY: number; worldZ: number };
};

type Handler<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Handler<unknown>>>();

  on<K extends keyof GameEvents>(event: K, fn: Handler<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Handler<unknown>);
    return () => set!.delete(fn as Handler<unknown>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Handler<GameEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
