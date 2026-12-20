import {
  MANSION_INTRO_DIST_M,
  ROAD_TILE_LENGTH_M,
  getDistrictZoneForTileIndex,
  isTunnelDistrict,
} from './districtPacing';

export type TunnelKind = 'tunnel' | 'undersea' | 'metro';

export interface TunnelTransitionState {
  /** Tunnel being approached, traversed, or just exited (null in open-air districts). */
  tunnelKind: TunnelKind | null;
  /** True when the player is physically inside a tunnel zone. */
  isInside: boolean;
  /** 0..1 smooth blend ramping up across the final approach tile before the portal mouth. */
  approachBlend01: number;
  /** 0..1 interior depth curve (0 right at entry/exit lips, 1 deep inside the tunnel). */
  interiorDepth01: number;
  /** 0..1 ambient portal atmosphere intensity combining approach, interior, and exit fade-out. */
  atmosphereBlend01: number;
  /** 0..1 sunlit exit bloom strength peaking as the player bursts out of the exit portal. */
  exitBloom01: number;
  /** Extra fog density delta added for smooth atmospheric depth cues inside long tunnels. */
  fogDensityBoost: number;
  /** Normalized strength (0..1) of the local ambient glow light sweeping over Sheru & walls. */
  ambientGlowStrength01: number;
}

export const APPROACH_RAMP_DISTANCE_M = ROAD_TILE_LENGTH_M; // 36m smooth anticipation ramp
export const PORTAL_DEPTH_FADE_M = 22; // Distance from mouth to full cavernous fog depth
export const EXIT_OUTSIDE_FADE_M = 18; // Residual ambient glow trailing out into Mumbai daylight

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function smoothstep01(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/**
 * Computes continuous, snap-free atmospheric transition blends for fog depth cues,
 * ambient portal light glow, and sky/lighting cross-fades when approaching,
 * running through, and emerging from Mumbai's long suburban train/express tunnels.
 */
export function getTunnelTransitionState(distanceMeters: number): TunnelTransitionState {
  const d = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;

  if (d < MANSION_INTRO_DIST_M) {
    return {
      tunnelKind: null,
      isInside: false,
      approachBlend01: 0,
      interiorDepth01: 0,
      atmosphereBlend01: 0,
      exitBloom01: 0,
      fogDensityBoost: 0,
      ambientGlowStrength01: 0,
    };
  }

  const rel = d - MANSION_INTRO_DIST_M;
  const tileIndex = 1 + Math.floor(rel / ROAD_TILE_LENGTH_M);
  const posInTile = rel - (tileIndex - 1) * ROAD_TILE_LENGTH_M;

  const curZone = getDistrictZoneForTileIndex(tileIndex);
  const prevZone = tileIndex > 0 ? getDistrictZoneForTileIndex(tileIndex - 1) : null;
  const nextZone = getDistrictZoneForTileIndex(tileIndex + 1);

  // Case 1: Inside a tunnel tile
  if (isTunnelDistrict(curZone.kind)) {
    const tunnelKind = curZone.kind as TunnelKind;
    const isEntryTile = !prevZone || prevZone.kind !== curZone.kind;
    const isExitTile = nextZone.kind !== curZone.kind;

    const distFromEntry = isEntryTile ? posInTile : PORTAL_DEPTH_FADE_M;
    const distToExit = isExitTile ? Math.max(0, ROAD_TILE_LENGTH_M - posInTile) : PORTAL_DEPTH_FADE_M;

    const entryDepth = smoothstep01(distFromEntry / PORTAL_DEPTH_FADE_M);
    const exitDepth = smoothstep01(distToExit / PORTAL_DEPTH_FADE_M);
    const interiorDepth01 = Math.min(entryDepth, exitDepth);

    // Subtle bloom ramping up on the final 16m before bursting out into daylight
    const exitBloom01 = isExitTile ? smoothstep01(1 - distToExit / 16) * 0.85 : 0;

    // Atmosphere stays rich (0.72 at mouth -> 1.0 deep inside) for lush ambient glow cues
    const atmosphereBlend01 = 0.72 + interiorDepth01 * 0.28;

    // Deeper cavernous fog density inside longer tunnels, peaking slightly in undersea/metro
    const maxBoost =
      tunnelKind === 'undersea' ? 0.0021 : tunnelKind === 'metro' ? 0.0019 : 0.0016;
    const fogDensityBoost = (0.35 + interiorDepth01 * 0.65) * maxBoost;

    // Local ambient glow light is brightest around portal mouths & steady inside
    const mouthBoost = Math.max(
      isEntryTile ? 1 - smoothstep01(posInTile / 18) : 0,
      isExitTile ? smoothstep01(1 - distToExit / 18) : 0,
    );
    const ambientGlowStrength01 = clamp01(0.68 + mouthBoost * 0.32);

    return {
      tunnelKind,
      isInside: true,
      approachBlend01: 1,
      interiorDepth01,
      atmosphereBlend01,
      exitBloom01,
      fogDensityBoost,
      ambientGlowStrength01,
    };
  }

  // Case 2: Open-air approach tile immediately preceding a tunnel
  if (isTunnelDistrict(nextZone.kind)) {
    const tunnelKind = nextZone.kind as TunnelKind;
    const progress = clamp01(posInTile / APPROACH_RAMP_DISTANCE_M);
    const approachBlend01 = smoothstep01(progress);
    // Start fog deepening and mood shift cleanly in the final 36m before entry
    const atmosphereBlend01 = approachBlend01 * 0.72;
    const maxBoost =
      tunnelKind === 'undersea' ? 0.0021 : tunnelKind === 'metro' ? 0.0019 : 0.0016;
    const fogDensityBoost = approachBlend01 * 0.35 * maxBoost;
    const ambientGlowStrength01 = approachBlend01 * 0.78;

    return {
      tunnelKind,
      isInside: false,
      approachBlend01,
      interiorDepth01: 0,
      atmosphereBlend01,
      exitBloom01: 0,
      fogDensityBoost,
      ambientGlowStrength01,
    };
  }

  // Case 3: Open-air tile right after exiting a tunnel (smooth daylight bloom & fog release)
  if (prevZone && isTunnelDistrict(prevZone.kind) && posInTile < EXIT_OUTSIDE_FADE_M) {
    const tunnelKind = prevZone.kind as TunnelKind;
    const fadeOut = 1 - smoothstep01(posInTile / EXIT_OUTSIDE_FADE_M);
    return {
      tunnelKind,
      isInside: false,
      approachBlend01: 0,
      interiorDepth01: 0,
      atmosphereBlend01: fadeOut * 0.42,
      exitBloom01: fadeOut,
      fogDensityBoost: fadeOut * 0.0004,
      ambientGlowStrength01: fadeOut * 0.55,
    };
  }

  return {
    tunnelKind: null,
    isInside: false,
    approachBlend01: 0,
    interiorDepth01: 0,
    atmosphereBlend01: 0,
    exitBloom01: 0,
    fogDensityBoost: 0,
    ambientGlowStrength01: 0,
  };
}
