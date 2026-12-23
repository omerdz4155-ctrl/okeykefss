import {
  getEffectiveTile,
  RACK_ROW_LENGTH,
  RACK_SIZE,
  TILE_COLORS,
} from './tiles';
import {
  EffectiveTile,
  MeldTile,
  MeldType,
  OkeyConfig,
  RackGroup,
  TableMeld,
  Tile,
  TileColor,
  ValidatedMeld,
} from './types';

/**
 * Sums all represented tile numbers in a meld.
 */
export function sumMeldRaw(tiles: MeldTile[]): number {
  return tiles.reduce((sum, mt) => sum + mt.representedValue, 0);
}

/**
 * Calculates the exact 17-Açar opening value of a meld:
 * - For 3-tile runs/groups (e.g. 6-7-8 -> 21/3 = 7, 12-12-12 -> 36/3 = 12): equals the middle number.
 * - For 4+ tile runs/groups (e.g. 3-4-5-6 -> 18/3 = 6, i.e. 5 + 3/3 = 6 or 4 + 6/3 = 6):
 *   every extra tile contributes tileValue / 3, so total value is always exact rawSum / 3!
 * - For pairs: face value of the pair (pair opening counts number of pairs).
 */
export function calculateMeldGobek(tiles: MeldTile[], type: MeldType): number {
  if (tiles.length === 0) return 0;
  // Both runs/groups AND pairs use exact rawSum / 3 (for a pair of V: (2 * V) / 3!)
  return sumMeldRaw(tiles) / 3;
}

/**
 * Formats an opening value from integer rawSum using Turkish 17-Açar remainder notation:
 * - 51 (17, rem 0) -> "17"
 * - 52 (17, rem 1) -> "17.1"
 * - 53 (17, rem 2) -> "17.2"
 * - 54 (18, rem 0) -> "18"
 */
export function formatOpeningValue(rawSum: number): string {
  const whole = Math.floor(rawSum / 3);
  const rem = rawSum % 3;
  return rem === 0 ? `${whole}` : `${whole}.${rem}`;
}

/**
 * Validates a pair (2 identical tiles, or 1 tile + 1 Okey, or 2 Okeys).
 */
export function validatePair(
  tiles: Tile[],
  config: OkeyConfig
): ValidatedMeld | null {
  if (tiles.length !== 2) return null;
  const eff = tiles.map((t) => getEffectiveTile(t, config));
  const fixed = eff.filter((e) => !e.isJoker);
  const jokers = eff.filter((e) => e.isJoker);

  if (fixed.length === 2) {
    if (fixed[0].color !== fixed[1].color || fixed[0].value !== fixed[1].value) {
      return null;
    }
    const meldTiles: MeldTile[] = eff.map((e) => ({
      tile: e.tile,
      representedColor: e.color,
      representedValue: e.value,
      isWildcard: false,
    }));
    return {
      type: 'pair',
      tiles: meldTiles,
      rawSum: sumMeldRaw(meldTiles),
      points: calculateMeldGobek(meldTiles, 'pair'),
    };
  }

  if (fixed.length === 1 && jokers.length === 1) {
    const target = fixed[0];
    const meldTiles: MeldTile[] = eff.map((e) => ({
      tile: e.tile,
      representedColor: target.color,
      representedValue: target.value,
      isWildcard: e.isJoker,
    }));
    return {
      type: 'pair',
      tiles: meldTiles,
      rawSum: sumMeldRaw(meldTiles),
      points: calculateMeldGobek(meldTiles, 'pair'),
    };
  }

  if (jokers.length === 2) {
    const meldTiles: MeldTile[] = jokers.map((e) => ({
      tile: e.tile,
      representedColor: config.okeyColor,
      representedValue: config.okeyValue,
      isWildcard: true,
    }));
    return {
      type: 'pair',
      tiles: meldTiles,
      rawSum: sumMeldRaw(meldTiles),
      points: calculateMeldGobek(meldTiles, 'pair'),
    };
  }

  return null;
}

/**
 * Validates a group (düz per): 3 or 4 tiles of the same value and distinct colors.
 */
