/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Athlete, ChampionshipInfo, Heat, LaneAllocation, SwimEvent } from '../types/swim';
import { getCategoryLetter } from './timeUtils';

export const MIN_POOL_LANES = 1;
export const MAX_POOL_LANES = 12;

export function normalizePoolLanes(poolLanes: number): number {
  const num = Number.isFinite(poolLanes) ? Math.round(poolLanes) : 8;
  return Math.min(MAX_POOL_LANES, Math.max(MIN_POOL_LANES, num));
}

/**
 * Center (spearhead) lanes for any pool size 1..12:
 * - Even (e.g., 6 -> [3,4], 8 -> [4,5], 10 -> [5,6], 12 -> [6,7])
 * - Odd  (e.g., 5 -> [3], 7 -> [4], 9 -> [5], 11 -> [6])
 */
export function getCenterLanes(poolLanes: number): number[] {
  const n = normalizePoolLanes(poolLanes);
  if (n % 2 === 1) {
    return [(n + 1) / 2];
  }
  const mid = n / 2;
  return [mid, mid + 1];
}

/**
 * Outer wall lanes for any pool size 1..12 (empty when only 1 lane exists).
 */
export function getOuterLanes(poolLanes: number): number[] {
  const n = normalizePoolLanes(poolLanes);
  if (n <= 1) return [];
  return [1, n];
}

export type EventCourseType = '25m' | '50m' | 'DEFAULT';

export interface EventPoolConfig {
  poolLanes: number;
  activeLanes: number[];
  customLaneOrder: number[];
  laneOrder: number[];
  centerLanes: number[];
  outerLanes: number[];
  courseType: EventCourseType;
  courseLabel: string;
  shortLabel: string;
}

/**
 * Determine whether an event belongs to the 25m Fun Swimming course.
 * Events with distance 25m use the 25m lane profile; 50m and longer use the 50m Prestasi profile.
 */
export function isFunSwimming25mEvent(eventOrDistance?: Pick<SwimEvent, 'distance'> | number | null): boolean {
  const distance = typeof eventOrDistance === 'number' ? eventOrDistance : eventOrDistance?.distance;
  return distance === 25;
}

/**
 * Single source of truth for resolving pool lane configuration for any given event.
 * When `championship.useDualPoolLanes` is enabled:
 * - 25m events (Fun Swimming) use poolLanes25m / activeLanes25m / customLaneOrder25m
 * - >=50m events (Prestasi) use poolLanes50m / activeLanes50m / customLaneOrder50m
 * Otherwise falls back cleanly to the single pool configuration.
 */
export function resolvePoolConfigForEvent(
  championship: Pick<
    ChampionshipInfo,
    | 'poolLength'
    | 'poolLanes'
    | 'activeLanes'
    | 'customLaneOrder'
    | 'useDualPoolLanes'
    | 'poolLanes25m'
    | 'activeLanes25m'
    | 'customLaneOrder25m'
    | 'poolLanes50m'
    | 'activeLanes50m'
    | 'customLaneOrder50m'
  >,
  eventOrDistance?: Pick<SwimEvent, 'distance'> | number | null
): EventPoolConfig {
  const buildConfig = (
    rawLanes: number | undefined,
    rawActive: number[] | undefined,
    rawCustomOrder: number[] | undefined,
    courseType: EventCourseType,
    courseLabel: string,
    shortLabel: string
  ): EventPoolConfig => {
    const poolLanes = normalizePoolLanes(rawLanes ?? championship.poolLanes ?? 8);
    const validActive = Array.isArray(rawActive)
      ? rawActive.filter(l => Number.isInteger(l) && l >= 1 && l <= poolLanes)
      : [];
    const activeLanes = validActive.length > 0
      ? [...new Set(validActive)].sort((a, b) => a - b)
      : Array.from({ length: poolLanes }, (_, i) => i + 1);
    const fullOrder = getLaneOrder(poolLanes, undefined, rawCustomOrder);
    const laneOrder = getLaneOrder(poolLanes, activeLanes, rawCustomOrder);
    return {
      poolLanes,
      activeLanes,
      customLaneOrder: fullOrder,
      laneOrder,
      centerLanes: getCenterLanes(poolLanes),
      outerLanes: getOuterLanes(poolLanes),
      courseType,
      courseLabel,
      shortLabel,
    };
  };

  if (championship.useDualPoolLanes) {
    if (isFunSwimming25mEvent(eventOrDistance)) {
      return buildConfig(
        championship.poolLanes25m ?? 9,
        championship.activeLanes25m,
        championship.customLaneOrder25m,
        '25m',
        '25m Fun Swimming',
        '25m'
      );
    }
    return buildConfig(
      championship.poolLanes50m ?? 6,
      championship.activeLanes50m,
      championship.customLaneOrder50m,
      '50m',
      '50m Prestasi',
      '50m'
    );
  }

  return buildConfig(
    championship.poolLanes,
    championship.activeLanes,
    championship.customLaneOrder,
    'DEFAULT',
    `Kolam ${championship.poolLength || '50m'}`,
    championship.poolLength || '50m'
  );
}

