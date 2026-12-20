import { DistrictKind } from './ChunkCatalog';

export const ROAD_TILE_LENGTH_M = 36;
export const MANSION_INTRO_DIST_M = 31;

export interface DistrictZoneSpec {
  kind: DistrictKind;
  label: string;
  tiles: number;
  lengthMeters: number;
}

export const MANSION_INTRO_ZONE: DistrictZoneSpec = {
  kind: 'mansion',
  label: 'SHERU MANSION GATES',
  tiles: 1,
  lengthMeters: MANSION_INTRO_DIST_M,
};

export const TUNNEL_DISTRICTS: readonly DistrictKind[] = ['tunnel', 'undersea', 'metro'];

export function isTunnelDistrict(kind: DistrictKind): boolean {
  return kind === 'tunnel' || kind === 'undersea' || kind === 'metro';
}

export interface TunnelDisplayMeta {
  title: string;
  subtitle: string;
  accentHex: string;
  bonusCoins: number;
  bonusScore: number;
}

export const TUNNEL_DISPLAY_META: Record<'tunnel' | 'undersea' | 'metro', TunnelDisplayMeta> = {
  tunnel: {
    title: 'SEA-LINK NEON TUNNEL',
    subtitle: 'VIP EXPRESSWAY • ZERO TOLL',
    accentHex: '#64f4ff',
    bonusCoins: 50,
    bonusScore: 600,
  },
  undersea: {
    title: 'UNDERSEA EXPRESS',
    subtitle: 'BANDRA-WORLI GLASS TUBE • FAST TRAINS',
    accentHex: '#3be8ff',
    bonusCoins: 100,
    bonusScore: 1200,
  },
  metro: {
    title: 'CST METRO VAULT',
    subtitle: 'HERITAGE ARCH LINE • MULTI-CAR RUN',
    accentHex: '#ffca52',
    bonusCoins: 120,
    bonusScore: 1500,
  },
};

export function getTunnelClearBonus(kind: DistrictKind): TunnelDisplayMeta | null {
  if (!isTunnelDistrict(kind)) return null;
  return TUNNEL_DISPLAY_META[kind as 'tunnel' | 'undersea' | 'metro'];
}

// Variable macro-district zones decoupled from 32m-45m obstacle wave chunks.
// Every tunnel is strictly separated by a bright open-air Mumbai boulevard district.
export const DISTRICT_CYCLE_ZONES: readonly DistrictZoneSpec[] = [
  {
    kind: 'mall',
    label: 'SHERU MEGA MALL',
    tiles: 6,
    lengthMeters: 6 * ROAD_TILE_LENGTH_M,
  },
  {
    kind: 'tunnel',
    label: 'SEA-LINK NEON TUNNEL',
    tiles: 12,
    lengthMeters: 12 * ROAD_TILE_LENGTH_M,
  },
  {
    kind: 'club',
    label: 'CLUB GHOP GHOP VIP',
    tiles: 5,
    lengthMeters: 5 * ROAD_TILE_LENGTH_M,
  },
  {
    kind: 'undersea',
    label: 'UNDERSEA EXPRESS',
    tiles: 20,
    lengthMeters: 20 * ROAD_TILE_LENGTH_M,
  },
  {
    kind: 'hotel',
    label: '7★ SHERU PALACE HOTEL',
    tiles: 7,
    lengthMeters: 7 * ROAD_TILE_LENGTH_M,
  },
  {
    kind: 'metro',
    label: 'CST METRO VAULT',
    tiles: 24,
    lengthMeters: 24 * ROAD_TILE_LENGTH_M,
  },
  {
    kind: 'jet',
    label: 'PRIVATE JET PLAZA',
    tiles: 6,
    lengthMeters: 6 * ROAD_TILE_LENGTH_M,
  },
];

export const DISTRICT_CYCLE_TILES = DISTRICT_CYCLE_ZONES.reduce((sum, z) => sum + z.tiles, 0);

export type RoadTilePortalRole =
  | { kind: 'none' }
  | { kind: 'approach'; tunnelKind: 'tunnel' | 'undersea' | 'metro' }
  | { kind: 'entry' | 'mid' | 'exit' };

