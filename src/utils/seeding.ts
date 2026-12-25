/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Athlete, Heat, LaneAllocation, SwimEvent } from '../types/swim';
import { getCategoryLetter } from './timeUtils';

/**
 * Standard lane assignment pattern based on World Aquatics / FINA rules.
 * The fastest swimmer is positioned in the center lane, second fastest to their right/next lane,
 * continuing outward in a spearhead (zig-zag) formation.
 * Supports active lanes filtering and custom lane order.
 */
export function getLaneOrder(
  poolLanes: number, 
  activeLanes?: number[], 
  customOrder?: number[]
): number[] {
  let baseOrder: number[];

  if (customOrder && customOrder.length > 0) {
    baseOrder = [...customOrder];
  } else {
    switch (poolLanes) {
      case 6:
        baseOrder = [3, 4, 2, 5, 1, 6];
        break;
      case 10:
        baseOrder = [5, 6, 4, 7, 3, 8, 2, 9, 1, 10];
        break;
      case 8:
      default:
        baseOrder = [4, 5, 3, 6, 2, 7, 1, 8];
        break;
    }
  }

  // Filter only active lanes if specified
  if (activeLanes && activeLanes.length > 0) {
    const activeSet = new Set(activeLanes);
    return baseOrder.filter(lane => activeSet.has(lane));
  }

  return baseOrder;
}

/**
 * Standard World Aquatics Lane Rope Colors:
 * Lanes 4 & 5 (or center 2): Yellow
 * Outer Lanes 1 & 8/10/6: Green
 * Other Intermediate Lanes: Blue
 */
export function getDefaultLaneColor(laneNumber: number, poolLanes: number): {
  name: string;
  bgClass: string;
  borderClass: string;
  badgeClass: string;
  hex: string;
} {
  const centerLanes = poolLanes === 6 ? [3, 4] : poolLanes === 10 ? [5, 6] : [4, 5];
  const outerLanes = poolLanes === 6 ? [1, 6] : poolLanes === 10 ? [1, 10] : [1, 8];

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
  poolLanes: 6 | 8 | 10 = 8,
  activeLanes?: number[],
  customOrder?: number[]
): Heat[] {
  if (entries.length === 0) {
    return [];
  }

  // Determine active lane order (spearhead center-outward) and ascending lane order
  const laneOrder = getLaneOrder(poolLanes, activeLanes, customOrder);
  const ascendingLanes = [...laneOrder].sort((a, b) => a - b);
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

  // Step 2: Calculate remaining NT slots in each heat (early heats first)
  const ntRemaining = heatSizes.map((cap, h) => Math.max(0, cap - heatTimedGroups[h].length));

  // Assign NT swimmers in KU A-Z -> Name A-Z order, preferring the earliest heat
  // with the fewest swimmers already from the same club.
  for (const entry of ntEntries) {
    const clubKey = (entry.athlete.clubId || '').trim();
    let bestHeat = -1;
    let bestClubCount = Infinity;

    for (let h = 0; h < totalHeats; h++) {
      if (ntRemaining[h] <= 0) continue;
      const clubCount = clubKey ? (heatClubCounts[h].get(clubKey) || 0) : 0;

      if (clubCount < bestClubCount) {
        bestClubCount = clubCount;
        bestHeat = h;
        // Perfect match: earliest available heat with 0 athletes from same club
        if (clubCount === 0) break;
      }
    }

    if (bestHeat === -1) break;
    heatNtGroups[bestHeat].push(entry);
    ntRemaining[bestHeat] -= 1;
    addClubCount(bestHeat, clubKey);
  }

  // Step 3: Build final Heat & LaneAllocation list
  const generatedHeats: Heat[] = [];

  for (let h = 0; h < totalHeats; h++) {
    const heatNumber = h + 1;
    const timedInHeat = [...heatTimedGroups[h]].sort((a, b) => {
      if (a.seedTimeMs !== b.seedTimeMs) return a.seedTimeMs - b.seedTimeMs;
      return compareByKUThenName(a, b);
    });
    const ntInHeat = [...heatNtGroups[h]].sort(compareByKUThenName);

    const lanes: LaneAllocation[] = [];

    const createAllocation = (entry: AthleteSeedEntry, laneNumber: number): LaneAllocation => ({
      heatNumber,
      laneNumber,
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
    });

    if (timedInHeat.length === 0) {
      // Pure NT heat: assign ascending lanes so KU & Name read cleanly A-Z top-to-bottom
      for (let i = 0; i < ntInHeat.length; i++) {
        lanes.push(createAllocation(ntInHeat[i], ascendingLanes[i]));
      }
    } else {
      // Timed swimmers take center-outward spearhead lanes (fastest in center)
      for (let i = 0; i < timedInHeat.length; i++) {
        lanes.push(createAllocation(timedInHeat[i], laneOrder[i]));
      }
      // Any NT swimmers in a boundary mixed heat take remaining lanes sorted ascending (A-Z)
      const remainingLanes = laneOrder.slice(timedInHeat.length).sort((a, b) => a - b);
      for (let i = 0; i < ntInHeat.length; i++) {
        lanes.push(createAllocation(ntInHeat[i], remainingLanes[i]));
      }
    }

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