/**
 * Concise human-readable pool/lanes summary for headers, footers, print banners, and spreadsheets.
 */
export function formatChampionshipPoolSummary(
  championship: Pick<
    ChampionshipInfo,
    'poolLength' | 'poolLanes' | 'useDualPoolLanes' | 'poolLanes25m' | 'poolLanes50m'
  >
): string {
  if (championship.useDualPoolLanes) {
    const l25 = normalizePoolLanes(championship.poolLanes25m ?? 9);
    const l50 = normalizePoolLanes(championship.poolLanes50m ?? 6);
    return `25m Fun Swimming (${l25} Lintasan) · 50m Prestasi (${l50} Lintasan)`;
  }
  return `Kolam ${championship.poolLength} (${normalizePoolLanes(championship.poolLanes)} Lintasan)`;
}

/**
 * Standard center-outward spearhead lane order for any pool size 1..12 (even or odd).
 * Examples:
 * - 6  -> [3, 4, 2, 5, 1, 6]
 * - 8  -> [4, 5, 3, 6, 2, 7, 1, 8]
 * - 9  -> [5, 4, 6, 3, 7, 2, 8, 1, 9]
 * - 10 -> [5, 6, 4, 7, 3, 8, 2, 9, 1, 10]
 * - 12 -> [6, 7, 5, 8, 4, 9, 3, 10, 2, 11, 1, 12]
 */
export function getStandardLaneOrder(poolLanes: number): number[] {
  const n = normalizePoolLanes(poolLanes);
  const order: number[] = [];

  if (n % 2 === 1) {
    const center = (n + 1) / 2;
    order.push(center);
    for (let offset = 1; center - offset >= 1 || center + offset <= n; offset++) {
      if (center - offset >= 1) order.push(center - offset);
      if (center + offset <= n) order.push(center + offset);
    }
  } else {
    const leftCenter = n / 2;
    for (let offset = 0; leftCenter - offset >= 1 || leftCenter + 1 + offset <= n; offset++) {
      if (leftCenter - offset >= 1) order.push(leftCenter - offset);
      if (leftCenter + 1 + offset <= n) order.push(leftCenter + 1 + offset);
    }
  }

  return order;
}

/**
 * Standard lane assignment pattern based on World Aquatics / FINA rules.
 * The fastest swimmer is positioned in the center lane, continuing outward
 * in a spearhead (zig-zag) formation. Supports even and odd pool counts (1-12),
 * active lanes filtering, and custom lane order.
 */
export function getLaneOrder(
  poolLanes: number, 
  activeLanes?: number[], 
  customOrder?: number[]
): number[] {
  const n = normalizePoolLanes(poolLanes);
  const standardOrder = getStandardLaneOrder(n);
  let baseOrder: number[];

  if (customOrder && customOrder.length > 0) {
    const seen = new Set<number>();
    const validCustom: number[] = [];
    for (const lane of customOrder) {
      if (Number.isInteger(lane) && lane >= 1 && lane <= n && !seen.has(lane)) {
        seen.add(lane);
        validCustom.push(lane);
      }
    }
    // Append any missing valid lanes from standard order so no lane is silently dropped
    for (const lane of standardOrder) {
      if (!seen.has(lane)) {
        seen.add(lane);
        validCustom.push(lane);
      }
    }
    baseOrder = validCustom.length > 0 ? validCustom : standardOrder;
  } else {
    baseOrder = standardOrder;
  }

  // Filter only active lanes if specified
  if (activeLanes && activeLanes.length > 0) {
    const activeSet = new Set(activeLanes.filter(lane => Number.isInteger(lane) && lane >= 1 && lane <= n));
    const filtered = baseOrder.filter(lane => activeSet.has(lane));
    if (filtered.length > 0) return filtered;
  }

  return baseOrder;
}