export function getDistrictZoneForTileIndex(tileIndex: number): DistrictZoneSpec {
  const safeIdx = Math.max(0, Math.floor(tileIndex));
  if (safeIdx === 0) return MANSION_INTRO_ZONE;

  let cycleOffset = (safeIdx - 1) % DISTRICT_CYCLE_TILES;
  for (const zone of DISTRICT_CYCLE_ZONES) {
    if (cycleOffset < zone.tiles) {
      return zone;
    }
    cycleOffset -= zone.tiles;
  }
  return DISTRICT_CYCLE_ZONES[0];
}

/**
 * Resolves the structural role of a road tile so every tunnel seamlessly blends in
 * via: approach ramp-in wing-walls -> sculpted entry portal -> interior vault -> exit portal.
 */
export function getRoadTilePortalRole(tileIndex: number): RoadTilePortalRole {
  const safeIdx = Math.max(0, Math.floor(tileIndex));
  const curZone = getDistrictZoneForTileIndex(safeIdx);

  if (isTunnelDistrict(curZone.kind)) {
    const prevZone = safeIdx > 0 ? getDistrictZoneForTileIndex(safeIdx - 1) : null;
    const nextZone = getDistrictZoneForTileIndex(safeIdx + 1);
    if (!prevZone || prevZone.kind !== curZone.kind) {
      return { kind: 'entry' };
    }
    if (nextZone.kind !== curZone.kind) {
      return { kind: 'exit' };
    }
    return { kind: 'mid' };
  }

  const nextZone = getDistrictZoneForTileIndex(safeIdx + 1);
  if (isTunnelDistrict(nextZone.kind)) {
    return {
      kind: 'approach',
      tunnelKind: nextZone.kind as 'tunnel' | 'undersea' | 'metro',
    };
  }
  return { kind: 'none' };
}

/**
 * Marks open-air `hotel` and `jet` tiles for elevated Bandra–Worli Sea-Link Bridge
 * cable-stayed arches and shimmering Arabian Sea vista scenery (purely visual).
 */
export function isSeaLinkBridgeTile(tileIndex: number): boolean {
  const safeIdx = Math.max(0, Math.floor(tileIndex));
  const zone = getDistrictZoneForTileIndex(safeIdx);
  if (zone.kind !== 'hotel' && zone.kind !== 'jet') return false;
  const portal = getRoadTilePortalRole(safeIdx);
  return portal.kind === 'none';
}

export function getDistrictZoneForDistance(distanceMeters: number): DistrictZoneSpec {
  const d = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  if (d < MANSION_INTRO_DIST_M) {
    return MANSION_INTRO_ZONE;
  }
  const tileIndex = 1 + Math.floor((d - MANSION_INTRO_DIST_M) / ROAD_TILE_LENGTH_M);
  return getDistrictZoneForTileIndex(tileIndex);
}

export interface DistrictZoneSpanInfo {
  zone: DistrictZoneSpec;
  zoneStartDistM: number;
  zoneEndDistM: number;
  remainingInZoneM: number;
  nextZone: DistrictZoneSpec;
  crossesTunnelBoundary: boolean;
}

