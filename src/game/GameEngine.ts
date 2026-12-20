import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

import { AudioManager } from '../core/AudioManager';
import { EventBus } from '../core/EventBus';
import { triggerHaptic } from '../core/Haptics';
import { InputManager } from '../core/InputManager';
import { VfxManager } from '../effects/VfxManager';
import { InspectorController } from '../entities/InspectorController';
import { PlayerController } from '../entities/PlayerController';
import {
  CRASH_BURST_HEIGHT_Y,
  getPlayerPickupTrigger,
  intersectsPlayerPickupTrigger,
  STUMBLE_BURST_HEIGHT_Y,
} from '../entities/characterMetrics';
import { CameraController } from './CameraController';
import { ChunkPool } from './ChunkPool';
import { DistrictKind, isTrainKind } from './ChunkCatalog';
import {
  TUNNEL_DISPLAY_META,
  getDistrictZoneForDistance,
  getTunnelClearBonus,
  isTunnelDistrict,
} from './districtPacing';
import { getTunnelTransitionState } from './tunnelTransition';
import {
  COIN_PICKUP_HALF_HEIGHT_M,
  COIN_PICKUP_RADIUS_M,
  canEmitFlyingCoinHud,
  isCoinMagnetActive,
  shouldForceCollectMagnetCoin,
  shouldMagnetPullCoin,
  shouldReleaseMagnetCoin,
} from './coinLayout';
import { CriticalHitType, FreezeWatchdog } from './runnerPhysics';
import {
  TutorialInputEvent,
  TutorialPrompt,
  TutorialStep,
  advanceTutorialStep,
  getTutorialPrompt,
} from './tutorial';
import { HITSTOP_DURATIONS, HitstopController, ImpactFlashController } from './juice';
import { computeStepProgress, PREPARE_LABELS } from './loadingFlow';
import {
  HOVERBOARD_COST,
  MetaSnapshot,
  MetaStore,
  MissionKind,
} from './MetaStore';
import {
  AchievementDef,
  AchievementStatus,
  CrateReward,
  HEADSTART_COST,
  HEADSTART_FLIGHT_METERS,
  LifetimeStats,
  MAX_SCORE_BOOSTERS_PER_RUN,
  SCORE_BOOSTER_COST,
  SCORE_BOOSTER_STEP,
  UpgradeablePowerup,
  VELVET_CRATE_COST,
  getCoinReviveCost,
  getKeyReviveCost,
} from './progression';
import {
  AutoQualityState,
  DeviceCapabilities,
  QualityPreference,
  ResolvedQualityTier,
  createAutoQualityState,
  detectQualityTier,
  evaluateAutoQualityWindow,
  getQualityProfile,
  resolveQualityTier,
} from './quality';
import {
  BOT_RACE_TARGET_M,
  BotRaceOutcome,
  BotRivalState,
  LavaBonusState,
  WeekendMutatorId,
  computeBotRaceBonusCoins,
  computeMutatorBonusCoins,
  createBotRivalState,
  createLavaBonusState,
  expLerpAlpha,
  getMutatorById,
  updateBotRival,
  updateLavaBonusState,
} from './modes';
import type { AppLocale } from '../i18n/strings';
import {
  DAILY_WORD_BONUS_COINS,
  getNextNeededLetterIndex,
  getWordLetterListFromMask,
  getWordLetters,
} from './wordHunt';
import {
  MAHARAJA_CRATE_COST,
  MEGA_HEADSTART_COST,
  MEGA_HEADSTART_FLIGHT_METERS,
  MISSION_SKIP_COST,
  DailyStreakReward,
  WeeklyTokenMilestone,
  evaluateDailyLoginState,
  getOutfitById,
} from './retention';
import { SpeedController } from './SpeedController';
import { clampGravityMult, clampJumpHeight, clampWorldBend, createTuning, DEFAULT_TUNING, GameTuning } from './tuning';
import { worldBendUniforms } from './WorldShader';
import { LuxuryEnvironment } from '../world/LuxuryEnvironment';
import { LuxuryTextures } from '../world/LuxuryTextures';
import { BusVariant, LoadedWorldAssets, LuxuryWorldBuilder } from '../world/LuxuryWorldBuilder';

export type GamePhase = 'loading' | 'intro' | 'playing' | 'paused' | 'revive' | 'gameover';

let nextFlyingCoinId = 1;

export interface HudSnapshot {
  phase: GamePhase;
  loadProgress: number;
  loadLabel: string;
  loadError: string | null;
  score: number;
  coins: number;
  distance: number;
  speedKmh: number;
  highScore: number;
  multiplier: number;
  baseMultiplier: number;
  scoreBoosterCountRun: number;
  runLauncherRemaining: number;
  magnetRemaining: number;
  magnetDuration: number;
  multiplierRemaining: number;
  multiplierDuration: number;
  hoverboardRemaining: number;
  hoverboardDuration: number;
  jetpackRemaining: number;
  jetpackDuration: number;
  sneakersRemaining: number;
  sneakersDuration: number;
  wordHuntCollected: boolean[];
  wordHuntWord: string;
  wordHuntCompletedCount: number;
  wordLettersCollectedRun: number;
  nearMissCount: number;
  nearMissBannerSeq: number;
  nearMissLabel: string;
  missionsCompletedRun: number;
  hoverboards: number;
  bankCoins: number;
  vaultKeys: number;
  headstarts: number;
  megaHeadstarts: number;
  scoreBoosters: number;
  pendingCrates: number;
  powerupLevels: Record<UpgradeablePowerup, number>;
  stats: LifetimeStats;
  achievements: AchievementStatus[];
  selectedOutfitId: string;
  unlockedOutfits: string[];
  dailyStreak: MetaSnapshot['dailyStreak'];
  dailyLoginCanClaim: boolean;
  dailyLoginNextDay: number;
  weeklyTokens: MetaSnapshot['weeklyTokens'];
  revivesUsed: number;
  canRevive: boolean;
  reviveIsFree: boolean;
  reviveCost: number;
  reviveKeyCost: number;
  canReviveWithKey: boolean;
  canReviveWithCoin: boolean;
  hoverboardCost: number;
  headstartCost: number;
  megaHeadstartCost: number;
  missionSkipCost: number;
  scoreBoosterCost: number;
  velvetCrateCost: number;
  maharajaCrateCost: number;
  missions: MetaSnapshot['missions'];
  missionSet: number;
  dangerLevel: number;
  isStumbling: boolean;
  districtLabel: string;
  crashReason: string;
  crashHitType: CriticalHitType | '';
  caughtByInspector: boolean;
  isNewRecord: boolean;
  resumeCountdown: number;
  muted: boolean;
  musicMuted: boolean;
  isSoftwareGl: boolean;
  tutorialActive: boolean;
  tutorialPrompt: TutorialPrompt | null;
  tutorialCompleted: boolean;
  calloutSeq: number;
  calloutLabel: string;
  roofVaultsRun: number;
  cleanSlidesRun: number;
  missionToastSeq: number;
  missionToastLabel: string;
  qualityPreference: QualityPreference;
  resolvedQuality: ResolvedQualityTier;
  sandboxMode: boolean;
  highContrast: boolean;
  locale: AppLocale;
  mutatorId: WeekendMutatorId;
  lavaHeatRatio: number;
  botRaceEnabled: boolean;
  botRaceProgress: number;
  botRaceRivalProgress: number;
  botRaceOutcome: BotRaceOutcome;
  botRaceName: string;
  photoMode: boolean;
}

export type FlyingRewardKind = 'coin' | 'key' | 'letter' | 'crate' | 'token';

export interface FlyingCoinHint {
  id: number;
  x: number;
  y: number;
  kind?: FlyingRewardKind;
  label?: string;
}

const MILESTONES: Array<{ score: number; title: string; subtitle: string }> = [
  { score: 500, title: 'BOUGHT 1 ELON MUSK!', subtitle: 'Chhoti si kharidari by Sheru Bhai' },
  { score: 2000, title: 'ARABPATI MODE!', subtitle: 'Tax Inspector sweating behind you' },
  { score: 5000, title: 'BOUGHT 10 ELON MUSKS!', subtitle: 'Private Jet fueling with 24K Gold' },
  { score: 12000, title: 'KHARABPATI STATUS!', subtitle: 'ATM screen crashed counting balance' },
  { score: 25000, title: 'TARABPATI • GHOP GHOP!', subtitle: '100s of Elon Musks in pocket' },
];

export interface GameCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onFlyingCoin: (hint: FlyingCoinHint) => void;
  onMilestone: (title: string, subtitle: string) => void;
}

export class GameEngine {
  readonly tuning: GameTuning = createTuning();
  readonly audio = new AudioManager();

  private container: HTMLElement;
  private callbacks: GameCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private events = new EventBus();
  private meta = new MetaStore();
  private tex = new LuxuryTextures();
  private env: LuxuryEnvironment;
  private builder: LuxuryWorldBuilder;
  private pool: ChunkPool;
  private vfx: VfxManager;
  private speedCtrl: SpeedController;
  private cameraCtrl: CameraController;
  private input: InputManager;

  private player: PlayerController | null = null;
  private inspector: InspectorController | null = null;

  private phase: GamePhase = 'intro';
  private loadProgress = 0;
  private loadLabel: string = PREPARE_LABELS.start;
  private loadError: string | null = null;
  private worldAssetsReady = false;
  private preparingRun = false;
  private disposed = false;
  private characterLoadPromise: Promise<void> | null = null;
  private dracoLoader = new DRACOLoader();
  private gltfLoader = new GLTFLoader();

  private rafId: number | null = null;
  private softwareTimerId: number | null = null;
  private frameLoopGen = 0;
  private lastTime = 0;
  private fixedAccumulator = 0;
  private readonly fixedStep = 1 / 60;
  private elapsedRunTime = 0;
  private distance = 0;
  private lastMissionDist = 0;
  private lastStatDist = 0;
  private score = 0;
  private coins = 0;
  private highScore = 0;
  private nextMilestoneIdx = 0;

  private magnetRemaining = 0;
  private magnetDurationActive = 10.0;
  private multiplierRemaining = 0;
  private multiplierDurationActive = 12.0;
  private hoverboardRemaining = 0;
  private readonly hoverboardDuration = 14.0;
  private jetpackRemaining = 0;
  private jetpackDurationActive = 8.0;
  private jetpackExhaustTimer = 0;
  private sneakersRemaining = 0;
  private sneakersDurationActive = 10.0;
  private scoreBoosterCountRun = 0;
  private runLauncherRemaining = 0;
  private wordHuntMask = 0;
  private wordHuntCompletedCount = 0;
  private wordLettersCollectedRun = 0;
  private runStumbles = 0;
  private zeroStumble1kAwarded = false;
  private runCoinStreak = 0;
  private lastCoinPickupAtMs = 0;
  private nearMissCount = 0;
  private nearMissBannerSeq = 0;
  private nearMissLabel = '';
  private missionsCompletedRun = 0;
  private revivesUsed = 0;
  private keyRevivesUsed = 0;
  private coinRevivesUsed = 0;
  private sandboxMode = false;
  private sandboxUsedInRun = false;
  private lastHudEmit = 0;
  private lastFlyingCoinEmitMs = 0;
  private crashReason = '';
  private crashHitType: CriticalHitType | '' = '';
  private caughtByInspector = false;
  private runIsNewRecord = false;
  private resumeCountdownSec = 0;
  private lastCountdownBeat = 0;
  private tutorialActive = false;
  private tutorialStep: TutorialStep = 'left';
  private tutorialObstaclePending = false;
  private calloutSeq = 0;
  private calloutLabel = '';
  private roofVaultsRun = 0;
  private cleanSlidesRun = 0;
  private missionToastSeq = 0;
  private missionToastLabel = '';
  private freezeWatchdog = new FreezeWatchdog(6);
  private lastDistrictKind: DistrictKind = 'mansion';
  private cachedBaseMultiplier = 1;

  private tempProj = new THREE.Vector3();
  private resizeObserver: ResizeObserver;
  private handleVisibilityBound: () => void;
  private handleHotkeysBound: (e: KeyboardEvent) => void;
  private readonly isSoftwareGl: boolean;
  private readonly deviceCaps: DeviceCapabilities;
  private readonly baselineAutoTier: ResolvedQualityTier;
  private resolvedQuality: ResolvedQualityTier = 'high';
  private autoQualityState: AutoQualityState = createAutoQualityState();
  private fpsTimer = 0;
  private fpsFrames = 0;
  private hitstop = new HitstopController();
  private impactFlash = new ImpactFlashController();
  private flashOverlayEl: HTMLDivElement | null = null;

  // Phase 7: lazy tree assets, accessibility & optional bonus modes
  private treesLoaded = false;
  private loadingTrees = false;
  private highContrast = false;
  private locale: AppLocale = 'en';
  private mutatorId: WeekendMutatorId = 'none';
  private mutatorBonusAwarded = false;
  private lavaState: LavaBonusState = createLavaBonusState();
  private botRaceEnabled = false;
  private botState: BotRivalState = createBotRivalState(false, BOT_RACE_TARGET_M);
  private botRivalGroup: THREE.Group | null = null;
  private photoMode = false;
  private photoAngleDeg = 28;
  private photoZoomDist = 4.6;