/**
 * Standard World Aquatics Lane Rope Colors:
 * Center lane(s): Yellow
 * Outer wall lanes (1 & N): Green
 * Intermediate lanes: Blue
 */
export function getDefaultLaneColor(laneNumber: number, poolLanes: number): {
  name: string;
  bgClass: string;
  borderClass: string;
  badgeClass: string;
  hex: string;
} {
  const centerLanes = getCenterLanes(poolLanes);
  const outerLanes = getOuterLanes(poolLanes);

  if (centerLanes.includes(laneNumber)) {
    return {
      name: 'Kuning (Unggulan Pusat)',
      bgClass: 'bg-amber-400',
      borderClass: 'border-amber-400',
      badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      hex: '#f59e0b',
    };
  }

  if (outerLanes.includes(laneNumber)) {
    return {
      name: 'Hijau (Lintasan Luar / Dinding)',
      bgClass: 'bg-emerald-500',
      borderClass: 'border-emerald-500',
      badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
      hex: '#10b981',
    };
  }

  return {
    name: 'Biru (Lintasan Tengah)',
    bgClass: 'bg-blue-500',
    borderClass: 'border-blue-500',
    badgeClass: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
    hex: '#3b82f6',
  };
}

export interface AthleteSeedEntry {
  athlete: Athlete;
  seedTime: string;
  seedTimeMs: number;
}

/**
 * Distribute total number of swimmers across heats.
 * Enforces World Aquatics guideline: Avoid heats with only 1 or 2 swimmers.
 * Example for 9 swimmers in 8-lane pool: 5 in heat 1, 4 in heat 2 (or 5 & 4).
 */
export function calculateHeatSizes(totalSwimmers: number, poolLanes: number): number[] {
  if (totalSwimmers <= 0) return [];
  if (totalSwimmers <= poolLanes) return [totalSwimmers];

  const heatSizes: number[] = [];
  const fullHeats = Math.floor(totalSwimmers / poolLanes);
  const remainder = totalSwimmers % poolLanes;

  if (remainder === 0) {
    for (let i = 0; i < fullHeats; i++) {
      heatSizes.push(poolLanes);
    }
    return heatSizes;
  }

  // If remainder is 1 or 2, borrow from the last full heat to maintain at least 3 swimmers per heat
  if (remainder < 3 && fullHeats >= 1) {
    const combined = poolLanes + remainder;
    const heat1 = Math.floor(combined / 2);
    const heat2 = combined - heat1;

    heatSizes.push(heat1);
    heatSizes.push(heat2);

    for (let i = 1; i < fullHeats; i++) {
      heatSizes.push(poolLanes);
    }
  } else {
    // Heat 1 gets the remainder, remaining heats are full
    heatSizes.push(remainder);
    for (let i = 0; i < fullHeats; i++) {
      heatSizes.push(poolLanes);
    }
  }

  return heatSizes;
}

export interface SeedingSummary {
  seededEvents: number;
  skippedCompletedEvents: number;
  totalHeats: number;
  totalSwimmers: number;
}

/**
 * Detect whether an entry has no valid seed time (NT / 00:00.00 / blank).
 */
export function isNoTimeEntry(entry: AthleteSeedEntry): boolean {
  const cleaned = (entry.seedTime || '').trim().toUpperCase();
  if (!entry.seedTimeMs || entry.seedTimeMs <= 0) return true;
  if (!cleaned || cleaned === 'NT' || /^0{1,2}:00[.:]00$/.test(cleaned)) return true;
  return false;
}