export function getDistrictZoneSpanInfo(distanceMeters: number): DistrictZoneSpanInfo {
  const d = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  if (d < MANSION_INTRO_DIST_M) {
    const nextZone = getDistrictZoneForTileIndex(1);
    return {
      zone: MANSION_INTRO_ZONE,
      zoneStartDistM: 0,
      zoneEndDistM: MANSION_INTRO_DIST_M,
      remainingInZoneM: MANSION_INTRO_DIST_M - d,
      nextZone,
      crossesTunnelBoundary: isTunnelDistrict(MANSION_INTRO_ZONE.kind) !== isTunnelDistrict(nextZone.kind),
    };
  }
  const tileIndex = 1 + Math.floor((d - MANSION_INTRO_DIST_M) / ROAD_TILE_LENGTH_M);
  const cycleIdx = Math.floor((tileIndex - 1) / DISTRICT_CYCLE_TILES);
  let cycleOffset = (tileIndex - 1) % DISTRICT_CYCLE_TILES;
  let zoneStartTileOffset = 0;
  for (const zone of DISTRICT_CYCLE_ZONES) {
    if (cycleOffset < zone.tiles) {
      const zoneStartTile = 1 + cycleIdx * DISTRICT_CYCLE_TILES + zoneStartTileOffset;
      const zoneStartDistM = MANSION_INTRO_DIST_M + (zoneStartTile - 1) * ROAD_TILE_LENGTH_M;
      const zoneEndDistM = zoneStartDistM + zone.tiles * ROAD_TILE_LENGTH_M;
      const nextZone = getDistrictZoneForTileIndex(zoneStartTile + zone.tiles);
      return {
        zone,
        zoneStartDistM,
        zoneEndDistM,
        remainingInZoneM: Math.max(0, zoneEndDistM - d),
        nextZone,
        crossesTunnelBoundary: isTunnelDistrict(zone.kind) !== isTunnelDistrict(nextZone.kind),
      };
    }
    cycleOffset -= zone.tiles;
    zoneStartTileOffset += zone.tiles;
  }
  const fallbackNext = getDistrictZoneForTileIndex(1 + DISTRICT_CYCLE_ZONES[0].tiles);
  return {
    zone: DISTRICT_CYCLE_ZONES[0],
    zoneStartDistM: MANSION_INTRO_DIST_M,
    zoneEndDistM: MANSION_INTRO_DIST_M + DISTRICT_CYCLE_ZONES[0].tiles * ROAD_TILE_LENGTH_M,
    remainingInZoneM: 0,
    nextZone: fallbackNext,
    crossesTunnelBoundary: isTunnelDistrict(DISTRICT_CYCLE_ZONES[0].kind) !== isTunnelDistrict(fallbackNext.kind),
  };
}

export type DistrictSectionPhase = 'entry' | 'mid' | 'exit';

export interface DistrictPhaseInfo {
  zone: DistrictZoneSpec;
  phase: DistrictSectionPhase;
  tileOffsetInZone: number;
  progress01: number;
}

/**
 * Resolves the active macro-district zone plus whether the runner is in its
 * entry, interior (mid), or exit tile so chunks can bookend transitions cleanly.
 */
export function getDistrictPhaseForDistance(distanceMeters: number): DistrictPhaseInfo {
  const d = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  if (d < MANSION_INTRO_DIST_M) {
    return {
      zone: MANSION_INTRO_ZONE,
      phase: 'entry',
      tileOffsetInZone: 0,
      progress01: Math.min(1, d / Math.max(1, MANSION_INTRO_DIST_M)),
    };
  }

  const tileIndex = 1 + Math.floor((d - MANSION_INTRO_DIST_M) / ROAD_TILE_LENGTH_M);
  let cycleOffset = (tileIndex - 1) % DISTRICT_CYCLE_TILES;
  for (const zone of DISTRICT_CYCLE_ZONES) {
    if (cycleOffset < zone.tiles) {
      const distInsideZone =
        cycleOffset * ROAD_TILE_LENGTH_M + ((d - MANSION_INTRO_DIST_M) % ROAD_TILE_LENGTH_M);
      const phase: DistrictSectionPhase =
        zone.tiles <= 1
          ? 'mid'
          : cycleOffset === 0
            ? 'entry'
            : cycleOffset === zone.tiles - 1
              ? 'exit'
              : 'mid';
      return {
        zone,
        phase,
        tileOffsetInZone: cycleOffset,
        progress01: Math.max(0, Math.min(1, distInsideZone / Math.max(1, zone.lengthMeters))),
      };
    }
    cycleOffset -= zone.tiles;
  }

  return {
    zone: DISTRICT_CYCLE_ZONES[0],
    phase: 'entry',
    tileOffsetInZone: 0,
    progress01: 0,
  };
}

export interface DistrictSectionRepeatRule {
  /** Minimum number of other sections that must play before repeating this section. */
  sectionsBetweenRepeats: number;
  /** Minimum forward distance (m) after the section finishes before repeating. */
  minDistanceBetweenRepeatsM: number;
  /** Section IDs that may not immediately precede this section. */
  doNotSpawnAfter?: readonly string[];
}

