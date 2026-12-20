import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  Coins,
  Crown,
  Flame,
  Flower2,
  Gem,
  Gift,
  KeyRound,
  Lock,
  Rocket,
  Shield,
  Shirt,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { HudSnapshot } from '../game/GameEngine';
import {
  CrateReward,
  MAHARAJA_CRATE_ODDS,
  MAX_UPGRADE_TIER,
  POWERUP_UPGRADES,
  UpgradeablePowerup,
  VELVET_CRATE_ODDS,
  getNextUpgradeCost,
  getPowerupDuration,
} from '../game/progression';
import {
  DAILY_STREAK_REWARDS,
  DailyStreakReward,
  OUTFITS,
  WEEKLY_TOKEN_MILESTONES,
  WeeklyTokenMilestone,
  evaluateDailyLoginState,
} from '../game/retention';
import { DAILY_WORD_BONUS_COINS, getWordLetters } from '../game/wordHunt';

export type VaultTab = 'upgrades' | 'wardrobe' | 'boosters' | 'daily' | 'trophies';

interface LuxuryVaultModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onUpgradePowerup: (kind: UpgradeablePowerup) => void;
  onBuyHoverboard: () => void;
  onBuyHeadstart: () => void;
  onBuyMegaHeadstart: () => void;
  onBuyScoreBooster: () => void;
  onOpenPendingCrate: () => CrateReward | null;
  onBuyVelvetCrate: () => CrateReward | null;
  onBuyMaharajaCrate: () => CrateReward | null;
  onSelectOutfit: (outfitId: string) => void;
  onUnlockOutfit: (outfitId: string) => boolean;
  onClaimDailyLogin: () => DailyStreakReward | null;
  onClaimWeeklyMilestone: (tierIdx: number) => WeeklyTokenMilestone | null;
}

const POWERUP_ORDER: readonly UpgradeablePowerup[] = ['jetpack', 'sneakers', 'magnet', 'multiplier'];

function renderPowerupIcon(kind: UpgradeablePowerup) {
  if (kind === 'jetpack') return <Flame size={20} color="#ffd561" />;
  if (kind === 'sneakers') return <Zap size={20} color="#ffd561" />;
  if (kind === 'magnet') return <Sparkles size={20} color="#8cf2ff" />;
  return <Gem size={20} color="#8cf2ff" />;
}