  constructor(container: HTMLElement, callbacks: GameCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const initialMeta = this.meta.getSnapshot();
    this.highScore = initialMeta.stats.bestScore;
    this.cachedBaseMultiplier = initialMeta.baseMultiplier;
    this.audio.setMuted(initialMeta.muted);
    this.audio.setMusicMuted(initialMeta.musicMuted);
    this.tuning.qualityTier = initialMeta.qualityTier;
    this.tuning.reduceMotion = initialMeta.reduceMotion;
    this.tuning.hapticsEnabled = initialMeta.hapticsEnabled;
    this.highContrast = initialMeta.highContrast;
    this.locale = initialMeta.locale;
    this.tuning.jumpHeight = DEFAULT_TUNING.jumpHeight;
    this.tuning.worldBendY = initialMeta.worldBendY;
    this.tuning.worldBendX = initialMeta.worldBendX;
    worldBendUniforms.uWorldBendY.value = this.tuning.worldBendY;
    worldBendUniforms.uWorldBendX.value = this.tuning.worldBendX;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });

    this.isSoftwareGl = (() => {
      try {
        const gl = this.renderer.getContext();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) ?? '');
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const nav = navigator as Navigator & { deviceMemory?: number };
    this.deviceCaps = {
      deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
      hardwareConcurrency: typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : undefined,
      devicePixelRatio: window.devicePixelRatio || 1,
      isMobile: /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent),
      isSoftwareGl: this.isSoftwareGl,
    };

    this.deviceCaps.maxTextureSize = this.renderer.capabilities.maxTextureSize;

    this.baselineAutoTier = detectQualityTier(this.deviceCaps);
    this.resolvedQuality = resolveQualityTier(this.tuning.qualityTier, this.deviceCaps);
    const initialProfile = getQualityProfile(this.resolvedQuality);
    this.tuning.bloomEnabled = initialProfile.bloomEnabled;
    this.tuning.shadowsEnabled = initialProfile.shadowsEnabled;

    const initialDpr = this.isSoftwareGl
      ? 0.5
      : Math.min(window.devicePixelRatio || 1, initialProfile.maxPixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(initialDpr);
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.00;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.tuning.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const flashEl = document.createElement('div');
    flashEl.style.position = 'absolute';
    flashEl.style.inset = '0';
    flashEl.style.pointerEvents = 'none';
    flashEl.style.opacity = '0';
    flashEl.style.zIndex = '4';
    flashEl.style.willChange = 'opacity';
    container.appendChild(flashEl);
    this.flashOverlayEl = flashEl;

    this.scene = new THREE.Scene();
    this.tex.setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
    this.env = new LuxuryEnvironment(
      this.renderer,
      this.scene,
      !this.isSoftwareGl && this.tuning.shadowsEnabled,
      this.tex,
    );
    this.builder = new LuxuryWorldBuilder(this.tex);
    this.builder.setCoinGlintEnabled(initialProfile.coinGlintEnabled);
    this.builder.setHighContrastMode(this.highContrast);
    this.pool = new ChunkPool(this.scene, this.builder, this.tuning, (_x, _z, isTrain) => {
      if (this.phase === 'playing') {
        if (isTrain) {
          this.audio.playTrainHorn();
        } else {
          this.audio.playBusHorn();
        }
      }
    });
    this.pool.setMaxVisibleAhead(initialProfile.maxVisibleAhead);
    this.vfx = new VfxManager(this.scene, this.tex);
    this.vfx.setParticleScale(initialProfile.particleScale);
    this.speedCtrl = new SpeedController(this.tuning);
    this.cameraCtrl = new CameraController(w / h, this.tuning);

    // Lazy EffectComposer: allocate only when bloom is actually active
    if (!this.isSoftwareGl && this.tuning.bloomEnabled) {
      this.ensureComposer();
    }

    this.input = new InputManager(
      container,
      this.tuning,
      (action) => {
        if (this.phase === 'playing') {
          this.player?.handleAction(action, performance.now() / 1000);
        }
      },
      () => {
        // Canvas taps must not start the run; only the "RUN FROM AUDIT" CTA starts from intro
      },
      () => {
        if (this.phase === 'playing') {
          this.activateHoverboard();
        }
      },
    );

    this.wireEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.handleVisibilityBound = () => {
      if (document.hidden && this.phase === 'playing') {
        this.pause();
      }
    };
    document.addEventListener('visibilitychange', this.handleVisibilityBound);

    this.handleHotkeysBound = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (this.phase !== 'playing' || e.repeat) return;
      if (e.code === 'KeyB') {
        this.activateHeadstart();
      } else if (e.code === 'KeyV') {
        this.activateScoreBooster();
      }
    };
    window.addEventListener('keydown', this.handleHotkeysBound);

    this.bootstrapIntro();
  }

  private wireEvents(): void {
    this.events.on('LaneChangeStarted', ({ dir }) => {
      this.audio.playSwipe();
      if (this.tutorialActive) {
        this.progressTutorial(dir === -1 ? 'left' : 'right');
      }
    });
    this.events.on('EdgeBounce', ({ side }) => {
      this.audio.playEdgeBounce();
      triggerHaptic(this.tuning.hapticsEnabled, [10]);
      if (this.player) {
        const px = this.player.getX() + side * 0.45;
        this.vfx.emitBurst(px, this.player.getY() + 0.55, 0, 'dust', 1);
      }
      if (this.tutorialActive) {
        this.progressTutorial(side === -1 ? 'left' : 'right');
      }
    });
    this.events.on('JumpStarted', ({ fastFromSlide }) => {
      this.audio.playJump();
      this.advanceMission('actions', 1);
      this.notifyAchievements(this.meta.incrementStat('totalActions', 1));
      if (this.player) {
        this.vfx.emitBurst(this.player.getX(), this.player.getY() + 0.1, 0, fastFromSlide ? 'diamond' : 'dust', 1);
      }
      if (this.tutorialActive) {
        this.progressTutorial('jump');
      }
    });
    this.events.on('FastFallStarted', () => {
      this.audio.playFastFall();
    });
    this.events.on('SlideStarted', ({ inAir }) => {
      this.audio.playSlide();
      if (!inAir) {
        this.advanceMission('actions', 1);
        this.notifyAchievements(this.meta.incrementStat('totalActions', 1));
        if (this.player) {
          this.vfx.emitBurst(this.player.getX(), this.player.getY() + 0.1, 0, 'dust', 1);
        }
      }
      if (this.tutorialActive) {
        this.progressTutorial('slide');
      }
    });
    this.events.on('OnJumpOverVehicle', ({ worldX, worldY, worldZ }) => {
      this.roofVaultsRun += 1;
      const baseMult = this.cachedBaseMultiplier + this.scoreBoosterCountRun * SCORE_BOOSTER_STEP;
      const mult = baseMult * (this.multiplierRemaining > 0 ? 2 : 1);
      this.score += 25 * mult;
      this.calloutSeq += 1;
      this.calloutLabel = '+25 ROOF VAULT';
      this.vfx.emitBurst(worldX, worldY + 0.25, worldZ, 'gold', 2);
      this.emitHudSnapshot(true);
    });
    this.events.on('OnRollUnderArch', ({ worldX, worldY, worldZ }) => {
      this.cleanSlidesRun += 1;
      this.notifyAchievements(this.meta.incrementStat('archesSlid', 1));
      const baseMult = this.cachedBaseMultiplier + this.scoreBoosterCountRun * SCORE_BOOSTER_STEP;
      const mult = baseMult * (this.multiplierRemaining > 0 ? 2 : 1);
      this.score += 25 * mult;
      this.calloutSeq += 1;
      this.calloutLabel = '+25 CLEAN SLIDE';
      this.vfx.emitBurst(worldX, worldY + 0.25, worldZ, 'diamond', 2);
      this.emitHudSnapshot(true);
    });
    this.events.on('Landed', ({ fromFastFall, ySurface, surface, impactDipM, tier, dustCount, thudVolume }) => {
      const resolvedTier = tier ?? (fromFastFall ? 'heavy' : 'medium');
      this.audio.playFootstep(resolvedTier === 'heavy', surface, thudVolume ?? (fromFastFall ? 1.25 : 1.0));
      this.cameraCtrl.triggerLandingDip(impactDipM ?? (fromFastFall ? 0.14 : 0.045));
      if (this.player) {
        const px = this.player.getX();
        const reducedCount = Math.max(1, Math.round((dustCount ?? (fromFastFall ? 8 : 4)) * 0.22));
        if (resolvedTier === 'heavy' || surface === 'roof') {
          this.vfx.emitBurst(
            px,
            ySurface + 0.08,
            0,
            resolvedTier === 'heavy' ? 'dust' : 'gold',
            reducedCount,
          );
        }
        if (resolvedTier === 'heavy') {
          this.vfx.triggerPulseRing(
            px,
            ySurface + 0.06,
            0,
            '#d8f4ff',
            1.45,
            0.24,
          );
          this.cameraCtrl.triggerFovPunch(2.1);
        }
      }
    });
    this.events.on('Footstep', ({ surface }) => {
      this.audio.playFootstep(false, surface);
    });
    this.events.on('SlideTrail', ({ surface }) => {
      if (this.player) {
        this.vfx.emitBurst(
          this.player.getX(),
          this.player.getY() + 0.08,
          0.26,
          surface === 'roof' ? 'gold' : 'dust',
          1,
        );
      }
    });
    this.events.on('StumbleTriggered', ({ impactSide, burstKind }) => {
      this.runStumbles += 1;
      if (burstKind === 'leaf' || burstKind === 'paper') {
        this.notifyAchievements(this.meta.incrementStat('minorPropsClipped', 1));
      }
      this.audio.playStumble();
      triggerHaptic(this.tuning.hapticsEnabled, [35, 25, 45]);
      this.cameraCtrl.triggerStumbleShake(impactSide ?? 0);
      this.cameraCtrl.triggerFovPunch(2.4);
      this.speedCtrl.triggerStumbleSlow();
      if (this.tutorialActive) {
        this.calloutSeq += 1;
        this.calloutLabel = 'TRY AGAIN!';
        if (this.tutorialStep === 'jump' || this.tutorialStep === 'slide') {
          const lane = (this.player?.getTargetLane() ?? 0) as -1 | 0 | 1;
          this.pool.spawnTutorialChunk(
            this.tutorialStep === 'jump' ? 'jump_barricade' : 'slide_arch',
            lane,
            24,
          );
        }
        this.emitHudSnapshot(true);
      } else {
        this.inspector?.onPlayerStumble();
      }
      if (!this.tuning.reduceMotion) {
        this.hitstop.trigger(HITSTOP_DURATIONS.stumble);
        this.impactFlash.trigger(0.18, '#fff4da', 7.5);
      }
      if (this.player) {
        const px = this.player.getX();
        const py = this.player.getY();
        if (burstKind === 'leaf' || burstKind === 'paper') {
          this.vfx.emitBurst(px, py + STUMBLE_BURST_HEIGHT_Y, 0, burstKind, 18);
          this.vfx.emitBurst(px, py + 0.35, 0, 'dust', 6);
          this.vfx.triggerPulseRing(
            px,
            py + STUMBLE_BURST_HEIGHT_Y,
            0,
            burstKind === 'leaf' ? '#63ea8a' : '#ffebb5',
            1.35,
            0.28,
            false,
          );
        } else {
          this.vfx.emitBurst(px, py + STUMBLE_BURST_HEIGHT_Y, 0, 'diamond', 12);
          this.vfx.triggerPulseRing(px, py + STUMBLE_BURST_HEIGHT_Y, 0, '#8cf2ff', 1.45, 0.28, false);
        }
      }
    });
    this.events.on('StumbleRecovered', () => {
      this.emitHudSnapshot(false);
    });
    this.events.on('HoverboardShieldUsed', () => {
      this.hoverboardRemaining = 0;
      this.notifyAchievements(this.meta.incrementStat('boardsBroken', 1));
      this.pool.clearObstaclesNearPlayer(22);
      this.inspector?.onRevive();
      this.audio.playStumble();
      this.cameraCtrl.triggerStumbleShake();
      this.cameraCtrl.triggerFovPunch(4.2);
      triggerHaptic(this.tuning.hapticsEnabled, [55, 30, 75]);
      if (!this.tuning.reduceMotion) {
        this.hitstop.trigger(HITSTOP_DURATIONS.shieldSave);
        this.impactFlash.trigger(0.32, '#ffd86b', 5.5);
      }
      if (this.player) {
        const px = this.player.getX();
        const py = this.player.getY();
        this.vfx.emitBurst(px, py + CRASH_BURST_HEIGHT_Y, 0, 'diamond', 24);
        this.vfx.triggerPulseRing(px, py + 0.16, 0, '#8cf2ff', 3.4, 0.42, true);
        this.vfx.triggerPulseRing(px, py + CRASH_BURST_HEIGHT_Y, 0, '#ffd85a', 2.4, 0.36, false);
      }
      this.callbacks.onMilestone('24K SHIELD SAVED YOU!', 'Hoverboard absorbed the impact');
      this.emitHudSnapshot(true);
    });
    this.events.on('CrashTriggered', ({ caughtByInspector, reason, hitType }) => {
      this.audio.playCrash(caughtByInspector);
      this.audio.stopMusic();
      this.pool.activateCrashCoastPast(this.speedCtrl.getSpeed());
      triggerHaptic(this.tuning.hapticsEnabled, [80, 30, 110]);
      this.cameraCtrl.triggerStumbleShake();
      this.cameraCtrl.setMode('crash');
      if (!this.tuning.reduceMotion) {
        this.hitstop.trigger(HITSTOP_DURATIONS.crash);
        this.impactFlash.trigger(0.34, '#ffe5c4', 4.8);
      }
      this.hoverboardRemaining = 0;
      this.jetpackRemaining = 0;
      this.sneakersRemaining = 0;
      this.magnetRemaining = 0;
      this.multiplierRemaining = 0;
      this.pool.setJetpackFlightActive(false);
      this.crashReason = reason;
      this.crashHitType = hitType;
      this.caughtByInspector = caughtByInspector;
      if (this.player) {
        this.player.setHoverboardActive(false);
        this.player.setSneakersActive(false);
        this.player.setJetpackActive(false);
        const px = this.player.getX();
        const py = this.player.getY();
        this.inspector?.onCrash(px, py, caughtByInspector);
        this.vfx.emitBurst(px, py + CRASH_BURST_HEIGHT_Y, 0, 'gold', 20);
        this.vfx.triggerPulseRing(px, py + CRASH_BURST_HEIGHT_Y, 0, '#ffd561', 2.6, 0.4, false);
      }
      const wholeDistOnCrash = Math.floor(this.distance);
      if (wholeDistOnCrash > this.lastStatDist) {
        this.notifyAchievements(this.meta.incrementStat('totalDistance', wholeDistOnCrash - this.lastStatDist));
        this.lastStatDist = wholeDistOnCrash;
      }
      this.runIsNewRecord = !this.sandboxUsedInRun && Math.floor(this.score) > this.highScore;
      if (!this.sandboxUsedInRun) {
        this.notifyAchievements(this.meta.recordBestScore(this.score));
        this.highScore = this.meta.getSnapshot().stats.bestScore;
        if (!this.mutatorBonusAwarded && this.mutatorId !== 'none') {
          const bonus = computeMutatorBonusCoins(this.mutatorId, this.distance);
          if (bonus > 0) {
            this.mutatorBonusAwarded = true;
            this.coins += bonus;
            this.meta.addCoins(bonus);
            this.callbacks.onMilestone(
              `${getMutatorById(this.mutatorId).label.toUpperCase()} BONUS!`,
              `+${bonus} ₹ Mutator Reward`,
            );
          }
        }
      }

      const snap = this.meta.getSnapshot();
      const keyCost = getKeyReviveCost(this.keyRevivesUsed);
      const coinCost = getCoinReviveCost(this.coinRevivesUsed);
      const canOfferRevive =
        this.revivesUsed === 0 || snap.vaultKeys >= keyCost || snap.bankCoins >= coinCost;
      this.phase = canOfferRevive ? 'revive' : 'gameover';
      this.emitHudSnapshot(true);
    });
  }

  private ensureComposer(): void {
    if (this.composer || this.isSoftwareGl) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const dpr = this.renderer.getPixelRatio();
    const msaaSamples = this.renderer.capabilities.isWebGL2 ? 4 : 0;
    const composerTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.round(w * dpr)),
      Math.max(1, Math.round(h * dpr)),
      {
        type: THREE.HalfFloatType,
        samples: msaaSamples,
      },
    );
    this.composer = new EffectComposer(this.renderer, composerTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.addPass(new RenderPass(this.scene, this.cameraCtrl.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.25, 0.36, 0.94);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  private disposeComposer(): void {
    if (!this.composer) return;
    this.composer.dispose();
    this.composer = null;
    this.bloomPass = null;
  }

  private ensureBotRivalMesh(): THREE.Group {
    if (this.botRivalGroup) return this.botRivalGroup;
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#00e5ff',
      emissive: '#0099cc',
      emissiveIntensity: 0.72,
      metalness: 0.6,
      roughness: 0.2,
      transparent: true,
      opacity: 0.82,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#ffd85a',
      emissive: '#d49000',
      emissiveIntensity: 0.65,
      metalness: 0.85,
      roughness: 0.16,
    });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.72, 6, 10), bodyMat);
    torso.position.y = 0.92;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), goldMat);
    head.position.y = 1.66;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 20), goldMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.06;
    g.add(torso, head, halo);
    g.visible = false;
    this.scene.add(g);
    this.botRivalGroup = g;
    return g;
  }

  private disposeBotRivalMesh(): void {
    if (!this.botRivalGroup) return;
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();
    this.botRivalGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (!seenGeos.has(obj.geometry)) {
          seenGeos.add(obj.geometry);
          obj.geometry.dispose();
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && !seenMats.has(m)) {
            seenMats.add(m);
            m.dispose();
          }
        }
      }
    });
    this.scene.remove(this.botRivalGroup);
    this.botRivalGroup = null;
  }

  private async ensureTreesLoaded(): Promise<void> {
    if (this.treesLoaded || this.loadingTrees || this.disposed) return;
    this.loadingTrees = true;
    try {
      const treeUrls = [
        './models/tree_coconut.glb',
        './models/tree_big.glb',
        './models/tree_banana.glb',
        './models/tree_anime1.glb',
        './models/tree_anime2.glb',
      ];
      const gltfs = await Promise.all(treeUrls.map((u) => this.loadGlb(u)));
      if (this.disposed) return;
      this.treesLoaded = true;
      this.builder.setTreeAssets(gltfs.map((g) => g.scene));
    } catch (err) {
      console.warn('[GameEngine] Lazy tree load skipped:', err);
    } finally {
      this.loadingTrees = false;
    }
  }

  private loadGlb(url: string): Promise<GLTF> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error(`Timed out loading ${url}`));
        }
      }, 25000);
      this.gltfLoader.load(
        url,
        (gltf) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(gltf);
        },
        undefined,
        (err) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  private yieldFrame(): Promise<void> {
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        window.setTimeout(resolve, 16);
      }
    });
  }

  private waitMs(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  private ensureCharactersLoaded(): Promise<void> {
    if (this.player && this.inspector) return Promise.resolve();
    if (!this.characterLoadPromise) {
      this.characterLoadPromise = (async () => {
        const [sheruGltf, inspectorGltf] = await Promise.all([
          this.loadGlb('./models/sheru.glb'),
          this.loadGlb('./models/tax_inspector.glb'),
        ]);
        if (this.disposed) return;
        this.player = new PlayerController(sheruGltf, this.scene, this.tex, this.tuning, this.events, this.input);
        this.player.applyOutfitPalette(this.meta.getSnapshot().selectedOutfitId);
        this.inspector = new InspectorController(inspectorGltf, this.scene, this.tex, this.tuning);
        this.player.resetToIntro();
        this.inspector.resetToIntro();
        if (this.phase === 'intro') {
          this.renderFrame();
        }
      })().catch((err) => {
        this.characterLoadPromise = null;
        throw err;
      });
    }
    return this.characterLoadPromise;
  }

  private bootstrapIntro(): void {
    this.dracoLoader.setDecoderPath('./draco/');
    this.gltfLoader.setDRACOLoader(this.dracoLoader);

    this.phase = 'intro';
    this.input.setEnabled(false);
    this.pool.resetIntroStage();
    this.cameraCtrl.setMode('intro');
    this.cameraCtrl.update(0.016, 0, 0, 0, this.isPortrait());

    // Preload characters silently in the background so Sheru appears at the gate without blocking the Title Screen
    void this.ensureCharactersLoaded().catch(() => undefined);

    this.emitHudSnapshot(true);
    this.lastTime = performance.now();
    this.renderFrame();
    this.scheduleNextFrame();

    if (new URLSearchParams(window.location.search).has('autostart')) {
      this.startRun();
    }
  }

  private setLoad(progress: number, label: string): void {
    this.loadProgress = Math.max(0, Math.min(1, progress));
    this.loadLabel = label;
    this.emitHudSnapshot(true);
  }

  startRun(): void {
    this.audio.unlock();
    if (this.preparingRun || this.phase === 'loading') return;
    if (this.worldAssetsReady && this.player && this.inspector) {
      this.launchPreparedRun();
      return;
    }
    void this.prepareAndStartRun();
  }

  retryPrepare(): void {
    this.loadError = null;
    this.preparingRun = false;
    this.startRun();
  }

  private async prepareAndStartRun(): Promise<void> {
    this.preparingRun = true;
    this.loadError = null;
    this.phase = 'loading';
    this.cancelScheduledFrame();
    const prepStartMs = performance.now();
    const isAutostart = new URLSearchParams(window.location.search).has('autostart');
    this.setLoad(0.06, PREPARE_LABELS.start);

    try {
      await this.yieldFrame();
      if (this.disposed) return;

      await this.ensureCharactersLoaded();
      if (this.disposed) return;
      this.setLoad(0.24, PREPARE_LABELS.characters);

      const busKeys: BusVariant[] = ['adlmet', 'maroon', 'ptv', 'brisbane', 'blue', 'translink'];
      const treeUrls = [
        './models/tree_coconut.glb',
        './models/tree_big.glb',
        './models/tree_banana.glb',
        './models/tree_anime1.glb',
        './models/tree_anime2.glb',
      ];
      const profile = getQualityProfile(this.resolvedQuality);
      const totalAssets = busKeys.length + 1 + (profile.loadTreeModels ? treeUrls.length : 0);
      let loadedAssetsCount = 0;
      const trackAsset = <T>(p: Promise<T>): Promise<T> =>
        p.then((res) => {
          loadedAssetsCount += 1;
          if (!this.disposed) {
            this.setLoad(
              computeStepProgress(loadedAssetsCount, totalAssets, 0.24, 0.62),
              PREPARE_LABELS.world,
            );
          }
          return res;
        });

      const [busGltfs, trafficGltf, treeGltfs] = await Promise.all([
        Promise.all(busKeys.map((k) => trackAsset(this.loadGlb(`./models/bus_${k}.glb`)))),
        trackAsset(this.loadGlb('./models/traffic_light.glb')),
        profile.loadTreeModels
          ? Promise.all(treeUrls.map((u) => trackAsset(this.loadGlb(u))))
          : Promise.resolve([] as GLTF[]),
      ]);
      if (this.disposed) return;

      const buses = {} as Record<BusVariant, THREE.Group>;
      busKeys.forEach((k, idx) => {
        buses[k] = busGltfs[idx].scene;
      });
      const worldAssets: LoadedWorldAssets = {
        buses,
        trafficLight: trafficGltf.scene,
        trees: treeGltfs.map((g) => g.scene),
      };
      this.treesLoaded = profile.loadTreeModels && treeGltfs.length > 0;
      this.builder.setLoadedAssets(worldAssets);

      // Build and warm ONE chunk template per frame so shaders compile incrementally without stacking 18 chunks in one draw call
      const totalTemplates = this.pool.getTemplateCount();
      for (let i = 0; i < totalTemplates; i++) {
        if (this.disposed) return;
        const chunk = this.pool.prewarmTemplateAt(i);
        if (chunk) {
          if (!this.isSoftwareGl && typeof this.renderer.compileAsync === 'function') {
            await this.renderer.compileAsync(chunk.group, this.cameraCtrl.camera, this.scene);
            if (this.disposed) return;
          }
          this.pool.finishPrewarm([chunk]);
        }
        this.setLoad(computeStepProgress(i + 1, totalTemplates, 0.62, 0.88), PREPARE_LABELS.prewarm);
        await this.yieldFrame();
      }
      if (this.disposed) return;

      this.setLoad(0.92, PREPARE_LABELS.shaders);
      this.pool.reset(0);
      this.cameraCtrl.update(0.016, 0, 0, 0, this.isPortrait());
      if (!this.isSoftwareGl) {
        if (typeof this.renderer.compileAsync === 'function') {
          await this.renderer.compileAsync(this.scene, this.cameraCtrl.camera);
        } else {
          this.renderer.compile(this.scene, this.cameraCtrl.camera);
        }
        if (this.disposed) return;
      }
      this.renderFrame();

      // Ensure cached desktop loads smoothly fill to 100% before launching
      if (!isAutostart) {
        const elapsed = performance.now() - prepStartMs;
        const minBarMs = 950;
        if (elapsed < minBarMs) {
          this.setLoad(0.96, PREPARE_LABELS.shaders);
          await this.waitMs(Math.max(120, minBarMs - elapsed));
          if (this.disposed) return;
        }
      }

      this.setLoad(1.0, PREPARE_LABELS.ready);
      if (!isAutostart) {
        await this.waitMs(160);
        if (this.disposed) return;
      }

      this.worldAssetsReady = true;
      this.preparingRun = false;
      this.launchPreparedRun();
    } catch {
      if (this.disposed) return;
      this.preparingRun = false;
      this.loadError = 'Could not download 3D assets. Please check your connection and retry.';
      this.emitHudSnapshot(true);
    }
  }

  private launchPreparedRun(): void {
    if (!this.player || !this.inspector) return;
    this.meta.beginRun();
    this.cachedBaseMultiplier = this.meta.getSnapshot().baseMultiplier;
    this.audio.unlock();
    this.audio.setMusicState('run');
    this.audio.startMusic();
    this.audio.playWhistle('start');
    this.input.setEnabled(true);

    this.elapsedRunTime = 0;
    this.lastFlyingCoinEmitMs = 0;
    this.fixedAccumulator = 0;
    this.distance = 0;
    this.lastMissionDist = 0;
    this.lastStatDist = 0;
    this.score = 0;
    this.coins = 0;
    this.nextMilestoneIdx = 0;
    this.magnetRemaining = 0;
    this.magnetDurationActive = this.meta.getPowerupDuration('magnet');
    this.multiplierRemaining = 0;
    this.multiplierDurationActive = this.meta.getPowerupDuration('multiplier');
    this.hoverboardRemaining = 0;
    this.jetpackRemaining = 0;
    this.jetpackDurationActive = this.meta.getPowerupDuration('jetpack');
    this.jetpackExhaustTimer = 0;
    this.sneakersRemaining = 0;
    this.sneakersDurationActive = this.meta.getPowerupDuration('sneakers');
    this.scoreBoosterCountRun = 0;
    this.runLauncherRemaining = 4.5;
    const initialMeta = this.meta.getSnapshot();
    this.wordHuntMask = initialMeta.dailyWord.mask;
    this.wordHuntCompletedCount = initialMeta.dailyWord.completionsToday;
    this.wordLettersCollectedRun = 0;
    this.runStumbles = 0;
    this.zeroStumble1kAwarded = false;
    this.runCoinStreak = 0;
    this.lastCoinPickupAtMs = 0;
    this.nearMissCount = 0;
    this.nearMissBannerSeq = 0;
    this.nearMissLabel = '';
    this.missionsCompletedRun = 0;
    this.revivesUsed = 0;
    this.keyRevivesUsed = 0;
    this.coinRevivesUsed = 0;
    this.sandboxUsedInRun = this.sandboxMode;
    this.crashReason = '';
    this.crashHitType = '';
    this.caughtByInspector = false;
    this.runIsNewRecord = false;
    this.resumeCountdownSec = 0;
    this.lastCountdownBeat = 0;
    this.calloutSeq = 0;
    this.calloutLabel = '';
    this.roofVaultsRun = 0;
    this.cleanSlidesRun = 0;
    this.missionToastSeq = 0;
    this.missionToastLabel = '';
    this.freezeWatchdog.reset();
    this.lastDistrictKind = 'mansion';
    this.hitstop.reset();
    this.impactFlash.reset();
    if (this.flashOverlayEl) this.flashOverlayEl.style.opacity = '0';
    this.autoQualityState = createAutoQualityState();
    this.fpsTimer = 0;
    this.fpsFrames = 0;
    if (this.tuning.qualityTier === 'auto' && this.resolvedQuality !== this.baselineAutoTier) {
      this.applyResolvedQuality(this.baselineAutoTier);
    }

    const shouldRunTutorial = !initialMeta.tutorialCompleted;
    this.tutorialActive = shouldRunTutorial;
    this.tutorialStep = 'left';
    this.tutorialObstaclePending = false;
    this.pool.setTutorialMode(shouldRunTutorial);

    const mutator = getMutatorById(this.mutatorId);
    this.mutatorBonusAwarded = false;
    this.lavaState = createLavaBonusState();
    this.botState = createBotRivalState(this.botRaceEnabled, BOT_RACE_TARGET_M);
    this.photoMode = false;
    if (this.botRaceEnabled) {
      const rival = this.ensureBotRivalMesh();
      rival.visible = true;
      rival.position.set(this.botState.rivalLane * this.tuning.laneWidth, 0, this.botState.relativeZ);
    } else if (this.botRivalGroup) {
      this.botRivalGroup.visible = false;
    }

    this.speedCtrl.setSpeedMultiplier(mutator.speedMult);
    this.speedCtrl.reset();
    this.pool.setHideCoins(mutator.hideCoins);
    this.pool.reset(0);
    this.pool.setJetpackFlightActive(false);
    this.pool.setDailyWordLetters(getWordLetters(initialMeta.dailyWord.word));
    this.pool.setWordHuntNextLetterIndex(getNextNeededLetterIndex(this.wordHuntMask, initialMeta.dailyWord.word.length));
    this.env.setDistrictMood('mansion', 2.0);
    this.player.applyOutfitPalette(initialMeta.selectedOutfitId);
    this.player.resetToIntro();
    this.player.setTutorialSafeMode(shouldRunTutorial);
    this.player.startRun();
    this.inspector.startChaseIntro();
    this.cameraCtrl.setMode('transition');
    this.phase = 'playing';
    this.emitHudSnapshot(true);

    this.lastTime = performance.now();
    this.renderFrame();
    this.scheduleNextFrame();
  }

  activateHoverboard(): void {
    if (getMutatorById(this.mutatorId).disableHoverboards) {
      this.callbacks.onMilestone('BOARDS LOCKED', 'Pure Skill mutator active this run!');
      return;
    }
    if (
      this.phase !== 'playing' ||
      !this.player ||
      this.hoverboardRemaining > 0 ||
      this.jetpackRemaining > 0
    ) {
      return;
    }
    const isFreeTutorialBoard = this.tutorialActive && this.tutorialStep === 'hoverboard';
    if (!this.meta.consumeHoverboard()) {
      if (!isFreeTutorialBoard) {
        this.callbacks.onMilestone('NO HOVERBOARDS!', 'Buy 24K Gold Boards in Luxury Vault');
        this.emitHudSnapshot(true);
        return;
      }
    }
    this.hoverboardRemaining = this.hoverboardDuration;
    this.player.setHoverboardActive(true);
    this.notifyAchievements(this.meta.incrementStat('totalHoverboardsUsed', 1));
    this.audio.playPowerup();
    triggerHaptic(this.tuning.hapticsEnabled, [25]);
    this.vfx.emitBurst(this.player.getX(), this.player.getY() + 0.2, 0, 'diamond', 14);
    this.callbacks.onMilestone('24K HOVERBOARD!', '14s Crash Shield Active');
    if (this.tutorialActive) {
      this.progressTutorial('hoverboard');
    }
    this.emitHudSnapshot(true);
  }

  private progressTutorial(event: TutorialInputEvent): void {
    if (!this.tutorialActive) return;
    const next = advanceTutorialStep(this.tutorialStep, event);
    if (next === this.tutorialStep) return;
    this.tutorialStep = next;
    if (next === 'done') {
      this.finishTutorial(true);
      return;
    }
    this.tutorialObstaclePending = next === 'jump' || next === 'slide';
    if (this.tutorialObstaclePending) {
      const lane = (this.player?.getTargetLane() ?? 0) as -1 | 0 | 1;
      this.pool.spawnTutorialChunk(next === 'jump' ? 'jump_barricade' : 'slide_arch', lane, 22);
      this.tutorialObstaclePending = false;
    }
    this.audio.playPowerup();
    this.emitHudSnapshot(true);
  }

  private finishTutorial(showCelebrate: boolean): void {
    this.tutorialActive = false;
    this.tutorialObstaclePending = false;
    this.player?.setTutorialSafeMode(false);
    this.pool.setTutorialMode(false);
    this.meta.setPreferences({ tutorialCompleted: true });
    if (showCelebrate) {
      this.audio.playMilestone();
      this.callbacks.onMilestone('READY FOR MUMBAI!', 'Tutorial Complete — Outrun the Audit');
    }
    this.emitHudSnapshot(true);
  }

  skipTutorial(): void {
    if (!this.tutorialActive) return;
    this.finishTutorial(false);
  }

  replayTutorial(): void {
    this.meta.setPreferences({ tutorialCompleted: false });
    this.tutorialStep = 'left';
    this.emitHudSnapshot(true);
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    this.meta.setPreferences({ muted });
    this.emitHudSnapshot(true);
  }

  setMusicMuted(musicMuted: boolean): void {
    this.audio.setMusicMuted(musicMuted);
    this.meta.setPreferences({ musicMuted });
    this.emitHudSnapshot(true);
  }

  setHighContrast(enabled: boolean): void {
    this.highContrast = enabled;
    this.meta.setPreferences({ highContrast: enabled });
    this.builder.setHighContrastMode(enabled);
    this.emitHudSnapshot(true);
  }

  setLocale(locale: AppLocale): void {
    this.locale = locale;
    this.meta.setPreferences({ locale });
    this.emitHudSnapshot(true);
  }

  setMutator(id: WeekendMutatorId): void {
    this.mutatorId = id;
    const def = getMutatorById(id);
    this.speedCtrl.setSpeedMultiplier(def.speedMult);
    this.pool.setHideCoins(def.hideCoins);
    this.emitHudSnapshot(true);
  }

  setBotRaceEnabled(enabled: boolean): void {
    this.botRaceEnabled = enabled;
    if (!enabled && this.botRivalGroup) {
      this.botRivalGroup.visible = false;
    }
    this.emitHudSnapshot(true);
  }

  setPhotoMode(enabled: boolean): void {
    if (this.phase !== 'paused') {
      this.photoMode = false;
      this.emitHudSnapshot(true);
      return;
    }
    this.photoMode = enabled;
    if (enabled && this.player) {
      this.cameraCtrl.applyPhotoOrbit(
        this.photoAngleDeg,
        this.photoZoomDist,
        this.player.getX(),
        this.player.getY(),
      );
      this.renderFrame();
    } else if (!enabled && this.player) {
      this.cameraCtrl.restoreRunFraming(
        this.player.getX(),
        this.player.getY(),
        this.speedCtrl.getSpeedProgress(),
        this.isPortrait(),
        isTunnelDistrict(this.currentDistrictKind()),
      );
      this.renderFrame();
    }
    this.emitHudSnapshot(true);
  }

  setPhotoOrbit(angleDeg: number, zoomDist: number): void {
    this.photoAngleDeg = angleDeg;
    this.photoZoomDist = zoomDist;
    if (this.phase === 'paused' && this.photoMode && this.player) {
      this.cameraCtrl.applyPhotoOrbit(
        this.photoAngleDeg,
        this.photoZoomDist,
        this.player.getX(),
        this.player.getY(),
      );
      this.renderFrame();
    }
  }

  activateHeadstart(): void {
    if (this.phase !== 'playing' || !this.player || this.runLauncherRemaining <= 0 || this.jetpackRemaining > 0) {
      return;
    }
    if (!this.meta.consumeHeadstart()) return;
    this.notifyAchievements(this.meta.incrementStat('headstartsUsed', 1));
    const speed = Math.max(14, this.speedCtrl.getSpeed());
    const flightDuration = Math.max(8.5, Math.min(13.5, HEADSTART_FLIGHT_METERS / speed));
    this.jetpackDurationActive = flightDuration;
    this.jetpackRemaining = flightDuration;
    this.jetpackExhaustTimer = 0;
    this.player.setJetpackActive(true);
    this.pool.setJetpackFlightActive(true);
    this.audio.playJetpackLaunch();
    triggerHaptic(this.tuning.hapticsEnabled, [30, 20, 40]);
    this.vfx.emitBurst(this.player.getX(), this.player.getY() + 0.4, 0, 'diamond', 18);
    this.callbacks.onMilestone('VIP HEADSTART!', `Sky-cruise above traffic for ${HEADSTART_FLIGHT_METERS}m`);
    this.emitHudSnapshot(true);
  }

  activateMegaHeadstart(): void {
    if (this.phase !== 'playing' || !this.player || this.runLauncherRemaining <= 0 || this.jetpackRemaining > 0) {
      return;
    }
    if (!this.meta.consumeMegaHeadstart()) return;
    const speed = Math.max(14, this.speedCtrl.getSpeed());
    const flightDuration = Math.max(15.0, Math.min(24.0, MEGA_HEADSTART_FLIGHT_METERS / speed));
    this.jetpackDurationActive = flightDuration;
    this.jetpackRemaining = flightDuration;
    this.jetpackExhaustTimer = 0;
    this.player.setJetpackActive(true);
    this.pool.setJetpackFlightActive(true);
    this.audio.playJetpackLaunch();
    triggerHaptic(this.tuning.hapticsEnabled, [35, 25, 50]);
    this.vfx.emitBurst(this.player.getX(), this.player.getY() + 0.45, 0, 'gold', 24);
    this.callbacks.onMilestone('MEGA HEADSTART!', `Private-jet sky cruise for ${MEGA_HEADSTART_FLIGHT_METERS}m!`);
    this.emitHudSnapshot(true);
  }

  activateScoreBooster(): void {
    if (
      this.phase !== 'playing' ||
      this.runLauncherRemaining <= 0 ||
      this.scoreBoosterCountRun >= MAX_SCORE_BOOSTERS_PER_RUN
    ) {
      return;
    }
    if (!this.meta.consumeScoreBooster()) return;
    this.scoreBoosterCountRun += 1;
    this.audio.playPowerup();
    triggerHaptic(this.tuning.hapticsEnabled, [25]);
    if (this.player) {
      this.vfx.emitBurst(this.player.getX(), this.player.getY() + 0.35, 0, 'gold', 14);
    }
    this.callbacks.onMilestone(
      `+${SCORE_BOOSTER_STEP}× SCORE BOOSTER!`,
      `Active for entire run (${this.scoreBoosterCountRun}/${MAX_SCORE_BOOSTERS_PER_RUN})`,
    );
    this.emitHudSnapshot(true);
  }

  buyHoverboard(): void {
    if (this.meta.buyHoverboard()) {
      this.audio.playPowerup();
      triggerHaptic(this.tuning.hapticsEnabled, [25]);
      this.emitHudSnapshot(true);
    }
  }

  buyHeadstart(): void {
    if (this.meta.buyHeadstart()) {
      this.audio.playPowerup();
      triggerHaptic(this.tuning.hapticsEnabled, [25]);
      this.emitHudSnapshot(true);
    }
  }

  buyMegaHeadstart(): void {
    if (this.meta.buyMegaHeadstart()) {
      this.audio.playPowerup();
      triggerHaptic(this.tuning.hapticsEnabled, [25]);
      this.emitHudSnapshot(true);
    }
  }

  buyScoreBooster(): void {
    if (this.meta.buyScoreBooster()) {
      this.audio.playPowerup();
      triggerHaptic(this.tuning.hapticsEnabled, [25]);
      this.emitHudSnapshot(true);
    }
  }

  upgradePowerup(kind: UpgradeablePowerup): void {
    if (this.meta.upgradePowerup(kind)) {
      this.audio.playMilestone();
      triggerHaptic(this.tuning.hapticsEnabled, [25]);
      this.emitHudSnapshot(true);
    }
  }

  selectOutfit(outfitId: string): void {
    if (this.meta.selectOutfit(outfitId)) {
      this.player?.applyOutfitPalette(outfitId);
      this.audio.playPowerup();
      triggerHaptic(this.tuning.hapticsEnabled, [18]);
      this.emitHudSnapshot(true);
    }
  }

  unlockOutfit(outfitId: string): boolean {
    const res = this.meta.unlockOutfit(outfitId);
    if (res.ok) {
      this.player?.applyOutfitPalette(outfitId);
      this.audio.playMilestone();
      triggerHaptic(this.tuning.hapticsEnabled, [30]);
      this.notifyAchievements(res.unlockedAchievements);
      this.callbacks.onMilestone(`OUTFIT UNLOCKED!`, getOutfitById(outfitId).name);
      this.emitHudSnapshot(true);
    }
    return res.ok;
  }

  claimDailyLoginReward(): DailyStreakReward | null {
    const res = this.meta.claimDailyLoginReward();
    if (res.reward) {
      this.audio.playCrateReveal(res.newStreak === 7);
      triggerHaptic(this.tuning.hapticsEnabled, [30, 20, 40]);
      this.notifyAchievements(res.unlockedAchievements);
      this.callbacks.onMilestone(`DAY ${res.newStreak} REWARD!`, res.reward.label);
      this.emitHudSnapshot(true);
    }
    return res.reward;
  }

  claimWeeklyTokenMilestone(tierIdx: number): WeeklyTokenMilestone | null {
    const res = this.meta.claimWeeklyTokenMilestone(tierIdx);
    if (res.milestone) {
      this.audio.playCrateReveal(res.milestone.crates > 0);
      triggerHaptic(this.tuning.hapticsEnabled, [30, 20, 40]);
      this.notifyAchievements(res.unlockedAchievements);
      this.callbacks.onMilestone('LOTUS MILESTONE!', res.milestone.label);
      this.emitHudSnapshot(true);
    }
    return res.milestone;
  }

  skipMission(missionId: string): boolean {
    const res = this.meta.skipMission(missionId);
    if (res.ok) {
      this.audio.playPowerup();
      if (res.leveledUpMultiplier !== null) {
        this.cachedBaseMultiplier = res.leveledUpMultiplier;
        this.callbacks.onMilestone(`SCORE MULTIPLIER ${res.leveledUpMultiplier}×!`, 'Mission Set Complete');
      }
      if (res.bonusCrateEarned) {
        this.callbacks.onMilestone('MAHARAJA SUPER CRATE!', 'Earned in the Luxury Vault!');
      }
      this.notifyAchievements(res.unlockedAchievements);
      this.emitHudSnapshot(true);
    }
    return res.ok;
  }

  openPendingCrate(): CrateReward | null {
    const reward = this.meta.openPendingCrate();
    if (reward) {
      this.audio.playCrateReveal(reward.tier === 'maharaja');
      triggerHaptic(this.tuning.hapticsEnabled, [35, 25, 45]);
      this.emitHudSnapshot(true);
    }
    return reward;
  }

  buyAndOpenVelvetCrate(): CrateReward | null {
    const reward = this.meta.buyAndOpenVelvetCrate();
    if (reward) {
      this.audio.playCrateReveal(false);
      triggerHaptic(this.tuning.hapticsEnabled, [30]);
      this.emitHudSnapshot(true);
    }
    return reward;
  }

  buyAndOpenMaharajaCrate(): CrateReward | null {
    const reward = this.meta.buyAndOpenMaharajaCrate();
    if (reward) {
      this.audio.playCrateReveal(true);
      triggerHaptic(this.tuning.hapticsEnabled, [40, 25, 55]);
      this.emitHudSnapshot(true);
    }
    return reward;
  }

  enterMenuAudio(): void {
    if (this.phase === 'intro') {
      this.audio.setMusicState('menu');
      this.audio.startMusic();
    }
  }

  reviveRun(mode: 'auto' | 'key' | 'coin' = 'auto'): void {
    if (this.phase !== 'revive' || !this.player || !this.inspector) return;
    if (this.revivesUsed > 0) {
      const keyCost = getKeyReviveCost(this.keyRevivesUsed);
      const coinCost = getCoinReviveCost(this.coinRevivesUsed);
      const snap = this.meta.getSnapshot();
      const canKey = snap.vaultKeys >= keyCost;
      const canCoin = snap.bankCoins >= coinCost;
      if (mode === 'key' || (mode === 'auto' && canKey)) {
        if (!this.meta.spendVaultKeys(keyCost)) {
          this.declineRevive();
          return;
        }
        this.keyRevivesUsed += 1;
      } else if (canCoin) {
        if (!this.meta.spendCoins(coinCost)) {
          this.declineRevive();
          return;
        }
        this.coinRevivesUsed += 1;
      } else {
        this.declineRevive();
        return;
      }
    }
    this.revivesUsed += 1;
    this.jetpackRemaining = 0;
    this.sneakersRemaining = 0;
    this.pool.setJetpackFlightActive(false);
    this.pool.clearObstaclesNearPlayer(24);
    this.player.revive();
    this.player.setSneakersActive(false);
    this.inspector.onRevive();
    this.cameraCtrl.setMode('run');
    this.audio.unlock();
    this.audio.setMusicState('run');
    this.audio.startMusic();
    triggerHaptic(this.tuning.hapticsEnabled, [25]);
    this.freezeWatchdog.reset();
    this.phase = 'playing';
    this.lastTime = performance.now();
    this.callbacks.onMilestone('SECOND CHANCE!', '2.5s Tax Audit Immunity Active');
    this.emitHudSnapshot(true);
  }

  declineRevive(): void {
    if (this.phase !== 'revive') return;
    this.phase = 'gameover';
    this.emitHudSnapshot(true);
  }

  pause(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.resumeCountdownSec = 0;
    this.lastCountdownBeat = 0;
    this.input.setEnabled(false);
    this.audio.pauseMusic();
    this.emitHudSnapshot(true);
  }

  togglePause(): void {
    if (this.phase === 'playing') {
      if (this.resumeCountdownSec > 0) {
        this.pause();
      } else {
        this.pause();
      }
    } else if (this.phase === 'paused') {
      this.resume();
    }
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    if (this.photoMode && this.player) {
      this.photoMode = false;
      this.cameraCtrl.restoreRunFraming(
        this.player.getX(),
        this.player.getY(),
        this.speedCtrl.getSpeedProgress(),
        this.isPortrait(),
        isTunnelDistrict(this.currentDistrictKind()),
      );
    } else {
      this.photoMode = false;
    }
    this.phase = 'playing';
    this.resumeCountdownSec = 1.5;
    this.lastCountdownBeat = 3;
    this.input.setEnabled(false);
    this.audio.unlock();
    this.audio.playCountdownTick(false);
    this.lastTime = performance.now();
    this.fpsTimer = 0;
    this.fpsFrames = 0;
    this.emitHudSnapshot(true);
  }

  backToMansion(): void {
    this.audio.stopMusic();
    this.audio.setMusicState('menu');
    this.preparingRun = false;
    this.photoMode = false;
    this.loadError = null;
    this.phase = 'intro';
    this.input.setEnabled(false);
    this.distance = 0;
    this.lastDistrictKind = 'mansion';
    this.env.setDistrictMood('mansion', 2.0);
    this.pool.resetIntroStage();
    this.player?.resetToIntro();
    this.inspector?.resetToIntro();
    this.cameraCtrl.setMode('intro');
    this.emitHudSnapshot(true);
    this.lastTime = performance.now();
    this.renderFrame();
    this.scheduleNextFrame();
  }

  setQualityPreference(pref: QualityPreference): void {
    this.tuning.qualityTier = pref;
    this.meta.setPreferences({ qualityTier: pref });
    this.autoQualityState = createAutoQualityState();
    const nextTier = resolveQualityTier(pref, this.deviceCaps);
    this.applyResolvedQuality(nextTier);
    this.fpsTimer = 0;
    this.fpsFrames = 0;
    this.emitHudSnapshot(true);
  }

  private applyResolvedQuality(tier: ResolvedQualityTier): void {
    this.resolvedQuality = tier;
    const profile = getQualityProfile(tier);
    this.tuning.bloomEnabled = profile.bloomEnabled;
    this.tuning.shadowsEnabled = profile.shadowsEnabled;

    const dpr = this.isSoftwareGl ? 0.5 : Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    const allowShadows = !this.isSoftwareGl && this.tuning.shadowsEnabled;
    this.env.setShadowsEnabled(allowShadows);
    this.renderer.shadowMap.enabled = allowShadows;
    this.pool.setMaxVisibleAhead(profile.maxVisibleAhead);
    this.vfx.setParticleScale(profile.particleScale);
    this.builder.setCoinGlintEnabled(profile.coinGlintEnabled);
    if (!this.isSoftwareGl && this.tuning.bloomEnabled) {
      this.ensureComposer();
    } else {
      this.disposeComposer();
    }
    if (profile.loadTreeModels && !this.treesLoaded && this.worldAssetsReady) {
      void this.ensureTreesLoaded();
    }
    this.handleResize();
  }

  setSandboxMode(enabled: boolean): void {
    this.sandboxMode = enabled;
    if (enabled && this.phase === 'playing') {
      this.sandboxUsedInRun = true;
    }
    if (!enabled) {
      this.tuning.minSpeed = DEFAULT_TUNING.minSpeed;
      this.tuning.maxSpeed = DEFAULT_TUNING.maxSpeed;
      this.tuning.jumpHeight = DEFAULT_TUNING.jumpHeight;
      this.tuning.jumpGravityMultNormal = DEFAULT_TUNING.jumpGravityMultNormal;
    }
    this.emitHudSnapshot(true);
  }

  updateTuning(patch: Partial<GameTuning>): void {
    if (patch.qualityTier) {
      this.setQualityPreference(patch.qualityTier);
    }
    const nextPatch: Partial<GameTuning> = { ...patch };
    const touchesGameplayPhysics =
      typeof nextPatch.jumpHeight === 'number' ||
      typeof nextPatch.jumpGravityMultNormal === 'number' ||
      typeof nextPatch.minSpeed === 'number' ||
      typeof nextPatch.maxSpeed === 'number';
    if (touchesGameplayPhysics && !this.sandboxMode) {
      delete nextPatch.jumpHeight;
      delete nextPatch.jumpGravityMultNormal;
      delete nextPatch.minSpeed;
      delete nextPatch.maxSpeed;
    } else if (touchesGameplayPhysics && this.sandboxMode) {
      this.sandboxUsedInRun = true;
    }
    if (typeof nextPatch.jumpHeight === 'number') {
      nextPatch.jumpHeight = clampJumpHeight(nextPatch.jumpHeight);
    }
    if (typeof nextPatch.jumpGravityMultNormal === 'number') {
      nextPatch.jumpGravityMultNormal = clampGravityMult(nextPatch.jumpGravityMultNormal);
    }
    if (typeof nextPatch.minSpeed === 'number') {
      nextPatch.minSpeed = Math.max(8, Math.min(20, nextPatch.minSpeed));
    }
    if (typeof nextPatch.maxSpeed === 'number') {
      nextPatch.maxSpeed = Math.max(20, Math.min(40, nextPatch.maxSpeed));
    }
    if (typeof nextPatch.worldBendY === 'number') {
      nextPatch.worldBendY = clampWorldBend(nextPatch.worldBendY, this.tuning.worldBendY);
    }
    if (typeof nextPatch.worldBendX === 'number') {
      nextPatch.worldBendX = clampWorldBend(nextPatch.worldBendX, this.tuning.worldBendX);
    }
    Object.assign(this.tuning, nextPatch);
    // Disengage 'auto' quality when player manually toggles Gold Bloom or PCF Shadows
    const manualQualityToggle =
      typeof nextPatch.bloomEnabled === 'boolean' || typeof nextPatch.shadowsEnabled === 'boolean';
    if (manualQualityToggle && !patch.qualityTier && this.tuning.qualityTier === 'auto') {
      this.tuning.qualityTier = this.resolvedQuality;
      this.meta.setPreferences({ qualityTier: this.resolvedQuality });
    }
    worldBendUniforms.uWorldBendY.value = this.tuning.worldBendY;
    worldBendUniforms.uWorldBendX.value = this.tuning.worldBendX;
    const allowShadows = !this.isSoftwareGl && this.tuning.shadowsEnabled;
    this.env.setShadowsEnabled(allowShadows);
    this.renderer.shadowMap.enabled = allowShadows;
    if (
      typeof nextPatch.reduceMotion === 'boolean' ||
      typeof nextPatch.hapticsEnabled === 'boolean' ||
      typeof nextPatch.worldBendY === 'number' ||
      typeof nextPatch.worldBendX === 'number'
    ) {
      this.meta.setPreferences({
        reduceMotion: this.tuning.reduceMotion,
        hapticsEnabled: this.tuning.hapticsEnabled,
        worldBendY: this.tuning.worldBendY,
        worldBendX: this.tuning.worldBendX,
      });
    }
    if (this.phase === 'paused') {
      this.renderFrame();
    }
    this.emitHudSnapshot(true);
  }

  private cancelScheduledFrame(): void {
    this.frameLoopGen++;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.softwareTimerId !== null) {
      clearTimeout(this.softwareTimerId);
      this.softwareTimerId = null;
    }
  }

  private scheduleNextFrame(): void {
    this.cancelScheduledFrame();
    if (this.disposed || this.phase === 'loading') return;
    const gen = this.frameLoopGen;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (this.disposed || this.phase === 'loading' || gen !== this.frameLoopGen) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (sync && state === gl.UNSIGNALED) {
          this.softwareTimerId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.softwareTimerId = window.setTimeout(() => {
            this.softwareTimerId = null;
            if (gen === this.frameLoopGen) this.tick(performance.now());
          }, 16);
        }
      };
      this.softwareTimerId = window.setTimeout(poll, 5);
    } else {
      this.rafId = requestAnimationFrame((t) => {
        this.rafId = null;
        if (gen === this.frameLoopGen) this.tick(t);
      });
    }
  }

  private tick(nowMs: number): void {
    if (this.disposed || this.phase === 'loading') return;
    // Clamp dt <= 0.05s for deterministic timestep (prevents tab-switch obstacle tunneling)
    const rawDt = (nowMs - this.lastTime) / 1000;
    this.lastTime = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (this.phase === 'paused') {
      this.scheduleNextFrame();
      return;
    }

    if (!this.player || !this.inspector) {
      if (this.phase === 'intro') {
        this.cameraCtrl.update(dt, 0, 0, 0, this.isPortrait());
      }
      this.renderFrame();
      this.scheduleNextFrame();
      return;
    }

    if (this.phase === 'intro') {
      this.player.update(dt, nowMs / 1000, 0, this.pool.getActiveChunks(), false);
      this.inspector.update(dt, 0, 0);
      this.cameraCtrl.update(dt, 0, 0, 0, this.isPortrait());
    } else if (this.phase === 'playing') {
      // Crisp forgiving 3-2-1 Resume Countdown freezes obstacles while keeping camera & scene rendered
      if (this.resumeCountdownSec > 0) {
        this.resumeCountdownSec = Math.max(0, this.resumeCountdownSec - dt);
        const beat = this.resumeCountdownSec > 0 ? Math.min(3, Math.ceil(this.resumeCountdownSec / 0.5)) : 0;
        if (beat !== this.lastCountdownBeat) {
          this.lastCountdownBeat = beat;
          if (beat > 0) {
            this.audio.playCountdownTick(false);
          } else {
            this.audio.playCountdownTick(true);
            this.input.setEnabled(true);
            this.audio.resumeMusic();
          }
          this.emitHudSnapshot(true);
        }
        const boostFov = this.jetpackRemaining > 0 ? 7.5 : this.player.isHoverboardActive() ? 3.5 : 0;
        this.cameraCtrl.update(
          dt,
          this.player.getX(),
          this.player.getY(),
          this.speedCtrl.getSpeedProgress(),
          this.isPortrait(),
          boostFov,
          isTunnelDistrict(this.currentDistrictKind()),
        );
        this.renderFrame();
        this.scheduleNextFrame();
        return;
      }

      // Hitstop pauses simulation momentarily on heavy hits while camera shake, flash, and VFX stay responsive
      const simDt = this.hitstop.consume(dt);
      this.fixedAccumulator += simDt;
      let speedNorm = this.speedCtrl.getSpeedProgress();
      let subSteps = 0;
      while (this.fixedAccumulator >= this.fixedStep && subSteps < 4) {
        this.fixedAccumulator -= this.fixedStep;
        subSteps++;
        if (this.phase !== 'playing') break;

        this.elapsedRunTime += this.fixedStep;
        if (this.runLauncherRemaining > 0) {
          this.runLauncherRemaining = Math.max(0, this.runLauncherRemaining - this.fixedStep);
        }
        const speed = this.speedCtrl.update(this.fixedStep);
        speedNorm = this.speedCtrl.getSpeedProgress();
        this.distance += speed * this.fixedStep;
        const wholeDist = Math.floor(this.distance);
        if (wholeDist > this.lastMissionDist) {
          this.advanceMission('distance', wholeDist - this.lastMissionDist);
          this.lastMissionDist = wholeDist;
        }
        if (wholeDist - this.lastStatDist >= 25) {
          this.notifyAchievements(this.meta.incrementStat('totalDistance', wholeDist - this.lastStatDist));
          this.lastStatDist = wholeDist;
        }

        const activeMutator = getMutatorById(this.mutatorId);
        const baseMult = this.cachedBaseMultiplier + this.scoreBoosterCountRun * SCORE_BOOSTER_STEP;
        const mult = baseMult * (this.multiplierRemaining > 0 ? 2 : 1) * activeMutator.scoreMult;
        this.score += speed * this.fixedStep * 2.2 * mult;
        this.checkMilestones();

        if (activeMutator.floorIsLava && this.player) {
          this.lavaState = updateLavaBonusState(
            this.lavaState,
            this.fixedStep,
            this.player.getY(),
            this.jetpackRemaining > 0 || this.hoverboardRemaining > 0,
          );
          if (this.lavaState.stumbleReady) {
            this.lavaState = { ...this.lavaState, stumbleReady: false };
            this.callbacks.onMilestone('HOT ASPHALT!', 'Hit a ramp or bus roof to cool off!');
            this.audio.playStumble();
            this.cameraCtrl.triggerStumbleShake();
          }
        }

        if (this.botState.enabled && this.player) {
          const prevOutcome = this.botState.outcome;
          this.botState = updateBotRival(
            this.botState,
            this.fixedStep,
            speed,
            this.distance,
            this.player.getTargetLane(),
          );
          if (prevOutcome === 'racing' && this.botState.outcome !== 'racing' && !this.botState.bonusCoinsAwarded) {
            this.botState.bonusCoinsAwarded = true;
            const bonus = computeBotRaceBonusCoins(this.botState.outcome);
            if (bonus > 0) {
              this.coins += bonus;
              this.meta.addCoins(bonus);
            }
            this.audio.playMilestone();
            this.callbacks.onMilestone(
              this.botState.outcome === 'won' ? 'RIVAL BEATEN!' : 'SPRINT COMPLETE!',
              this.botState.outcome === 'won'
                ? `+${bonus} ₹ vs ${this.botState.name}`
                : `+${bonus} ₹ Runner-up Bonus`,
            );
            this.emitHudSnapshot(true);
          }
          if (this.botRivalGroup) {
            const targetX = this.botState.rivalLane * this.tuning.laneWidth;
            const alpha = expLerpAlpha(this.fixedStep, 6);
            this.botRivalGroup.position.x += (targetX - this.botRivalGroup.position.x) * alpha;
            this.botRivalGroup.position.y = Math.abs(Math.sin(this.elapsedRunTime * 11)) * 0.14;
            this.botRivalGroup.position.z = this.botState.relativeZ;
          }
        }

        const inJetpackFlight = this.jetpackRemaining > 0;
        if (inJetpackFlight) {
          this.jetpackRemaining = Math.max(0, this.jetpackRemaining - this.fixedStep);
          this.jetpackExhaustTimer -= this.fixedStep;
          if (this.jetpackExhaustTimer <= 0) {
            this.jetpackExhaustTimer = 0.045;
            const px = this.player.getX();
            const py = this.player.getY() + 0.78;
            this.vfx.emitBurst(px - 0.16, py, 0.28, 'diamond', 1);
            this.vfx.emitBurst(px + 0.16, py, 0.28, 'gold', 1);
          }
          if (this.jetpackRemaining === 0) {
            this.player.setJetpackActive(false);
            this.pool.setJetpackFlightActive(false);
          }
        } else {
          if (this.magnetRemaining > 0) this.magnetRemaining = Math.max(0, this.magnetRemaining - this.fixedStep);
          if (this.multiplierRemaining > 0) this.multiplierRemaining = Math.max(0, this.multiplierRemaining - this.fixedStep);
          if (this.hoverboardRemaining > 0) {
            this.hoverboardRemaining = Math.max(0, this.hoverboardRemaining - this.fixedStep);
            if (this.hoverboardRemaining === 0) {
              this.player.setHoverboardActive(false);
            }
          }
          if (this.sneakersRemaining > 0) {
            this.sneakersRemaining = Math.max(0, this.sneakersRemaining - this.fixedStep);
            if (this.sneakersRemaining === 0) {
              this.player.setSneakersActive(false);
            }
          }
        }

        const activeChunks = this.pool.getActiveChunks();
        this.pool.update(this.fixedStep, speed, this.distance, this.elapsedRunTime);
        this.collectItems(this.fixedStep, speed, mult);
        this.checkNearMiss(mult);

        const dangerActive = this.inspector.isDangerWindowActive();
        this.player.update(this.fixedStep, nowMs / 1000, speedNorm, activeChunks, dangerActive, speed);
        this.inspector.update(this.fixedStep, this.player.getX(), this.player.getY(), activeChunks);
        const magnetActive = isCoinMagnetActive(this.magnetRemaining, this.sneakersRemaining);
        const boostActive = this.jetpackRemaining > 0 || magnetActive || this.multiplierRemaining > 0;
        this.audio.setAmbientLoops({
          jetpackActive: this.jetpackRemaining > 0,
          magnetActive,
          dangerLevel: this.inspector.getDangerLevel(),
          boostActive,
        });
        if (!this.zeroStumble1kAwarded && this.distance >= 1000 && this.runStumbles === 0) {
          this.zeroStumble1kAwarded = true;
          this.notifyAchievements(this.meta.incrementStat('zeroStumble1000mRuns', 1));
          this.callbacks.onMilestone('UNTOUCHABLE 1K!', '1,000m with zero stumbles!');
        }
        const curDistrict = this.currentDistrictKind();
        if (curDistrict !== this.lastDistrictKind) {
          const prevDistrict = this.lastDistrictKind;
          this.lastDistrictKind = curDistrict;
          const exitBonus = getTunnelClearBonus(prevDistrict);
          if (exitBonus && !isTunnelDistrict(curDistrict)) {
            this.coins += exitBonus.bonusCoins;
            this.meta.addCoins(exitBonus.bonusCoins);
            this.notifyAchievements(this.meta.incrementStat('totalCoins', exitBonus.bonusCoins));
            this.notifyAchievements(this.meta.incrementStat('tunnelsCleared', 1));
            this.advanceMission('coins', exitBonus.bonusCoins);
            this.score += exitBonus.bonusScore * mult;
            this.audio.playMilestone();
            triggerHaptic(this.tuning.hapticsEnabled, [25, 20, 40]);
            if (!this.tuning.reduceMotion) {
              this.impactFlash.trigger(0.28, '#fff0b8', 5.2);
            }
            this.vfx.emitBurst(this.player.getX(), this.player.getY() + 1.0, 0, 'gold', 24);
            this.callbacks.onMilestone(
              `${exitBonus.title} CLEARED!`,
              `+${exitBonus.bonusCoins} ₹ • +${Math.round(exitBonus.bonusScore * mult)} Net Worth`,
            );
            this.emitHudSnapshot(true);
          } else if (!isTunnelDistrict(prevDistrict) && isTunnelDistrict(curDistrict)) {
            const meta = TUNNEL_DISPLAY_META[curDistrict as 'tunnel' | 'undersea' | 'metro'];
            this.callbacks.onMilestone(meta.title, meta.subtitle);
          }
        }

        const inTunnel = isTunnelDistrict(curDistrict);
        this.audio.updatePassingBuses(
          this.pool.getPassingBusCues(),
          inTunnel,
        );
        this.audio.setMusicState(boostActive ? 'boost' : 'run');

        if (this.freezeWatchdog.step(this.distance, this.player.isStumbling())) {
          this.player.forceCrash('Run stalled');
          break;
        }
      }

      const activeDistrict = this.currentDistrictKind();
      const tunnelTransition = getTunnelTransitionState(this.distance);
      this.builder.updatePortalAtmosphere(this.elapsedRunTime);
      this.env.setDistrictMood(activeDistrict, dt, tunnelTransition);
      this.vfx.update(
        dt,
        this.player.getX(),
        this.player.getY(),
        this.player.isStumbling(),
        isCoinMagnetActive(this.magnetRemaining, this.sneakersRemaining),
        speedNorm,
        this.tuning.reduceMotion,
        {
          jetpack: this.player.isJetpackActive(),
          hoverboard: this.player.isHoverboardActive(),
          sneakers: this.player.isSneakersActive(),
          runSpeed: this.speedCtrl.getSpeed(),
        },
      );
      const boostFovTarget =
        this.jetpackRemaining > 0
          ? 7
          : this.hoverboardRemaining > 0 || this.sneakersRemaining > 0
            ? 5
            : 0;
      this.cameraCtrl.update(
        dt,
        this.player.getX(),
        this.player.getY(),
        speedNorm,
        this.isPortrait(),
        boostFovTarget,
        isTunnelDistrict(activeDistrict),
      );

      // Auto quality hysteresis: ignore startup shader warm-up, tolerate transient spikes, and recover when FPS stays high
      if (
        !this.isSoftwareGl &&
        this.tuning.qualityTier === 'auto' &&
        rawDt > 0 &&
        rawDt < 0.25
      ) {
        this.fpsTimer += rawDt;
        this.fpsFrames += 1;
        if (this.fpsTimer >= 2.5) {
          const windowSec = this.fpsTimer;
          const avgFps = this.fpsFrames / windowSec;
          this.fpsTimer = 0;
          this.fpsFrames = 0;
          const nextTier = evaluateAutoQualityWindow(
            this.autoQualityState,
            avgFps,
            windowSec,
            this.elapsedRunTime,
            this.resolvedQuality,
            this.baselineAutoTier,
          );
          if (nextTier) {
            this.applyResolvedQuality(nextTier);
            this.emitHudSnapshot(true);
          }
        }
      }

      if (nowMs - this.lastHudEmit > 65) {
        this.emitHudSnapshot(false);
        this.lastHudEmit = nowMs;
      }
    } else if (this.phase === 'gameover' || this.phase === 'revive') {
      this.pool.updateCoastingBuses(dt, nowMs / 1000);
      this.audio.updatePassingBuses(
        this.pool.getPassingBusCues(),
        isTunnelDistrict(this.currentDistrictKind()),
      );
      this.player.update(dt, nowMs / 1000, 0, this.pool.getActiveChunks(), false);
      this.inspector.update(dt, this.player.getX(), this.player.getY());
      this.vfx.update(dt, this.player.getX(), this.player.getY(), false, false, 0, this.tuning.reduceMotion);
      this.cameraCtrl.update(dt, this.player.getX(), this.player.getY(), 0, this.isPortrait());
    }

    if (this.flashOverlayEl) {
      const flash = this.impactFlash.step(dt);
      if (flash.opacity > 0) {
        this.flashOverlayEl.style.backgroundColor = flash.colorHex;
        this.flashOverlayEl.style.opacity = flash.opacity.toFixed(3);
      } else if (this.flashOverlayEl.style.opacity !== '0') {
        this.flashOverlayEl.style.opacity = '0';
      }
    }

    this.renderFrame();
    this.scheduleNextFrame();
  }

  private collectItems(dt: number, runSpeed: number, mult: number): void {
    if (!this.player) return;
    const px = this.player.getX();
    const baseY = this.player.getY();
    const isSliding = this.player.getState() === 'slide';
    const trigger = getPlayerPickupTrigger(isSliding);
    const py = baseY + trigger.centerY;
    const pz = trigger.forwardOffsetZ;
    const magnetOn = isCoinMagnetActive(this.magnetRemaining, this.sneakersRemaining);
    const pullSpeed = Math.max(26, runSpeed * 1.45);

    for (const chunk of this.pool.getActiveChunks()) {
      const cz = chunk.group.position.z;

      const hideCoins = getMutatorById(this.mutatorId).hideCoins;
      for (const coin of chunk.coins) {
        if (hideCoins || coin.collected) continue;

        let cx = coin.mesh.position.x;
        let cy = coin.mesh.position.y;
        let wz = cz + coin.mesh.position.z;

        const dx = px - cx;
        const dy = py - cy;
        const dz = pz - wz;
        let dist = Math.max(0.01, Math.hypot(dx, dy, dz));
        let forceCollectMagnet = false;

        // GHOP GHOP CARD Magnet sweeps coins ahead of Sheru across all 3 lanes (never from behind)
        if (shouldMagnetPullCoin(magnetOn, wz, coin.magnetised)) {
          coin.magnetised = true;
          const step = Math.min(dist, pullSpeed * dt);
          cx += (dx / dist) * step;
          cy += (dy / dist) * step;
          wz += (dz / dist) * step;
          coin.mesh.position.set(cx, cy, wz - cz);
          dist = Math.hypot(px - cx, py - cy, pz - wz);
          forceCollectMagnet = shouldForceCollectMagnetCoin(true, true, wz, dist);
        } else if (shouldReleaseMagnetCoin(magnetOn, coin.magnetised)) {
          if (shouldForceCollectMagnetCoin(false, true, wz, dist)) {
            forceCollectMagnet = true;
          } else {
            // Return smoothly to original grid slot so zero coins pop or stay stuck mid-air
            const backAlpha = expLerpAlpha(dt, 14);
            coin.mesh.position.lerp(coin.basePos, backAlpha);
            if (coin.mesh.position.distanceToSquared(coin.basePos) < 0.0064) {
              coin.magnetised = false;
              coin.mesh.position.copy(coin.basePos);
            }
            cx = coin.mesh.position.x;
            cy = coin.mesh.position.y;
            wz = cz + coin.mesh.position.z;
          }
        }

        if (
          forceCollectMagnet ||
          intersectsPlayerPickupTrigger(
            px,
            baseY,
            isSliding,
            cx,
            cy,
            wz,
            COIN_PICKUP_RADIUS_M,
            COIN_PICKUP_HALF_HEIGHT_M,
          )
        ) {
          coin.collected = true;
          coin.magnetised = false;
          coin.mesh.visible = false;
          const coinGain = this.multiplierRemaining > 0 ? 2 : 1;
          this.coins += coinGain;
          this.meta.addCoins(coinGain);
          this.notifyAchievements(this.meta.incrementStat('totalCoins', coinGain));
          this.advanceMission('coins', coinGain);
          this.score += 15 * mult;
          this.audio.playCoin(mult > 1);
          const nowMs = performance.now();
          this.runCoinStreak = nowMs - this.lastCoinPickupAtMs <= 1250 ? this.runCoinStreak + 1 : 1;
          this.lastCoinPickupAtMs = nowMs;
          const prevStreakBest = this.meta.getSnapshot().stats.maxCoinStreak;
          if (this.runCoinStreak > prevStreakBest) {
            this.notifyAchievements(this.meta.incrementStat('maxCoinStreak', this.runCoinStreak - prevStreakBest));
          }
          this.vfx.emitCoinPop(cx, cy, wz, mult > 1);
          this.emitFlyingRewardFromWorld(cx, cy, wz, 'coin');
        }
      }

      if (chunk.powerup && !chunk.powerup.collected) {
        const pw = chunk.powerup;
        const wx = pw.basePos.x;
        const wy = pw.basePos.y;
        const wz = cz + pw.basePos.z;
        if (intersectsPlayerPickupTrigger(px, baseY, isSliding, wx, wy, wz, 0.50, 0.42)) {
          pw.collected = true;
          pw.mesh.visible = false;
          triggerHaptic(this.tuning.hapticsEnabled, [25]);
          this.vfx.emitBurst(wx, wy + 0.2, wz, 'diamond', 16);
          this.vfx.triggerPulseRing(wx, wy + 0.15, wz, '#8cf2ff', 2.1, 0.36, false);
          this.cameraCtrl.triggerFovPunch(3.4);
          if (!this.tuning.reduceMotion) {
            this.impactFlash.trigger(0.16, '#9cf4ff', 6.5);
          }
          this.notifyAchievements(this.meta.incrementStat('totalPowerups', 1));
          const dur = this.meta.getPowerupDuration(pw.kind);
          if (pw.kind === 'magnet') {
            this.magnetDurationActive = dur;
            this.magnetRemaining = dur;
            this.audio.playPowerup();
            this.callbacks.onMilestone('GHOP GHOP CARD ACTIVE!', `Gold coins pulled across all lanes (${dur.toFixed(1)}s)`);
          } else if (pw.kind === 'multiplier') {
            this.multiplierDurationActive = dur;
            this.multiplierRemaining = dur;
            this.audio.playPowerup();
            this.callbacks.onMilestone('2× BILLIONAIRE BOOST!', `Double Net Worth & Coins (${dur.toFixed(1)}s)`);
          } else if (pw.kind === 'jetpack') {
            const nextDur = Math.max(this.jetpackRemaining, dur);
            this.jetpackDurationActive = Math.max(this.jetpackDurationActive, nextDur);
            this.jetpackRemaining = nextDur;
            this.jetpackExhaustTimer = 0;
            this.player.setJetpackActive(true);
            this.pool.setJetpackFlightActive(true);
            this.audio.playJetpackLaunch();
            this.callbacks.onMilestone('24K JETPACK FLIGHT!', `Cruise above traffic (${nextDur.toFixed(1)}s)`);
          } else if (pw.kind === 'sneakers') {
            this.sneakersDurationActive = dur;
            this.sneakersRemaining = dur;
            this.player.setSneakersActive(true);
            this.audio.playPowerup();
            this.callbacks.onMilestone(
              'GOLD SUPER SNEAKERS!',
              `High jump + coin pull (${dur.toFixed(1)}s)`,
            );
          }
          this.emitHudSnapshot(true);
        }
      }

      if (chunk.wordLetter && !chunk.wordLetter.collected) {
        const wl = chunk.wordLetter;
        const wx = wl.basePos.x;
        const wy = wl.basePos.y;
        const wz = cz + wl.basePos.z;
        if (intersectsPlayerPickupTrigger(px, baseY, isSliding, wx, wy, wz, 0.50, 0.42)) {
          wl.collected = true;
          wl.mesh.visible = false;
          const res = this.meta.recordDailyWordLetter(wl.letterIndex);
          this.wordHuntMask = res.nextMask;
          this.wordLettersCollectedRun += 1;
          this.pool.setWordHuntNextLetterIndex(getNextNeededLetterIndex(this.wordHuntMask, res.word.length));
          this.score += 120 * mult;
          this.audio.playWordLetter(wl.letterIndex);
          triggerHaptic(this.tuning.hapticsEnabled, [20]);
          this.vfx.emitBurst(wx, wy + 0.25, wz, 'diamond', 14);
          this.emitFlyingRewardFromWorld(wx, wy + 0.2, wz, 'letter', wl.letter, true);
          this.notifyAchievements(res.unlockedAchievements);
          if (res.completedWord) {
            this.coins += DAILY_WORD_BONUS_COINS;
            this.meta.addCoins(DAILY_WORD_BONUS_COINS);
            this.notifyAchievements(this.meta.incrementStat('totalCoins', DAILY_WORD_BONUS_COINS));
            this.advanceMission('coins', DAILY_WORD_BONUS_COINS);
            this.wordHuntCompletedCount += 1;
            this.score += 500 * mult;
            this.audio.playCrateReveal(true);
            this.vfx.emitBurst(wx, wy + 0.35, wz, 'gold', 24);
            this.emitFlyingRewardFromWorld(wx, wy + 0.3, wz, 'crate', 'CRATE', true);
            this.callbacks.onMilestone(
              `DAILY WORD: ${res.word}!`,
              `+${DAILY_WORD_BONUS_COINS} ₹ + Maharaja Super Crate!`,
            );
          }
          this.emitHudSnapshot(true);
        }
      }

      if (chunk.weeklyToken && !chunk.weeklyToken.collected) {
        const wt = chunk.weeklyToken;
        const tx = wt.basePos.x;
        const ty = wt.basePos.y;
        const tz = cz + wt.basePos.z;
        if (intersectsPlayerPickupTrigger(px, baseY, isSliding, tx, ty, tz, 0.52, 0.44)) {
          wt.collected = true;
          wt.mesh.visible = false;
          const res = this.meta.collectWeeklyToken();
          this.score += 180 * mult;
          this.audio.playToken();
          triggerHaptic(this.tuning.hapticsEnabled, [22, 16, 22]);
          this.vfx.emitBurst(tx, ty + 0.25, tz, 'glitter', 16);
          this.emitFlyingRewardFromWorld(tx, ty + 0.2, tz, 'token', 'LOTUS', true);
          this.calloutSeq += 1;
          this.calloutLabel = `LOTUS TOKEN #${res.tokens}`;
          this.notifyAchievements(res.unlockedAchievements);
          this.emitHudSnapshot(true);
        }
      }
    }
  }

  private checkNearMiss(mult: number): void {
    if (!this.player || this.player.isStumbling() || this.jetpackRemaining > 0) return;
    const px = this.player.getX();
    const py = this.player.getY();
    const playerState = this.player.getState();

    for (const chunk of this.pool.getActiveChunks()) {
      const cz = chunk.group.position.z;
      for (const obs of chunk.obstacles) {
        if (obs.nearMissAwarded || obs.stumbledAlready || !obs.mesh.visible) continue;

        let triggerLabel: string | null = null;
        if (obs.oncomingSpeedOffset > 0) {
          const wzFront = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
          const wzBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;
          const dx = Math.abs(px - obs.x);
          if (wzFront > 0.45 && wzFront < 3.4) {
            if (dx > 1.15 && dx < this.tuning.laneWidth + 0.65 && py < 2.3) {
              triggerLabel = isTrainKind(obs.kind) ? 'DODGED EXPRESS!' : 'DODGED COACH!';
            }
          } else if (
            wzBack > 0.1 &&
            wzBack < 1.75 &&
            dx < 1.15 &&
            py >= obs.heightTop - 0.25 &&
            py <= obs.heightTop + 0.55
          ) {
            triggerLabel = 'ROOFTOP SNAP!';
          }
        } else if (!obs.isRamp) {
          const worldBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;
          if (worldBack > 0.1 && worldBack < 1.75 && Math.abs(px - obs.x) < 1.15) {
            if (obs.kind === 'jump_barricade' && py >= obs.heightTop - 0.15 && py <= obs.heightTop + 0.72) {
              triggerLabel = 'CLOSE HURDLE!';
            } else if (
              obs.kind === 'luggage_cart' &&
              py >= obs.heightTop - 0.15 &&
              py <= obs.heightTop + 0.80
            ) {
              triggerLabel = 'CART HOP!';
            } else if (
              obs.kind === 'jump_high_barrier' &&
              py >= obs.heightTop - 0.15 &&
              py <= obs.heightTop + 0.90
            ) {
              triggerLabel = 'HIGH HURDLE!';
            } else if (obs.kind === 'split_gate') {
              if (playerState === 'slide') {
                triggerLabel = 'GATE THREAD!';
              } else if (py >= obs.heightTop - 0.15 && py <= obs.heightTop + 0.72) {
                triggerLabel = 'GATE VAULT!';
              }
            } else if (obs.kind === 'slide_arch' && playerState === 'slide') {
              triggerLabel = 'SLIDE THREAD!';
            } else if (
              (obs.kind === 'vip_double_bus' ||
                obs.kind === 'vault_coach' ||
                obs.kind === 'jet_shuttle' ||
                isTrainKind(obs.kind)) &&
              py >= obs.heightTop - 0.25 &&
              py <= obs.heightTop + 0.55
            ) {
              triggerLabel = 'ROOFTOP SNAP!';
            }
          }
        }

        if (triggerLabel) {
          obs.nearMissAwarded = true;
          this.score += 40 * mult;
          this.nearMissCount += 1;
          this.nearMissBannerSeq += 1;
          this.nearMissLabel = triggerLabel;
          this.notifyAchievements(this.meta.incrementStat('totalNearMisses', 1));
          this.advanceMission('near_misses', 1);
          this.audio.playNearMiss();
          this.vfx.emitBurst(px, py + CRASH_BURST_HEIGHT_Y, 0, 'diamond', 10);
          this.vfx.triggerPulseRing(px, py + CRASH_BURST_HEIGHT_Y, 0, '#ffe078', 1.5, 0.26, false);
          this.cameraCtrl.triggerFovPunch(2.2);
          this.emitHudSnapshot(false);
        }

        // Advance obstacle-specific skill missions cleanly (at most once per obstacle instance)
        if (!obs.clearedRecorded) {
          const sameLane = Math.abs(px - obs.x) < 1.15;
          if (
            obs.kind === 'vip_double_bus' ||
            obs.kind === 'moving_double_bus' ||
            obs.kind === 'vault_coach' ||
            obs.kind === 'jet_shuttle' ||
            obs.kind === 'moving_jet_shuttle' ||
            obs.kind === 'ramp_coach' ||
            obs.kind === 'train_ramp' ||
            isTrainKind(obs.kind)
          ) {
            const wf = cz + obs.zFrontLocal + obs.dynamicOffsetZ;
            const wb = cz + obs.zBackLocal + obs.dynamicOffsetZ;
            if (sameLane && wf >= -0.25 && wb <= 0.25 && py >= obs.heightTop - 0.30) {
              obs.clearedRecorded = true;
              this.advanceMission('rooftop_landings', 1);
              this.notifyAchievements(this.meta.incrementStat('rooftopLandings', 1));
              if (isTrainKind(obs.kind) || obs.kind === 'train_ramp') {
                this.notifyAchievements(this.meta.incrementStat('trainsVaulted', 1));
              }
              if (obs.kind !== 'ramp_coach' && obs.kind !== 'train_ramp') {
                this.events.emit('OnJumpOverVehicle', { worldX: px, worldY: py, worldZ: 0 });
              }
            }
          } else if (obs.oncomingSpeedOffset <= 0) {
            const worldBack = cz + obs.zBackLocal + obs.dynamicOffsetZ;
            if (worldBack > 0.15) {
              obs.clearedRecorded = true;
              if (sameLane) {
                if (
                  (obs.kind === 'jump_barricade' || obs.kind === 'jump_high_barrier') &&
                  py >= obs.heightTop - 0.15
                ) {
                  this.advanceMission('jump_hurdles', 1);
                } else if (obs.kind === 'slide_arch' && playerState === 'slide') {
                  this.advanceMission('slide_arches', 1);
                  this.events.emit('OnRollUnderArch', { worldX: px, worldY: py, worldZ: 0 });
                } else if (obs.kind === 'split_gate') {
                  if (playerState === 'slide') {
                    this.advanceMission('slide_arches', 1);
                    this.events.emit('OnRollUnderArch', { worldX: px, worldY: py, worldZ: 0 });
                  } else if (py >= obs.heightTop - 0.15) {
                    this.advanceMission('jump_hurdles', 1);
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  private emitFlyingRewardFromWorld(
    x: number,
    y: number,
    z: number,
    kind: FlyingRewardKind,
    label?: string,
    bypassThrottle = false,
  ): void {
    if (this.disposed) return;
    const nowMs = performance.now();
    this.tempProj.set(x, y, z).project(this.cameraCtrl.camera);
    if (
      !bypassThrottle &&
      !canEmitFlyingCoinHud(nowMs, this.lastFlyingCoinEmitMs, this.tempProj.x, this.tempProj.y, this.tempProj.z)
    ) {
      return;
    }
    if (!bypassThrottle) {
      this.lastFlyingCoinEmitMs = nowMs;
    }
    const sx = Math.max(24, Math.min(this.container.clientWidth - 24, (this.tempProj.x * 0.5 + 0.5) * this.container.clientWidth));
    const sy = Math.max(24, Math.min(this.container.clientHeight - 24, (-this.tempProj.y * 0.5 + 0.5) * this.container.clientHeight));
    this.callbacks.onFlyingCoin({
      id: nextFlyingCoinId++,
      x: sx,
      y: sy,
      kind,
      label,
    });
  }

  private notifyAchievements(unlocked: AchievementDef[]): void {
    for (const a of unlocked) {
      this.audio.playMilestone();
      this.callbacks.onMilestone(
        `TROPHY: ${a.title}!`,
        `+${a.rewardCoins} ₹ & +${a.rewardKeys} Vault Key${a.rewardKeys > 1 ? 's' : ''}`,
      );
    }
  }

  private advanceMission(kind: MissionKind, delta: number): void {
    const res = this.meta.recordProgress(kind, delta);
    if (res.completedLabels.length > 0) {
      this.missionsCompletedRun += res.completedLabels.length;
      this.missionToastSeq += 1;
      this.missionToastLabel = res.completedLabels[res.completedLabels.length - 1];
      this.audio.playMilestone();
      triggerHaptic(this.tuning.hapticsEnabled, [25]);
      for (const lbl of res.completedLabels) {
        this.callbacks.onMilestone('MISSION COMPLETE!', lbl);
      }
      this.emitHudSnapshot(true);
    }
    if (res.leveledUpMultiplier !== null) {
      this.cachedBaseMultiplier = res.leveledUpMultiplier;
      this.callbacks.onMilestone(`SCORE MULTIPLIER ${res.leveledUpMultiplier}×!`, 'All 3 Missions Cleared');
    }
    if (res.bonusCrateEarned) {
      this.callbacks.onMilestone('VELVET MYSTERY CRATE!', 'Open it in the Luxury Vault after this run');
    }
    this.notifyAchievements(res.unlockedAchievements);
  }

  private checkMilestones(): void {
    while (this.nextMilestoneIdx < MILESTONES.length && this.score >= MILESTONES[this.nextMilestoneIdx].score) {
      const m = MILESTONES[this.nextMilestoneIdx];
      this.nextMilestoneIdx++;
      this.audio.playMilestone();
      triggerHaptic(this.tuning.hapticsEnabled, [25]);
      this.callbacks.onMilestone(m.title, m.subtitle);
    }
  }

  private currentDistrictKind(): DistrictKind {
    return getDistrictZoneForDistance(this.distance).kind;
  }

  private currentDistrictLabel(): string {
    return getDistrictZoneForDistance(this.distance).label;
  }

  private emitHudSnapshot(force: boolean): void {
    void force;
    if (this.disposed) return;
    const metaSnap = this.meta.getSnapshot();
    const keyCost = getKeyReviveCost(this.keyRevivesUsed);
    const coinCost = getCoinReviveCost(this.coinRevivesUsed);
    const canReviveWithKey = metaSnap.vaultKeys >= keyCost;
    const canReviveWithCoin = metaSnap.bankCoins >= coinCost;
    const canRevive = this.revivesUsed === 0 || canReviveWithKey || canReviveWithCoin;
    const effectiveBaseMult = metaSnap.baseMultiplier + this.scoreBoosterCountRun * SCORE_BOOSTER_STEP;

    this.callbacks.onHudUpdate({
      phase: this.phase,
      loadProgress: this.loadProgress,
      loadLabel: this.loadLabel,
      loadError: this.loadError,
      score: Math.floor(this.score),
      coins: this.coins,
      distance: Math.floor(this.distance),
      speedKmh: Math.round(this.speedCtrl.getSpeed() * 3.6),
      highScore: this.highScore,
      multiplier: effectiveBaseMult * (this.multiplierRemaining > 0 ? 2 : 1),
      baseMultiplier: metaSnap.baseMultiplier,
      scoreBoosterCountRun: this.scoreBoosterCountRun,
      runLauncherRemaining: this.runLauncherRemaining,
      magnetRemaining: this.magnetRemaining,
      magnetDuration: this.magnetDurationActive,
      multiplierRemaining: this.multiplierRemaining,
      multiplierDuration: this.multiplierDurationActive,
      hoverboardRemaining: this.hoverboardRemaining,
      hoverboardDuration: this.hoverboardDuration,
      jetpackRemaining: this.jetpackRemaining,
      jetpackDuration: this.jetpackDurationActive,
      sneakersRemaining: this.sneakersRemaining,
      sneakersDuration: this.sneakersDurationActive,
      wordHuntCollected: getWordLetterListFromMask(metaSnap.dailyWord.mask, metaSnap.dailyWord.word.length),
      wordHuntWord: metaSnap.dailyWord.word,
      wordHuntCompletedCount: this.wordHuntCompletedCount,
      wordLettersCollectedRun: this.wordLettersCollectedRun,
      nearMissCount: this.nearMissCount,
      nearMissBannerSeq: this.nearMissBannerSeq,
      nearMissLabel: this.nearMissLabel,
      missionsCompletedRun: this.missionsCompletedRun,
      hoverboards: metaSnap.hoverboards,
      bankCoins: metaSnap.bankCoins,
      vaultKeys: metaSnap.vaultKeys,
      headstarts: metaSnap.headstarts,
      megaHeadstarts: metaSnap.megaHeadstarts,
      scoreBoosters: metaSnap.scoreBoosters,
      pendingCrates: metaSnap.pendingCrates,
      powerupLevels: metaSnap.powerupLevels,
      stats: metaSnap.stats,
      achievements: this.meta.getAchievements(),
      selectedOutfitId: metaSnap.selectedOutfitId,
      unlockedOutfits: metaSnap.unlockedOutfits,
      dailyStreak: metaSnap.dailyStreak,
      dailyLoginCanClaim: evaluateDailyLoginState(metaSnap.dailyStreak).canClaim,
      dailyLoginNextDay: evaluateDailyLoginState(metaSnap.dailyStreak).nextDay,
      weeklyTokens: metaSnap.weeklyTokens,
      revivesUsed: this.revivesUsed,
      canRevive,
      reviveIsFree: this.revivesUsed === 0,
      reviveCost: coinCost,
      reviveKeyCost: keyCost,
      canReviveWithKey,
      canReviveWithCoin,
      hoverboardCost: HOVERBOARD_COST,
      headstartCost: HEADSTART_COST,
      megaHeadstartCost: MEGA_HEADSTART_COST,
      missionSkipCost: MISSION_SKIP_COST,
      scoreBoosterCost: SCORE_BOOSTER_COST,
      velvetCrateCost: VELVET_CRATE_COST,
      maharajaCrateCost: MAHARAJA_CRATE_COST,
      missions: metaSnap.missions,
      missionSet: metaSnap.missionSet,
      dangerLevel: this.inspector?.getDangerLevel() ?? 0,
      isStumbling: this.player?.isStumbling() ?? false,
      districtLabel: this.currentDistrictLabel(),
      crashReason: this.crashReason,
      crashHitType: this.crashHitType,
      caughtByInspector: this.caughtByInspector,
      isNewRecord: this.runIsNewRecord,
      resumeCountdown: this.resumeCountdownSec > 0 ? Math.min(3, Math.ceil(this.resumeCountdownSec / 0.5)) : 0,
      muted: this.audio.isMuted(),
      musicMuted: this.audio.isMusicMuted(),
      isSoftwareGl: this.isSoftwareGl,
      tutorialActive: this.tutorialActive,
      tutorialPrompt: this.tutorialActive ? getTutorialPrompt(this.tutorialStep) : null,
      tutorialCompleted: metaSnap.tutorialCompleted,
      calloutSeq: this.calloutSeq,
      calloutLabel: this.calloutLabel,
      roofVaultsRun: this.roofVaultsRun,
      cleanSlidesRun: this.cleanSlidesRun,
      missionToastSeq: this.missionToastSeq,
      missionToastLabel: this.missionToastLabel,
      qualityPreference: this.tuning.qualityTier,
      resolvedQuality: this.resolvedQuality,
      sandboxMode: this.sandboxMode,
      highContrast: this.highContrast,
      locale: this.locale,
      mutatorId: this.mutatorId,
      lavaHeatRatio: this.lavaState.heatRatio,
      botRaceEnabled: this.botRaceEnabled,
      botRaceProgress: Math.min(1, this.distance / this.botState.targetDistanceM),
      botRaceRivalProgress: Math.min(1, this.botState.rivalDistanceM / this.botState.targetDistanceM),
      botRaceOutcome: this.botState.outcome,
      botRaceName: this.botState.name,
      photoMode: this.photoMode,
    });
  }

  private renderFrame(): void {
    const activeMutator = getMutatorById(this.mutatorId);
    if (this.phase !== 'loading') {
      this.pool.syncCoinInstances(
        this.elapsedRunTime,
        this.cameraCtrl.camera.position,
      );
      if (activeMutator.hideCoins) {
        this.pool.setHideCoins(true);
      }
    }

    if (this.tuning.bloomEnabled && !this.isSoftwareGl && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cameraCtrl.camera);
    }
  }

  private isPortrait(): boolean {
    return this.container.clientHeight > this.container.clientWidth;
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const profile = getQualityProfile(this.resolvedQuality);
    const dpr = this.isSoftwareGl ? 0.5 : Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
    this.cameraCtrl.setAspect(w / h);
    if (this.phase !== 'loading') {
      this.renderFrame();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cancelScheduledFrame();
    document.removeEventListener('visibilitychange', this.handleVisibilityBound);
    window.removeEventListener('keydown', this.handleHotkeysBound);
    this.resizeObserver.disconnect();
    this.events.clear();
    this.player?.dispose();
    this.player = null;
    this.inspector?.dispose();
    this.inspector = null;
    this.disposeBotRivalMesh();
    this.vfx.dispose();
    this.pool.dispose();
    this.builder.dispose();
    this.dracoLoader.dispose();
    this.input.dispose();
    this.audio.dispose();
    this.env.dispose();
    this.tex.dispose();
    this.disposeComposer();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    if (this.flashOverlayEl && this.flashOverlayEl.parentElement === this.container) {
      this.container.removeChild(this.flashOverlayEl);
      this.flashOverlayEl = null;
    }
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