export function validateGroup(
  tiles: Tile[],
  config: OkeyConfig
): ValidatedMeld | null {
  if (tiles.length < 3 || tiles.length > 4) return null;
  const eff = tiles.map((t) => getEffectiveTile(t, config));
  const fixed = eff.filter((e) => !e.isJoker);

  if (fixed.length === 0) return null;

  const targetValue = fixed[0].value;
  const usedColors = new Set<TileColor>();
  for (const f of fixed) {
    if (f.value !== targetValue) return null;
    if (usedColors.has(f.color)) return null;
    usedColors.add(f.color);
  }

  const remainingColors = TILE_COLORS.filter((c) => !usedColors.has(c));
  let colorCursor = 0;

  const meldTiles: MeldTile[] = eff.map((e) => {
    if (!e.isJoker) {
      return {
        tile: e.tile,
        representedColor: e.color,
        representedValue: e.value,
        isWildcard: false,
      };
    }
    const repColor = remainingColors[colorCursor++];
    return {
      tile: e.tile,
      representedColor: repColor,
      representedValue: targetValue,
      isWildcard: true,
    };
  });

  return {
    type: 'group',
    tiles: meldTiles,
    rawSum: sumMeldRaw(meldTiles),
    points: calculateMeldGobek(meldTiles, 'group'),
  };
}

/**
 * Attempts to validate an ordered sequence of tiles as a run (1..13 strictly, no 13->1 wrap).
 */
function tryValidateOrderedRun(eff: EffectiveTile[]): ValidatedMeld | null {
  const n = eff.length;
  const fixedIndices: { idx: number; val: number; color: TileColor }[] = [];

  for (let i = 0; i < n; i++) {
    if (!eff[i].isJoker) {
      fixedIndices.push({ idx: i, val: eff[i].value, color: eff[i].color });
    }
  }
  if (fixedIndices.length === 0) return null;

  const color = fixedIndices[0].color;
  const anchor = fixedIndices[0];
  const startVal = anchor.val - anchor.idx;

  if (startVal < 1 || startVal + n - 1 > 13) return null;

  for (const f of fixedIndices) {
    if (f.color !== color) return null;
    if (f.val !== startVal + f.idx) return null;
  }

  const meldTiles: MeldTile[] = eff.map((e, idx) => {
    const repVal = startVal + idx;
    return {
      tile: e.tile,
      representedColor: color,
      representedValue: repVal,
      isWildcard: e.isJoker,
    };
  });

  return {
    type: 'run',
    tiles: meldTiles,
    rawSum: sumMeldRaw(meldTiles),
    points: calculateMeldGobek(meldTiles, 'run'),
  };
}

/**
 * Builds the highest-scoring valid run from an unordered set of tiles (strictly 1..13, no 13->1 wrap).
 */
function buildBestUnorderedRun(eff: EffectiveTile[]): ValidatedMeld | null {
  const n = eff.length;
  const fixed = eff.filter((e) => !e.isJoker);
  const jokers = eff.filter((e) => e.isJoker);
  if (fixed.length === 0) return null;

  const color = fixed[0].color;
  const mappedFixed = fixed.map((e) => ({
    eff: e,
    posVal: e.value,
  }));

  const seen = new Set<number>();
  for (const f of mappedFixed) {
    if (f.eff.color !== color) return null;
    if (seen.has(f.posVal)) return null;
    seen.add(f.posVal);
  }

  mappedFixed.sort((a, b) => a.posVal - b.posVal);
  const minVal = mappedFixed[0].posVal;
  const maxVal = mappedFixed[mappedFixed.length - 1].posVal;
  const span = maxVal - minVal + 1;
  if (span > n) return null;

  const minStart = Math.max(1, maxVal - n + 1);
  const maxStart = Math.min(minVal, 13 - n + 1);
  if (minStart > maxStart) return null;

  let best: ValidatedMeld | null = null;
  for (let start = maxStart; start >= minStart; start--) {
    const fixedByPos = new Map<number, EffectiveTile>();
    for (const f of mappedFixed) {
      fixedByPos.set(f.posVal, f.eff);
    }
    let jokerCursor = 0;
    const meldTiles: MeldTile[] = [];
    for (let p = start; p < start + n; p++) {
      const f = fixedByPos.get(p);
      if (f) {
        meldTiles.push({
          tile: f.tile,
          representedColor: color,
          representedValue: p,
          isWildcard: false,
        });
      } else {
        const j = jokers[jokerCursor++];
        meldTiles.push({
          tile: j.tile,
          representedColor: color,
          representedValue: p,
          isWildcard: true,
        });
      }
    }
    const candidate: ValidatedMeld = {
      type: 'run',
      tiles: meldTiles,
      rawSum: sumMeldRaw(meldTiles),
      points: calculateMeldGobek(meldTiles, 'run'),
    };
    if (!best || candidate.rawSum > best.rawSum) {
      best = candidate;
    }
  }

  return best;
}

export const MAX_OPENING_RUN_LENGTH = 5;

/**
 * Validates a run (seri) for opening: 3..5 consecutive tiles of the same color, strictly 1..13 (1 cannot follow 13).
 * Runs of 6+ consecutive tiles (e.g. 1-2-3-4-5-6) must be split into separate melds (1-2-3 and 4-5-6).
 */