export interface DistrictSectionDefinition {
  id: string;
  district: DistrictKind;
  entryIds: readonly string[];
  midIds: readonly string[];
  exitIds: readonly string[];
  midCountMin: number;
  midCountMax: number;
  repeatRule: DistrictSectionRepeatRule;
}

export interface SectionPickResult {
  sectionId: string;
  phase: DistrictSectionPhase;
  chunkId: string;
}

/**
 * Entry / interior / exit district section scheduler with repeat cooldowns
 * and back-to-back exclusion rules for multi-tile districts and tunnels.
 */
export class DistrictSectionScheduler {
  private readonly cooldownSectionsLeft = new Map<string, number>();
  private readonly lastEndDistanceM = new Map<string, number>();
  private lastCompletedSectionId: string | null = null;
  private activeSection: DistrictSectionDefinition | null = null;
  private activePhase: DistrictSectionPhase = 'entry';
  private midUsed = 0;
  private midTarget = 1;

  reset(): void {
    this.cooldownSectionsLeft.clear();
    this.lastEndDistanceM.clear();
    this.lastCompletedSectionId = null;
    this.activeSection = null;
    this.activePhase = 'entry';
    this.midUsed = 0;
    this.midTarget = 1;
  }

  canScheduleSection(section: DistrictSectionDefinition, distanceM: number): boolean {
    const remaining = this.cooldownSectionsLeft.get(section.id) ?? 0;
    if (remaining > 0) return false;

    const lastEnd = this.lastEndDistanceM.get(section.id);
    if (
      lastEnd !== undefined &&
      distanceM < lastEnd + Math.max(0, section.repeatRule.minDistanceBetweenRepeatsM)
    ) {
      return false;
    }

    if (
      this.lastCompletedSectionId &&
      section.repeatRule.doNotSpawnAfter?.includes(this.lastCompletedSectionId)
    ) {
      return false;
    }

    return true;
  }

  beginSection(
    section: DistrictSectionDefinition,
    distanceM: number,
    rng: () => number = Math.random,
  ): boolean {
    if (!this.canScheduleSection(section, distanceM)) return false;
    this.activeSection = section;
    this.activePhase = section.entryIds.length > 0 ? 'entry' : section.midIds.length > 0 ? 'mid' : 'exit';
    this.midUsed = 0;
    const minMid = Math.max(1, Math.floor(section.midCountMin));
    const maxMid = Math.max(minMid, Math.floor(section.midCountMax));
    const span = maxMid - minMid + 1;
    this.midTarget = minMid + Math.floor(Math.max(0, Math.min(0.999999, rng())) * span);
    return true;
  }

  getActiveSectionId(): string | null {
    return this.activeSection?.id ?? null;
  }

  nextChunk(distanceM: number, rng: () => number = Math.random): SectionPickResult | null {
    const section = this.activeSection;
    if (!section) return null;

    const pickFrom = (ids: readonly string[]): string | null => {
      if (ids.length === 0) return null;
      return ids[Math.floor(Math.max(0, Math.min(0.999999, rng())) * ids.length)];
    };

    const phase = this.activePhase;
    let chunkId: string | null = null;

    if (phase === 'entry') {
      chunkId = pickFrom(section.entryIds);
      this.activePhase = section.midIds.length > 0 ? 'mid' : section.exitIds.length > 0 ? 'exit' : 'entry';
      if (section.midIds.length === 0 && section.exitIds.length === 0) {
        this.completeActiveSection(distanceM);
      }
    } else if (phase === 'mid') {
      chunkId = pickFrom(section.midIds);
      this.midUsed += 1;
      if (this.midUsed >= this.midTarget) {
        if (section.exitIds.length > 0) {
          this.activePhase = 'exit';
        } else {
          this.completeActiveSection(distanceM);
        }
      }
    } else {
      chunkId = pickFrom(section.exitIds);
      this.completeActiveSection(distanceM);
    }

    if (!chunkId) return null;
    return { sectionId: section.id, phase, chunkId };
  }

