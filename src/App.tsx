import { Component, ErrorInfo, ReactNode, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Coins,
  Crown,
  Flame,
  Gem,
  HeartHandshake,
  KeyRound,
  ListChecks,
  Music,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Settings2,
  Shield,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Trophy,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { LuxuryVaultModal } from './components/LuxuryVaultModal';
import { FlyingCoinHint, FlyingRewardKind, GameEngine, HudSnapshot } from './game/GameEngine';
import { COIN_FLY_HUD_MAX_ACTIVE } from './game/coinLayout';
import { HOVERBOARD_COST, REVIVE_COIN_COST } from './game/MetaStore';
import {
  HEADSTART_COST,
  MAX_SCORE_BOOSTERS_PER_RUN,
  SCORE_BOOSTER_COST,
  VELVET_CRATE_COST,
  defaultLifetimeStats,
} from './game/progression';
import { QualityPreference } from './game/quality';
import {
  MAHARAJA_CRATE_COST,
  MEGA_HEADSTART_COST,
  MISSION_SKIP_COST,
  defaultDailyStreakState,
  defaultWeeklyTokenState,
} from './game/retention';
import { formatLoadPercent } from './game/loadingFlow';
import { getWordLetters } from './game/wordHunt';
import { WEEKEND_MUTATORS, getMutatorById } from './game/modes';
import { APP_LOCALES, t } from './i18n/strings';
import {
  clampJumpHeight,
  clampWorldBend,
  DEFAULT_TUNING,
  GameTuning,
  MAX_GRAVITY_MULT,
  MAX_JUMP_HEIGHT,
  MAX_WORLD_BEND,
  MIN_GRAVITY_MULT,
  MIN_JUMP_HEIGHT,
  MIN_WORLD_BEND,
} from './game/tuning';

const INITIAL_HUD: HudSnapshot = {
  phase: 'intro',
  loadProgress: 0,
  loadLabel: 'Sheru is preparing for run...',
  loadError: null,
  score: 0,
  coins: 0,
  distance: 0,
  speedKmh: 46,
  highScore: 0,
  multiplier: 1,
  baseMultiplier: 1,
  scoreBoosterCountRun: 0,
  runLauncherRemaining: 0,
  magnetRemaining: 0,
  magnetDuration: 10,
  multiplierRemaining: 0,
  multiplierDuration: 12,
  hoverboardRemaining: 0,
  hoverboardDuration: 14,
  jetpackRemaining: 0,
  jetpackDuration: 8,
  sneakersRemaining: 0,
  sneakersDuration: 10,
  wordHuntCollected: [false, false, false, false, false],
  wordHuntWord: 'SHERU',
  wordHuntCompletedCount: 0,
  wordLettersCollectedRun: 0,
  nearMissCount: 0,
  nearMissBannerSeq: 0,
  nearMissLabel: '',
  missionsCompletedRun: 0,
  hoverboards: 3,
  bankCoins: 0,
  vaultKeys: 2,
  headstarts: 1,
  megaHeadstarts: 0,
  scoreBoosters: 1,
  pendingCrates: 0,
  powerupLevels: { jetpack: 0, sneakers: 0, magnet: 0, multiplier: 0 },
  stats: defaultLifetimeStats(),
  achievements: [],
  selectedOutfitId: 'juhu_gold',
  unlockedOutfits: ['juhu_gold'],
  dailyStreak: defaultDailyStreakState(),
  dailyLoginCanClaim: false,
  dailyLoginNextDay: 1,
  weeklyTokens: defaultWeeklyTokenState(),
  revivesUsed: 0,
  canRevive: true,
  reviveIsFree: true,
  reviveCost: REVIVE_COIN_COST,
  reviveKeyCost: 1,
  canReviveWithKey: true,
  canReviveWithCoin: false,
  hoverboardCost: HOVERBOARD_COST,
  headstartCost: HEADSTART_COST,
  megaHeadstartCost: MEGA_HEADSTART_COST,
  missionSkipCost: MISSION_SKIP_COST,
  scoreBoosterCost: SCORE_BOOSTER_COST,
  velvetCrateCost: VELVET_CRATE_COST,
  maharajaCrateCost: MAHARAJA_CRATE_COST,
  missions: [],
  missionSet: 1,
  dangerLevel: 0,
  isStumbling: false,
  districtLabel: 'SHERU MANSION GATES',
  crashReason: '',
  crashHitType: '',
  caughtByInspector: false,
  isNewRecord: false,
  resumeCountdown: 0,
  muted: false,
  musicMuted: false,
  isSoftwareGl: false,
  tutorialActive: false,
  tutorialPrompt: null,
  tutorialCompleted: false,
  calloutSeq: 0,
  calloutLabel: '',
  roofVaultsRun: 0,
  cleanSlidesRun: 0,
  missionToastSeq: 0,
  missionToastLabel: '',
  qualityPreference: 'auto',
  resolvedQuality: 'high',
  sandboxMode: false,
  highContrast: false,
  locale: 'en',
  mutatorId: 'none',
  lavaHeatRatio: 0,
  botRaceEnabled: false,
  botRaceProgress: 0,
  botRaceRivalProgress: 0,
  botRaceOutcome: 'racing',
  botRaceName: 'RAJA BLING',
  photoMode: false,
};

interface MilestoneState {
  id: number;
  title: string;
  subtitle: string;
}

interface FlyingCoinDom {
  id: number;
  startX: number;
  startY: number;
  tx: number;
  ty: number;
  kind: FlyingRewardKind;
  label?: string;
}

const globalCounters = globalThis as typeof globalThis & {
  __sheruDomCoinSeq?: number;
  __sheruDomMilestoneSeq?: number;
};

function nextDomFlyingCoinId(): number {
  globalCounters.__sheruDomCoinSeq = (globalCounters.__sheruDomCoinSeq ?? 0) + 1;
  return globalCounters.__sheruDomCoinSeq;
}

function nextDomMilestoneId(): number {
  globalCounters.__sheruDomMilestoneSeq = (globalCounters.__sheruDomMilestoneSeq ?? 0) + 1;
  return globalCounters.__sheruDomMilestoneSeq;
}

export class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: '#090510',
            color: '#fff',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            textAlign: 'center',
            gap: '12px',
          }}
        >
          <h2 className="font-luxury gold-text" style={{ margin: 0 }}>
            SHERU BHAI
          </h2>
          <p style={{ margin: 0, color: '#e6d8b5', maxWidth: '420px', fontSize: '0.9rem' }}>
            3D view encountered an error ({this.state.message}).
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="play-cta"
            style={{ border: 'none', borderRadius: '999px', padding: '10px 26px', fontWeight: 900, cursor: 'pointer' }}
          >
            RELOAD GAME
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      <AppContent />
    </AppErrorBoundary>
  );
}