export function validateRun(
  tiles: Tile[],
  config: OkeyConfig,
  preserveOrder = false
): ValidatedMeld | null {
  if (tiles.length < 3 || tiles.length > MAX_OPENING_RUN_LENGTH) return null;
  const eff = tiles.map((t) => getEffectiveTile(t, config));
  const fixed = eff.filter((e) => !e.isJoker);
  if (fixed.length === 0) return null;

  if (preserveOrder) {
    const direct = tryValidateOrderedRun(eff);
    if (direct) return direct;
  }

  return buildBestUnorderedRun(eff);
}

export function validateMeld(
  tiles: Tile[],
  config: OkeyConfig,
  allowedTypes: MeldType[] = ['run', 'group', 'pair'],
  preserveOrder = false
): ValidatedMeld | null {
  if (tiles.length === 2 && allowedTypes.includes('pair')) {
    return validatePair(tiles, config);
  }
  if (tiles.length >= 3) {
    if (allowedTypes.includes('run')) {
      const run = validateRun(tiles, config, preserveOrder);
      if (run) return run;
    }
    if (allowedTypes.includes('group')) {
      const group = validateGroup(tiles, config);
      if (group) return group;
    }
  }
  return null;
}

/**
 * Attempts to segment a contiguous run of tiles on a rack row into valid non-overlapping
 * melds (runs/groups/pairs) left-to-right when the whole span isn't a single valid meld.
 * This allows players to place two valid melds right next to each other without needing a blank gap.
 */
function segmentContiguousSpan(
  slots: number[],
  tiles: Tile[],
  config: OkeyConfig
): RackGroup[] {
  const n = tiles.length;
  if (n === 0) return [];

  // First check if the entire span is already a single valid meld
  if (n >= 2) {
    const whole = validateMeld(tiles, config, ['run', 'group', 'pair'], true);
    if (whole) {
      return [
        {
          startSlot: slots[0],
          endSlot: slots[n - 1],
          slots,
          tiles,
          validation: whole,
        },
      ];
    }
  }

  // Otherwise use dynamic programming to find the highest-scoring left-to-right segmentation
  // of contiguous sub-slices into valid melds (runs/groups prioritized, then pairs).
  interface DpState {
    score: number;
    validCount: number;
    groups: RackGroup[];
  }

  const dp: DpState[] = Array.from({ length: n + 1 }, () => ({
    score: 0,
    validCount: 0,
    groups: [],
  }));

  for (let i = 1; i <= n; i++) {
    // Option A: leave tile i-1 ungrouped
    dp[i] = {
      score: dp[i - 1].score,
      validCount: dp[i - 1].validCount,
      groups: dp[i - 1].groups,
    };

    // Option B: end a valid meld at index i-1 starting at j (max 5 tiles per opening meld)
    for (let j = Math.max(0, i - MAX_OPENING_RUN_LENGTH); j <= i - 2; j++) {
      const subTiles = tiles.slice(j, i);
      const subSlots = slots.slice(j, i);
      const val = validateMeld(subTiles, config, ['run', 'group', 'pair'], true);
      if (!val) continue;

      // Weight runs/groups slightly higher than bare pairs so a valid 3-tile meld beats a 2-tile pair
      const weight = val.type === 'pair' ? val.points * 0.5 : val.points * 10;
      const candScore = dp[j].score + weight;
      const candCount = dp[j].validCount + 1;

      if (
        candScore > dp[i].score ||
        (candScore === dp[i].score && candCount > dp[i].validCount)
      ) {
        dp[i] = {
          score: candScore,
          validCount: candCount,
          groups: [
            ...dp[j].groups,
            {
              startSlot: subSlots[0],
              endSlot: subSlots[subSlots.length - 1],
              slots: subSlots,
              tiles: subTiles,
              validation: val,
            },
          ],
        };
      }
    }
  }

  if (dp[n].groups.length > 0) {
    return dp[n].groups;
  }

  return [
    {
      startSlot: slots[0],
      endSlot: slots[n - 1],
      slots,
      tiles,
      validation: null,
    },
  ];
}

/**
 * Scans a 32-slot rack (2 rows of 16) into tile groups and validates each group
 * (including smart left-to-right segmentation when two valid melds touch without a gap).
 */