  private completeActiveSection(distanceM: number): void {
    const completed = this.activeSection;
    if (!completed) return;

    for (const [id, left] of this.cooldownSectionsLeft.entries()) {
      if (left > 0) this.cooldownSectionsLeft.set(id, left - 1);
    }
    this.cooldownSectionsLeft.set(
      completed.id,
      Math.max(0, Math.floor(completed.repeatRule.sectionsBetweenRepeats)),
    );
    this.lastEndDistanceM.set(completed.id, distanceM);
    this.lastCompletedSectionId = completed.id;
    this.activeSection = null;
    this.activePhase = 'entry';
    this.midUsed = 0;
  }
}

export function isChunkAllowedInDistrict(
  allowedDistricts: readonly DistrictKind[] | undefined,
  district: DistrictKind,
): boolean {
  if (isTunnelDistrict(district)) {
    return Boolean(allowedDistricts && allowedDistricts.length > 0 && allowedDistricts.includes(district));
  }
  if (!allowedDistricts || allowedDistricts.length === 0) return true;
  return allowedDistricts.includes(district);
}

/**
 * Structured entry -> mid -> exit multi-car train section definitions used by
 * DistrictSectionScheduler inside long tunnel districts only.
 */
export const TUNNEL_SECTIONS: Record<'tunnel' | 'undersea' | 'metro', DistrictSectionDefinition> = {
  tunnel: {
    id: 'sea_link_tunnel_seq',
    district: 'tunnel',
    entryIds: ['tr01_tunnel_parked_2car_roof', 'u01_undersea_express_weave'],
    midIds: [
      'u01_undersea_express_weave',
      'tr01_tunnel_parked_2car_roof',
      'u02_undersea_twin_blitz',
      'tr02_undersea_express_2car_weave',
      'tr06_tunnel_twin_2car_rush',
      'tr09_tunnel_3car_ramp_blitz',
    ],
    exitIds: ['tr01_tunnel_parked_2car_roof', 'u01_undersea_express_weave', 'tr06_tunnel_twin_2car_rush'],
    midCountMin: 4,
    midCountMax: 6,
    repeatRule: {
      sectionsBetweenRepeats: 0,
      minDistanceBetweenRepeatsM: 0,
    },
  },
  undersea: {
    id: 'undersea_express_seq',
    district: 'undersea',
    entryIds: ['u01_undersea_express_weave', 'tr02_undersea_express_2car_weave'],
    midIds: [
      'tr02_undersea_express_2car_weave',
      'tr05_undersea_dual_express_leap',
      'u02_undersea_twin_blitz',
      'tr01_tunnel_parked_2car_roof',
      'tr06_tunnel_twin_2car_rush',
      'tr07_undersea_3car_weave',
    ],
    exitIds: ['tr01_tunnel_parked_2car_roof', 'u01_undersea_express_weave'],
    midCountMin: 6,
    midCountMax: 9,
    repeatRule: {
      sectionsBetweenRepeats: 0,
      minDistanceBetweenRepeatsM: 0,
    },
  },
  metro: {
    id: 'cst_metro_vault_seq',
    district: 'metro',
    entryIds: ['m02_metro_cathedral_run', 'tr04_metro_5car_cathedral_sprint'],
    midIds: [
      'm01_metro_multicar_roof',
      'tr03_metro_3car_express_parkour',
      'tr04_metro_5car_cathedral_sprint',
      'tr05_undersea_dual_express_leap',
      'tr07_undersea_3car_weave',
      'tr08_metro_parallel_roof_run',
    ],
    exitIds: ['m02_metro_cathedral_run', 'tr01_tunnel_parked_2car_roof'],
    midCountMin: 8,
    midCountMax: 11,
    repeatRule: {
      sectionsBetweenRepeats: 0,
      minDistanceBetweenRepeatsM: 0,
    },
  },
};

export function getTunnelSectionForDistrict(kind: DistrictKind): DistrictSectionDefinition | null {
  if (!isTunnelDistrict(kind)) return null;
  return TUNNEL_SECTIONS[kind as 'tunnel' | 'undersea' | 'metro'];
}