function AppContent() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const coinTargetRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [initError, setInitError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [musicMuted, setMusicMuted] = useState(false);
  const [showTuning, setShowTuning] = useState(false);
  const [showVault, setShowVault] = useState(false);
  const [showMissions, setShowMissions] = useState(false);
  const [showModes, setShowModes] = useState(false);
  const [photoAngle, setPhotoAngle] = useState(28);
  const [photoZoom, setPhotoZoom] = useState(4.6);
  const [tuning, setTuning] = useState<GameTuning>({ ...DEFAULT_TUNING });
  const [milestoneQueue, setMilestoneQueue] = useState<MilestoneState[]>([]);
  const [flyingCoins, setFlyingCoins] = useState<FlyingCoinDom[]>([]);
  const [nearMissVisible, setNearMissVisible] = useState(false);
  const [calloutVisible, setCalloutVisible] = useState(false);
  const [missionToastVisible, setMissionToastVisible] = useState(false);
  const [animatedScore, setAnimatedScore] = useState(0);
  const [animatedCoins, setAnimatedCoins] = useState(0);

  const milestone = milestoneQueue[0] ?? null;

  useEffect(() => {
    if (!milestone) return;
    const t = window.setTimeout(() => {
      setMilestoneQueue((prev) => prev.slice(1));
    }, 2400);
    return () => window.clearTimeout(t);
  }, [milestone]);

  useEffect(() => {
    if (hud.phase !== 'playing' || hud.nearMissBannerSeq <= 0) {
      setNearMissVisible(false);
      return;
    }
    setNearMissVisible(true);
    const t = window.setTimeout(() => setNearMissVisible(false), 1050);
    return () => window.clearTimeout(t);
  }, [hud.nearMissBannerSeq, hud.phase]);

  useEffect(() => {
    if (hud.phase !== 'playing' || hud.calloutSeq <= 0) {
      setCalloutVisible(false);
      return;
    }
    setCalloutVisible(true);
    const t = window.setTimeout(() => setCalloutVisible(false), 1150);
    return () => window.clearTimeout(t);
  }, [hud.calloutSeq, hud.phase]);

  useEffect(() => {
    if (hud.missionToastSeq <= 0) {
      setMissionToastVisible(false);
      return;
    }
    setMissionToastVisible(true);
    const t = window.setTimeout(() => setMissionToastVisible(false), 2600);
    return () => window.clearTimeout(t);
  }, [hud.missionToastSeq]);

  useEffect(() => {
    if (hud.phase !== 'gameover') {
      setAnimatedScore(hud.score);
      setAnimatedCoins(hud.coins);
      return;
    }
    let raf = 0;
    const startMs = performance.now();
    const durationMs = 480;
    const targetScore = hud.score;
    const targetCoins = hud.coins;
    const step = (now: number) => {
      const t = Math.min(1, (now - startMs) / durationMs);
      const ease = 1 - Math.pow(1 - t, 3);
      setAnimatedScore(Math.round(targetScore * ease));
      setAnimatedCoins(Math.round(targetCoins * ease));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [hud.phase, hud.score, hud.coins]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let active = true;
    const coinTimers = new Set<number>();

    let engine: GameEngine | null = null;
    try {
      engine = new GameEngine(host, {
        onHudUpdate: (snap) => {
          if (active) setHud(snap);
        },
        onMilestone: (title, subtitle) => {
          if (!active) return;
          const id = nextDomMilestoneId();
          setMilestoneQueue((prev) => [...prev.slice(-3), { id, title, subtitle }]);
        },
        onFlyingCoin: (hint: FlyingCoinHint) => {
          if (!active) return;
          const kind: FlyingRewardKind = hint.kind ?? 'coin';
          const target = coinTargetRef.current?.getBoundingClientRect();
          const destX =
            kind === 'letter'
              ? 120
              : kind === 'token' || kind === 'crate'
                ? window.innerWidth * 0.5
                : target
                  ? target.left + target.width * 0.5
                  : window.innerWidth - 70;
          const destY =
            kind === 'letter'
              ? 64
              : kind === 'token' || kind === 'crate'
                ? 36
                : target
                  ? target.top + target.height * 0.5
                  : 32;
          const id = nextDomFlyingCoinId();
          const item: FlyingCoinDom = {
            id,
            startX: hint.x,
            startY: hint.y,
            tx: destX - hint.x,
            ty: destY - hint.y,
            kind,
            label: hint.label,
          };
          setFlyingCoins((prev) => [
            ...prev.filter((c) => c.id !== id).slice(-(COIN_FLY_HUD_MAX_ACTIVE - 1)),
            item,
          ]);
          const timerId = window.setTimeout(() => {
            coinTimers.delete(timerId);
            if (active) {
              setFlyingCoins((prev) => prev.filter((c) => c.id !== id));
            }
          }, 580);
          coinTimers.add(timerId);
        },
      });
      engineRef.current = engine;
      setTuning({ ...engine.tuning });
      setMuted(engine.audio.isMuted());
      setMusicMuted(engine.audio.isMusicMuted());
      setInitError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WebGL initialization failed';
      console.error('[GameEngine init]', err);
      setInitError(msg);
    }

    return () => {
      active = false;
      for (const timerId of coinTimers) {
        window.clearTimeout(timerId);
      }
      coinTimers.clear();
      setFlyingCoins([]);
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    document.body.dataset.state = hud.phase === 'intro' ? 'title' : hud.phase;
    // Auto-close Settings/Missions drawer on run start, pause, revive, or gameover transitions
    setShowTuning(false);
    setShowMissions(false);
  }, [hud.phase]);

  // Global Escape / P hotkeys for Pause, Resume, and modal dismissal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.repeat) return;
      if (e.code === 'Escape') {
        if (showVault) {
          e.preventDefault();
          setShowVault(false);
          return;
        }
        if (showMissions) {
          e.preventDefault();
          setShowMissions(false);
          return;
        }
        if (showTuning) {
          e.preventDefault();
          setShowTuning(false);
          return;
        }
        if (showModes) {
          e.preventDefault();
          setShowModes(false);
          return;
        }
        if (hud.photoMode) {
          e.preventDefault();
          engineRef.current?.setPhotoMode(false);
          return;
        }
        if (hud.phase === 'playing' || hud.phase === 'paused') {
          e.preventDefault();
          engineRef.current?.togglePause();
        }
      } else if (e.code === 'KeyP') {
        if (showVault || showMissions || showTuning || showModes || hud.photoMode) return;
        if (hud.phase === 'playing' || hud.phase === 'paused') {
          e.preventDefault();
          engineRef.current?.togglePause();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.phase, hud.photoMode, showVault, showMissions, showTuning, showModes]);

  // Sync mute toggles with MetaStore-backed HudSnapshot
  useEffect(() => {
    setMuted(hud.muted);
    setMusicMuted(hud.musicMuted);
  }, [hud.muted, hud.musicMuted]);

  // Keep tuning checkboxes synced when quality tier switches bloom/shadows
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setTuning((prev) =>
      prev.bloomEnabled === engine.tuning.bloomEnabled &&
      prev.shadowsEnabled === engine.tuning.shadowsEnabled &&
      prev.qualityTier === engine.tuning.qualityTier
        ? prev
        : { ...engine.tuning },
    );
  }, [hud.qualityPreference, hud.resolvedQuality]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (engineRef.current) {
      engineRef.current.setMuted(next);
    }
  };

  const toggleMusicMute = () => {
    const next = !musicMuted;
    setMusicMuted(next);
    if (engineRef.current) {
      engineRef.current.setMusicMuted(next);
    }
  };

  const updateTune = <K extends keyof GameTuning>(key: K, val: GameTuning[K]) => {
    const cleanVal =
      key === 'jumpHeight' && typeof val === 'number'
        ? (clampJumpHeight(val) as GameTuning[K])
        : key === 'worldBendY' && typeof val === 'number'
          ? (clampWorldBend(val, DEFAULT_TUNING.worldBendY) as GameTuning[K])
          : key === 'worldBendX' && typeof val === 'number'
            ? (clampWorldBend(val, DEFAULT_TUNING.worldBendX) as GameTuning[K])
            : val;
    setTuning((prev) => {
      const next = { ...prev, [key]: cleanVal };
      engineRef.current?.updateTuning({ [key]: cleanVal });
      return next;
    });
  };

  const toggleSandboxMode = (enabled: boolean) => {
    engineRef.current?.setSandboxMode(enabled);
    setHud((prev) => ({ ...prev, sandboxMode: enabled }));
    if (!enabled) {
      setTuning((prev) => ({
        ...prev,
        minSpeed: DEFAULT_TUNING.minSpeed,
        maxSpeed: DEFAULT_TUNING.maxSpeed,
        jumpHeight: DEFAULT_TUNING.jumpHeight,
        jumpGravityMultNormal: DEFAULT_TUNING.jumpGravityMultNormal,
      }));
    }
  };

  const resetCurve = () => {
    setTuning((prev) => {
      const next = {
        ...prev,
        worldBendY: DEFAULT_TUNING.worldBendY,
        worldBendX: DEFAULT_TUNING.worldBendX,
      };
      engineRef.current?.updateTuning({
        worldBendY: DEFAULT_TUNING.worldBendY,
        worldBendX: DEFAULT_TUNING.worldBendX,
      });
      return next;
    });
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* Three.js Canvas Mount */}
      <div
        ref={canvasHostRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />

      {initError && (
        <div
          data-ui-interactive="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'radial-gradient(circle at 50% 35%, #2a123e 0%, #090510 75%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            textAlign: 'center',
            zIndex: 60,
            gap: '12px',
          }}
        >
          <h2 className="font-luxury gold-text" style={{ margin: 0, fontSize: '1.8rem' }}>
            SHERU BHAI
          </h2>
          <p style={{ margin: 0, color: '#e6d8b5', maxWidth: '420px', fontSize: '0.9rem' }}>
            3D WebGL view could not start ({initError}). Please reload or enable hardware acceleration.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="play-cta"
            style={{ border: 'none', borderRadius: '999px', padding: '11px 28px', fontWeight: 900, cursor: 'pointer' }}
          >
            RELOAD PREVIEW
          </button>
        </div>
      )}

      {/* Tax Inspector Danger Red Edge Vignette */}
      {hud.phase === 'playing' && hud.dangerLevel > 0.05 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            boxShadow: `inset 0 0 ${Math.round(95 * hud.dangerLevel)}px rgba(235, 25, 55, ${0.65 * hud.dangerLevel})`,
            transition: 'box-shadow 0.08s linear',
          }}
        />
      )}

      {/* Flying HUD Rewards -> Coins, Keys, Letters, Lotus Tokens, Crates */}
      {flyingCoins.map((c) => {
        const isSpecial = c.kind !== 'coin';
        const bg =
          c.kind === 'token'
            ? 'radial-gradient(circle at 35% 35%, #ffc7ee, #ff58c2 65%, #9e0e6e)'
            : c.kind === 'letter'
              ? 'radial-gradient(circle at 35% 35%, #d6f9ff, #42d4ff 68%, #0e6f9e)'
              : c.kind === 'crate'
                ? 'radial-gradient(circle at 35% 35%, #fff6c2, #ffbb2e 65%, #9c4b00)'
                : c.kind === 'key'
                  ? 'radial-gradient(circle at 35% 35%, #e8ffff, #8cf2ff 65%, #1c7794)'
                  : 'radial-gradient(circle at 35% 35%, #fff6b3, #f5b932 65%, #9d6300)';
        const text =
          c.kind === 'letter'
            ? c.label ?? '★'
            : c.kind === 'token'
              ? '✿'
              : c.kind === 'crate'
                ? '♛'
                : c.kind === 'key'
                  ? '🔑'
                  : '₹';
        return (
          <div
            key={`reward-${c.id}`}
            className="flying-coin"
            style={
              {
                left: `${c.startX - (isSpecial ? 14 : 10)}px`,
                top: `${c.startY - (isSpecial ? 14 : 10)}px`,
                width: isSpecial ? '28px' : '20px',
                height: isSpecial ? '28px' : '20px',
                borderRadius: c.kind === 'letter' || c.kind === 'crate' ? '8px' : '999px',
                background: bg,
                border: isSpecial ? '2px solid #ffffff' : '1.5px solid #fff3b0',
                color: c.kind === 'token' ? '#ffffff' : '#261400',
                fontSize: isSpecial ? '13px' : '11px',
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: isSpecial ? '0 0 14px rgba(255,213,97,0.75)' : undefined,
                willChange: 'transform, opacity',
                '--tx': `${c.tx}px`,
                '--ty': `${c.ty}px`,
              } as React.CSSProperties
            }
          >
            {text}
          </div>
        );
      })}

      {/* PREPARING RUN OVERLAY (shown after clicking Run from Audit until assets & shaders reach 100%) */}
      {hud.phase === 'loading' && (
        <div
          data-ui-interactive="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'radial-gradient(circle at 50% 35%, #2a123e 0%, #090510 75%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            zIndex: 50,
          }}
        >
          <img
            src="./textures/ghop_card.png"
            alt="GHOP GHOP Card"
            style={{
              width: 'min(270px, 72vw)',
              borderRadius: '14px',
              marginBottom: '22px',
              boxShadow: '0 16px 40px rgba(246, 196, 69, 0.35)',
            }}
          />
          <h1 className="font-luxury gold-text" style={{ fontSize: 'clamp(1.6rem, 4vw, 2.5rem)', margin: '0 0 6px' }}>
            SHERU BHAI
          </h1>
          <div
            style={{
              color: '#8cf2ff',
              fontSize: '0.78rem',
              fontWeight: 900,
              letterSpacing: '0.14em',
              marginBottom: '8px',
            }}
          >
            SHERU IS PREPARING FOR RUN
          </div>
          <p style={{ color: '#e5d4a6', margin: '0 0 14px', fontSize: '0.92rem', opacity: 0.92, textAlign: 'center' }}>
            {hud.loadError ?? hud.loadLabel}
          </p>
          <div
            role="progressbar"
            aria-label="Preparing run"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={formatLoadPercent(hud.loadProgress)}
            style={{
              width: 'min(320px, 80vw)',
              height: '12px',
              borderRadius: '999px',
              background: 'rgba(255,255,255,0.12)',
              overflow: 'hidden',
              border: '1px solid rgba(246,196,69,0.45)',
            }}
          >
            <div
              className="gold-shimmer-bar"
              style={{
                width: `${formatLoadPercent(hud.loadProgress)}%`,
                height: '100%',
                transition: 'width 0.22s ease',
              }}
            />
          </div>
          <div
            style={{
              marginTop: '8px',
              fontSize: '0.78rem',
              fontWeight: 800,
              color: '#ffd561',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {formatLoadPercent(hud.loadProgress)}%
          </div>
          {hud.loadError && (
            <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
              <button
                type="button"
                onClick={() => engineRef.current?.retryPrepare()}
                className="play-cta"
                style={{ border: 'none', borderRadius: '999px', padding: '10px 24px', fontWeight: 900, cursor: 'pointer' }}
              >
                RETRY
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.backToMansion()}
                style={{ ...secondaryBtnStyle, padding: '10px 18px', borderRadius: '999px' }}
              >
                BACK
              </button>
            </div>
          )}
        </div>
      )}

      {/* TOP HUD BAR (Intro / Playing / Paused) */}
      {hud.phase !== 'loading' && (
        <div className="top-hud-bar">
          {/* Left Utility Controls */}
          <div style={{ display: 'flex', gap: '6px', pointerEvents: 'auto', order: 1 }} data-ui-interactive="true">
            {hud.phase === 'playing' && (
              <button
                onClick={() => engineRef.current?.pause()}
                title="Pause"
                aria-label="Pause"
                className="gold-card-panel hud-icon-btn"
              >
                <Pause size={17} color="#ffd561" />
              </button>
            )}
            <button
              onClick={toggleMute}
              title={muted ? 'Unmute All' : 'Mute All'}
              aria-label={muted ? 'Unmute All' : 'Mute All'}
              className="gold-card-panel hud-icon-btn"
            >
              {muted ? <VolumeX size={17} color="#ff8599" /> : <Volume2 size={17} color="#ffd561" />}
            </button>
            <button
              onClick={toggleMusicMute}
              title={musicMuted ? 'Unmute Music' : 'Mute Music'}
              aria-label={musicMuted ? 'Unmute Music' : 'Mute Music'}
              className="gold-card-panel hud-icon-btn"
            >
              <Music size={17} color={musicMuted || muted ? '#ff8599' : '#ffd561'} />
            </button>
            <button
              onClick={() => setShowTuning((v) => !v)}
              title="Settings & Live Physics Tuning"
              aria-label="Settings"
              className="gold-card-panel hud-icon-btn"
            >
              <Settings2 size={17} color="#8cf2ff" />
            </button>
          </div>

          {/* Center District & S-H-E-R-U Word Hunt Strip */}
          {hud.phase === 'playing' && (
            <div
              className="top-hud-district"
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px' }}
            >
              <div
                className="diamond-pill"
                style={{
                  padding: '5px 12px',
                  borderRadius: '999px',
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  letterSpacing: '0.09em',
                  color: '#d9fbff',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap',
                }}
              >
                <Gem size={12} color="#8cf2ff" />
                {hud.districtLabel}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: 'rgba(10, 6, 18, 0.72)',
                  border: '1px solid rgba(246, 196, 69, 0.36)',
                  padding: '3px 7px',
                  borderRadius: '999px',
                }}
                aria-label={`${hud.wordHuntWord} Daily Word Hunt Progress`}
              >
                {getWordLetters(hud.wordHuntWord).map((letter, idx) => {
                  const got = Boolean(hud.wordHuntCollected[idx]);
                  return (
                    <span
                      key={`letter-${idx}-${letter}`}
                      style={{
                        width: '18px',
                        height: '18px',
                        borderRadius: '5px',
                        fontSize: '0.66rem',
                        fontWeight: 900,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: got
                          ? 'linear-gradient(180deg, #fff1a6, #f5b932)'
                          : 'rgba(255,255,255,0.08)',
                        color: got ? '#261400' : 'rgba(255, 240, 200, 0.45)',
                        border: got ? '1px solid #fff7cc' : '1px solid rgba(255,255,255,0.12)',
                        boxShadow: got ? '0 0 8px rgba(255, 213, 97, 0.65)' : 'none',
                      }}
                    >
                      {letter}
                    </span>
                  );
                })}
                {hud.wordHuntCompletedCount > 0 && (
                  <span style={{ fontSize: '0.64rem', fontWeight: 900, color: '#8cf2ff', marginLeft: '2px' }}>
                    ×{hud.wordHuntCompletedCount}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Right Billionaire Net Worth + Coins */}
          <div className="top-hud-score" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
            <div
              ref={coinTargetRef}
              className="gold-card-panel"
              style={{
                padding: '6px 11px',
                borderRadius: '14px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                whiteSpace: 'nowrap',
              }}
            >
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '0.58rem', letterSpacing: '0.11em', color: '#e0c688', fontWeight: 700 }}>
                  NET WORTH {hud.multiplier > 1 ? `(${hud.multiplier}×)` : ''}
                </div>
                <div className="gold-text" style={{ fontSize: '1.12rem', fontWeight: 900, lineHeight: 1.05 }}>
                  ₹ {hud.score.toLocaleString('en-IN')} Cr
                </div>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: 'rgba(246, 196, 69, 0.16)',
                  padding: '4px 8px',
                  borderRadius: '999px',
                  border: '1px solid rgba(246, 196, 69, 0.45)',
                }}
              >
                <Coins size={14} color="#ffd561" />
                <span style={{ fontWeight: 800, fontSize: '0.85rem', color: '#fff3c4' }}>{hud.coins}</span>
              </div>
            </div>

            {hud.phase === 'playing' && (
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'rgba(255,244,210,0.8)', paddingRight: '4px' }}>
                {hud.distance} m • {hud.speedKmh} km/h
              </div>
            )}
          </div>
        </div>
      )}

      {/* ACTIVE POWER-UPS & HOVERBOARD SHIELD BUTTON (Left column) */}
      {hud.phase === 'playing' && (
        <div
          className="left-powerups"
          style={{
            position: 'absolute',
            left: '14px',
            top: '76px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            pointerEvents: 'none',
            zIndex: 20,
          }}
        >
          {hud.hoverboardRemaining <= 0 && (
            <button
              data-ui-interactive="true"
              onClick={() => engineRef.current?.activateHoverboard()}
              disabled={hud.hoverboards <= 0}
              className="gold-card-panel"
              title="Activate 24K Hoverboard Shield (Double-Tap or Press H)"
              style={{
                pointerEvents: 'auto',
                cursor: hud.hoverboards > 0 ? 'pointer' : 'not-allowed',
                opacity: hud.hoverboards > 0 ? 1 : 0.48,
                padding: '7px 11px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                color: '#ffe89c',
                fontSize: '0.72rem',
                fontWeight: 900,
                width: 'fit-content',
              }}
            >
              <Shield size={15} color="#8cf2ff" />
              SHIELD ({hud.hoverboards})
            </button>
          )}

          {hud.runLauncherRemaining > 0 && hud.headstarts > 0 && hud.jetpackRemaining <= 0 && (
            <button
              data-ui-interactive="true"
              onClick={() => engineRef.current?.activateHeadstart()}
              className="diamond-pill"
              title="Launch 220m VIP Headstart (Press B)"
              style={{
                pointerEvents: 'auto',
                cursor: 'pointer',
                padding: '7px 11px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                color: '#d8fbff',
                fontSize: '0.72rem',
                fontWeight: 900,
                width: 'fit-content',
              }}
            >
              <Rocket size={15} color="#ffd561" />
              HEADSTART ({hud.headstarts}) [B]
            </button>
          )}

          {hud.runLauncherRemaining > 0 && hud.megaHeadstarts > 0 && hud.jetpackRemaining <= 0 && (
            <button
              data-ui-interactive="true"
              onClick={() => engineRef.current?.activateMegaHeadstart()}
              className="gold-card-panel"
              title="Launch 450m Mega Headstart"
              style={{
                pointerEvents: 'auto',
                cursor: 'pointer',
                padding: '7px 11px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                color: '#ffe89c',
                fontSize: '0.72rem',
                fontWeight: 900,
                width: 'fit-content',
                border: '1.5px solid #ffd561',
              }}
            >
              <Crown size={15} color="#ffd561" />
              MEGA 450m ({hud.megaHeadstarts})
            </button>
          )}

          {hud.runLauncherRemaining > 0 &&
            hud.scoreBoosters > 0 &&
            hud.scoreBoosterCountRun < MAX_SCORE_BOOSTERS_PER_RUN && (
              <button
                data-ui-interactive="true"
                onClick={() => engineRef.current?.activateScoreBooster()}
                className="gold-card-panel"
                title="Activate +5× Run Score Booster (Press V)"
                style={{
                  pointerEvents: 'auto',
                  cursor: 'pointer',
                  padding: '7px 11px',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  color: '#ffe89c',
                  fontSize: '0.72rem',
                  fontWeight: 900,
                  width: 'fit-content',
                }}
              >
                <TrendingUp size={15} color="#ffd561" />
                +5× BOOSTER ({hud.scoreBoosters}) [V]
              </button>
            )}

          {hud.hoverboardRemaining > 0 && (
            <div
              className="gold-card-panel"
              style={{
                padding: '6px 10px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '175px',
              }}
            >
              <Shield size={18} color="#ffd561" />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 900, color: '#ffd561' }}>24K HOVERBOARD</div>
                <div style={{ height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.16)', marginTop: '4px' }}>
                  <div
                    style={{
                      width: `${(hud.hoverboardRemaining / hud.hoverboardDuration) * 100}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: '#ffd561',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {hud.magnetRemaining > 0 && (
            <div
              className="gold-card-panel"
              style={{
                padding: '6px 10px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '175px',
              }}
            >
              <img src="./textures/ghop_card.png" alt="Magnet Card" style={{ width: '44px', borderRadius: '4px' }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 900, color: '#ffd561' }}>GHOP MAGNET</div>
                <div style={{ height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.16)', marginTop: '4px' }}>
                  <div
                    style={{
                      width: `${(hud.magnetRemaining / hud.magnetDuration) * 100}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: '#8cf2ff',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {hud.multiplierRemaining > 0 && (
            <div
              className="diamond-pill"
              style={{
                padding: '6px 10px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '175px',
              }}
            >
              <Gem size={20} color="#8cf2ff" />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 900, color: '#d8fbff' }}>2× BILLIONAIRE</div>
                <div style={{ height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.16)', marginTop: '4px' }}>
                  <div
                    style={{
                      width: `${(hud.multiplierRemaining / hud.multiplierDuration) * 100}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: '#ffd561',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {hud.jetpackRemaining > 0 && (
            <div
              className="gold-card-panel"
              style={{
                padding: '6px 10px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '175px',
              }}
            >
              <Flame size={18} color="#ffd561" />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 900, color: '#ffd561' }}>24K JETPACK</div>
                <div style={{ height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.16)', marginTop: '4px' }}>
                  <div
                    style={{
                      width: `${(hud.jetpackRemaining / hud.jetpackDuration) * 100}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: 'linear-gradient(90deg, #ffd561, #8cf2ff)',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {hud.sneakersRemaining > 0 && (
            <div
              className="gold-card-panel"
              style={{
                padding: '6px 10px',
                borderRadius: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '175px',
              }}
            >
              <Zap size={18} color="#ffd561" />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 900, color: '#ffe89c' }}>GOLD SNEAKERS</div>
                <div style={{ height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.16)', marginTop: '4px' }}>
                  <div
                    style={{
                      width: `${(hud.sneakersRemaining / hud.sneakersDuration) * 100}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: '#ffd561',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {hud.dangerLevel > 0.25 && (
            <div
              style={{
                background: 'rgba(180, 15, 40, 0.88)',
                border: '1.5px solid #ff8c9e',
                borderRadius: '10px',
                padding: '6px 10px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.72rem',
                fontWeight: 900,
              }}
            >
              <ShieldAlert size={16} color="#fff" />
              TAX INSPECTOR RIGHT BEHIND YOU!
            </div>
          )}
        </div>
      )}

      {/* NEAR MISS TRANSIENT BADGE */}
      {hud.phase === 'playing' && (hud.botRaceEnabled || hud.mutatorId === 'floor_is_lava') && (
        <div
          style={{
            position: 'absolute',
            top: 'max(66px, calc(env(safe-area-inset-top) + 58px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 18,
            pointerEvents: 'none',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '5px',
          }}
        >
          {hud.botRaceEnabled && (
            <div
              className="gold-card-panel"
              style={{
                padding: '5px 12px',
                borderRadius: '999px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.68rem',
                fontWeight: 900,
                color: '#d8fbff',
                width: 'min(260px, 84vw)',
              }}
            >
              <span style={{ whiteSpace: 'nowrap', color: '#ffd561' }}>{t('botRaceLabel', hud.locale)}</span>
              <div style={{ flex: 1, height: '7px', borderRadius: '999px', background: 'rgba(255,255,255,0.14)', position: 'relative' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: `${Math.min(100, hud.botRaceRivalProgress * 100)}%`,
                    top: '-3px',
                    width: '12px',
                    height: '12px',
                    borderRadius: '999px',
                    background: '#00e5ff',
                    transform: 'translateX(-50%)',
                    boxShadow: '0 0 8px #00e5ff',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: `${Math.min(100, hud.botRaceProgress * 100)}%`,
                    top: '-3px',
                    width: '12px',
                    height: '12px',
                    borderRadius: '999px',
                    background: '#ffd561',
                    transform: 'translateX(-50%)',
                    boxShadow: '0 0 8px #ffd561',
                  }}
                />
              </div>
              <span style={{ whiteSpace: 'nowrap', fontSize: '0.64rem', color: hud.botRaceOutcome === 'won' ? '#7dffb2' : '#ffe89c' }}>
                {hud.botRaceOutcome === 'won' ? 'WIN!' : hud.botRaceOutcome === 'lost' ? 'DONE' : '400m'}
              </span>
            </div>
          )}
          {hud.mutatorId === 'floor_is_lava' && (
            <div
              style={{
                padding: '4px 10px',
                borderRadius: '999px',
                background: 'rgba(30, 8, 8, 0.8)',
                border: '1px solid rgba(255, 118, 48, 0.55)',
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                fontSize: '0.66rem',
                fontWeight: 900,
                color: '#ffb673',
                width: 'min(200px, 72vw)',
              }}
            >
              <Flame size={13} color="#ff7a29" />
              <span>{t('lavaWarning', hud.locale)}</span>
              <div style={{ flex: 1, height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, Math.round(hud.lavaHeatRatio * 100))}%`,
                    height: '100%',
                    background: hud.lavaHeatRatio > 0.7 ? '#ff3b30' : '#ff9e2c',
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {hud.phase === 'playing' && nearMissVisible && (
        <div
          key={`nearmiss-${hud.nearMissBannerSeq}`}
          className="diamond-pill"
          style={{
            position: 'absolute',
            top: '86px',
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '4px 12px',
            borderRadius: '999px',
            fontSize: '0.72rem',
            fontWeight: 900,
            letterSpacing: '0.08em',
            color: '#fff3c4',
            pointerEvents: 'none',
            zIndex: 28,
            whiteSpace: 'nowrap',
          }}
        >
          NEAR MISS • {hud.nearMissLabel || 'NICE DODGE!'} +{40 * hud.multiplier}
        </div>
      )}

      {/* SUBTLE SKILL CALLOUT (+25 ROOF VAULT / +25 CLEAN SLIDE / TRY AGAIN!) */}
      {hud.phase === 'playing' && calloutVisible && hud.calloutLabel && (
        <div
          key={`callout-${hud.calloutSeq}`}
          className="callout-pop diamond-pill"
          style={{
            position: 'absolute',
            top: '122px',
            left: '50%',
            padding: '4px 14px',
            borderRadius: '999px',
            fontSize: '0.74rem',
            fontWeight: 900,
            letterSpacing: '0.09em',
            color: hud.calloutLabel === 'TRY AGAIN!' ? '#ffd0a6' : '#ffe89c',
            pointerEvents: 'none',
            zIndex: 29,
            whiteSpace: 'nowrap',
          }}
        >
          {hud.calloutLabel}
        </div>
      )}

      {/* IN-RUN MISSION COMPLETION TOAST */}
      {missionToastVisible && hud.missionToastLabel && (
        <div
          key={`mission-toast-${hud.missionToastSeq}`}
          className="mission-toast gold-card-panel"
          style={{
            position: 'absolute',
            top: 'max(66px, calc(env(safe-area-inset-top) + 54px))',
            right: 'max(14px, env(safe-area-inset-right))',
            padding: '8px 14px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            pointerEvents: 'none',
            zIndex: 43,
            maxWidth: 'min(260px, 78vw)',
          }}
        >
          <Trophy size={16} color="#ffd561" style={{ flexShrink: 0 }} />
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#fff3c4', lineHeight: 1.2 }}>
            <div style={{ color: '#8cf2ff', fontSize: '0.62rem', letterSpacing: '0.1em' }}>MISSION COMPLETE</div>
            <div>{hud.missionToastLabel}</div>
          </div>
        </div>
      )}

      {/* FIRST-RUN INTERACTIVE TUTORIAL PROMPT — compact low bar clearing Sheru's feet */}
      {hud.phase === 'playing' && hud.resumeCountdown === 0 && hud.tutorialActive && hud.tutorialPrompt && (
        <div
          data-ui-interactive="true"
          style={{
            position: 'absolute',
            bottom: 'max(12px, env(safe-area-inset-bottom))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 35,
            display: 'flex',
            justifyContent: 'center',
            width: 'min(420px, 94vw)',
            pointerEvents: 'none',
          }}
        >
          <div
            className="gold-card-panel"
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: '14px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              pointerEvents: 'auto',
            }}
          >
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: 'rgba(246, 196, 69, 0.14)',
                border: '1px solid rgba(246, 196, 69, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffd561',
                flexShrink: 0,
              }}
            >
              {hud.tutorialPrompt.arrow === 'left' && <ArrowLeft size={20} />}
              {hud.tutorialPrompt.arrow === 'right' && <ArrowRight size={20} />}
              {hud.tutorialPrompt.arrow === 'up' && <ArrowUp size={20} />}
              {hud.tutorialPrompt.arrow === 'down' && <ArrowDown size={20} />}
              {hud.tutorialPrompt.arrow === 'shield' && <Shield size={20} />}
            </div>
            <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.60rem', fontWeight: 900, letterSpacing: '0.12em', color: '#8cf2ff' }}>
                  STEP {hud.tutorialPrompt.stepNumber}/{hud.tutorialPrompt.totalSteps}
                </span>
                <span
                  className="font-luxury gold-text"
                  style={{ fontSize: '0.88rem', fontWeight: 900, letterSpacing: '0.06em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                >
                  {hud.tutorialPrompt.title}
                </span>
              </div>
              <div style={{ fontSize: '0.72rem', color: '#e6d8b5', marginTop: '1px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {hud.tutorialPrompt.subtitle}
              </div>
            </div>
            <button
              type="button"
              onClick={() => engineRef.current?.skipTutorial()}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(255,255,255,0.22)',
                borderRadius: '999px',
                color: '#d8fbff',
                fontSize: '0.64rem',
                fontWeight: 800,
                padding: '5px 10px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              SKIP
            </button>
          </div>
        </div>
      )}

      {/* 3-2-1 RESUME COUNTDOWN OVERLAY */}
      {hud.phase === 'playing' && hud.resumeCountdown > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(7, 4, 14, 0.34)',
            pointerEvents: 'none',
            zIndex: 38,
          }}
        >
          <div
            key={`countdown-${hud.resumeCountdown}`}
            className="countdown-pop font-luxury gold-text"
            style={{ fontSize: 'clamp(4.2rem, 15vw, 7rem)', fontWeight: 900, lineHeight: 1 }}
          >
            {hud.resumeCountdown}
          </div>
        </div>
      )}

      {/* MEME MILESTONE POPUP */}
      {milestone && (
        <div
          key={`milestone-${milestone.id}`}
          className="milestone-banner gold-card-panel"
          style={{
            position: 'absolute',
            top: 'clamp(190px, 26%, 240px)',
            left: '50%',
            padding: '10px 22px',
            borderRadius: '16px',
            textAlign: 'center',
            pointerEvents: 'none',
            zIndex: 30,
            minWidth: '250px',
          }}
        >
          <div className="gold-text font-luxury" style={{ fontSize: '1.15rem', fontWeight: 900 }}>
            {milestone.title}
          </div>
          <div style={{ fontSize: '0.78rem', color: '#d9faff', fontWeight: 600 }}>{milestone.subtitle}</div>
        </div>
      )}

      {/* START / INTRO OVERLAY */}
      {hud.phase === 'intro' && (
        <div className="intro-overlay">
          <div style={{ textAlign: 'center', maxWidth: '520px', marginTop: '4px' }}>
            <div
              className="diamond-pill"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 14px',
                borderRadius: '999px',
                fontSize: '0.72rem',
                fontWeight: 800,
                letterSpacing: '0.14em',
                color: '#aaf6ff',
                marginBottom: '8px',
              }}
            >
              <Crown size={14} color="#ffd561" /> MUMBAI ULTRA-LUXURY EDITION
            </div>
            <h1
              className="font-luxury gold-text"
              style={{
                fontSize: 'clamp(2.1rem, 6.2vw, 3.6rem)',
                fontWeight: 900,
                margin: 0,
                lineHeight: 1.02,
              }}
            >
              SHERU BHAI
            </h1>
            <div style={{ fontWeight: 800, letterSpacing: '0.18em', fontSize: '0.88rem', color: '#ffeab0', marginTop: '4px' }}>
              {t('brandSubtitle', hud.locale)}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
              pointerEvents: 'auto',
            }}
            data-ui-interactive="true"
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px' }}>
              {hud.highScore > 0 && (
                <div
                  className="gold-card-panel"
                  style={{ padding: '6px 14px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 800, color: '#ffe49e' }}
                >
                  BEST: ₹ {hud.highScore.toLocaleString('en-IN')} Cr
                </div>
              )}
              <div
                className="diamond-pill"
                style={{ padding: '6px 14px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 800, color: '#d8fbff' }}
              >
                BANK: {hud.bankCoins.toLocaleString('en-IN')} ₹ • {hud.vaultKeys} KEYS • {hud.baseMultiplier}× MULT
              </div>
            </div>

            {hud.missions.length > 0 && (
              <div
                className="gold-card-panel"
                style={{
                  padding: '10px 14px',
                  borderRadius: '14px',
                  width: 'min(360px, 90vw)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', fontWeight: 900, color: '#ffd561' }}>
                  <span>MISSIONS SET #{hud.missionSet} (+1× MULT)</span>
                  <button
                    onClick={() => engineRef.current?.buyHoverboard()}
                    disabled={hud.bankCoins < hud.hoverboardCost}
                    style={{
                      background: 'rgba(140, 242, 255, 0.16)',
                      border: '1px solid rgba(140, 242, 255, 0.5)',
                      borderRadius: '999px',
                      color: hud.bankCoins >= hud.hoverboardCost ? '#d8fbff' : '#8b8a99',
                      fontSize: '0.66rem',
                      fontWeight: 800,
                      padding: '2px 9px',
                      cursor: hud.bankCoins >= hud.hoverboardCost ? 'pointer' : 'not-allowed',
                    }}
                  >
                    +1 SHIELD ({hud.hoverboards}) • {hud.hoverboardCost} ₹
                  </button>
                </div>
                {hud.missions.map((m, idx) => (
                  <div key={`intro-mission-${m.id || idx}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: m.completed ? '#8cf2ff' : '#f4e6c2' }}>
                    <span>{m.completed ? '✓ ' : '• '}{m.label}</span>
                    <span style={{ fontWeight: 800 }}>{Math.min(m.target, m.progress)}/{m.target}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '10px' }}>
              <button
                data-start="true"
                onClick={() => {
                  setShowVault(false);
                  engineRef.current?.startRun();
                }}
                className="play-cta animate-float-pulse"
                style={{
                  border: 'none',
                  borderRadius: '999px',
                  padding: '15px 38px',
                  fontSize: '1.12rem',
                  fontWeight: 900,
                  letterSpacing: '0.11em',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <Play size={22} fill="#1f1102" /> {t('ctaStartRun', hud.locale)}
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.enterMenuAudio();
                  setShowVault(true);
                }}
                className="gold-card-panel"
                style={{
                  borderRadius: '999px',
                  padding: '13px 20px',
                  fontSize: '0.88rem',
                  fontWeight: 900,
                  letterSpacing: '0.07em',
                  color: '#ffe89c',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                }}
              >
                <Crown size={18} color="#ffd561" />
                {t('ctaVault', hud.locale)}{hud.pendingCrates > 0 ? ` (${hud.pendingCrates})` : ''}
                {(hud.dailyLoginCanClaim || hud.pendingCrates > 0) && (
                  <span
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '999px',
                      background: '#ff52d9',
                      boxShadow: '0 0 8px #ff52d9',
                      display: 'inline-block',
                    }}
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowMissions(true)}
                className="gold-card-panel"
                style={{
                  borderRadius: '999px',
                  padding: '13px 18px',
                  fontSize: '0.84rem',
                  fontWeight: 900,
                  letterSpacing: '0.06em',
                  color: '#d8fbff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                }}
              >
                <ListChecks size={17} color="#8cf2ff" />
                MISSIONS
              </button>
              <button
                type="button"
                data-modes-btn="true"
                onClick={() => setShowModes(true)}
                className="gold-card-panel"
                style={{
                  borderRadius: '999px',
                  padding: '13px 18px',
                  fontSize: '0.84rem',
                  fontWeight: 900,
                  letterSpacing: '0.06em',
                  color: hud.mutatorId !== 'none' || hud.botRaceEnabled ? '#7dffb2' : '#ffd561',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                }}
              >
                <Flame size={17} color={hud.mutatorId !== 'none' || hud.botRaceEnabled ? '#7dffb2' : '#ffd561'} />
                {t('ctaModes', hud.locale)}
                {(hud.mutatorId !== 'none' || hud.botRaceEnabled) && (
                  <span style={{ fontSize: '0.68rem', opacity: 0.9 }}>●</span>
                )}
              </button>
            </div>

            <div
              style={{
                fontSize: '0.75rem',
                color: 'rgba(255, 245, 220, 0.85)',
                background: 'rgba(10, 6, 18, 0.65)',
                padding: '6px 14px',
                borderRadius: '999px',
                border: '1px solid rgba(255,255,255,0.14)',
                textAlign: 'center',
              }}
            >
              Swipe / Arrows / WASD • Space Jump • H / E / Double-Tap Shield • B Headstart • V Booster • Esc/P Pause
            </div>
          </div>
        </div>
      )}

      {/* PAUSE MODAL */}
      {hud.phase === 'paused' && !hud.photoMode && (
        <div
          data-ui-interactive="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) engineRef.current?.resume();
          }}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(7, 4, 14, 0.84)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 40,
          }}
        >
          <div className="gold-card-panel" style={{ padding: '26px', borderRadius: '22px', width: 'min(340px, 88vw)', textAlign: 'center' }}>
            <h2 className="font-luxury gold-text" style={{ margin: '0 0 18px', fontSize: '1.7rem' }}>
              {t('pauseTitle', hud.locale)}
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                onClick={() => engineRef.current?.resume()}
                className="play-cta"
                style={{ border: 'none', borderRadius: '14px', padding: '13px', fontWeight: 900, fontSize: '1rem', cursor: 'pointer' }}
              >
                {t('resumeCta', hud.locale)}
              </button>
              <button
                type="button"
                data-photo-mode-btn="true"
                onClick={() => engineRef.current?.setPhotoMode(true)}
                style={{ ...secondaryBtnStyle, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px', color: '#ffe89c', borderColor: 'rgba(255,213,97,0.45)' }}
              >
                <Camera size={16} color="#ffd561" /> {t('photoModeCta', hud.locale)}
              </button>
              <button
                type="button"
                onClick={() => setShowMissions(true)}
                style={{ ...secondaryBtnStyle, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px' }}
              >
                <ListChecks size={16} color="#8cf2ff" /> MISSIONS
              </button>
              <button
                onClick={() => engineRef.current?.startRun()}
                style={secondaryBtnStyle}
              >
                {t('restartCta', hud.locale)}
              </button>
              <button
                onClick={() => engineRef.current?.backToMansion()}
                style={secondaryBtnStyle}
              >
                {t('homeCta', hud.locale)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PAUSE PHOTO MODE ORBIT BAR */}
      {hud.phase === 'paused' && hud.photoMode && (
        <div
          data-ui-interactive="true"
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 'max(16px, env(safe-area-inset-bottom))',
            transform: 'translateX(-50%)',
            zIndex: 42,
            width: 'min(420px, 92vw)',
          }}
        >
          <div
            className="gold-card-panel"
            style={{
              padding: '12px 16px',
              borderRadius: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 900, color: '#ffd561', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Camera size={15} /> {t('photoModeTitle', hud.locale)}
              </span>
              <button
                type="button"
                onClick={() => engineRef.current?.setPhotoMode(false)}
                style={{
                  background: 'rgba(255,213,97,0.18)',
                  border: '1px solid rgba(255,213,97,0.55)',
                  borderRadius: '999px',
                  padding: '4px 12px',
                  color: '#ffe89c',
                  fontSize: '0.72rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                }}
              >
                {t('photoModeExit', hud.locale)}
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <label style={{ fontSize: '0.68rem', color: '#f3e5bd', fontWeight: 700 }}>
                {t('photoModeAngle', hud.locale)} ({photoAngle}°)
                <input
                  className="gold-range"
                  type="range"
                  min={-180}
                  max={180}
                  step={2}
                  value={photoAngle}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setPhotoAngle(next);
                    engineRef.current?.setPhotoOrbit(next, photoZoom);
                  }}
                />
              </label>
              <label style={{ fontSize: '0.68rem', color: '#f3e5bd', fontWeight: 700 }}>
                {t('photoModeZoom', hud.locale)} ({photoZoom.toFixed(1)}m)
                <input
                  className="gold-range"
                  type="range"
                  min={2.6}
                  max={8.5}
                  step={0.1}
                  value={photoZoom}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setPhotoZoom(next);
                    engineRef.current?.setPhotoOrbit(photoAngle, next);
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* WEEKEND MUTATORS & 1V1 BOT SPRINT MODAL */}
      {showModes && (
        <div
          data-ui-interactive="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowModes(false);
          }}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(8, 5, 16, 0.84)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 48,
          }}
        >
          <div
            className="gold-card-panel"
            style={{
              width: 'min(420px, 94vw)',
              maxHeight: '86dvh',
              overflowY: 'auto',
              borderRadius: '22px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="font-luxury gold-text" style={{ fontSize: '1.25rem', fontWeight: 900 }}>
                CHALLENGE MODES
              </span>
              <button
                aria-label="Close Modes"
                onClick={() => setShowModes(false)}
                style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '14px',
                background: hud.botRaceEnabled ? 'rgba(0, 229, 255, 0.16)' : 'rgba(255,255,255,0.05)',
                border: hud.botRaceEnabled ? '1px solid #00e5ff' : '1px solid rgba(255,255,255,0.14)',
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#d8fbff' }}>
                  1v1 Rival Sprint ({hud.botRaceName})
                </div>
                <div style={{ fontSize: '0.7rem', color: '#b7c7dc' }}>
                  Friendly 400m ghost race • +250 ₹ win bonus
                </div>
              </div>
              <input
                type="checkbox"
                checked={hud.botRaceEnabled}
                onChange={(e) => engineRef.current?.setBotRaceEnabled(e.target.checked)}
              />
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 900, color: '#ffd561', letterSpacing: '0.08em' }}>
                WEEKEND MUTATOR
              </div>
              {WEEKEND_MUTATORS.map((m) => {
                const active = hud.mutatorId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => engineRef.current?.setMutator(m.id)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      border: active ? '1px solid #ffd561' : '1px solid rgba(255,255,255,0.12)',
                      background: active ? 'rgba(255, 213, 97, 0.18)' : 'rgba(255,255,255,0.04)',
                      color: '#fff',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '0.82rem', fontWeight: 900, color: active ? '#ffe89c' : '#fff' }}>
                        {m.label}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#cfc4e0' }}>{m.description}</div>
                    </div>
                    <span
                      style={{
                        fontSize: '0.64rem',
                        fontWeight: 900,
                        whiteSpace: 'nowrap',
                        color: active ? '#1f1102' : '#8cf2ff',
                        background: active ? '#ffd561' : 'rgba(140,242,255,0.14)',
                        padding: '3px 8px',
                        borderRadius: '999px',
                      }}
                    >
                      {m.badge}
                    </span>
                  </button>
                );
              })}
            </div>
            <div style={{ fontSize: '0.68rem', color: '#a89fc0', textAlign: 'center' }}>
              Active: {getMutatorById(hud.mutatorId).label}{hud.botRaceEnabled ? ' • Rival Sprint ON' : ''}
            </div>
          </div>
        </div>
      )}

      {/* REVIVE OFFER MODAL */}
      {hud.phase === 'revive' && (
        <div
          data-ui-interactive="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(9, 4, 16, 0.84)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '18px',
            zIndex: 40,
          }}
        >
          <div className="gold-card-panel" style={{ padding: '24px', borderRadius: '24px', width: 'min(360px, 90vw)', textAlign: 'center' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#8cf2ff', fontSize: '0.75rem', fontWeight: 900, marginBottom: '6px' }}>
              <Sparkles size={15} /> SECOND CHANCE AVAILABLE
            </div>
            <h2 className="font-luxury gold-text" style={{ margin: '0 0 6px', fontSize: '1.65rem' }}>
              SAVE SHERU BHAI?
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: '0.82rem', color: '#e6d8b5' }}>
              {hud.crashReason || 'Tax Inspector closed in!'} • {hud.vaultKeys} Keys • {hud.bankCoins} ₹
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {hud.reviveIsFree ? (
                <button
                  onClick={() => engineRef.current?.reviveRun('auto')}
                  className="play-cta"
                  style={{
                    border: 'none',
                    borderRadius: '14px',
                    padding: '13px',
                    fontWeight: 900,
                    fontSize: '0.98rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  <HeartHandshake size={18} />
                  FREE REVIVE (1 PER RUN)
                </button>
              ) : (
                <>
                  {hud.canReviveWithKey && (
                    <button
                      onClick={() => engineRef.current?.reviveRun('key')}
                      className="play-cta"
                      style={{
                        border: 'none',
                        borderRadius: '14px',
                        padding: '13px',
                        fontWeight: 900,
                        fontSize: '0.96rem',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                      }}
                    >
                      <KeyRound size={18} />
                      REVIVE ({hud.reviveKeyCost} VAULT KEY{hud.reviveKeyCost > 1 ? 'S' : ''})
                    </button>
                  )}
                  {hud.canReviveWithCoin && (
                    <button
                      onClick={() => engineRef.current?.reviveRun('coin')}
                      className={hud.canReviveWithKey ? undefined : 'play-cta'}
                      style={
                        hud.canReviveWithKey
                          ? secondaryBtnStyle
                          : {
                              border: 'none',
                              borderRadius: '14px',
                              padding: '13px',
                              fontWeight: 900,
                              fontSize: '0.96rem',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '8px',
                            }
                      }
                    >
                      <HeartHandshake size={18} />
                      REVIVE FOR {hud.reviveCost} ₹
                    </button>
                  )}
                </>
              )}
              <button onClick={() => engineRef.current?.declineRevive()} style={secondaryBtnStyle}>
                END RUN
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER SUMMARY CARD */}
      {hud.phase === 'gameover' && (
        <div
          data-ui-interactive="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(9, 4, 16, 0.86)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '18px',
            zIndex: 40,
          }}
        >
          <div className="gold-card-panel" style={{ padding: '22px', borderRadius: '24px', width: 'min(390px, 92vw)', textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.14em', color: '#ff8ea1' }}>
                {hud.caughtByInspector ? 'CAUGHT IN AUDIT WINDOW!' : 'WIPEOUT ON BOULEVARD'}
              </span>
              {hud.isNewRecord && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: 'linear-gradient(180deg, #fff1a6, #f5b932)',
                    color: '#2b1600',
                    fontSize: '0.64rem',
                    fontWeight: 900,
                    padding: '2px 8px',
                    borderRadius: '999px',
                  }}
                >
                  <Trophy size={11} /> NEW RECORD!
                </span>
              )}
            </div>
            <h2 className="font-luxury gold-text" style={{ margin: '0 0 6px', fontSize: '1.75rem' }}>
              TAX FILE OPENED!
            </h2>
            <p style={{ margin: '0 0 14px', fontSize: '0.82rem', color: '#e6d8b5', opacity: 0.88 }}>
              "{hud.crashReason || 'Income Tax Inspector caught Sheru Bhai!'}"
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '10px',
                marginBottom: '12px',
              }}
            >
              <div style={statBoxStyle}>
                <div style={{ fontSize: '0.66rem', color: '#c9b485', fontWeight: 700 }}>NET WORTH</div>
                <div className="gold-text" style={{ fontSize: '1.15rem', fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
                  ₹ {animatedScore.toLocaleString('en-IN')} Cr
                </div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '0.66rem', color: '#c9b485', fontWeight: 700 }}>GOLD COINS</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#fff2be', fontVariantNumeric: 'tabular-nums' }}>
                  {animatedCoins}
                </div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '0.66rem', color: '#c9b485', fontWeight: 700 }}>DISTANCE</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#8cf2ff', fontVariantNumeric: 'tabular-nums' }}>
                  {hud.distance} m
                </div>
              </div>
              <div style={statBoxStyle}>
                <div style={{ fontSize: '0.66rem', color: '#c9b485', fontWeight: 700 }}>BEST WORTH</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#ffd561', fontVariantNumeric: 'tabular-nums' }}>
                  ₹ {hud.highScore.toLocaleString('en-IN')} Cr
                </div>
              </div>
            </div>

            {/* Run Highlights Strip */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '8px',
                marginBottom: '12px',
              }}
            >
              <div style={highlightBoxStyle}>
                <div style={{ fontSize: '0.60rem', color: '#b9b4d0', fontWeight: 700 }}>NEAR MISSES</div>
                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#8cf2ff', fontVariantNumeric: 'tabular-nums' }}>
                  {hud.nearMissCount}
                </div>
              </div>
              <div style={highlightBoxStyle}>
                <div style={{ fontSize: '0.60rem', color: '#b9b4d0', fontWeight: 700 }}>
                  {getWordLetters(hud.wordHuntWord).join('-')}
                </div>
                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#ffd561', fontVariantNumeric: 'tabular-nums' }}>
                  {hud.wordLettersCollectedRun} ({hud.wordHuntCompletedCount}×)
                </div>
              </div>
              <div style={highlightBoxStyle}>
                <div style={{ fontSize: '0.60rem', color: '#b9b4d0', fontWeight: 700 }}>MISSIONS</div>
                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#a8ffcf', fontVariantNumeric: 'tabular-nums' }}>
                  {hud.missionsCompletedRun}
                </div>
              </div>
            </div>

            <div
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(246,196,69,0.22)',
                borderRadius: '12px',
                padding: '9px 12px',
                marginBottom: '14px',
                fontSize: '0.74rem',
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: '#8cf2ff', marginBottom: '4px' }}>
                <span>BANK: {hud.bankCoins} ₹ • {hud.vaultKeys} KEYS • {hud.baseMultiplier}×</span>
                <button
                  onClick={() => engineRef.current?.buyHoverboard()}
                  disabled={hud.bankCoins < hud.hoverboardCost}
                  style={{
                    background: 'transparent',
                    border: '1px solid rgba(140,242,255,0.45)',
                    borderRadius: '999px',
                    color: hud.bankCoins >= hud.hoverboardCost ? '#d8fbff' : '#78788a',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    padding: '1px 8px',
                    cursor: hud.bankCoins >= hud.hoverboardCost ? 'pointer' : 'not-allowed',
                  }}
                >
                  +1 SHIELD ({hud.hoverboards}) • {hud.hoverboardCost} ₹
                </button>
              </div>
              {hud.missions.map((m, idx) => (
                <div key={`gameover-mission-${m.id || idx}`} style={{ display: 'flex', justifyContent: 'space-between', color: m.completed ? '#8cf2ff' : '#e6d8b5' }}>
                  <span>{m.completed ? '✓ ' : '• '}{m.label}</span>
                  <span>{Math.min(m.target, m.progress)}/{m.target}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                onClick={() => engineRef.current?.startRun()}
                className="play-cta"
                style={{
                  width: '100%',
                  border: 'none',
                  borderRadius: '14px',
                  padding: '13px 16px',
                  fontWeight: 900,
                  fontSize: '1.0rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  whiteSpace: 'nowrap',
                }}
              >
                <RotateCcw size={17} /> {t('playAgainCta', hud.locale)}
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => {
                    engineRef.current?.enterMenuAudio();
                    setShowVault(true);
                  }}
                  style={{
                    ...secondaryBtnStyle,
                    padding: '11px 8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Crown size={15} color="#ffd561" /> VAULT
                </button>
                <button
                  type="button"
                  onClick={() => setShowMissions(true)}
                  aria-label="Missions"
                  style={{
                    ...secondaryBtnStyle,
                    padding: '11px 8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <ListChecks size={15} color="#8cf2ff" /> MISSIONS
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.backToMansion()}
                  style={{
                    ...secondaryBtnStyle,
                    padding: '11px 8px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  HOME
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LUXURY VAULT (GEAR, WARDROBE, SHOP, DAILY & GOALS) */}
      {showVault && (hud.phase === 'intro' || hud.phase === 'gameover') && (
        <LuxuryVaultModal
          hud={hud}
          onClose={() => setShowVault(false)}
          onUpgradePowerup={(kind) => engineRef.current?.upgradePowerup(kind)}
          onBuyHoverboard={() => engineRef.current?.buyHoverboard()}
          onBuyHeadstart={() => engineRef.current?.buyHeadstart()}
          onBuyMegaHeadstart={() => engineRef.current?.buyMegaHeadstart()}
          onBuyScoreBooster={() => engineRef.current?.buyScoreBooster()}
          onOpenPendingCrate={() => engineRef.current?.openPendingCrate() ?? null}
          onBuyVelvetCrate={() => engineRef.current?.buyAndOpenVelvetCrate() ?? null}
          onBuyMaharajaCrate={() => engineRef.current?.buyAndOpenMaharajaCrate() ?? null}
          onSelectOutfit={(id) => engineRef.current?.selectOutfit(id)}
          onUnlockOutfit={(id) => engineRef.current?.unlockOutfit(id) ?? false}
          onClaimDailyLogin={() => engineRef.current?.claimDailyLoginReward() ?? null}
          onClaimWeeklyMilestone={(tier) => engineRef.current?.claimWeeklyTokenMilestone(tier) ?? null}
        />
      )}

      {/* MISSIONS DRAWER */}
      {showMissions && (
        <div
          data-ui-interactive="true"
          role="dialog"
          aria-label="Missions"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMissions(false);
          }}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(8, 4, 15, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 47,
          }}
        >
          <div
            className="gold-card-panel"
            style={{
              width: 'min(390px, 92vw)',
              borderRadius: '22px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 className="font-luxury gold-text" style={{ margin: 0, fontSize: '1.25rem' }}>
                  MISSIONS SET #{hud.missionSet}
                </h2>
                <div style={{ fontSize: '0.72rem', color: '#8cf2ff', fontWeight: 700 }}>
                  Clear all 3 to boost permanent multiplier (+1×)
                </div>
              </div>
              <button
                type="button"
                aria-label="Close Missions"
                onClick={() => setShowMissions(false)}
                style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {hud.missions.map((m, idx) => {
                const pct = Math.min(100, Math.round((Math.min(m.target, m.progress) / Math.max(1, m.target)) * 100));
                return (
                  <div
                    key={`drawer-mission-${m.id || idx}`}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '12px',
                      background: m.completed ? 'rgba(140, 242, 255, 0.12)' : 'rgba(255,255,255,0.05)',
                      border: m.completed ? '1px solid rgba(140, 242, 255, 0.45)' : '1px solid rgba(246,196,69,0.22)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '0.8rem', fontWeight: 800, color: m.completed ? '#8cf2ff' : '#f4e6c2', marginBottom: '6px' }}>
                      <span>{m.completed ? '✓ ' : ''}{m.label}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        <span>{Math.min(m.target, m.progress)}/{m.target}</span>
                        {!m.completed && (
                          <button
                            type="button"
                            disabled={hud.bankCoins < hud.missionSkipCost}
                            onClick={() => engineRef.current?.skipMission(m.id)}
                            style={{
                              borderRadius: '7px',
                              padding: '2px 7px',
                              fontSize: '0.62rem',
                              fontWeight: 900,
                              cursor: hud.bankCoins >= hud.missionSkipCost ? 'pointer' : 'not-allowed',
                              border: hud.bankCoins >= hud.missionSkipCost ? '1px solid #ffd561' : '1px solid rgba(255,255,255,0.16)',
                              background: hud.bankCoins >= hud.missionSkipCost ? 'rgba(246,196,69,0.22)' : 'rgba(255,255,255,0.05)',
                              color: hud.bankCoins >= hud.missionSkipCost ? '#ffe89c' : '#7f7c91',
                            }}
                          >
                            SKIP {hud.missionSkipCost} ₹
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ width: '100%', height: '6px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          background: m.completed ? '#8cf2ff' : 'linear-gradient(90deg, #f5b932, #ffe89c)',
                          transition: 'width 0.25s ease',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* LIVE PHYSICS & GRAPHICS TUNING DRAWER */}
      {showTuning && (
        <div
          data-ui-interactive="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowTuning(false);
          }}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(6, 3, 12, 0.45)',
            zIndex: 44,
          }}
        >
        <div
          data-ui-interactive="true"
          className="gold-card-panel"
          style={{
            position: 'absolute',
            left: 'max(14px, env(safe-area-inset-left))',
            bottom: 'max(14px, env(safe-area-inset-bottom))',
            width: 'min(315px, 90vw)',
            maxHeight: 'calc(100dvh - 80px)',
            overflowY: 'auto',
            padding: '14px 16px',
            borderRadius: '18px',
            zIndex: 45,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <span style={{ fontWeight: 900, fontSize: '0.85rem', color: '#8cf2ff' }}>SETTINGS & PHYSICS TUNING</span>
            <button
              aria-label="Close Settings"
              onClick={() => setShowTuning(false)}
              style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', padding: 2 }}
            >
              <X size={16} />
            </button>
          </div>

          <div style={{ marginBottom: '10px' }}>
            <div style={{ fontSize: '0.72rem', color: '#f3e5bd', marginBottom: '5px', display: 'flex', justifyContent: 'space-between' }}>
              <span>Graphics Quality</span>
              <span style={{ color: '#8cf2ff', fontWeight: 800 }}>{hud.resolvedQuality.toUpperCase()}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px' }}>
              {(
                [
                  ['auto', 'Auto'],
                  ['low', 'Low'],
                  ['medium', 'Med'],
                  ['high', 'High'],
                ] as Array<[QualityPreference, string]>
              ).map(([pref, label]) => {
                const active = hud.qualityPreference === pref;
                return (
                  <button
                    key={`quality-${pref}`}
                    type="button"
                    onClick={() => engineRef.current?.setQualityPreference(pref)}
                    style={{
                      padding: '5px 4px',
                      borderRadius: '8px',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      border: active ? '1px solid #ffd561' : '1px solid rgba(255,255,255,0.16)',
                      background: active ? 'rgba(246, 196, 69, 0.25)' : 'rgba(255,255,255,0.06)',
                      color: active ? '#ffe89c' : '#d5cde6',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              marginBottom: '8px',
              padding: '6px 9px',
              borderRadius: '9px',
              background: hud.sandboxMode ? 'rgba(255, 196, 69, 0.16)' : 'rgba(255,255,255,0.05)',
              border: hud.sandboxMode ? '1px solid rgba(255,196,69,0.55)' : '1px solid rgba(255,255,255,0.12)',
              fontSize: '0.72rem',
              fontWeight: 800,
              color: hud.sandboxMode ? '#ffe89c' : '#cfc4e0',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={hud.sandboxMode}
              onChange={(e) => toggleSandboxMode(e.target.checked)}
            />
            Sandbox Mode (disables high-score & trophy saves)
          </label>
          {hud.sandboxMode && (
            <>
              <SliderRow
                label={`Start Speed: ${tuning.minSpeed.toFixed(1)} m/s`}
                min={8}
                max={20}
                step={0.5}
                val={tuning.minSpeed}
                onChange={(v) => updateTune('minSpeed', v)}
              />
              <SliderRow
                label={`Max Speed: ${tuning.maxSpeed.toFixed(1)} m/s`}
                min={20}
                max={40}
                step={0.5}
                val={tuning.maxSpeed}
                onChange={(v) => updateTune('maxSpeed', v)}
              />
              <SliderRow
                label={`Jump Height: ${tuning.jumpHeight.toFixed(2)} m (max ${MAX_JUMP_HEIGHT.toFixed(2)} m)`}
                min={MIN_JUMP_HEIGHT}
                max={MAX_JUMP_HEIGHT}
                step={0.04}
                val={tuning.jumpHeight}
                onChange={(v) => updateTune('jumpHeight', v)}
              />
              <SliderRow
                label={`Gravity Mult: ${tuning.jumpGravityMultNormal.toFixed(2)}×`}
                min={MIN_GRAVITY_MULT}
                max={MAX_GRAVITY_MULT}
                step={0.05}
                val={tuning.jumpGravityMultNormal}
                onChange={(v) => updateTune('jumpGravityMultNormal', v)}
              />
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px', marginBottom: '4px' }}>
            <span style={{ fontSize: '0.68rem', color: '#8cf2ff', fontWeight: 700 }}>Horizon Curve (- Down/Left, + Up/Right)</span>
            <button
              type="button"
              onClick={resetCurve}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(246,196,69,0.4)',
                borderRadius: '6px',
                color: '#ffe89c',
                fontSize: '0.66rem',
                fontWeight: 800,
                padding: '2px 7px',
                cursor: 'pointer',
              }}
            >
              Reset Curve
            </button>
          </div>
          <SliderRow
            label={`Vertical Curve: ${(tuning.worldBendY * 1000).toFixed(2)} (${tuning.worldBendY < -0.00001 ? 'Down' : tuning.worldBendY > 0.00001 ? 'Up' : 'Flat'})`}
            min={MIN_WORLD_BEND * 1000}
            max={MAX_WORLD_BEND * 1000}
            step={0.05}
            val={tuning.worldBendY * 1000}
            onChange={(v) => updateTune('worldBendY', v / 1000)}
          />
          <SliderRow
            label={`Horizontal Curve: ${(tuning.worldBendX * 1000).toFixed(2)} (${tuning.worldBendX < -0.00001 ? 'Left' : tuning.worldBendX > 0.00001 ? 'Right' : 'Straight'})`}
            min={MIN_WORLD_BEND * 1000}
            max={MAX_WORLD_BEND * 1000}
            step={0.05}
            val={tuning.worldBendX * 1000}
            onChange={(v) => updateTune('worldBendX', v / 1000)}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 12px', marginTop: '8px', fontSize: '0.76rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: hud.isSoftwareGl ? 'not-allowed' : 'pointer', opacity: hud.isSoftwareGl ? 0.5 : 1 }}>
              <input
                type="checkbox"
                checked={tuning.bloomEnabled}
                disabled={hud.isSoftwareGl}
                onChange={(e) => updateTune('bloomEnabled', e.target.checked)}
              />
              Gold Bloom
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: hud.isSoftwareGl ? 'not-allowed' : 'pointer', opacity: hud.isSoftwareGl ? 0.5 : 1 }}>
              <input
                type="checkbox"
                checked={tuning.shadowsEnabled}
                disabled={hud.isSoftwareGl}
                onChange={(e) => updateTune('shadowsEnabled', e.target.checked)}
              />
              PCF Shadows
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={tuning.reduceMotion}
                onChange={(e) => updateTune('reduceMotion', e.target.checked)}
              />
              Reduce Motion
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={tuning.hapticsEnabled}
                onChange={(e) => updateTune('hapticsEnabled', e.target.checked)}
              />
              Haptics
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', color: hud.highContrast ? '#ffdd00' : '#f4e6c2' }}>
              <input
                type="checkbox"
                data-high-contrast-toggle="true"
                checked={hud.highContrast}
                onChange={(e) => engineRef.current?.setHighContrast(e.target.checked)}
              />
              {t('settingHighContrast', hud.locale)}
            </label>
          </div>
          <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ fontSize: '0.72rem', color: '#f3e5bd', fontWeight: 700 }}>{t('settingLanguage', hud.locale)}</span>
            <div style={{ display: 'flex', gap: '5px' }}>
              {APP_LOCALES.map((loc) => {
                const active = hud.locale === loc.id;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    data-locale-btn={loc.id}
                    onClick={() => engineRef.current?.setLocale(loc.id)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '8px',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      border: active ? '1px solid #ffd561' : '1px solid rgba(255,255,255,0.16)',
                      background: active ? 'rgba(246, 196, 69, 0.25)' : 'rgba(255,255,255,0.06)',
                      color: active ? '#ffe89c' : '#d5cde6',
                    }}
                  >
                    {loc.label}
                  </button>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              engineRef.current?.replayTutorial();
              setShowTuning(false);
            }}
            style={{
              marginTop: '10px',
              width: '100%',
              background: 'rgba(140, 242, 255, 0.12)',
              border: '1px solid rgba(140, 242, 255, 0.38)',
              borderRadius: '10px',
              padding: '7px 10px',
              color: '#d8fbff',
              fontSize: '0.74rem',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {hud.tutorialCompleted ? 'Replay Tutorial on Next Run' : 'Tutorial Active on Next Run'}
          </button>
        </div>
        </div>
      )}
    </div>
  );
}

function SliderRow({
  label,
  min,
  max,
  step,
  val,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  val: number;
  onChange: (v: number) => void;
}) {
  return (
    <label style={{ display: 'block', marginBottom: '7px' }}>
      <div style={{ fontSize: '0.72rem', color: '#f3e5bd', marginBottom: '2px' }}>{label}</div>
      <input
        className="gold-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={val}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: '100%' }}
      />
    </label>
  );
}

const secondaryBtnStyle: React.CSSProperties = {
  background: 'rgba(255, 255, 255, 0.08)',
  border: '1px solid rgba(246, 196, 69, 0.4)',
  borderRadius: '14px',
  padding: '12px',
  color: '#ffe6a3',
  fontWeight: 800,
  fontSize: '0.9rem',
  cursor: 'pointer',
};

const statBoxStyle: React.CSSProperties = {
  background: 'rgba(255, 255, 255, 0.05)',
  border: '1px solid rgba(246, 196, 69, 0.28)',
  borderRadius: '14px',
  padding: '10px',
};

const highlightBoxStyle: React.CSSProperties = {
  background: 'rgba(255, 255, 255, 0.04)',
  border: '1px solid rgba(140, 242, 255, 0.24)',
  borderRadius: '11px',
  padding: '7px 6px',
};