export function analyzeRackGroups(
  rack: (Tile | null)[],
  config: OkeyConfig
): {
  groups: RackGroup[];
  validMelds: ValidatedMeld[];
  validMeldSlotGroups: RackGroup[];
  meldsRawSum: number;
  meldsScore: number;
  gobekValue: number;
  validPairs: ValidatedMeld[];
  validPairSlotGroups: RackGroup[];
  pairsRawSum: number;
} {
  const groups: RackGroup[] = [];

  for (let row = 0; row < 2; row++) {
    const rowStart = row * RACK_ROW_LENGTH;
    const rowEnd = rowStart + RACK_ROW_LENGTH;
    let i = rowStart;
    while (i < rowEnd) {
      if (rack[i] === null) {
        i++;
        continue;
      }
      const slots: number[] = [];
      const tiles: Tile[] = [];
      while (i < rowEnd && rack[i] !== null) {
        slots.push(i);
        tiles.push(rack[i]!);
        i++;
      }
      const segmented = segmentContiguousSpan(slots, tiles, config);
      groups.push(...segmented);
    }
  }

  const validMeldSlotGroups = groups.filter(
    (g) => g.validation && (g.validation.type === 'run' || g.validation.type === 'group')
  );
  const validMelds = validMeldSlotGroups.map((g) => g.validation!);
  const meldsRawSum = validMelds.reduce((sum, m) => sum + m.rawSum, 0);
  const meldsScore = meldsRawSum / 3;

  const validPairSlotGroups = groups.filter(
    (g) => g.validation && g.validation.type === 'pair'
  );
  const validPairs = validPairSlotGroups.map((g) => g.validation!);
  const pairsRawSum = validPairs.reduce((sum, p) => sum + p.rawSum, 0);

  return {
    groups,
    validMelds,
    validMeldSlotGroups,
    meldsRawSum,
    meldsScore,
    gobekValue: meldsScore,
    validPairs,
    validPairSlotGroups,
    pairsRawSum,
  };
}

export interface LayoffResult {
  updatedMeld: TableMeld;
  swappedOkey: Tile | null; // if the player swapped real tile(s) for a table wildcard
  laidValue: number; // numeric face value of the tile laid off (for opponent penalty = laidValue * 10)
}

export interface DualGroupStealResult {
  updatedMeld: TableMeld;
  swappedOkey: Tile;
  usedTiles: [Tile, Tile];
  laidValueSum: number; // 2 * targetValue
}

/**
 * Checks if a player's hand contains BOTH missing colors needed to steal a face-down Okey
 * from a 3-tile group (e.g., Red 13 + Black 13 + Okey -> requires BOTH Yellow 13 and Blue 13).
 */
export function tryDualGroupOkeySteal(
  hand: Tile[],
  tableMeld: TableMeld,
  config: OkeyConfig
): DualGroupStealResult | null {
  if (tableMeld.type !== 'group' || tableMeld.tiles.length !== 3) return null;
  const fixedTiles = tableMeld.tiles.filter((mt) => !mt.isWildcard);
  const wildIdx = tableMeld.tiles.findIndex((mt) => mt.isWildcard);
  if (fixedTiles.length !== 2 || wildIdx === -1) return null;

  const targetValue = fixedTiles[0].representedValue;
  const usedColors = new Set(fixedTiles.map((mt) => mt.representedColor));
  const missingColors = TILE_COLORS.filter((c) => !usedColors.has(c));
  if (missingColors.length !== 2) return null;

  const effHand = hand.map((t) => getEffectiveTile(t, config));
  const matchA = effHand.find(
    (e) => !e.isJoker && e.value === targetValue && e.color === missingColors[0]
  );
  const matchB = effHand.find(
    (e) => !e.isJoker && e.value === targetValue && e.color === missingColors[1]
  );
  if (!matchA || !matchB) return null;

  const swappedOkey = tableMeld.tiles[wildIdx].tile;
  const newTiles: MeldTile[] = [
    ...fixedTiles,
    {
      tile: matchA.tile,
      representedColor: matchA.color,
      representedValue: matchA.value,
      isWildcard: false,
    },
    {
      tile: matchB.tile,
      representedColor: matchB.color,
      representedValue: matchB.value,
      isWildcard: false,
    },
  ];

  return {
    updatedMeld: {
      ...tableMeld,
      tiles: newTiles,
      rawSum: sumMeldRaw(newTiles),
      points: calculateMeldGobek(newTiles, 'group'),
    },
    swappedOkey,
    usedTiles: [matchA.tile, matchB.tile],
    laidValueSum: targetValue * 2,
  };
}

/**
 * Checks if a single tile can be laid off onto an existing table meld (run or group).
 * Authentic Turkish Okey rules:
 * 1. In a RUN with a wildcard (e.g. Blue 1 - OKEY - Blue 3): laying off the single exact tile (Blue 2) steals the Okey!
 * 2. In a 3-TILE GROUP with a wildcard (e.g. Red 13 - Black 13 - OKEY): a single missing-color tile
 *    EXTENDS the group to 4 tiles (does NOT steal the Okey; stealing from a 3-tile group requires BOTH missing colors via tryDualGroupOkeySteal).
 * 3. In a 4-TILE GROUP with a wildcard (3 fixed colors + OKEY): laying off the single remaining missing color steals the Okey!
 * 4. Standard extension of a run (1..13 strictly) or 3-tile group (3 -> 4).
 */