/**
 * Numeric rank for Age Group / KU ordering from A -> Z (unknown placed last).
 */
function getKUSortRank(entry: AthleteSeedEntry): { rank: number; label: string } {
  const letter = (getCategoryLetter(entry.athlete.ageGroup, entry.athlete.age) || '-').toUpperCase().trim();
  if (/^[A-Z]$/.test(letter)) {
    return { rank: letter.charCodeAt(0) - 65, label: letter };
  }
  const fallback = (entry.athlete.ageGroup || '').toUpperCase().trim();
  if (!fallback || fallback === '-') return { rank: 999, label: 'ZZZ' };
  return { rank: 100, label: fallback };
}

function compareByKUThenName(a: AthleteSeedEntry, b: AthleteSeedEntry): number {
  const kuA = getKUSortRank(a);
  const kuB = getKUSortRank(b);
  if (kuA.rank !== kuB.rank) return kuA.rank - kuB.rank;
  const labelCmp = kuA.label.localeCompare(kuB.label, 'id', { sensitivity: 'base' });
  if (labelCmp !== 0) return labelCmp;
  const nameCmp = (a.athlete.name || '').trim().localeCompare((b.athlete.name || '').trim(), 'id', { sensitivity: 'base' });
  if (nameCmp !== 0) return nameCmp;
  return a.athlete.id.localeCompare(b.athlete.id);
}

/**
 * Reverse KU order for lane assignment inside a heat:
 * oldest KU gets center spearhead lanes first (3, 4, 2, 5),
 * youngest KU gets outer lanes (1, 6). Ties break by Name A-Z.
 */
function compareByOldestKUThenName(a: AthleteSeedEntry, b: AthleteSeedEntry): number {
  const kuA = getKUSortRank(a);
  const kuB = getKUSortRank(b);
  // Treat unknown KU (rank 999) as lowest priority so known older KUs always take center lanes
  const orderA = kuA.rank >= 999 ? -1 : kuA.rank;
  const orderB = kuB.rank >= 999 ? -1 : kuB.rank;
  if (orderA !== orderB) return orderB - orderA;
  const labelCmp = kuB.label.localeCompare(kuA.label, 'id', { sensitivity: 'base' });
  if (labelCmp !== 0) return labelCmp;
  const nameCmp = (a.athlete.name || '').trim().localeCompare((b.athlete.name || '').trim(), 'id', { sensitivity: 'base' });
  if (nameCmp !== 0) return nameCmp;
  return a.athlete.id.localeCompare(b.athlete.id);
}

/**
 * Execute automatic seeding according to championship rules:
 * 1. Swimmers WITH seed time (seedTimeMs > 0) are placed in the LAST heats
 *    (fastest swimmers in the final heat, assigned to center-outward spearhead lanes).
 * 2. Swimmers WITHOUT seed time (NT / 00:00.00) are placed in the EARLY heats,
 *    ordered by Age Group (KU) A-Z and Name A-Z, while spreading swimmers from
 *    the same club across different heats whenever possible for fairer racing.
 */