export function LuxuryVaultModal({
  hud,
  onClose,
  onUpgradePowerup,
  onBuyHoverboard,
  onBuyHeadstart,
  onBuyMegaHeadstart,
  onBuyScoreBooster,
  onOpenPendingCrate,
  onBuyVelvetCrate,
  onBuyMaharajaCrate,
  onSelectOutfit,
  onUnlockOutfit,
  onClaimDailyLogin,
  onClaimWeeklyMilestone,
}: LuxuryVaultModalProps) {
  const initialTab: VaultTab = hud.dailyLoginCanClaim
    ? 'daily'
    : hud.pendingCrates > 0
      ? 'boosters'
      : 'upgrades';
  const [tab, setTab] = useState<VaultTab>(initialTab);
  const [revealState, setRevealState] = useState<{
    stage: 'shaking' | 'revealed';
    reward: CrateReward;
    isMaharaja: boolean;
  } | null>(null);
  const revealTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (revealTimerRef.current !== null) {
        window.clearTimeout(revealTimerRef.current);
      }
    };
  }, []);

  const triggerCrateReveal = (reward: CrateReward | null, isMaharaja: boolean) => {
    if (!reward) return;
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
    }
    setRevealState({ stage: 'shaking', reward, isMaharaja });
    revealTimerRef.current = window.setTimeout(() => {
      setRevealState({ stage: 'revealed', reward, isMaharaja });
      revealTimerRef.current = null;
    }, 640);
  };

  const unlockedCount = hud.achievements.filter((a) => a.unlocked).length;
  const loginEval = evaluateDailyLoginState(hud.dailyStreak);
  const wordLetters = getWordLetters(hud.wordHuntWord);
  const hasClaimableWeekly = WEEKLY_TOKEN_MILESTONES.some(
    (m) => hud.weeklyTokens.tokens >= m.target && !hud.weeklyTokens.claimedTiers.includes(m.tier),
  );

  return (
    <div
      data-ui-interactive="true"
      role="dialog"
      aria-label="Sheru Luxury Vault"
      onClick={(e) => {
        if (e.target === e.currentTarget && !revealState) onClose();
      }}
      style={{
        position: 'absolute',
        inset: 0,
        background: 'rgba(8, 4, 15, 0.88)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px',
        zIndex: 48,
      }}
    >
      <div
        className="gold-card-panel"
        style={{
          width: 'min(560px, 96vw)',
          maxHeight: 'min(89dvh, 720px)',
          borderRadius: '22px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '11px',
          position: 'relative',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <div>
            <h2 className="font-luxury gold-text" style={{ margin: 0, fontSize: '1.3rem', lineHeight: 1.1 }}>
              SHERU LUXURY VAULT
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '4px', fontSize: '0.75rem', fontWeight: 800, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#ffd561' }}>
                <Coins size={13} /> {hud.bankCoins.toLocaleString('en-IN')} ₹
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#8cf2ff' }}>
                <KeyRound size={13} /> {hud.vaultKeys} Keys
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#ff9be0' }}>
                <Flower2 size={13} /> {hud.weeklyTokens.tokens} Lotus
              </span>
              <span style={{ color: '#e6d8b5' }}>{hud.baseMultiplier}× MULT</span>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Luxury Vault"
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(246,196,69,0.42)',
              borderRadius: '10px',
              color: '#fff',
              width: '34px',
              height: '34px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '5px' }}>
          {(
            [
              ['upgrades', 'GEAR', false],
              ['wardrobe', 'OUTFITS', false],
              ['boosters', hud.pendingCrates > 0 ? `SHOP (${hud.pendingCrates})` : 'SHOP', hud.pendingCrates > 0],
              ['daily', 'DAILY', hud.dailyLoginCanClaim || hasClaimableWeekly],
              ['trophies', 'GOALS', false],
            ] as Array<[VaultTab, string, boolean]>
          ).map(([id, label, dot]) => {
            const active = tab === id;
            return (
              <button
                key={`vault-tab-${id}`}
                type="button"
                onClick={() => setTab(id)}
                style={{
                  position: 'relative',
                  padding: '8px 4px',
                  borderRadius: '11px',
                  fontSize: '0.64rem',
                  fontWeight: 900,
                  letterSpacing: '0.03em',
                  cursor: 'pointer',
                  border: active ? '1.5px solid #ffd561' : '1px solid rgba(255,255,255,0.14)',
                  background: active ? 'rgba(246, 196, 69, 0.22)' : 'rgba(255,255,255,0.05)',
                  color: active ? '#ffe89c' : '#d5cde6',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label}
                {dot && (
                  <span
                    style={{
                      position: 'absolute',
                      top: '4px',
                      right: '4px',
                      width: '7px',
                      height: '7px',
                      borderRadius: '999px',
                      background: '#ff52d9',
                      boxShadow: '0 0 8px #ff52d9',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '9px', paddingRight: '2px' }}>
          {/* 1. UPGRADES TAB */}
          {tab === 'upgrades' &&
            POWERUP_ORDER.map((kind) => {
              const spec = POWERUP_UPGRADES[kind];
              const level = hud.powerupLevels[kind] ?? 0;
              const currentDur = getPowerupDuration(kind, level);
              const nextDur = level < MAX_UPGRADE_TIER ? getPowerupDuration(kind, level + 1) : null;
              const cost = getNextUpgradeCost(kind, level);
              const canAfford = cost !== null && hud.bankCoins >= cost;

              return (
                <div
                  key={`upg-${kind}`}
                  style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(246,196,69,0.28)',
                    borderRadius: '14px',
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '10px',
                        background: 'rgba(246,196,69,0.14)',
                        border: '1px solid rgba(246,196,69,0.35)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {renderPowerupIcon(kind)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#fff3c4' }}>
                        {spec.name}{' '}
                        <span style={{ color: '#8cf2ff', fontSize: '0.72rem' }}>
                          LVL {level + 1}/{MAX_UPGRADE_TIER + 1}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.7rem', color: '#cfc4e0', marginBottom: '5px' }}>
                        {currentDur.toFixed(1)}s{nextDur ? ` → ${nextDur.toFixed(1)}s` : ' (MAX)'} • {spec.tagline}
                      </div>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {Array.from({ length: MAX_UPGRADE_TIER + 1 }).map((_, idx) => (
                          <span
                            key={`pip-${kind}-${idx}`}
                            style={{
                              flex: 1,
                              height: '5px',
                              borderRadius: '999px',
                              background: idx <= level ? '#ffd561' : 'rgba(255,255,255,0.14)',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onUpgradePowerup(kind)}
                    className={canAfford ? 'play-cta' : undefined}
                    style={{
                      border: canAfford ? 'none' : '1px solid rgba(255,255,255,0.16)',
                      borderRadius: '11px',
                      padding: '8px 11px',
                      minWidth: '88px',
                      fontSize: '0.73rem',
                      fontWeight: 900,
                      cursor: canAfford ? 'pointer' : 'not-allowed',
                      background: canAfford ? undefined : 'rgba(255,255,255,0.06)',
                      color: canAfford ? '#1f1102' : '#7f7c91',
                      flexShrink: 0,
                    }}
                  >
                    {cost === null ? 'MAXED' : `${cost.toLocaleString('en-IN')} ₹`}
                  </button>
                </div>
              );
            })}

          {/* 2. WARDROBE / OUTFITS TAB */}
          {tab === 'wardrobe' && (
            <>
              <div style={{ fontSize: '0.72rem', color: '#cfc4e0', padding: '0 2px' }}>
                Style Sheru Bhai across Mumbai — material & hoverboard trim swaps apply live in-game.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                {OUTFITS.map((outfit) => {
                  const unlocked = hud.unlockedOutfits.includes(outfit.id);
                  const equipped = hud.selectedOutfitId === outfit.id;
                  const canAfford =
                    hud.bankCoins >= outfit.costCoins && hud.vaultKeys >= outfit.costKeys;

                  return (
                    <div
                      key={`outfit-${outfit.id}`}
                      style={{
                        background: equipped ? 'rgba(246,196,69,0.14)' : 'rgba(255,255,255,0.04)',
                        border: equipped
                          ? '1.5px solid #ffd561'
                          : unlocked
                            ? '1px solid rgba(140,242,255,0.34)'
                            : '1px solid rgba(255,255,255,0.14)',
                        borderRadius: '14px',
                        padding: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            {[outfit.swatchPrimary, outfit.swatchAccent, outfit.swatchTrim].map((col, i) => (
                              <span
                                key={`sw-${outfit.id}-${i}`}
                                style={{
                                  width: '18px',
                                  height: '18px',
                                  borderRadius: '6px',
                                  background: col,
                                  border: '1px solid rgba(255,255,255,0.35)',
                                }}
                              />
                            ))}
                          </div>
                          {equipped ? (
                            <Check size={15} color="#ffd561" />
                          ) : unlocked ? (
                            <Shirt size={15} color="#8cf2ff" />
                          ) : (
                            <Lock size={14} color="#8c83a3" />
                          )}
                        </div>
                        <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#fff3c4' }}>
                          {outfit.name}
                        </div>
                        <div style={{ fontSize: '0.67rem', color: '#cfc4e0', marginTop: '2px' }}>
                          {outfit.tagline}
                        </div>
                      </div>
                      {equipped ? (
                        <div
                          style={{
                            borderRadius: '9px',
                            padding: '6px 8px',
                            fontSize: '0.68rem',
                            fontWeight: 900,
                            textAlign: 'center',
                            background: 'rgba(246,196,69,0.22)',
                            color: '#ffe89c',
                            border: '1px solid rgba(246,196,69,0.45)',
                          }}
                        >
                          EQUIPPED
                        </div>
                      ) : unlocked ? (
                        <button
                          type="button"
                          onClick={() => onSelectOutfit(outfit.id)}
                          className="diamond-pill"
                          style={{
                            borderRadius: '9px',
                            padding: '6px 8px',
                            fontSize: '0.68rem',
                            fontWeight: 900,
                            color: '#d8fbff',
                            cursor: 'pointer',
                          }}
                        >
                          EQUIP
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onUnlockOutfit(outfit.id)}
                          className={canAfford ? 'play-cta' : undefined}
                          style={{
                            border: canAfford ? 'none' : '1px solid rgba(255,255,255,0.16)',
                            borderRadius: '9px',
                            padding: '6px 8px',
                            fontSize: '0.67rem',
                            fontWeight: 900,
                            cursor: canAfford ? 'pointer' : 'not-allowed',
                            background: canAfford ? undefined : 'rgba(255,255,255,0.06)',
                            color: canAfford ? '#1f1102' : '#7f7c91',
                          }}
                        >
                          {outfit.costCoins.toLocaleString('en-IN')} ₹
                          {outfit.costKeys > 0 ? ` + ${outfit.costKeys} Keys` : ''}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* 3. SHOP / BOOSTERS & CRATES TAB */}
          {tab === 'boosters' && (
            <>
              {/* Pending Free Maharaja Super Crate */}
              {hud.pendingCrates > 0 && (
                <div
                  style={{
                    borderRadius: '14px',
                    padding: '12px',
                    background: 'linear-gradient(135deg, rgba(120, 52, 10, 0.55), rgba(40, 14, 58, 0.85))',
                    border: '1.5px solid #ffd561',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Crown size={24} color="#ffd561" />
                    <div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 900, color: '#fff3c4' }}>
                        MAHARAJA SUPER CRATE ({hud.pendingCrates} READY)
                      </div>
                      <div style={{ fontSize: '0.69rem', color: '#ffe5a3' }}>
                        Earned bonus • High-tier gold, keys, shields & Mega Headstarts
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="play-cta"
                    onClick={() => triggerCrateReveal(onOpenPendingCrate(), true)}
                    style={{
                      border: 'none',
                      borderRadius: '11px',
                      padding: '8px 14px',
                      fontSize: '0.75rem',
                      fontWeight: 900,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    OPEN FREE
                  </button>
                </div>
              )}

              {/* Maharaja Super Crate Shop Tier */}
              <div
                style={{
                  borderRadius: '14px',
                  padding: '11px 12px',
                  background: 'rgba(246,196,69,0.08)',
                  border: '1px solid rgba(246,196,69,0.48)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Crown size={21} color="#ffd561" />
                    <div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#fff3c4' }}>
                        MAHARAJA SUPER CRATE
                      </div>
                      <div style={{ fontSize: '0.69rem', color: '#e6d8b5' }}>
                        Premium reserve • Chance for Mega Headstart (450m)
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={hud.bankCoins < hud.maharajaCrateCost}
                    className={hud.bankCoins >= hud.maharajaCrateCost ? 'play-cta' : undefined}
                    onClick={() => triggerCrateReveal(onBuyMaharajaCrate(), true)}
                    style={{
                      border: hud.bankCoins >= hud.maharajaCrateCost ? 'none' : '1px solid rgba(255,255,255,0.16)',
                      borderRadius: '11px',
                      padding: '8px 12px',
                      fontSize: '0.73rem',
                      fontWeight: 900,
                      cursor: hud.bankCoins >= hud.maharajaCrateCost ? 'pointer' : 'not-allowed',
                      background: hud.bankCoins >= hud.maharajaCrateCost ? undefined : 'rgba(255,255,255,0.06)',
                      color: hud.bankCoins >= hud.maharajaCrateCost ? '#1f1102' : '#7f7c91',
                      flexShrink: 0,
                    }}
                  >
                    {hud.maharajaCrateCost.toLocaleString('en-IN')} ₹
                  </button>
                </div>
                <OddsChips odds={MAHARAJA_CRATE_ODDS} gold />
              </div>

              {/* Velvet Mystery Crate */}
              <div
                className="diamond-pill"
                style={{
                  borderRadius: '14px',
                  padding: '11px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Gift size={21} color="#8cf2ff" />
                    <div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 900, color: '#fff3c4' }}>
                        LUXURY VELVET CRATE
                      </div>
                      <div style={{ fontSize: '0.69rem', color: '#bfefff' }}>
                        Classic crate • Coins, Keys, Hoverboards, or Boosters
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={hud.bankCoins < hud.velvetCrateCost}
                    className={hud.bankCoins >= hud.velvetCrateCost ? 'play-cta' : undefined}
                    onClick={() => triggerCrateReveal(onBuyVelvetCrate(), false)}
                    style={{
                      border: hud.bankCoins >= hud.velvetCrateCost ? 'none' : '1px solid rgba(255,255,255,0.16)',
                      borderRadius: '11px',
                      padding: '8px 12px',
                      fontSize: '0.73rem',
                      fontWeight: 900,
                      cursor: hud.bankCoins >= hud.velvetCrateCost ? 'pointer' : 'not-allowed',
                      background: hud.bankCoins >= hud.velvetCrateCost ? undefined : 'rgba(255,255,255,0.06)',
                      color: hud.bankCoins >= hud.velvetCrateCost ? '#1f1102' : '#7f7c91',
                      flexShrink: 0,
                    }}
                  >
                    {hud.velvetCrateCost} ₹
                  </button>
                </div>
                <OddsChips odds={VELVET_CRATE_ODDS} />
              </div>

              <BoosterRow
                icon={<Shield size={20} color="#8cf2ff" />}
                title={`24K Hoverboard Shield (Owned: ${hud.hoverboards})`}
                subtitle="14s crash protection • Double-Tap or press H mid-run"
                cost={hud.hoverboardCost}
                canAfford={hud.bankCoins >= hud.hoverboardCost}
                onBuy={onBuyHoverboard}
              />

              <BoosterRow
                icon={<Rocket size={20} color="#8cf2ff" />}
                title={`VIP Headstart (Owned: ${hud.headstarts})`}
                subtitle="Launch 220m sky-cruise at run start • Press B"
                cost={hud.headstartCost}
                canAfford={hud.bankCoins >= hud.headstartCost}
                onBuy={onBuyHeadstart}
              />

              <BoosterRow
                icon={<Rocket size={20} color="#ffd561" />}
                title={`Mega Headstart 450m (Owned: ${hud.megaHeadstarts})`}
                subtitle="Double-distance private-jet sky cruise at run start"
                cost={hud.megaHeadstartCost}
                canAfford={hud.bankCoins >= hud.megaHeadstartCost}
                onBuy={onBuyMegaHeadstart}
              />

              <BoosterRow
                icon={<TrendingUp size={20} color="#ffd561" />}
                title={`+5× Score Booster (Owned: ${hud.scoreBoosters})`}
                subtitle="Add +5× multiplier for an entire run (up to 3×) • Press V"
                cost={hud.scoreBoosterCost}
                canAfford={hud.bankCoins >= hud.scoreBoosterCost}
                onBuy={onBuyScoreBooster}
              />
            </>
          )}

          {/* 4. DAILY RETENTION TAB */}
          {tab === 'daily' && (
            <>
              {/* 7-Day Login Streak Calendar */}
              <div
                style={{
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(246,196,69,0.34)',
                  borderRadius: '14px',
                  padding: '11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                    <Calendar size={17} color="#ffd561" />
                    <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#fff3c4' }}>
                      7-DAY LOGIN STREAK (BEST: {hud.dailyStreak.bestStreak})
                    </span>
                  </div>
                  {loginEval.canClaim ? (
                    <button
                      type="button"
                      className="play-cta"
                      onClick={() => {
                        const r = onClaimDailyLogin();
                        if (r && r.crates > 0) {
                          setTab('boosters');
                        }
                      }}
                      style={{
                        border: 'none',
                        borderRadius: '9px',
                        padding: '6px 11px',
                        fontSize: '0.68rem',
                        fontWeight: 900,
                        cursor: 'pointer',
                      }}
                    >
                      CLAIM DAY {loginEval.nextDay}
                    </button>
                  ) : (
                    <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#8cf2ff', whiteSpace: 'nowrap', flexShrink: 0 }}>
                      CLAIMED ✓
                    </span>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
                  {DAILY_STREAK_REWARDS.map((d) => {
                    const claimed = d.day <= loginEval.displayStreak;
                    const isNext = loginEval.canClaim && d.day === loginEval.nextDay;
                    return (
                      <div
                        key={`streak-d-${d.day}`}
                        style={{
                          borderRadius: '9px',
                          padding: '6px 2px',
                          textAlign: 'center',
                          background: claimed
                            ? 'rgba(140,242,255,0.16)'
                            : isNext
                              ? 'rgba(246,196,69,0.24)'
                              : 'rgba(255,255,255,0.05)',
                          border: isNext
                            ? '1.5px solid #ffd561'
                            : claimed
                              ? '1px solid rgba(140,242,255,0.45)'
                              : '1px solid rgba(255,255,255,0.1)',
                        }}
                      >
                        <div style={{ fontSize: '0.58rem', fontWeight: 900, color: isNext ? '#ffe89c' : '#b8aec9' }}>
                          D{d.day}
                        </div>
                        <div style={{ fontSize: '0.56rem', fontWeight: 800, color: claimed ? '#8cf2ff' : '#fff3c4', marginTop: '2px', lineHeight: 1.15 }}>
                          {claimed ? '✓' : d.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Persistent Daily Word Hunt */}
              <div
                style={{
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(140,242,255,0.34)',
                  borderRadius: '14px',
                  padding: '11px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#fff3c4' }}>
                    DAILY WORD HUNT
                  </div>
                  <div style={{ fontSize: '0.68rem', color: '#bfefff', marginTop: '2px' }}>
                    Persists across runs • Reward: +{DAILY_WORD_BONUS_COINS} ₹ + Super Crate
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {wordLetters.map((letter, idx) => {
                    const got = Boolean(hud.wordHuntCollected[idx]);
                    return (
                      <span
                        key={`daily-wl-${idx}-${letter}`}
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '7px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          background: got
                            ? 'linear-gradient(180deg, #fff1a6, #f5b932)'
                            : 'rgba(255,255,255,0.08)',
                          color: got ? '#261400' : '#b8aec9',
                          border: got ? '1px solid #fff7cc' : '1px solid rgba(255,255,255,0.16)',
                        }}
                      >
                        {letter}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Weekly Lotus Token Hunt */}
              <div
                style={{
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,112,200,0.38)',
                  borderRadius: '14px',
                  padding: '11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                    <Flower2 size={17} color="#ff70c8" />
                    <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#fff3c4' }}>
                      WEEKLY LOTUS HUNT ({hud.weeklyTokens.tokens}/35)
                    </span>
                  </div>
                  <span style={{ fontSize: '0.65rem', fontWeight: 800, color: '#ff9be0' }}>
                    Collect pink lotus tokens on track
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                  {WEEKLY_TOKEN_MILESTONES.map((ms) => {
                    const claimed = hud.weeklyTokens.claimedTiers.includes(ms.tier);
                    const ready = !claimed && hud.weeklyTokens.tokens >= ms.target;
                    return (
                      <div
                        key={`wk-ms-${ms.tier}`}
                        style={{
                          borderRadius: '10px',
                          padding: '7px 5px',
                          textAlign: 'center',
                          background: claimed
                            ? 'rgba(140,242,255,0.14)'
                            : ready
                              ? 'rgba(255,112,200,0.2)'
                              : 'rgba(255,255,255,0.05)',
                          border: ready
                            ? '1.5px solid #ff70c8'
                            : claimed
                              ? '1px solid rgba(140,242,255,0.4)'
                              : '1px solid rgba(255,255,255,0.12)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '4px',
                        }}
                      >
                        <div style={{ fontSize: '0.66rem', fontWeight: 900, color: '#fff3c4' }}>
                          {ms.target} Lotus
                        </div>
                        <div style={{ fontSize: '0.58rem', color: '#e6d8b5', lineHeight: 1.15 }}>
                          {ms.label}
                        </div>
                        {claimed ? (
                          <span style={{ fontSize: '0.6rem', fontWeight: 900, color: '#8cf2ff' }}>DONE ✓</span>
                        ) : ready ? (
                          <button
                            type="button"
                            className="play-cta"
                            onClick={() => onClaimWeeklyMilestone(ms.tier)}
                            style={{
                              border: 'none',
                              borderRadius: '6px',
                              padding: '3px 6px',
                              fontSize: '0.6rem',
                              fontWeight: 900,
                              cursor: 'pointer',
                            }}
                          >
                            CLAIM
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.58rem', color: '#9c92b0', fontWeight: 700 }}>
                            {Math.min(ms.target, hud.weeklyTokens.tokens)}/{ms.target}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* 5. EXPANDED STATS & TROPHIES TAB */}
          {tab === 'trophies' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', fontWeight: 900, color: '#ffe89c', padding: '0 2px' }}>
                <span>CAREER STATS &amp; ACHIEVEMENTS</span>
                <span style={{ color: '#8cf2ff' }}>{unlockedCount} / {hud.achievements.length} UNLOCKED</span>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '5px',
                  marginBottom: '2px',
                }}
              >
                <StatChip label="RUNS" value={String(hud.stats.totalRuns)} />
                <StatChip label="DISTANCE" value={`${hud.stats.totalDistance.toLocaleString('en-IN')}m`} />
                <StatChip label="NEAR MISS" value={String(hud.stats.totalNearMisses)} />
                <StatChip label="STREAK" value={`${hud.stats.maxCoinStreak}×`} />
                <StatChip label="TRAINS" value={String(hud.stats.trainsVaulted)} />
                <StatChip label="ARCHES" value={String(hud.stats.archesSlid)} />
                <StatChip label="OUTFITS" value={`${hud.stats.outfitsUnlocked}/${OUTFITS.length}`} />
                <StatChip label="LOTUS" value={String(hud.stats.tokensCollected)} />
              </div>
              {hud.achievements.map((ach) => {
                const pct = Math.min(100, Math.round((ach.progress / Math.max(1, ach.target)) * 100));
                return (
                  <div
                    key={`ach-${ach.id}`}
                    style={{
                      background: ach.unlocked ? 'rgba(140,242,255,0.09)' : 'rgba(255,255,255,0.04)',
                      border: ach.unlocked ? '1px solid rgba(140,242,255,0.48)' : '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      padding: '8px 11px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <Award size={15} color={ach.unlocked ? '#8cf2ff' : '#ffd561'} />
                        <span style={{ fontSize: '0.78rem', fontWeight: 900, color: ach.unlocked ? '#8cf2ff' : '#fff3c4' }}>
                          {ach.title}
                        </span>
                      </div>
                      <span style={{ fontSize: '0.67rem', fontWeight: 800, color: '#ffd561' }}>
                        {ach.unlocked ? 'UNLOCKED ✓' : `+${ach.rewardCoins} ₹ • +${ach.rewardKeys}🔑`}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: '#cfc4e0', marginTop: '2px' }}>
                      <span>{ach.description}</span>
                      <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                        {ach.progress}/{ach.target}
                      </span>
                    </div>
                    <div style={{ height: '4px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', marginTop: '5px' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          borderRadius: '999px',
                          background: ach.unlocked ? '#8cf2ff' : '#ffd561',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Animated Crate Opening Overlay (Anticipation Shake -> Gold Burst -> Card Flip Reward) */}
        {revealState && (
          <div
            onClick={() => {
              if (revealState.stage === 'revealed') setRevealState(null);
            }}
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: '22px',
              background: 'rgba(10, 5, 19, 0.92)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '14px',
              zIndex: 10,
              padding: '20px',
            }}
          >
            {revealState.stage === 'shaking' ? (
              <div className="crate-shake" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
                {revealState.isMaharaja ? (
                  <Crown size={68} color="#ffd561" style={{ filter: 'drop-shadow(0 0 22px rgba(255,213,97,0.85))' }} />
                ) : (
                  <Gift size={64} color="#8cf2ff" style={{ filter: 'drop-shadow(0 0 20px rgba(140,242,255,0.8))' }} />
                )}
                <div className="font-luxury gold-text" style={{ fontSize: '1.15rem' }}>
                  {revealState.isMaharaja ? 'OPENING MAHARAJA CRATE...' : 'OPENING VELVET CRATE...'}
                </div>
              </div>
            ) : (
              <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                <div
                  className="crate-burst-ring"
                  style={{
                    position: 'absolute',
                    width: '120px',
                    height: '120px',
                    borderRadius: '999px',
                    border: revealState.isMaharaja ? '4px solid #ffd561' : '4px solid #8cf2ff',
                    top: '-10px',
                    pointerEvents: 'none',
                  }}
                />
                <div
                  className="crate-card-flip"
                  style={{
                    padding: '22px 26px',
                    borderRadius: '20px',
                    background: revealState.isMaharaja
                      ? 'linear-gradient(155deg, rgba(96,52,8,0.96), rgba(32,14,48,0.96))'
                      : 'linear-gradient(155deg, rgba(16,44,68,0.96), rgba(16,14,34,0.96))',
                    border: revealState.isMaharaja ? '2px solid #ffd561' : '2px solid #8cf2ff',
                    boxShadow: revealState.isMaharaja
                      ? '0 0 42px rgba(255,213,97,0.42)'
                      : '0 0 36px rgba(140,242,255,0.35)',
                    textAlign: 'center',
                    minWidth: '240px',
                  }}
                >
                  <div style={{ fontSize: '0.7rem', fontWeight: 900, letterSpacing: '0.12em', color: revealState.isMaharaja ? '#ffd561' : '#8cf2ff' }}>
                    {revealState.isMaharaja ? 'MAHARAJA SUPER REWARD' : 'VELVET CRATE REWARD'}
                  </div>
                  <div className="font-luxury" style={{ fontSize: '1.35rem', color: '#fff8d6', marginTop: '8px' }}>
                    {revealState.reward.label}
                  </div>
                </div>
                <button
                  type="button"
                  className="play-cta"
                  onClick={() => setRevealState(null)}
                  style={{
                    border: 'none',
                    borderRadius: '12px',
                    padding: '10px 26px',
                    fontSize: '0.84rem',
                    fontWeight: 900,
                    cursor: 'pointer',
                  }}
                >
                  COLLECT
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function OddsChips({ odds, gold }: { odds: readonly { kind: string; amount: number; chancePct: number; shortLabel: string }[]; gold?: boolean }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', fontSize: '0.6rem', fontWeight: 800, color: gold ? '#ffe89c' : '#d8fbff', opacity: 0.92 }}>
      {odds.map((entry) => (
        <span
          key={`odds-${entry.kind}-${entry.amount}`}
          style={{
            background: 'rgba(255,255,255,0.08)',
            border: gold ? '1px solid rgba(246,196,69,0.32)' : '1px solid rgba(140,242,255,0.22)',
            borderRadius: '6px',
            padding: '2px 6px',
          }}
        >
          {entry.shortLabel} {entry.chancePct}%
        </span>
      ))}
    </div>
  );
}

function BoosterRow({
  icon,
  title,
  subtitle,
  cost,
  canAfford,
  onBuy,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  cost: number;
  canAfford: boolean;
  onBuy: () => void;
}) {
  return (
    <div
      style={{
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(246,196,69,0.28)',
        borderRadius: '14px',
        padding: '10px 12px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
        <div
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '10px',
            background: 'rgba(246,196,69,0.14)',
            border: '1px solid rgba(246,196,69,0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {icon}
        </div>
        <div>
          <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#fff3c4' }}>{title}</div>
          <div style={{ fontSize: '0.7rem', color: '#cfc4e0' }}>{subtitle}</div>
        </div>
      </div>
      <button
        type="button"
        disabled={!canAfford}
        onClick={onBuy}
        className={canAfford ? 'play-cta' : undefined}
        style={{
          border: canAfford ? 'none' : '1px solid rgba(255,255,255,0.16)',
          borderRadius: '11px',
          padding: '8px 12px',
          minWidth: '82px',
          fontSize: '0.74rem',
          fontWeight: 900,
          cursor: canAfford ? 'pointer' : 'not-allowed',
          background: canAfford ? undefined : 'rgba(255,255,255,0.06)',
          color: canAfford ? '#1f1102' : '#7f7c91',
        }}
      >
        {cost} ₹
      </button>
    </div>
  );
}

function StatChip({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        background: 'rgba(255,255,255,0.05)',
        border: '1px solid rgba(246,196,69,0.25)',
        borderRadius: '10px',
        padding: '6px 5px',
        textAlign: 'center',
      }}
    >
      <div style={{ fontSize: '0.55rem', color: '#c9b485', fontWeight: 800 }}>{label}</div>
      <div style={{ fontSize: '0.78rem', color: '#fff3c4', fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </div>
    </div>
  );
}