export function tryLayoffTile(
  tile: Tile,
  tableMeld: TableMeld,
  config: OkeyConfig
): LayoffResult | null {
  if (tableMeld.type === 'pair') {
    return null;
  }

  const eff = getEffectiveTile(tile, config);

  // 1. Single-tile Okey Swap:
  //    - Always allowed on a RUN (e.g. 1 - OKEY - 3 with 2)
  //    - Only allowed on a GROUP if the group already has 4 tiles (3 fixed colors + 1 wildcard -> only 1 color missing)
  const allowSingleSwap =
    tableMeld.type === 'run' ||
    (tableMeld.type === 'group' && tableMeld.tiles.length === 4);

  if (!eff.isJoker && allowSingleSwap) {
    const wildIdx = tableMeld.tiles.findIndex(
      (mt) =>
        mt.isWildcard &&
        mt.representedColor === eff.color &&
        mt.representedValue === eff.value
    );
    if (wildIdx !== -1) {
      const swappedOkey = tableMeld.tiles[wildIdx].tile;
      const newTiles = [...tableMeld.tiles];
      newTiles[wildIdx] = {
        tile,
        representedColor: eff.color,
        representedValue: eff.value,
        isWildcard: false,
      };
      return {
        updatedMeld: {
          ...tableMeld,
          tiles: newTiles,
          rawSum: sumMeldRaw(newTiles),
          points: calculateMeldGobek(newTiles, tableMeld.type),
        },
        swappedOkey,
        laidValue: eff.value,
      };
    }
  }

  // 2. Extend a 3-tile group (3 -> 4)
  if (tableMeld.type === 'group') {
    if (tableMeld.tiles.length >= 4) return null;
    const fixedTiles = tableMeld.tiles.filter((t) => !t.isWildcard);
    const targetValue = tableMeld.tiles[0].representedValue;
    const fixedColors = new Set(fixedTiles.map((t) => t.representedColor));
    const allRepColors = new Set(tableMeld.tiles.map((t) => t.representedColor));

    if (eff.isJoker) {
      const missingColor = TILE_COLORS.find((c) => !allRepColors.has(c));
      if (!missingColor) return null;
      const newTiles: MeldTile[] = [
        ...tableMeld.tiles,
        {
          tile,
          representedColor: missingColor,
          representedValue: targetValue,
          isWildcard: true,
        },
      ];
      return {
        updatedMeld: {
          ...tableMeld,
          tiles: newTiles,
          rawSum: sumMeldRaw(newTiles),
          points: calculateMeldGobek(newTiles, 'group'),
        },
        swappedOkey: null,
        laidValue: targetValue,
      };
    }

    // If a non-joker matches targetValue and its color is NOT already among fixed tiles:
    // add it and re-assign any wildcard to the 1 remaining unused color (Okey stays on table!)
    if (eff.value === targetValue && !fixedColors.has(eff.color)) {
      const nextFixedColors = new Set(fixedColors);
      nextFixedColors.add(eff.color);
      const remainingForWild = TILE_COLORS.filter((c) => !nextFixedColors.has(c));
      let wildCursor = 0;

      const updatedExisting = tableMeld.tiles.map((mt) => {
        if (!mt.isWildcard) return mt;
        return {
          ...mt,
          representedColor: remainingForWild[wildCursor++] ?? mt.representedColor,
        };
      });

      const newTiles: MeldTile[] = [
        ...updatedExisting,
        {
          tile,
          representedColor: eff.color,
          representedValue: eff.value,
          isWildcard: false,
        },
      ];
      return {
        updatedMeld: {
          ...tableMeld,
          tiles: newTiles,
          rawSum: sumMeldRaw(newTiles),
          points: calculateMeldGobek(newTiles, 'group'),
        },
        swappedOkey: null,
        laidValue: eff.value,
      };
    }
    return null;
  }

  // 3. Extend a run at start or end (strictly 1..13, 1 cannot be placed after 13)
  if (tableMeld.type === 'run') {
    if (tableMeld.tiles.length >= 13) return null;
    const runColor = tableMeld.tiles[0].representedColor;
    const firstVal = tableMeld.tiles[0].representedValue;
    const lastVal = tableMeld.tiles[tableMeld.tiles.length - 1].representedValue;

    if (!eff.isJoker && eff.color !== runColor) return null;

    // Try append to right end (only up to 13)
    if (lastVal < 13) {
      const nextRightVal = lastVal + 1;
      if (eff.isJoker || eff.value === nextRightVal) {
        const newTiles: MeldTile[] = [
          ...tableMeld.tiles,
          {
            tile,
            representedColor: runColor,
            representedValue: nextRightVal,
            isWildcard: eff.isJoker,
          },
        ];
        return {
          updatedMeld: {
            ...tableMeld,
            tiles: newTiles,
            rawSum: sumMeldRaw(newTiles),
            points: calculateMeldGobek(newTiles, 'run'),
          },
          swappedOkey: null,
          laidValue: nextRightVal,
        };
      }
    }

    // Try prepend to left end (only down to 1)
    if (firstVal > 1) {
      const nextLeftVal = firstVal - 1;
      if (eff.isJoker || eff.value === nextLeftVal) {
        const newTiles: MeldTile[] = [
          {
            tile,
            representedColor: runColor,
            representedValue: nextLeftVal,
            isWildcard: eff.isJoker,
          },
          ...tableMeld.tiles,
        ];
        return {
          updatedMeld: {
            ...tableMeld,
            tiles: newTiles,
            rawSum: sumMeldRaw(newTiles),
            points: calculateMeldGobek(newTiles, 'run'),
          },
          swappedOkey: null,
          laidValue: nextLeftVal,
        };
      }
    }
  }

  return null;
}