export function autoSeedEvent(
  event: SwimEvent,
  entries: AthleteSeedEntry[],
  poolLanes: number = 8,
  activeLanes?: number[],
  customOrder?: number[]
): Heat[] {
  if (entries.length === 0) {
    return [];
  }

  // Determine active lane order (spearhead center-outward)
  const laneOrder = getLaneOrder(poolLanes, activeLanes, customOrder);
  const effectiveCapacity = Math.max(1, laneOrder.length);

  // Partition into timed entries vs NT entries
  const timedEntries: AthleteSeedEntry[] = [];
  const ntEntries: AthleteSeedEntry[] = [];

  for (const entry of entries) {
    if (isNoTimeEntry(entry)) {
      ntEntries.push(entry);
    } else {
      timedEntries.push(entry);
    }
  }

  // Fastest timed swimmers first; tie-break by KU & name A-Z
  timedEntries.sort((a, b) => {
    if (a.seedTimeMs !== b.seedTimeMs) return a.seedTimeMs - b.seedTimeMs;
    return compareByKUThenName(a, b);
  });

  // NT swimmers sorted by KU A-Z, then athlete Name A-Z
  ntEntries.sort(compareByKUThenName);

  const totalSwimmers = entries.length;
  const heatSizes = calculateHeatSizes(totalSwimmers, effectiveCapacity);
  const totalHeats = heatSizes.length;

  const heatTimedGroups: AthleteSeedEntry[][] = Array.from({ length: totalHeats }, () => []);
  const heatNtGroups: AthleteSeedEntry[][] = Array.from({ length: totalHeats }, () => []);
  const heatClubCounts: Map<string, number>[] = Array.from({ length: totalHeats }, () => new Map());

  const addClubCount = (heatIdx: number, clubId?: string) => {
    const cleanClub = (clubId || '').trim();
    if (!cleanClub) return;
    const map = heatClubCounts[heatIdx];
    map.set(cleanClub, (map.get(cleanClub) || 0) + 1);
  };

  // Step 1: Fill timed swimmers from the LAST heat backward (fastest in final heat!)
  let timedCursor = 0;
  for (let h = totalHeats - 1; h >= 0 && timedCursor < timedEntries.length; h--) {
    const capacity = heatSizes[h];
    const take = Math.min(capacity, timedEntries.length - timedCursor);
    const slice = timedEntries.slice(timedCursor, timedCursor + take);
    heatTimedGroups[h] = slice;
    for (const entry of slice) {
      addClubCount(h, entry.athlete.clubId);
    }
    timedCursor += take;
  }

  // Step 2: Assign NT swimmers strictly in KU A-Z -> Name A-Z order across early heats first
  // so older KUs are always placed in later heats and never pushed earlier by younger KUs.
  const ntRemaining = heatSizes.map((cap, h) => Math.max(0, cap - heatTimedGroups[h].length));
  let ntCursor = 0;

  for (let h = 0; h < totalHeats && ntCursor < ntEntries.length; h++) {
    const take = Math.min(ntRemaining[h], ntEntries.length - ntCursor);
    if (take <= 0) continue;
    const slice = ntEntries.slice(ntCursor, ntCursor + take);
    heatNtGroups[h] = slice;
    for (const entry of slice) {
      addClubCount(h, entry.athlete.clubId);
    }
    ntCursor += take;
  }

  // Step 2b: Same-KU club-balancing pass.
  // Swap two NT swimmers from different heats ONLY when they share the EXACT same KU
  // (preserving strict KU ordering from early heats to final heat) and swapping
  // strictly reduces same-club concentration across heats (sum-of-squares delta < 0).
  const getClubCount = (heatIdx: number, clubId?: string): number => {
    const key = (clubId || '').trim();
    if (!key) return 0;
    return heatClubCounts[heatIdx].get(key) || 0;
  };
  const adjustClubCount = (heatIdx: number, clubId: string | undefined, delta: number) => {
    const key = (clubId || '').trim();
    if (!key) return;
    const map = heatClubCounts[heatIdx];
    const next = (map.get(key) || 0) + delta;
    if (next <= 0) map.delete(key);
    else map.set(key, next);
  };

  let improved = true;
  let guard = 0;
  while (improved && guard < 200) {
    improved = false;
    guard += 1;

    for (let h1 = 0; h1 < totalHeats; h1++) {
      for (let i = 0; i < heatNtGroups[h1].length; i++) {
        const u = heatNtGroups[h1][i];
        const cU = (u.athlete.clubId || '').trim();
        if (!cU || getClubCount(h1, cU) <= 1) continue;
        const kuU = getKUSortRank(u);

        for (let h2 = 0; h2 < totalHeats; h2++) {
          if (h2 === h1) continue;
          for (let j = 0; j < heatNtGroups[h2].length; j++) {
            const v = heatNtGroups[h2][j];
            const cV = (v.athlete.clubId || '').trim();
            if (cV === cU) continue;
            const kuV = getKUSortRank(v);
            if (kuU.rank !== kuV.rank || kuU.label !== kuV.label) continue;

            const h1U = getClubCount(h1, cU);
            const h1V = getClubCount(h1, cV);
            const h2U = getClubCount(h2, cU);
            const h2V = getClubCount(h2, cV);

            const delta = 2 * ((h1V - h1U) + (h2U - h2V) + 2);
            if (delta < 0) {
              heatNtGroups[h1][i] = v;
              heatNtGroups[h2][j] = u;
              adjustClubCount(h1, cU, -1);
              adjustClubCount(h1, cV, 1);
              adjustClubCount(h2, cU, 1);
              adjustClubCount(h2, cV, -1);
              improved = true;
              break;
            }
          }
          if (improved) break;
        }
        if (improved) break;
      }
      if (improved) break;
    }
  }

  // Step 3: Build final Heat & LaneAllocation list using SPEARHEAD CENTER-OUTWARD priority.
  // - Timed swimmers (fastest first) get the most center lanes.
  // - NT swimmers (oldest KU first, then Name A-Z) follow outward from center,
  //   so oldest KU gets lanes 3, 4, 2, 5 and youngest KU gets outer lanes 1, 6 (for 6-lane pool).
  const generatedHeats: Heat[] = [];

  for (let h = 0; h < totalHeats; h++) {
    const heatNumber = h + 1;
    const timedInHeat = [...heatTimedGroups[h]].sort((a, b) => {
      if (a.seedTimeMs !== b.seedTimeMs) return a.seedTimeMs - b.seedTimeMs;
      return compareByOldestKUThenName(a, b);
    });
    const ntInHeat = [...heatNtGroups[h]].sort(compareByOldestKUThenName);

    const prioritySwimmers = [...timedInHeat, ...ntInHeat];
    const lanes: LaneAllocation[] = prioritySwimmers.map((entry, idx) => ({
      heatNumber,
      laneNumber: laneOrder[idx],
      athleteId: entry.athlete.id,
      seedTime: entry.seedTime,
      seedTimeMs: entry.seedTimeMs,
      finalTime: null,
      finalTimeMs: null,
      status: 'PENDING',
      rankInHeat: null,
      rankInEvent: null,
      points: 0,
      isNewRecord: false,
    }));

    // Sort lanes by laneNumber ascending (1, 2, 3...) for easy reading and pool deck presentation
    lanes.sort((a, b) => a.laneNumber - b.laneNumber);

    generatedHeats.push({
      heatNumber,
      isCompleted: false,
      lanes,
    });
  }

  return generatedHeats;
}