/**
 * Generates all candidate valid runs & groups from a given tile list and finds
 * the non-overlapping subset with the highest total points.
 */
export function findBestMelds(
  tiles: Tile[],
  config: OkeyConfig,
  mustLeaveAtLeastOneTile = false
): { melds: ValidatedMeld[]; totalRawSum: number; totalPoints: number; remaining: Tile[] } {
  if (tiles.length < 3) {
    return { melds: [], totalRawSum: 0, totalPoints: 0, remaining: [...tiles] };
  }

  const effs = tiles.map((t, idx) => ({
    idx,
    ...getEffectiveTile(t, config),
  }));
  const jokerIndices = effs.filter((e) => e.isJoker).map((e) => e.idx);
  const fixedEffs = effs.filter((e) => !e.isJoker);

  interface Candidate {
    mask: number; // bitmask of tile indices (tiles.length <= 16)
    meld: ValidatedMeld;
  }

  const candidates: Candidate[] = [];
  const seenMasks = new Set<number>();

  const addCandidate = (indices: number[], meld: ValidatedMeld | null) => {
    if (!meld) return;
    let mask = 0;
    for (const i of indices) mask |= 1 << i;
    if (seenMasks.has(mask)) return;
    seenMasks.add(mask);
    candidates.push({ mask, meld });
  };

  // --- Generate Group candidates ---
  const byValue = new Map<number, typeof fixedEffs>();
  for (const f of fixedEffs) {
    const list = byValue.get(f.value) ?? [];
    list.push(f);
    byValue.set(f.value, list);
  }

  for (const [, sameValList] of byValue) {
    // Deduplicate by color (pick first copy of each color for subsets, or try each distinct color combination)
    const byColor = new Map<TileColor, number[]>();
    for (const item of sameValList) {
      const arr = byColor.get(item.color) ?? [];
      arr.push(item.idx);
      byColor.set(item.color, arr);
    }
    const colorEntries = Array.from(byColor.values());
    // Pick up to 1 index per color to form subsets of size 1..4
    const pickPerColor: number[] = colorEntries.map((arr) => arr[0]);

    const colorCount = pickPerColor.length;
    for (let sub = 1; sub < 1 << colorCount; sub++) {
      const chosen: number[] = [];
      for (let b = 0; b < colorCount; b++) {
        if (sub & (1 << b)) chosen.push(pickPerColor[b]);
      }
      // Without jokers (size 3 or 4)
      if (chosen.length >= 3 && chosen.length <= 4) {
        addCandidate(
          chosen,
          validateGroup(
            chosen.map((i) => tiles[i]),
            config
          )
        );
      }
      // With 1 or 2 jokers
      for (let jc = 1; jc <= jokerIndices.length; jc++) {
        const totalLen = chosen.length + jc;
        if (totalLen >= 3 && totalLen <= 4) {
          const withJ = [...chosen, ...jokerIndices.slice(0, jc)];
          addCandidate(
            withJ,
            validateGroup(
              withJ.map((i) => tiles[i]),
              config
            )
          );
        }
      }
    }
  }

  // --- Generate Run candidates ---
  for (const color of TILE_COLORS) {
    const colorFixed = fixedEffs.filter((f) => f.color === color);
    if (colorFixed.length === 0) continue;

    // Map value -> first tile index of this value
    const valToIdx = new Map<number, number>();
    for (const item of colorFixed) {
      if (!valToIdx.has(item.value)) {
        valToIdx.set(item.value, item.idx);
      }
    }

    // Strictly linear opening runs within 1..13 of length 3..5 (6+ splits into two melds, e.g. 1-2-3 & 4-5-6)
    for (let start = 1; start <= 11; start++) {
      for (let len = 3; len <= Math.min(MAX_OPENING_RUN_LENGTH, 13 - start + 1); len++) {
        const end = start + len - 1;
        if (end > 13) break;

        const chosen: number[] = [];
        let missing = 0;
        for (let p = start; p <= end; p++) {
          const idx = valToIdx.get(p);
          if (idx !== undefined) {
            chosen.push(idx);
          } else {
            missing++;
          }
        }
        if (chosen.length === 0) continue;
        if (missing <= jokerIndices.length) {
          const indices = [...chosen, ...jokerIndices.slice(0, missing)];
          addCandidate(
            indices,
            validateRun(
              indices.map((i) => tiles[i]),
              config,
              false
            )
          );
        }
      }
    }
  }

  // Sort candidates by exact rawSum descending for fast branch-and-bound pruning
  candidates.sort((a, b) => b.meld.rawSum - a.meld.rawSum);

  const maxAllowedTiles = mustLeaveAtLeastOneTile
    ? Math.max(0, tiles.length - 1)
    : tiles.length;

  let bestRawSum = 0;
  let bestChoice: ValidatedMeld[] = [];
  let bestMask = 0;
  let nodesVisited = 0;
  const MAX_NODES = 12000;

  function dfs(
    startIdx: number,
    usedMask: number,
    usedCount: number,
    currentRawSum: number,
    chosen: ValidatedMeld[]
  ) {
    if (++nodesVisited > MAX_NODES) return;

    if (
      currentRawSum > bestRawSum ||
      (currentRawSum === bestRawSum && chosen.length > bestChoice.length)
    ) {
      bestRawSum = currentRawSum;
      bestChoice = [...chosen];
      bestMask = usedMask;
    }

    for (let i = startIdx; i < candidates.length; i++) {
      const cand = candidates[i];
      if ((cand.mask & usedMask) !== 0) continue;
      const candSize = cand.meld.tiles.length;
      if (usedCount + candSize > maxAllowedTiles) continue;

      chosen.push(cand.meld);
      dfs(
        i + 1,
        usedMask | cand.mask,
        usedCount + candSize,
        currentRawSum + cand.meld.rawSum,
        chosen
      );
      chosen.pop();
    }
  }

  dfs(0, 0, 0, 0, []);

  const remaining = tiles.filter((_, idx) => (bestMask & (1 << idx)) === 0);
  return {
    melds: bestChoice,
    totalRawSum: bestRawSum,
    totalPoints: bestRawSum / 3,
    remaining,
  };
}

/**
 * Finds maximum disjoint pairs from a hand (exact pairs first, then Okey-assisted pairs).
 */
export function findBestPairs(
  tiles: Tile[],
  config: OkeyConfig,
  mustLeaveAtLeastOneTile = false
): { pairs: ValidatedMeld[]; remaining: Tile[] } {
  const effs = tiles.map((t) => getEffectiveTile(t, config));
  const jokers = effs.filter((e) => e.isJoker);
  const fixed = effs.filter((e) => !e.isJoker);

  const usedIds = new Set<string>();
  const pairs: ValidatedMeld[] = [];

  const maxPairsAllowed = mustLeaveAtLeastOneTile
    ? Math.floor(Math.max(0, tiles.length - 1) / 2)
    : Math.floor(tiles.length / 2);

  // 1. Exact duplicate pairs
  const bucket = new Map<string, EffectiveTile[]>();
  for (const f of fixed) {
    const key = `${f.color}-${f.value}`;
    const arr = bucket.get(key) ?? [];
    arr.push(f);
    bucket.set(key, arr);
  }

  const exactKeys = Array.from(bucket.keys()).sort((a, b) => {
    const va = Number(a.split('-')[1]);
    const vb = Number(b.split('-')[1]);
    return vb - va;
  });

  for (const key of exactKeys) {
    const arr = bucket.get(key)!;
    while (arr.length >= 2 && pairs.length < maxPairsAllowed) {
      const a = arr.pop()!;
      const b = arr.pop()!;
      const v = validatePair([a.tile, b.tile], config);
      if (v) {
        pairs.push(v);
        usedIds.add(a.tile.id);
        usedIds.add(b.tile.id);
      }
    }
  }

  // 2. Pair leftover high-value singles with jokers
  const leftoverFixed = fixed
    .filter((f) => !usedIds.has(f.tile.id))
    .sort((a, b) => b.value - a.value);

  const unusedJokers = [...jokers];
  for (const f of leftoverFixed) {
    if (unusedJokers.length === 0 || pairs.length >= maxPairsAllowed) break;
    const j = unusedJokers.pop()!;
    const v = validatePair([f.tile, j.tile], config);
    if (v) {
      pairs.push(v);
      usedIds.add(f.tile.id);
      usedIds.add(j.tile.id);
    }
  }

  // 3. Pair two jokers together if left
  if (unusedJokers.length >= 2 && pairs.length < maxPairsAllowed) {
    const a = unusedJokers.pop()!;
    const b = unusedJokers.pop()!;
    const v = validatePair([a.tile, b.tile], config);
    if (v) {
      pairs.push(v);
      usedIds.add(a.tile.id);
      usedIds.add(b.tile.id);
    }
  }

  const remaining = tiles.filter((t) => !usedIds.has(t.id));
  return { pairs, remaining };
}