/**
 * Helper to swap or move an athlete between lanes/heats manually
 */
export function manualLaneReassign(
  heats: Heat[],
  fromHeat: number,
  fromLane: number,
  toHeat: number,
  toLane: number
): Heat[] {
  const newHeats = JSON.parse(JSON.stringify(heats)) as Heat[];
  
  const sourceHeatObj = newHeats.find(h => h.heatNumber === fromHeat);
  const targetHeatObj = newHeats.find(h => h.heatNumber === toHeat);

  if (!sourceHeatObj || !targetHeatObj) return heats;

  const sourceLaneIdx = sourceHeatObj.lanes.findIndex(l => l.laneNumber === fromLane);
  const targetLaneIdx = targetHeatObj.lanes.findIndex(l => l.laneNumber === toLane);

  if (sourceLaneIdx === -1) return heats;

  if (targetLaneIdx !== -1) {
    // Both occupied: swap
    const sourceData = sourceHeatObj.lanes[sourceLaneIdx];
    const targetData = targetHeatObj.lanes[targetLaneIdx];

    const tempAthleteId = sourceData.athleteId;
    const tempSeed = sourceData.seedTime;
    const tempSeedMs = sourceData.seedTimeMs;

    sourceData.athleteId = targetData.athleteId;
    sourceData.seedTime = targetData.seedTime;
    sourceData.seedTimeMs = targetData.seedTimeMs;

    targetData.athleteId = tempAthleteId;
    targetData.seedTime = tempSeed;
    targetData.seedTimeMs = tempSeedMs;
  } else {
    // Target lane is empty: move
    const [moved] = sourceHeatObj.lanes.splice(sourceLaneIdx, 1);
    moved.heatNumber = toHeat;
    moved.laneNumber = toLane;
    targetHeatObj.lanes.push(moved);
    targetHeatObj.lanes.sort((a, b) => a.laneNumber - b.laneNumber);
  }

  return newHeats;
}