/**
 * Helper to lay out grouped tile sequences onto the 28-slot (2x14) rack with clean 1-slot gaps.
 */
function layoutGroupsOnRack(
  groups: Tile[][],
  leftover: Tile[],
  config: OkeyConfig
): (Tile | null)[] {
  const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);

  const colorOrder: Record<TileColor, number> = {
    blue: 0,
    red: 1,
    black: 2,
    yellow: 3,
  };

  const sortedLeftover = [...leftover].sort((a, b) => {
    const ea = getEffectiveTile(a, config);
    const eb = getEffectiveTile(b, config);
    if (ea.isJoker !== eb.isJoker) return ea.isJoker ? 1 : -1;
    if (ea.color !== eb.color) return colorOrder[ea.color] - colorOrder[eb.color];
    return ea.value - eb.value;
  });

  let row = 0;
  let col = 0;

  const placeGroup = (tiles: Tile[]) => {
    if (col > 0 && col + tiles.length > RACK_ROW_LENGTH) {
      if (row === 0) {
        row = 1;
        col = 0;
      }
    }
    for (const t of tiles) {
      if (row === 0 && col >= RACK_ROW_LENGTH) {
        row = 1;
        col = 0;
      }
      if (row === 1 && col >= RACK_ROW_LENGTH) {
        // Fallback: place in first empty slot
        const emptyIdx = rack.indexOf(null);
        if (emptyIdx !== -1) rack[emptyIdx] = t;
      } else {
        rack[row * RACK_ROW_LENGTH + col] = t;
        col++;
      }
    }
    // Leave 1-slot gap between distinct melds when possible
    if (col < RACK_ROW_LENGTH) {
      col++;
    }
  };

  for (const g of groups) {
    placeGroup(g);
  }

  // Place leftover tiles on bottom row (or right side if room)
  if (sortedLeftover.length > 0) {
    if (row === 0 && groups.length > 0 && sortedLeftover.length <= RACK_ROW_LENGTH) {
      row = 1;
      col = 0;
    } else if (col > 0 && col + sortedLeftover.length > RACK_ROW_LENGTH && row === 0) {
      row = 1;
      col = 0;
    }

    for (const t of sortedLeftover) {
      if (row === 0 && col >= RACK_ROW_LENGTH) {
        row = 1;
        col = 0;
      }
      if (row === 1 && col >= RACK_ROW_LENGTH) {
        const emptyIdx = rack.indexOf(null);
        if (emptyIdx !== -1) rack[emptyIdx] = t;
      } else {
        rack[row * RACK_ROW_LENGTH + col] = t;
        col++;
      }
    }
  }

  return rack;
}

/**
 * "Seri Diz" auto-sorter: places optimal valid runs/groups cleanly separated on the rack,
 * followed by remaining tiles sorted by color and value.
 */
export function sortRackByRuns(
  rack: (Tile | null)[],
  config: OkeyConfig
): (Tile | null)[] {
  const tiles = rack.filter((t): t is Tile => t !== null);
  const { melds, remaining } = findBestMelds(tiles, config, false);
  const groups = melds.map((m) => m.tiles.map((mt) => mt.tile));
  return layoutGroupsOnRack(groups, remaining, config);
}

/**
 * "Çift Diz" auto-sorter: places all pairs neatly separated on the rack,
 * followed by remaining tiles sorted by color and value.
 */
export function sortRackByPairs(
  rack: (Tile | null)[],
  config: OkeyConfig
): (Tile | null)[] {
  const tiles = rack.filter((t): t is Tile => t !== null);
  const { pairs, remaining } = findBestPairs(tiles, config, false);
  const groups = pairs.map((p) => p.tiles.map((mt) => mt.tile));
  return layoutGroupsOnRack(groups, remaining, config);
}
