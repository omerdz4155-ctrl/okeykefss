import {
  analyzeRackGroups,
  formatOpeningValue,
  sortRackByRuns,
  tryDualGroupOkeySteal,
  tryLayoffTile,
  validateMeld,
} from './melds';
import { calculateRoundSummary } from './scoring';
import {
  buildOkeyConfig,
  createDeck,
  formatTileShort,
  getTilePenaltyValue,
  isRealOkey,
  RACK_ROW_LENGTH,
  RACK_SIZE,
  shuffleDeck,
} from './tiles';
import {
  GameSettings,
  GameState,
  PenaltyEvent,
  Player,
  RoundSummary,
  SeatPosition,
  TableMeld,
  Tile,
  ValidatedMeld,
} from './types';

export const SEATS: SeatPosition[] = ['south', 'east', 'north', 'west'];

export const DEFAULT_SETTINGS: GameSettings = {
  gameMode: 'team', // Varsayılan Eşli (2 Takım: Sen & Kerem vs Ece & Selin)
  progressiveMode: true, // Artırmalı: 17 açılırsa sonraki 17.1 (+1 taş değeri) açmalı
  initialThreshold: 17,
  initialPairsThreshold: 4,
  maxRounds: 7, // 1 Tur = 7 El
  botSpeedMs: 750,
  soundEnabled: true,
};

export function getPrevSeat(seat: SeatPosition): SeatPosition {
  const idx = SEATS.indexOf(seat);
  return SEATS[(idx + 3) % 4];
}

export function getRackTiles(rack: (Tile | null)[]): Tile[] {
  return rack.filter((t): t is Tile => t !== null);
}

export function insertTileIntoRack(
  rack: (Tile | null)[],
  tile: Tile
): (Tile | null)[] {
  const next = [...rack];
  const rowLen = RACK_ROW_LENGTH;

  const isIsolated = (idx: number): boolean => {
    const col = idx % rowLen;
    const leftBusy = col > 0 && next[idx - 1] !== null;
    const rightBusy = col < rowLen - 1 && next[idx + 1] !== null;
    return !leftBusy && !rightBusy;
  };

  // 1. Prefer an isolated empty slot on the bottom row (right-to-left) so arranged melds on top row stay intact
  for (let i = next.length - 1; i >= rowLen; i--) {
    if (next[i] === null && isIsolated(i)) {
      next[i] = tile;
      return next;
    }
  }
  // 2. Any isolated empty slot on the top row (right-to-left)
  for (let i = rowLen - 1; i >= 0; i--) {
    if (next[i] === null && isIsolated(i)) {
      next[i] = tile;
      return next;
    }
  }
  // 3. Fallback: rightmost empty slot on bottom row, then top row
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i] === null) {
      next[i] = tile;
      return next;
    }
  }
  return next;
}

export function removeTileFromRack(
  rack: (Tile | null)[],
  tileId: string
): { nextRack: (Tile | null)[]; removed: Tile | null; removedSlot: number } {
  const idx = rack.findIndex((t) => t !== null && t.id === tileId);
  if (idx === -1) return { nextRack: rack, removed: null, removedSlot: -1 };
  const next = [...rack];
  const removed = next[idx];
  next[idx] = null;
  return { nextRack: next, removed, removedSlot: idx };
}

export interface ActionResult {
  state: GameState;
  error?: string;
  penaltyApplied?: number;
  unusedSideTileLabel?: string;
  autoDiscardedLabel?: string;
  opponentPenalized?: {
    playerName: string;
    amount: number;
  };
  event?:
    | 'draw'
    | 'discard'
    | 'open_melds'
    | 'open_pairs'
    | 'layoff'
    | 'okey_swap'
    | 'round_over'
    | 'cancel_take'
    | 'side_take_penalty'
    | 'under_open_penalty';
}

export interface SeatProfileInput {
  name: string;
  avatar: string;
  isHuman?: boolean;
}

export function createInitialPlayers(
  existingTotals?: Record<string, { penalty: number; biter: number }>,
  humanProfile?: { name?: string; avatar?: string },
  seatProfiles?: SeatProfileInput[]
): Player[] {
  const defaultDefs: {
    id: string;
    name: string;
    avatar: string;
    seat: SeatPosition;
    teamId: 'teamA' | 'teamB';
    isHuman: boolean;
  }[] = [
    {
      id: 'p-south',
      name: seatProfiles?.[0]?.name?.trim() || humanProfile?.name?.trim() || 'Sen',
      avatar: seatProfiles?.[0]?.avatar || humanProfile?.avatar || '👑',
      seat: 'south',
      teamId: 'teamA',
      isHuman: seatProfiles?.[0]?.isHuman ?? true,
    },
    {
      id: 'p-east',
      name: seatProfiles?.[1]?.name?.trim() || 'Ece',
      avatar: seatProfiles?.[1]?.avatar || '💎',
      seat: 'east',
      teamId: 'teamB',
      isHuman: seatProfiles?.[1]?.isHuman ?? false,
    },
    {
      id: 'p-north',
      name: seatProfiles?.[2]?.name?.trim() || 'Kerem',
      avatar: seatProfiles?.[2]?.avatar || '🔥',
      seat: 'north',
      teamId: 'teamA',
      isHuman: seatProfiles?.[2]?.isHuman ?? false,
    },
    {
      id: 'p-west',
      name: seatProfiles?.[3]?.name?.trim() || 'Selin',
      avatar: seatProfiles?.[3]?.avatar || '✨',
      seat: 'west',
      teamId: 'teamB',
      isHuman: seatProfiles?.[3]?.isHuman ?? false,
    },
  ];

  return defaultDefs.map((d) => ({
    ...d,
    rack: Array(RACK_SIZE).fill(null),
    openedMode: 'none',
    openedScore: 0,
    midRoundPenalty: 0,
    totalPenalty: existingTotals?.[d.id]?.penalty ?? 0,
    totalBiter: existingTotals?.[d.id]?.biter ?? 0,
    lastActionText: undefined,
  }));
}

export function startNewRound(options?: {
  roundNumber?: number;
  existingPlayers?: Player[];
  existingHistory?: RoundSummary[];
  existingPenaltyEvents?: PenaltyEvent[];
  humanProfile?: { name?: string; avatar?: string };
  seatProfiles?: SeatProfileInput[];
  settings?: GameSettings;
  starterIndex?: number;
  rng?: () => number;
}): GameState {
  const roundNumber = options?.roundNumber ?? 1;
  const settings = options?.settings ?? DEFAULT_SETTINGS;
  const rng = options?.rng ?? Math.random;
  const starterIndex =
    options?.starterIndex !== undefined
      ? options.starterIndex % 4
      : (roundNumber - 1) % 4;

  const existingTotals: Record<string, { penalty: number; biter: number }> = {};
  let humanProfile = options?.humanProfile;
  let seatProfiles = options?.seatProfiles;
  if (options?.existingPlayers) {
    for (const p of options.existingPlayers) {
      existingTotals[p.id] = { penalty: p.totalPenalty, biter: p.totalBiter };
      if (p.isHuman && !humanProfile) {
        humanProfile = { name: p.name, avatar: p.avatar };
      }
    }
    if (!seatProfiles && options.existingPlayers.length === 4) {
      seatProfiles = options.existingPlayers.map((p) => ({
        name: p.name,
        avatar: p.avatar,
        isHuman: p.isHuman,
      }));
    }
  }

  const players = createInitialPlayers(existingTotals, humanProfile, seatProfiles);
  const fullDeck = shuffleDeck(createDeck(), rng);

  // Pick a non-false-joker tile as the indicator (Gösterge)
  const indicatorIdx = fullDeck.findIndex((t) => !t.isFalseJoker);
  const indicator = fullDeck.splice(indicatorIdx, 1)[0];
  const okeyConfig = buildOkeyConfig(indicator);

  // Deal 15 tiles to starter, 14 tiles to the other 3 players
  for (let i = 0; i < 4; i++) {
    const count = i === starterIndex ? 15 : 14;
    const dealt = fullDeck.splice(0, count);
    const rawRack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    dealt.forEach((tile, idx) => {
      rawRack[idx] = tile;
    });
    // Neatly sort human rack on deal for great first-turn UX
    players[i].rack = players[i].isHuman
      ? sortRackByRuns(rawRack, okeyConfig)
      : rawRack;
  }

  return {
    roundNumber,
    players,
    currentPlayerIndex: starterIndex,
    turnPhase: 'play', // Starter begins with 15 tiles!
    okeyConfig,
    drawPile: fullDeck,
    discards: {
      south: [],
      east: [],
      north: [],
      west: [],
    },
    tableMelds: [],
    turnLayoffCounts: {},
    currentMeldThresholdRaw: settings.initialThreshold * 3,
    currentPairsThreshold: settings.initialPairsThreshold,
    pendingOkeyDiscard: null,
    tookFromDiscard: null,
    lastDrawnTileId: null,
    lastDiscardedBy: null,
    settings,
    roundSummary: null,
    roundHistory: options?.existingHistory ?? [],
    penaltyEvents: options?.existingPenaltyEvents ?? [],
    actionLog: [
      `El ${roundNumber} başladı • Gösterge: ${formatTileShort(indicator)} → Okey: ${okeyConfig.colorLabel} ${okeyConfig.okeyValue} (${okeyConfig.multiplier}x / ${okeyConfig.noOpenPenalty})`,
    ],
  };
}

function finalizeRound(
  state: GameState,
  winnerId: string | null,
  endedByDeckEmpty: boolean,
  finishedWithOkey: boolean
): GameState {
  const summary = calculateRoundSummary({
    roundNumber: state.roundNumber,
    maxRounds: state.settings.maxRounds,
    gameMode: state.settings.gameMode,
    players: state.players,
    winnerId,
    endedByDeckEmpty,
    finishedWithOkey,
    okeyConfig: state.okeyConfig,
  });

  const updatedPlayers = state.players.map((p) => {
    const row = summary.rows.find((r) => r.playerId === p.id);
    return {
      ...p,
      totalPenalty: row ? row.totalPenalty : p.totalPenalty,
      totalBiter: row ? row.totalBiter : p.totalBiter,
    };
  });

  return {
    ...state,
    players: updatedPlayers,
    turnPhase: 'round_over',
    roundSummary: summary,
    roundHistory: [...state.roundHistory, summary],
    pendingOkeyDiscard: null,
    tookFromDiscard: null,
    actionLog: [
      ...state.actionLog.slice(-18),
      winnerId
        ? `${summary.winnerName} eli bitirdi! (${state.okeyConfig.colorLabel} Okey • ${state.okeyConfig.multiplier}x)`
        : `Deste tükendi, el puanlandı.`,
    ],
  };
}

export function drawFromDeck(state: GameState): ActionResult {
  if (state.turnPhase !== 'draw') {
    return { state, error: 'Şu an taş çekme aşamasında değilsiniz.' };
  }

  // If the previous player threw a real OKEY and this player draws from the deck (did NOT take the Okey)
  // -> Okey thrower immediately pays the Okey-color penalty (Mavi 600 / Kırmızı 500 / Siyah 400 / Sarı 300)!
  let workingPlayers = state.players;
  let workingPenaltyEvents = state.penaltyEvents;
  let workingLog = state.actionLog;
  let okeyThrowerPenalized: { playerName: string; amount: number } | undefined;

  if (state.pendingOkeyDiscard) {
    const { throwerId, throwerName } = state.pendingOkeyDiscard;
    const okeyPenalty = state.okeyConfig.noOpenPenalty;
    workingPlayers = workingPlayers.map((p) =>
      p.id === throwerId
        ? {
            ...p,
            midRoundPenalty: p.midRoundPenalty + okeyPenalty,
            totalPenalty: p.totalPenalty + okeyPenalty,
            lastActionText: `OKEY alınmadı (+${okeyPenalty} ceza)`,
          }
        : p
    );
    workingPenaltyEvents = [
      ...workingPenaltyEvents,
      {
        id: `pen-okey-disc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roundNumber: state.roundNumber,
        playerId: throwerId,
        playerName: throwerName,
        reason: `Yere Okey Atma (Alınmadı • ${state.okeyConfig.colorLabel})`,
        okeyColor: state.okeyConfig.okeyColor,
        okeyLabel: state.okeyConfig.colorLabel,
        amount: okeyPenalty,
      },
    ];
    workingLog = [
      ...workingLog.slice(-17),
      `${throwerName} yere attığı OKEY alınmadığı için +${okeyPenalty} (${state.okeyConfig.colorLabel} Okey) ceza yedi!`,
    ];
    okeyThrowerPenalized = { playerName: throwerName, amount: okeyPenalty };
  }

  if (state.drawPile.length === 0) {
    return {
      state: finalizeRound(
        {
          ...state,
          players: workingPlayers,
          penaltyEvents: workingPenaltyEvents,
          pendingOkeyDiscard: null,
          actionLog: workingLog,
        },
        null,
        true,
        false
      ),
      opponentPenalized: okeyThrowerPenalized,
      event: 'round_over',
    };
  }

  const nextDrawPile = [...state.drawPile];
  const drawn = nextDrawPile.pop()!;
  const player = workingPlayers[state.currentPlayerIndex];
  const updatedRack = insertTileIntoRack(player.rack, drawn);

  const updatedPlayers = workingPlayers.map((p, idx) =>
    idx === state.currentPlayerIndex
      ? { ...p, rack: updatedRack, lastActionText: 'Desteden çekti' }
      : p
  );

  return {
    state: {
      ...state,
      players: updatedPlayers,
      penaltyEvents: workingPenaltyEvents,
      drawPile: nextDrawPile,
      turnPhase: 'play',
      pendingOkeyDiscard: null,
      tookFromDiscard: null,
      lastDrawnTileId: drawn.id,
      actionLog: [
        ...workingLog.slice(-18),
        `${player.name} desteden taş çekti.`,
      ],
    },
    opponentPenalized: okeyThrowerPenalized,
    event: 'draw',
  };
}

export function drawFromDiscard(state: GameState): ActionResult {
  if (state.turnPhase !== 'draw') {
    return { state, error: 'Şu an yandan taş alma aşamasında değilsiniz.' };
  }
  const player = state.players[state.currentPlayerIndex];
  const fromSeat = getPrevSeat(player.seat);
  const pile = state.discards[fromSeat];
  if (pile.length === 0) {
    return { state, error: 'Sol tarafta alınacak taş yok.' };
  }

  const nextPile = [...pile];
  const taken = nextPile.pop()!;
  const updatedRack = insertTileIntoRack(player.rack, taken);
  const fromPlayer = state.players.find((p) => p.seat === fromSeat);
  const tileValue = getTilePenaltyValue(taken, state.okeyConfig);
  const tileLabel = formatTileShort(taken, state.okeyConfig);

  // Check if the taken tile is a discarded real OKEY -> if taken, ZERO penalty to thrower!
  const isTakenPendingOkey =
    isRealOkey(taken, state.okeyConfig) ||
    Boolean(state.pendingOkeyDiscard && state.pendingOkeyDiscard.tileId === taken.id);
  const capturedPendingOkey =
    state.pendingOkeyDiscard && state.pendingOkeyDiscard.tileId === taken.id
      ? state.pendingOkeyDiscard
      : null;

  // If the taker is ALREADY opened and it's a normal tile (NOT a real Okey), thrower pays tileValue * 10
  // (and if taker later clicks "Geri Bırak", it is refunded cleanly!).
  // If it IS a real Okey -> ZERO penalty to thrower ("eğer kullanıcı aldıysa kişiye ceza yazılmaz")!
  const immediateThrowerPenalty =
    !isTakenPendingOkey && player.openedMode !== 'none' && fromPlayer
      ? tileValue * 10
      : 0;

  const nextPenaltyEvents =
    immediateThrowerPenalty > 0 && fromPlayer
      ? [
          ...state.penaltyEvents,
          {
            id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            roundNumber: state.roundNumber,
            playerId: fromPlayer.id,
            playerName: fromPlayer.name,
            reason: `Yandan Taş Verme (${tileLabel})`,
            okeyColor: state.okeyConfig.okeyColor,
            okeyLabel: state.okeyConfig.colorLabel,
            amount: immediateThrowerPenalty,
          },
        ]
      : state.penaltyEvents;

  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === state.currentPlayerIndex) {
      return {
        ...p,
        rack: updatedRack,
        lastActionText: `Yandan aldı (${tileLabel})`,
      };
    }
    if (immediateThrowerPenalty > 0 && fromPlayer && p.id === fromPlayer.id) {
      return {
        ...p,
        midRoundPenalty: p.midRoundPenalty + immediateThrowerPenalty,
        totalPenalty: p.totalPenalty + immediateThrowerPenalty,
      };
    }
    return p;
  });

  return {
    state: {
      ...state,
      players: updatedPlayers,
      discards: {
        ...state.discards,
        [fromSeat]: nextPile,
      },
      penaltyEvents: nextPenaltyEvents,
      turnPhase: 'play',
      pendingOkeyDiscard: null,
      tookFromDiscard: fromPlayer
        ? {
            tileId: taken.id,
            fromSeat,
            fromPlayerId: fromPlayer.id,
            tileValue,
            tileLabel,
            throwerPenalized: immediateThrowerPenalty > 0,
            wasPendingOkeyDiscard: capturedPendingOkey,
          }
        : null,
      lastDrawnTileId: taken.id,
      actionLog: [
        ...state.actionLog.slice(-18),
        `${player.name} yandan ${tileLabel} aldı.${
          immediateThrowerPenalty > 0 && fromPlayer
            ? ` (${fromPlayer.name} +${immediateThrowerPenalty} ceza)`
            : ''
        }`,
      ],
    },
    opponentPenalized:
      immediateThrowerPenalty > 0 && fromPlayer
        ? { playerName: fromPlayer.name, amount: immediateThrowerPenalty }
        : undefined,
    event: 'draw',
  };
}

/**
 * Returns a side-taken tile back to the previous player's discard pile cleanly WITHOUT penalty
 * if the player chooses "Geri Bırak" before attempting to open or discard.
 */
export function cancelDiscardTake(state: GameState): ActionResult {
  if (state.turnPhase !== 'play' || !state.tookFromDiscard) {
    return { state, error: 'Geri bırakılacak yandan taş yok.' };
  }
  const player = state.players[state.currentPlayerIndex];
  const {
    tileId,
    fromSeat,
    fromPlayerId,
    tileValue,
    throwerPenalized,
    wasPendingOkeyDiscard,
  } = state.tookFromDiscard;
  const { nextRack, removed } = removeTileFromRack(player.rack, tileId);
  if (!removed) {
    return { state, error: 'Taş ıstakada bulunamadı.' };
  }

  const refundAmount = throwerPenalized ? tileValue * 10 : 0;
  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === state.currentPlayerIndex) {
      return {
        ...p,
        rack: nextRack,
        lastActionText: 'Yandan taşı geri bıraktı',
      };
    }
    if (refundAmount > 0 && p.id === fromPlayerId) {
      return {
        ...p,
        midRoundPenalty: Math.max(0, p.midRoundPenalty - refundAmount),
        totalPenalty: Math.max(0, p.totalPenalty - refundAmount),
      };
    }
    return p;
  });

  // Remove the latest matching thrower penalty event if it was pre-applied
  let nextPenaltyEvents = state.penaltyEvents;
  if (refundAmount > 0) {
    const revIdx = [...state.penaltyEvents]
      .reverse()
      .findIndex((e) => e.playerId === fromPlayerId && e.amount === refundAmount);
    if (revIdx !== -1) {
      const actualIdx = state.penaltyEvents.length - 1 - revIdx;
      nextPenaltyEvents = [
        ...state.penaltyEvents.slice(0, actualIdx),
        ...state.penaltyEvents.slice(actualIdx + 1),
      ];
    }
  }

  return {
    state: {
      ...state,
      players: updatedPlayers,
      penaltyEvents: nextPenaltyEvents,
      discards: {
        ...state.discards,
        [fromSeat]: [...state.discards[fromSeat], removed],
      },
      turnPhase: 'draw',
      pendingOkeyDiscard: wasPendingOkeyDiscard ?? state.pendingOkeyDiscard,
      tookFromDiscard: null,
      lastDrawnTileId: null,
      actionLog: [
        ...state.actionLog.slice(-18),
        `${player.name} yandan aldığı taşı açmadan geri bıraktı.`,
      ],
    },
    event: 'cancel_take',
  };
}

/**
 * Moves a tile freely to ANY slot on the player's 32-slot rack.
 * - If target slot is empty: places directly into target slot.
 * - If target slot is occupied & mode === 'insert': shifts neighboring tiles right (or left)
 *   within that row to make room so players can smoothly slide a tile into a meld!
 * - If row is full or mode === 'swap': cleanly swaps the two tiles.
 */
export function moveRackTile(
  state: GameState,
  playerIndex: number,
  fromSlot: number,
  toSlot: number,
  mode: 'insert' | 'swap' = 'insert'
): GameState {
  if (
    fromSlot === toSlot ||
    fromSlot < 0 ||
    fromSlot >= RACK_SIZE ||
    toSlot < 0 ||
    toSlot >= RACK_SIZE
  ) {
    return state;
  }
  const player = state.players[playerIndex];
  if (!player || !player.rack[fromSlot]) return state;

  const nextRack = [...player.rack];
  const movingTile = nextRack[fromSlot]!;

  if (nextRack[toSlot] === null) {
    nextRack[toSlot] = movingTile;
    nextRack[fromSlot] = null;
  } else if (mode === 'swap') {
    const temp = nextRack[toSlot];
    nextRack[toSlot] = movingTile;
    nextRack[fromSlot] = temp;
  } else {
    // Smart shift-insert within the destination row
    nextRack[fromSlot] = null;
    const rowStart = Math.floor(toSlot / RACK_ROW_LENGTH) * RACK_ROW_LENGTH;
    const rowEnd = rowStart + RACK_ROW_LENGTH - 1;

    // Look for nearest empty slot to the right in the same row
    let emptyRight = -1;
    for (let i = toSlot + 1; i <= rowEnd; i++) {
      if (nextRack[i] === null) {
        emptyRight = i;
        break;
      }
    }

    // Look for nearest empty slot to the left in the same row
    let emptyLeft = -1;
    for (let i = toSlot - 1; i >= rowStart; i--) {
      if (nextRack[i] === null) {
        emptyLeft = i;
        break;
      }
    }

    if (emptyRight !== -1) {
      for (let i = emptyRight; i > toSlot; i--) {
        nextRack[i] = nextRack[i - 1];
      }
      nextRack[toSlot] = movingTile;
    } else if (emptyLeft !== -1) {
      for (let i = emptyLeft; i < toSlot; i++) {
        nextRack[i] = nextRack[i + 1];
      }
      nextRack[toSlot] = movingTile;
    } else {
      // Destination row is completely full: fall back to clean swap
      nextRack[fromSlot] = nextRack[toSlot];
      nextRack[toSlot] = movingTile;
    }
  }

  const updatedPlayers = state.players.map((p, idx) =>
    idx === playerIndex ? { ...p, rack: nextRack } : p
  );
  return { ...state, players: updatedPlayers };
}

export function replacePlayerRack(
  state: GameState,
  playerIndex: number,
  newRack: (Tile | null)[]
): GameState {
  const updatedPlayers = state.players.map((p, idx) =>
    idx === playerIndex ? { ...p, rack: newRack } : p
  );
  return { ...state, players: updatedPlayers };
}

/**
 * Opens melds (runs/groups) onto the table.
 * Enforces:
 * - Pair openers cannot open runs/groups ("çift açan oyuncu seri/per açamaz").
 * - First-time openers must meet or exceed currentMeldThreshold (starts at 51 / Göbek 17).
 * - In progressive mode, updates currentMeldThreshold = openedScore + 1.
 */
export function openMelds(
  state: GameState,
  candidateMelds: ValidatedMeld[]
): ActionResult {
  if (state.turnPhase !== 'play') {
    return { state, error: 'Önce taş çekmelisiniz.' };
  }
  const player = state.players[state.currentPlayerIndex];

  if (player.openedMode === 'pairs') {
    return {
      state,
      error: 'Çift açan oyuncu seri veya düz per açamaz!',
    };
  }
  if (candidateMelds.length === 0) {
    return { state, error: 'Açılacak geçerli bir seri veya per bulunamadı.' };
  }

  // Re-validate every meld & verify tile ownership
  const rackTileIds = new Set(getRackTiles(player.rack).map((t) => t.id));
  const usedTileIds = new Set<string>();
  const validatedList: ValidatedMeld[] = [];

  for (const cand of candidateMelds) {
    const rawTiles = cand.tiles.map((mt) => mt.tile);
    for (const t of rawTiles) {
      if (!rackTileIds.has(t.id) || usedTileIds.has(t.id)) {
        return { state, error: 'Seçilen taşlar ıstakada eşleşmedi.' };
      }
      usedTileIds.add(t.id);
    }
    const reval = validateMeld(rawTiles, state.okeyConfig, ['run', 'group'], true);
    if (!reval) {
      return { state, error: 'Geçersiz seri veya per tespit edildi.' };
    }
    validatedList.push(reval);
  }

  const totalRawSum = validatedList.reduce((sum, m) => sum + m.rawSum, 0);
  const totalLabel = formatOpeningValue(totalRawSum);

  if (player.openedMode === 'none') {
    if (totalRawSum < state.currentMeldThresholdRaw) {
      // Under-threshold opening penalty (Okey color penalty!)
      // If the player had taken from the side discard, also AUTOMATICALLY return that tile and go back to draw phase!
      const penalty = state.okeyConfig.noOpenPenalty;
      const neededLabel = formatOpeningValue(state.currentMeldThresholdRaw);

      let nextRack = player.rack;
      let nextDiscards = state.discards;
      let returnedSideTile = false;
      if (state.tookFromDiscard) {
        const { nextRack: stripped, removed } = removeTileFromRack(
          player.rack,
          state.tookFromDiscard.tileId
        );
        if (removed) {
          nextRack = stripped;
          nextDiscards = {
            ...state.discards,
            [state.tookFromDiscard.fromSeat]: [
              ...state.discards[state.tookFromDiscard.fromSeat],
              removed,
            ],
          };
          returnedSideTile = true;
        }
      }

      const penaltyEvent: PenaltyEvent = {
        id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roundNumber: state.roundNumber,
        playerId: player.id,
        playerName: player.name,
        reason: returnedSideTile
          ? `Yandan Eksik Açma (${totalLabel} < ${neededLabel})`
          : `Eksik Açma (${totalLabel} < ${neededLabel})`,
        okeyColor: state.okeyConfig.okeyColor,
        okeyLabel: state.okeyConfig.colorLabel,
        amount: penalty,
      };
      const penalizedPlayers = state.players.map((p, idx) =>
        idx === state.currentPlayerIndex
          ? {
              ...p,
              rack: nextRack,
              midRoundPenalty: p.midRoundPenalty + penalty,
              totalPenalty: p.totalPenalty + penalty,
              lastActionText: `Eksik açtı (${totalLabel} < ${neededLabel}) +${penalty}`,
            }
          : p
      );
      return {
        state: {
          ...state,
          players: penalizedPlayers,
          discards: nextDiscards,
          turnPhase: returnedSideTile ? 'draw' : state.turnPhase,
          pendingOkeyDiscard: returnedSideTile
            ? state.tookFromDiscard?.wasPendingOkeyDiscard ?? state.pendingOkeyDiscard
            : state.pendingOkeyDiscard,
          tookFromDiscard: returnedSideTile ? null : state.tookFromDiscard,
          lastDrawnTileId: returnedSideTile ? null : state.lastDrawnTileId,
          penaltyEvents: [...state.penaltyEvents, penaltyEvent],
          actionLog: [
            ...state.actionLog.slice(-18),
            `${player.name} barajın altında açmaya çalıştı (${totalLabel} < ${neededLabel})! +${penalty} (${state.okeyConfig.colorLabel} Okey) ceza yedi${
              returnedSideTile ? ' ve yan taş otomatik geri iade edildi.' : '.'
            }`,
          ],
        },
        penaltyApplied: penalty,
        error: returnedSideTile
          ? `Barajın altında açtın (${totalLabel} < ${neededLabel})! +${penalty} (${state.okeyConfig.colorLabel} Okey) ceza yedin ve yandan aldığın taş otomatik geri iade edildi.`
          : `Barajın altında açtın (${totalLabel} < ${neededLabel})! +${penalty} (${state.okeyConfig.colorLabel} Okey) ceza yedin!`,
        event: 'under_open_penalty',
      };
    }
  }

  // Remove tiles from player's rack
  const nextRack = player.rack.map((t) =>
    t && usedTileIds.has(t.id) ? null : t
  );

  const newTableMelds: TableMeld[] = validatedList.map((m, i) => ({
    ...m,
    id: `meld-${state.roundNumber}-${state.tableMelds.length + i + 1}-${Date.now()}`,
    ownerId: player.id,
  }));

  const wasUnopened = player.openedMode === 'none';
  // Progressive mode: next player must open at least +1 raw unit higher (e.g. 17 -> 17.1, 17.1 -> 17.2, 17.2 -> 18)
  const nextThresholdRaw =
    wasUnopened && state.settings.progressiveMode
      ? Math.max(state.currentMeldThresholdRaw, totalRawSum + 1)
      : state.currentMeldThresholdRaw;

  // Check whether the player actually USED the side-taken tile inside these opened melds!
  // If NOT used, keep tookFromDiscard active so if they discard without using it, THEY pay tileValue * 10 penalty!
  const usedSideTile = Boolean(
    state.tookFromDiscard && usedTileIds.has(state.tookFromDiscard.tileId)
  );
  const sideThrower =
    usedSideTile &&
    state.tookFromDiscard &&
    !state.tookFromDiscard.throwerPenalized &&
    !state.tookFromDiscard.wasPendingOkeyDiscard
      ? state.players.find((p) => p.id === state.tookFromDiscard!.fromPlayerId)
      : undefined;
  const sideThrowerPenalty =
    usedSideTile && state.tookFromDiscard && sideThrower
      ? state.tookFromDiscard.tileValue * 10
      : 0;

  const nextPenaltyEvents =
    sideThrowerPenalty > 0 && sideThrower && state.tookFromDiscard
      ? [
          ...state.penaltyEvents,
          {
            id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            roundNumber: state.roundNumber,
            playerId: sideThrower.id,
            playerName: sideThrower.name,
            reason: `Yandan Taş Verme (${state.tookFromDiscard.tileLabel})`,
            okeyColor: state.okeyConfig.okeyColor,
            okeyLabel: state.okeyConfig.colorLabel,
            amount: sideThrowerPenalty,
          },
        ]
      : state.penaltyEvents;

  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === state.currentPlayerIndex) {
      return {
        ...p,
        rack: nextRack,
        openedMode: 'melds' as const,
        // Initial opening score is recorded ONCE on first opening and never changes on later drops
        openedScore: wasUnopened ? totalRawSum : p.openedScore,
        lastActionText: wasUnopened
          ? `${totalLabel} ile açtı!`
          : `+${totalLabel} per ekledi`,
      };
    }
    if (sideThrowerPenalty > 0 && sideThrower && p.id === sideThrower.id) {
      return {
        ...p,
        midRoundPenalty: p.midRoundPenalty + sideThrowerPenalty,
        totalPenalty: p.totalPenalty + sideThrowerPenalty,
      };
    }
    return p;
  });

  let nextState: GameState = {
    ...state,
    players: updatedPlayers,
    tableMelds: [...state.tableMelds, ...newTableMelds],
    penaltyEvents: nextPenaltyEvents,
    currentMeldThresholdRaw: nextThresholdRaw,
    tookFromDiscard: usedSideTile ? null : state.tookFromDiscard,
    actionLog: [
      ...state.actionLog.slice(-18),
      wasUnopened
        ? `${player.name} ${totalLabel} ile el açtı!${state.settings.progressiveMode ? ` Yeni baraj: ${formatOpeningValue(nextThresholdRaw)}` : ''}${
            sideThrowerPenalty > 0 && sideThrower
              ? ` (${sideThrower.name} +${sideThrowerPenalty} yandan taş verme cezası)`
              : ''
          }`
        : `${player.name} masaya ${validatedList.length} yeni per açtı (+${totalLabel}).`,
    ],
  };

  // If player emptied their entire rack, they immediately win!
  if (getRackTiles(nextRack).length === 0) {
    nextState = finalizeRound(nextState, player.id, false, false);
    return { state: nextState, event: 'round_over' };
  }

  return {
    state: nextState,
    event: 'open_melds',
    opponentPenalized:
      sideThrowerPenalty > 0 && sideThrower
        ? { playerName: sideThrower.name, amount: sideThrowerPenalty }
        : undefined,
  };
}

/**
 * Convenience helper for human player: opens all valid runs/groups currently arranged on their rack.
 */
export function openArrangedMeldsFromRack(state: GameState): ActionResult {
  const player = state.players[state.currentPlayerIndex];
  const analysis = analyzeRackGroups(player.rack, state.okeyConfig);
  return openMelds(state, analysis.validMelds);
}

/**
 * Opens pairs onto the table.
 * Enforces:
 * - Meld openers cannot open pairs.
 * - First-time pair openers need >= currentPairsThreshold (starts at 4 çift).
 * - Locks player into openedMode = 'pairs' so they cannot open runs/groups later.
 */
export function openPairs(
  state: GameState,
  candidatePairs: ValidatedMeld[]
): ActionResult {
  if (state.turnPhase !== 'play') {
    return { state, error: 'Önce taş çekmelisiniz.' };
  }
  const player = state.players[state.currentPlayerIndex];

  if (player.openedMode === 'melds') {
    return {
      state,
      error: 'Seri/per açmış oyuncu çift açamaz!',
    };
  }
  if (candidatePairs.length === 0) {
    return { state, error: 'Açılacak geçerli çift bulunamadı.' };
  }

  const rackTileIds = new Set(getRackTiles(player.rack).map((t) => t.id));
  const usedTileIds = new Set<string>();
  const validatedPairs: ValidatedMeld[] = [];

  for (const cand of candidatePairs) {
    const rawTiles = cand.tiles.map((mt) => mt.tile);
    for (const t of rawTiles) {
      if (!rackTileIds.has(t.id) || usedTileIds.has(t.id)) {
        return { state, error: 'Seçilen çift taşları ıstakada eşleşmedi.' };
      }
      usedTileIds.add(t.id);
    }
    const reval = validateMeld(rawTiles, state.okeyConfig, ['pair'], false);
    if (!reval) {
      return { state, error: 'Geçersiz çift tespit edildi.' };
    }
    validatedPairs.push(reval);
  }

  const wasUnopened = player.openedMode === 'none';
  const totalPairsRawSum = validatedPairs.reduce((sum, p) => sum + p.rawSum, 0);
  const pairsScoreLabel = formatOpeningValue(totalPairsRawSum);
  const neededScoreLabel = formatOpeningValue(state.currentMeldThresholdRaw);

  // Pair opening requires BOTH >= 4 pairs AND pair opening value (sum(2*V)/3) >= current baraj!
  if (
    wasUnopened &&
    (validatedPairs.length < state.currentPairsThreshold ||
      totalPairsRawSum < state.currentMeldThresholdRaw)
  ) {
    const penalty = state.okeyConfig.noOpenPenalty;
    let nextRack = player.rack;
    let nextDiscards = state.discards;
    let returnedSideTile = false;
    if (state.tookFromDiscard) {
      const { nextRack: stripped, removed } = removeTileFromRack(
        player.rack,
        state.tookFromDiscard.tileId
      );
      if (removed) {
        nextRack = stripped;
        nextDiscards = {
          ...state.discards,
          [state.tookFromDiscard.fromSeat]: [
            ...state.discards[state.tookFromDiscard.fromSeat],
            removed,
          ],
        };
        returnedSideTile = true;
      }
    }

    const failDetail =
      validatedPairs.length < state.currentPairsThreshold
        ? `${validatedPairs.length} < ${state.currentPairsThreshold} çift`
        : `${pairsScoreLabel} < ${neededScoreLabel}`;

    const penaltyEvent: PenaltyEvent = {
      id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: player.id,
      playerName: player.name,
      reason: returnedSideTile
        ? `Yandan Eksik Çift Açma (${failDetail})`
        : `Eksik Çift Açma (${failDetail})`,
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: penalty,
    };
    const penalizedPlayers = state.players.map((p, idx) =>
      idx === state.currentPlayerIndex
        ? {
            ...p,
            rack: nextRack,
            midRoundPenalty: p.midRoundPenalty + penalty,
            totalPenalty: p.totalPenalty + penalty,
            lastActionText: `Eksik çift açtı (+${penalty} ceza)`,
          }
        : p
    );
    return {
      state: {
        ...state,
        players: penalizedPlayers,
        discards: nextDiscards,
        turnPhase: returnedSideTile ? 'draw' : state.turnPhase,
        pendingOkeyDiscard: returnedSideTile
          ? state.tookFromDiscard?.wasPendingOkeyDiscard ?? state.pendingOkeyDiscard
          : state.pendingOkeyDiscard,
        tookFromDiscard: returnedSideTile ? null : state.tookFromDiscard,
        lastDrawnTileId: returnedSideTile ? null : state.lastDrawnTileId,
        penaltyEvents: [...state.penaltyEvents, penaltyEvent],
        actionLog: [
          ...state.actionLog.slice(-18),
          `${player.name} barajın altında çift açtı (${failDetail})! +${penalty} (${state.okeyConfig.colorLabel} Okey) ceza yedi${
            returnedSideTile ? ' ve yan taş otomatik geri iade edildi.' : '.'
          }`,
        ],
      },
      penaltyApplied: penalty,
      error: returnedSideTile
        ? `Eksik çift açtın (${failDetail})! +${penalty} (${state.okeyConfig.colorLabel} Okey) ceza yedin ve yan taş otomatik geri iade edildi.`
        : `Eksik çift açtın (${failDetail})! +${penalty} (${state.okeyConfig.colorLabel} Okey) ceza yedin!`,
      event: 'under_open_penalty',
    };
  }

  const nextRack = player.rack.map((t) =>
    t && usedTileIds.has(t.id) ? null : t
  );

  const newTableMelds: TableMeld[] = validatedPairs.map((p, i) => ({
    ...p,
    id: `pair-${state.roundNumber}-${state.tableMelds.length + i + 1}-${Date.now()}`,
    ownerId: player.id,
  }));

  const nextPairsThreshold =
    wasUnopened && state.settings.progressiveMode
      ? Math.max(state.currentPairsThreshold, validatedPairs.length + 1)
      : state.currentPairsThreshold;

  // Opening pairs above current baraj also raises the shared baraj (+1 raw unit) in progressive mode!
  const nextThresholdRaw =
    wasUnopened && state.settings.progressiveMode
      ? Math.max(state.currentMeldThresholdRaw, totalPairsRawSum + 1)
      : state.currentMeldThresholdRaw;

  const usedSideTile = Boolean(
    state.tookFromDiscard && usedTileIds.has(state.tookFromDiscard.tileId)
  );
  const sideThrower =
    usedSideTile &&
    state.tookFromDiscard &&
    !state.tookFromDiscard.throwerPenalized &&
    !state.tookFromDiscard.wasPendingOkeyDiscard
      ? state.players.find((p) => p.id === state.tookFromDiscard!.fromPlayerId)
      : undefined;
  const sideThrowerPenalty =
    usedSideTile && state.tookFromDiscard && sideThrower
      ? state.tookFromDiscard.tileValue * 10
      : 0;

  const nextPenaltyEvents =
    sideThrowerPenalty > 0 && sideThrower && state.tookFromDiscard
      ? [
          ...state.penaltyEvents,
          {
            id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            roundNumber: state.roundNumber,
            playerId: sideThrower.id,
            playerName: sideThrower.name,
            reason: `Yandan Taş Verme (${state.tookFromDiscard.tileLabel})`,
            okeyColor: state.okeyConfig.okeyColor,
            okeyLabel: state.okeyConfig.colorLabel,
            amount: sideThrowerPenalty,
          },
        ]
      : state.penaltyEvents;

  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === state.currentPlayerIndex) {
      return {
        ...p,
        rack: nextRack,
        openedMode: 'pairs' as const,
        // Initial pair count is recorded ONCE on first opening and never changes on later drops
        openedScore: wasUnopened ? validatedPairs.length : p.openedScore,
        lastActionText: wasUnopened
          ? `${validatedPairs.length} Çift (${pairsScoreLabel}) açtı!`
          : `+${validatedPairs.length} Çift ekledi`,
      };
    }
    if (sideThrowerPenalty > 0 && sideThrower && p.id === sideThrower.id) {
      return {
        ...p,
        midRoundPenalty: p.midRoundPenalty + sideThrowerPenalty,
        totalPenalty: p.totalPenalty + sideThrowerPenalty,
      };
    }
    return p;
  });

  let nextState: GameState = {
    ...state,
    players: updatedPlayers,
    tableMelds: [...state.tableMelds, ...newTableMelds],
    penaltyEvents: nextPenaltyEvents,
    currentMeldThresholdRaw: nextThresholdRaw,
    currentPairsThreshold: nextPairsThreshold,
    tookFromDiscard: usedSideTile ? null : state.tookFromDiscard,
    actionLog: [
      ...state.actionLog.slice(-18),
      wasUnopened
        ? `${player.name} ${validatedPairs.length} çift (${pairsScoreLabel}) ile el açtı! (Seri/per açamaz)${
            sideThrowerPenalty > 0 && sideThrower
              ? ` (${sideThrower.name} +${sideThrowerPenalty} yandan taş verme cezası)`
              : ''
          }`
        : `${player.name} masaya ${validatedPairs.length} çift daha ekledi.`,
    ],
  };

  if (getRackTiles(nextRack).length === 0) {
    nextState = finalizeRound(nextState, player.id, false, false);
    return { state: nextState, event: 'round_over' };
  }

  return {
    state: nextState,
    event: 'open_pairs',
    opponentPenalized:
      sideThrowerPenalty > 0 && sideThrower
        ? { playerName: sideThrower.name, amount: sideThrowerPenalty }
        : undefined,
  };
}

export function openArrangedPairsFromRack(state: GameState): ActionResult {
  const player = state.players[state.currentPlayerIndex];
  const analysis = analyzeRackGroups(player.rack, state.okeyConfig);
  return openPairs(state, analysis.validPairs);
}

/**
 * Atomically steals a face-down Okey from a 3-tile group (e.g., Red 13 + Black 13 + OKEY)
 * by laying off BOTH missing colors (Yellow 13 + Blue 13) simultaneously!
 * If the meld belongs to an opponent, inflicts (laidValueSum * 10) layoff penalty to the owner.
 */
export function stealGroupOkeyWithBothColors(
  state: GameState,
  tableMeldId: string
): ActionResult {
  if (state.turnPhase !== 'play') {
    return { state, error: 'Taş işlemek için sıranızın gelip taş çekmiş olmanız gerekir.' };
  }
  const player = state.players[state.currentPlayerIndex];
  if (player.openedMode === 'none') {
    return {
      state,
      error: 'Yerden Okey almak için önce elinizi açmalısınız.',
    };
  }

  const targetIdx = state.tableMelds.findIndex((m) => m.id === tableMeldId);
  if (targetIdx === -1) {
    return { state, error: 'Hedef per masada bulunamadı.' };
  }
  const targetMeld = state.tableMelds[targetIdx];
  const hand = getRackTiles(player.rack);
  const steal = tryDualGroupOkeySteal(hand, targetMeld, state.okeyConfig);
  if (!steal) {
    return {
      state,
      error:
        '3\'lü perden Okey alabilmek için eksik olan her iki rengin taşını da aynı anda elinizde bulundurmanız gerekir!',
    };
  }

  const [tileA, tileB] = steal.usedTiles;
  const r1 = removeTileFromRack(player.rack, tileA.id);
  const r2 = removeTileFromRack(r1.nextRack, tileB.id);
  const finalRack = [...r2.nextRack];
  finalRack[r1.removedSlot] = steal.swappedOkey;

  const updatedTableMelds = state.tableMelds.map((m, idx) =>
    idx === targetIdx ? steal.updatedMeld : m
  );

  const ownerPlayer = state.players.find((p) => p.id === targetMeld.ownerId);
  const isOpponentMeld =
    targetMeld.ownerId !== player.id &&
    !(
      state.settings.gameMode === 'team' &&
      ownerPlayer &&
      ownerPlayer.teamId === player.teamId
    );
  const ownerPenalty = isOpponentMeld ? steal.laidValueSum * 10 : 0;

  const usedSideTileInSteal = Boolean(
    state.tookFromDiscard &&
      (tileA.id === state.tookFromDiscard.tileId || tileB.id === state.tookFromDiscard.tileId)
  );
  const sideThrowerSteal =
    usedSideTileInSteal &&
    state.tookFromDiscard &&
    !state.tookFromDiscard.throwerPenalized &&
    !state.tookFromDiscard.wasPendingOkeyDiscard
      ? state.players.find((p) => p.id === state.tookFromDiscard!.fromPlayerId)
      : undefined;
  const sideThrowerStealPenalty =
    usedSideTileInSteal && state.tookFromDiscard && sideThrowerSteal
      ? state.tookFromDiscard.tileValue * 10
      : 0;

  const extraStealEvents: PenaltyEvent[] = [];
  if (isOpponentMeld && ownerPlayer) {
    extraStealEvents.push({
      id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: ownerPlayer.id,
      playerName: ownerPlayer.name,
      reason: `İşleme Cezası (${formatTileShort(tileA, state.okeyConfig)} + ${formatTileShort(tileB, state.okeyConfig)})`,
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: ownerPenalty,
    });
  }
  if (sideThrowerStealPenalty > 0 && sideThrowerSteal && state.tookFromDiscard) {
    extraStealEvents.push({
      id: `pen-st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: sideThrowerSteal.id,
      playerName: sideThrowerSteal.name,
      reason: `Yandan Taş Verme (${state.tookFromDiscard.tileLabel})`,
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: sideThrowerStealPenalty,
    });
  }
  const nextPenaltyEvents = [...state.penaltyEvents, ...extraStealEvents];

  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === state.currentPlayerIndex) {
      return {
        ...p,
        rack: finalRack,
        lastActionText: '2 taşla yerden OKEY aldı!',
      };
    }
    let delta = 0;
    if (isOpponentMeld && p.id === targetMeld.ownerId) delta += ownerPenalty;
    if (sideThrowerStealPenalty > 0 && sideThrowerSteal && p.id === sideThrowerSteal.id) {
      delta += sideThrowerStealPenalty;
    }
    if (delta > 0) {
      return {
        ...p,
        midRoundPenalty: p.midRoundPenalty + delta,
        totalPenalty: p.totalPenalty + delta,
      };
    }
    return p;
  });

  let nextState: GameState = {
    ...state,
    players: updatedPlayers,
    tableMelds: updatedTableMelds,
    penaltyEvents: nextPenaltyEvents,
    tookFromDiscard: usedSideTileInSteal ? null : state.tookFromDiscard,
    actionLog: [
      ...state.actionLog.slice(-18),
      `${player.name} iki eksik rengi işleyip yerden OKEY aldı!${
        isOpponentMeld && ownerPlayer ? ` (${ownerPlayer.name} +${ownerPenalty} ceza)` : ''
      }`,
    ],
  };

  if (getRackTiles(finalRack).length === 0) {
    nextState = finalizeRound(nextState, player.id, false, false);
    return { state: nextState, event: 'round_over' };
  }

  return {
    state: nextState,
    event: 'okey_swap',
    opponentPenalized:
      isOpponentMeld && ownerPlayer
        ? { playerName: ownerPlayer.name, amount: ownerPenalty }
        : undefined,
  };
}

/**
 * Lays off a tile from the current player's rack onto an existing table meld.
 * Enforces:
 * - Max 2 tiles laid off onto any single opponent's RUN in one turn (cannot dump a 3-tile per onto an opponent).
 * - Laying off onto an opponent's meld inflicts (laidValue * 10) penalty onto that opponent!
 * - On a 3-tile group with an Okey: if player holds BOTH missing colors, steals Okey atomically;
 *   if holding only 1 missing color, extends the group to 4 tiles (Okey stays on table!).
 * - On a run with an Okey (e.g. Blue 1 - OKEY - Blue 3): laying off Blue 2 steals the Okey!
 */
export function layoffTileToMeld(
  state: GameState,
  tileId: string,
  tableMeldId: string
): ActionResult {
  if (state.turnPhase !== 'play') {
    return { state, error: 'Taş işlemek için sıranızın gelip taş çekmiş olmanız gerekir.' };
  }
  const player = state.players[state.currentPlayerIndex];
  if (player.openedMode === 'none') {
    return {
      state,
      error: 'Taş işlemek için önce elinizi açmalısınız.',
    };
  }

  const targetIdx = state.tableMelds.findIndex((m) => m.id === tableMeldId);
  if (targetIdx === -1) {
    return { state, error: 'Hedef per masada bulunamadı.' };
  }
  const targetMeld = state.tableMelds[targetIdx];
  const ownerPlayer = state.players.find((p) => p.id === targetMeld.ownerId);
  const isOpponentMeld =
    targetMeld.ownerId !== player.id &&
    !(
      state.settings.gameMode === 'team' &&
      ownerPlayer &&
      ownerPlayer.teamId === player.teamId
    );

  // Enforce max 2 tiles per opponent's run in the same turn (cannot lay off 3 tiles = a full per!)
  if (isOpponentMeld && targetMeld.type === 'run') {
    const alreadyLaid = state.turnLayoffCounts[tableMeldId] ?? 0;
    if (alreadyLaid >= 2) {
      return {
        state,
        error:
          'Aynı turda rakibin serisine en fazla 2 taş işleyebilirsiniz (3 taş kendi başına bir perdir)!',
      };
    }
  }

  // If targeting a 3-tile group with a wildcard and the player holds BOTH missing colors
  // (including the selected tileId), perform the simultaneous 2-tile Okey steal!
  if (targetMeld.type === 'group' && targetMeld.tiles.length === 3) {
    const dual = tryDualGroupOkeySteal(
      getRackTiles(player.rack),
      targetMeld,
      state.okeyConfig
    );
    if (dual && dual.usedTiles.some((t) => t.id === tileId)) {
      return stealGroupOkeyWithBothColors(state, tableMeldId);
    }
  }

  const { nextRack: rackWithoutTile, removed, removedSlot } = removeTileFromRack(
    player.rack,
    tileId
  );
  if (!removed) {
    return { state, error: 'Taş ıstakada bulunamadı.' };
  }

  const result = tryLayoffTile(removed, targetMeld, state.okeyConfig);
  if (!result) {
    return { state, error: 'Bu taş seçilen pere işlenemez.' };
  }

  const finalRack = [...rackWithoutTile];
  if (result.swappedOkey) {
    finalRack[removedSlot] = result.swappedOkey;
  }

  const updatedTableMelds = state.tableMelds.map((m, idx) =>
    idx === targetIdx ? result.updatedMeld : m
  );

  // Inflict laidValue * 10 penalty onto opponent meld owner!
  const ownerPenalty = isOpponentMeld ? result.laidValue * 10 : 0;

  // Check if the laid-off tile is the side-taken tile -> mark side tile USED!
  const usedSideTileInLayoff = Boolean(
    state.tookFromDiscard && removed.id === state.tookFromDiscard.tileId
  );
  const sideThrowerLayoff =
    usedSideTileInLayoff &&
    state.tookFromDiscard &&
    !state.tookFromDiscard.throwerPenalized &&
    !state.tookFromDiscard.wasPendingOkeyDiscard
      ? state.players.find((p) => p.id === state.tookFromDiscard!.fromPlayerId)
      : undefined;
  const sideThrowerLayoffPenalty =
    usedSideTileInLayoff && state.tookFromDiscard && sideThrowerLayoff
      ? state.tookFromDiscard.tileValue * 10
      : 0;

  const extraLayoffEvents: PenaltyEvent[] = [];
  if (isOpponentMeld && ownerPlayer && ownerPenalty > 0) {
    extraLayoffEvents.push({
      id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: ownerPlayer.id,
      playerName: ownerPlayer.name,
      reason: `İşleme Cezası (${formatTileShort(removed, state.okeyConfig)})`,
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: ownerPenalty,
    });
  }
  if (sideThrowerLayoffPenalty > 0 && sideThrowerLayoff && state.tookFromDiscard) {
    extraLayoffEvents.push({
      id: `pen-lo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: sideThrowerLayoff.id,
      playerName: sideThrowerLayoff.name,
      reason: `Yandan Taş Verme (${state.tookFromDiscard.tileLabel})`,
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: sideThrowerLayoffPenalty,
    });
  }
  const nextPenaltyEvents = [...state.penaltyEvents, ...extraLayoffEvents];

  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === state.currentPlayerIndex) {
      return {
        ...p,
        rack: finalRack,
        lastActionText: result.swappedOkey
          ? 'Yerden OKEY aldı!'
          : `${formatTileShort(removed, state.okeyConfig)} işledi`,
      };
    }
    let delta = 0;
    if (isOpponentMeld && p.id === targetMeld.ownerId && ownerPenalty > 0) delta += ownerPenalty;
    if (sideThrowerLayoffPenalty > 0 && sideThrowerLayoff && p.id === sideThrowerLayoff.id) {
      delta += sideThrowerLayoffPenalty;
    }
    if (delta > 0) {
      return {
        ...p,
        midRoundPenalty: p.midRoundPenalty + delta,
        totalPenalty: p.totalPenalty + delta,
      };
    }
    return p;
  });

  const nextLayoffCounts = {
    ...state.turnLayoffCounts,
    [tableMeldId]: (state.turnLayoffCounts[tableMeldId] ?? 0) + 1,
  };

  let nextState: GameState = {
    ...state,
    players: updatedPlayers,
    tableMelds: updatedTableMelds,
    turnLayoffCounts: nextLayoffCounts,
    penaltyEvents: nextPenaltyEvents,
    tookFromDiscard: usedSideTileInLayoff ? null : state.tookFromDiscard,
    actionLog: [
      ...state.actionLog.slice(-18),
      result.swappedOkey
        ? `${player.name} ${formatTileShort(removed, state.okeyConfig)} koyup yerden OKEY aldı!${
            isOpponentMeld && ownerPlayer ? ` (${ownerPlayer.name} +${ownerPenalty} ceza)` : ''
          }`
        : `${player.name} masaya ${formatTileShort(removed, state.okeyConfig)} işledi.${
            isOpponentMeld && ownerPlayer ? ` (${ownerPlayer.name} +${ownerPenalty} ceza)` : ''
          }`,
    ],
  };

  if (getRackTiles(finalRack).length === 0) {
    nextState = finalizeRound(nextState, player.id, false, false);
    return { state: nextState, event: 'round_over' };
  }

  return {
    state: nextState,
    event: result.swappedOkey ? 'okey_swap' : 'layoff',
    opponentPenalized:
      isOpponentMeld && ownerPlayer && ownerPenalty > 0
        ? { playerName: ownerPlayer.name, amount: ownerPenalty }
        : undefined,
  };
}

/**
 * Discards a tile to end the current player's turn (or win if it was their last tile).
 * If the player took from the left discard while unopened and tries to discard WITHOUT opening:
 * - Automatically returns the side-taken tile back to the left discard pile,
 * - Applies the Okey-color penalty (+600/500/400/300),
 * - Returns to 'draw' phase so they must draw from the center deck!
 */
export function discardTile(state: GameState, tileId: string): ActionResult {
  if (state.turnPhase !== 'play') {
    return { state, error: 'Önce taş çekmelisiniz.' };
  }
  const player = state.players[state.currentPlayerIndex];

  if (state.tookFromDiscard !== null && player.openedMode === 'none') {
    const sidePenalty = state.okeyConfig.noOpenPenalty;
    const { tileId: takenId, fromSeat } = state.tookFromDiscard;
    const { nextRack, removed } = removeTileFromRack(player.rack, takenId);
    const updatedDiscards = removed
      ? {
          ...state.discards,
          [fromSeat]: [...state.discards[fromSeat], removed],
        }
      : state.discards;

    const penaltyEvent: PenaltyEvent = {
      id: `pen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: player.id,
      playerName: player.name,
      reason: 'Yandan Taş Alıp Açmama',
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: sidePenalty,
    };

    const updatedPlayers = state.players.map((p, idx) =>
      idx === state.currentPlayerIndex
        ? {
            ...p,
            rack: nextRack,
            midRoundPenalty: p.midRoundPenalty + sidePenalty,
            totalPenalty: p.totalPenalty + sidePenalty,
            lastActionText: `Yandan açmadı (+${sidePenalty} ceza)`,
          }
        : p
    );

    return {
      state: {
        ...state,
        players: updatedPlayers,
        discards: updatedDiscards,
        turnPhase: 'draw',
        pendingOkeyDiscard:
          state.tookFromDiscard.wasPendingOkeyDiscard ?? state.pendingOkeyDiscard,
        tookFromDiscard: null,
        lastDrawnTileId: null,
        penaltyEvents: [...state.penaltyEvents, penaltyEvent],
        actionLog: [
          ...state.actionLog.slice(-18),
          `${player.name} yandan taş alıp açmadan taş atmaya çalıştı! +${sidePenalty} (${state.okeyConfig.colorLabel} Okey) ceza yedi ve yan taş otomatik geri iade edildi.`,
        ],
      },
      penaltyApplied: sidePenalty,
      event: 'side_take_penalty',
    };
  }

  const { nextRack, removed } = removeTileFromRack(player.rack, tileId);
  if (!removed) {
    return { state, error: 'Atılacak taş ıstakada bulunamadı.' };
  }

  // If the player is OPENED and took a tile from the side discard this turn WITHOUT using it
  // (e.g. took 11 and never placed/laid it onto the table) -> TAKER pays tileValue * 10 (110) penalty!
  const unusedSidePenalty =
    state.tookFromDiscard !== null && player.openedMode !== 'none'
      ? state.tookFromDiscard.tileValue * 10
      : 0;
  const unusedSideTileLabel =
    unusedSidePenalty > 0 && state.tookFromDiscard
      ? state.tookFromDiscard.tileLabel
      : undefined;

  const nextPenaltyEvents =
    unusedSidePenalty > 0 && state.tookFromDiscard
      ? [
          ...state.penaltyEvents,
          {
            id: `pen-unused-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            roundNumber: state.roundNumber,
            playerId: player.id,
            playerName: player.name,
            reason: `Yandan Alıp Kullanmama (${state.tookFromDiscard.tileLabel})`,
            okeyColor: state.okeyConfig.okeyColor,
            okeyLabel: state.okeyConfig.colorLabel,
            amount: unusedSidePenalty,
          },
        ]
      : state.penaltyEvents;

  const updatedDiscards = {
    ...state.discards,
    [player.seat]: [...state.discards[player.seat], removed],
  };

  const updatedPlayers = state.players.map((p, idx) =>
    idx === state.currentPlayerIndex
      ? {
          ...p,
          rack: nextRack,
          midRoundPenalty: p.midRoundPenalty + unusedSidePenalty,
          totalPenalty: p.totalPenalty + unusedSidePenalty,
          lastActionText:
            unusedSidePenalty > 0
              ? `Yandan taşı kullanmadı (+${unusedSidePenalty} ceza)`
              : `${formatTileShort(removed, state.okeyConfig)} attı`,
        }
      : p
  );

  const remainingCount = getRackTiles(nextRack).length;

  // Player emptied their hand -> WINNER!
  if (remainingCount === 0) {
    const finishedWithOkey = isRealOkey(removed, state.okeyConfig);
    const wonState = finalizeRound(
      {
        ...state,
        players: updatedPlayers,
        discards: updatedDiscards,
        penaltyEvents: nextPenaltyEvents,
        lastDiscardedBy: player.seat,
      },
      player.id,
      false,
      finishedWithOkey
    );
    return {
      state: wonState,
      penaltyApplied: unusedSidePenalty > 0 ? unusedSidePenalty : undefined,
      unusedSideTileLabel,
      event: 'round_over',
    };
  }

  // Draw pile empty -> Round over by deck exhaustion
  if (state.drawPile.length === 0) {
    const emptyDeckState = finalizeRound(
      {
        ...state,
        players: updatedPlayers,
        discards: updatedDiscards,
        penaltyEvents: nextPenaltyEvents,
        lastDiscardedBy: player.seat,
      },
      null,
      true,
      false
    );
    return {
      state: emptyDeckState,
      penaltyApplied: unusedSidePenalty > 0 ? unusedSidePenalty : undefined,
      unusedSideTileLabel,
      event: 'round_over',
    };
  }

  const discardedRealOkey = isRealOkey(removed, state.okeyConfig);

  return {
    state: {
      ...state,
      players: updatedPlayers,
      discards: updatedDiscards,
      penaltyEvents: nextPenaltyEvents,
      currentPlayerIndex: (state.currentPlayerIndex + 1) % 4,
      turnPhase: 'draw',
      turnLayoffCounts: {},
      pendingOkeyDiscard: discardedRealOkey
        ? {
            tileId: removed.id,
            throwerId: player.id,
            throwerName: player.name,
            throwerSeat: player.seat,
          }
        : null,
      tookFromDiscard: null,
      lastDrawnTileId: null,
      lastDiscardedBy: player.seat,
      actionLog: [
        ...state.actionLog.slice(-18),
        unusedSidePenalty > 0 && unusedSideTileLabel
          ? `${player.name} yandan aldığı ${unusedSideTileLabel} taşını kullanmadan ${formatTileShort(removed, state.okeyConfig)} attı! (+${unusedSidePenalty} ceza)`
          : discardedRealOkey
          ? `${player.name} yere OKEY attı! (Sonraki oyuncu almazsa +${state.okeyConfig.noOpenPenalty} ceza)`
          : `${player.name} ${formatTileShort(removed, state.okeyConfig)} attı.`,
      ],
    },
    penaltyApplied: unusedSidePenalty > 0 ? unusedSidePenalty : undefined,
    unusedSideTileLabel,
    event: 'discard',
  };
}

export interface AutoLayoffResult {
  state: GameState;
  laidCount: number;
  okeysStolen: number;
  totalOpponentPenalty: number;
  laidLabels: string[];
  event?: 'layoff' | 'okey_swap' | 'round_over';
  error?: string;
}

/**
 * Automatically lays off ALL playable (işlek) non-Okey tiles from the current player's rack
 * onto eligible table melds in one click!
 * - Prioritizes Okey steals first (dual-color 3-tile group steals & run Okey steals).
 * - Prefers opponent melds over own/partner melds to maximize opponent layoff penalties (+tileValue*10).
 * - Never auto-dumps a real Okey wildcard from the player's rack.
 * - Handles chained layoffs (e.g. laying off 4 unlocks 5 right after) while respecting the max-2-per-opponent-run limit!
 */
export function autoLayoffAllPlayableTiles(state: GameState): AutoLayoffResult {
  if (state.turnPhase !== 'play') {
    return {
      state,
      laidCount: 0,
      okeysStolen: 0,
      totalOpponentPenalty: 0,
      laidLabels: [],
      error: 'Önce taş çekmelisiniz.',
    };
  }
  const initialPlayer = state.players[state.currentPlayerIndex];
  if (initialPlayer.openedMode === 'none') {
    return {
      state,
      laidCount: 0,
      okeysStolen: 0,
      totalOpponentPenalty: 0,
      laidLabels: [],
      error: 'İşlek taş eklemek için önce elinizi açmalısınız.',
    };
  }

  let working = state;
  let laidCount = 0;
  let okeysStolen = 0;
  let totalOpponentPenalty = 0;
  const laidLabels: string[] = [];

  // Helper: order table melds so opponent melds come first (maximizing +10*value penalties)
  const sortMeldsOpponentFirst = (s: GameState): TableMeld[] => {
    const me = s.players[s.currentPlayerIndex];
    const isOpp = (m: TableMeld): boolean => {
      if (m.ownerId === me.id) return false;
      const owner = s.players.find((p) => p.id === m.ownerId);
      if (s.settings.gameMode === 'team' && owner && owner.teamId === me.teamId) {
        return false;
      }
      return true;
    };
    return [...s.tableMelds].sort((a, b) => Number(isOpp(b)) - Number(isOpp(a)));
  };

  let progress = true;
  let safetyGuard = 0;

  while (progress && safetyGuard < 32 && working.turnPhase === 'play') {
    progress = false;
    safetyGuard++;

    const currentPlayer = working.players[working.currentPlayerIndex];
    const hand = getRackTiles(currentPlayer.rack);
    if (hand.length === 0) break;

    const orderedMelds = sortMeldsOpponentFirst(working);

    // Priority 1: Dual-color Okey steal on 3-tile groups!
    for (const tm of orderedMelds) {
      if (tm.type !== 'group' || tm.tiles.length !== 3) continue;
      const dual = tryDualGroupOkeySteal(hand, tm, working.okeyConfig);
      if (dual) {
        const res = stealGroupOkeyWithBothColors(working, tm.id);
        if (!res.error) {
          working = res.state;
          laidCount += 2;
          okeysStolen += 1;
          totalOpponentPenalty += res.opponentPenalized?.amount ?? 0;
          laidLabels.push(
            `${formatTileShort(dual.usedTiles[0], working.okeyConfig)} + ${formatTileShort(
              dual.usedTiles[1],
              working.okeyConfig
            )} → ★OKEY`
          );
          progress = true;
          break;
        }
      }
    }
    if (progress) {
      if (working.turnPhase === 'round_over') break;
      continue;
    }

    // Priority 2: Single-tile Okey steal on runs or 4-tile groups (skip real Okey tiles in hand)
    for (const tile of hand) {
      if (isRealOkey(tile, working.okeyConfig)) continue;
      let stole = false;
      for (const tm of orderedMelds) {
        const preview = tryLayoffTile(tile, tm, working.okeyConfig);
        if (preview?.swappedOkey) {
          const res = layoffTileToMeld(working, tile.id, tm.id);
          if (!res.error) {
            working = res.state;
            laidCount += 1;
            okeysStolen += 1;
            totalOpponentPenalty += res.opponentPenalized?.amount ?? 0;
            laidLabels.push(`${formatTileShort(tile, working.okeyConfig)} → ★OKEY`);
            progress = true;
            stole = true;
            break;
          }
        }
      }
      if (stole) break;
    }
    if (progress) {
      if (working.turnPhase === 'round_over') break;
      continue;
    }

    // Priority 3: Regular işlek tiles (never auto-dump real Okey tiles from hand)
    for (const tile of hand) {
      if (isRealOkey(tile, working.okeyConfig)) continue;
      let laid = false;
      for (const tm of orderedMelds) {
        const preview = tryLayoffTile(tile, tm, working.okeyConfig);
        if (preview) {
          const res = layoffTileToMeld(working, tile.id, tm.id);
          if (!res.error) {
            working = res.state;
            laidCount += 1;
            totalOpponentPenalty += res.opponentPenalized?.amount ?? 0;
            laidLabels.push(formatTileShort(tile, working.okeyConfig));
            progress = true;
            laid = true;
            break;
          }
        }
      }
      if (laid) break;
    }
  }

  if (laidCount === 0) {
    return {
      state: working,
      laidCount: 0,
      okeysStolen: 0,
      totalOpponentPenalty: 0,
      laidLabels: [],
      error: 'Istakada masaya işlenebilecek işlek taş bulunamadı.',
    };
  }

  return {
    state: working,
    laidCount,
    okeysStolen,
    totalOpponentPenalty,
    laidLabels,
    event:
      working.turnPhase === 'round_over'
        ? 'round_over'
        : okeysStolen > 0
        ? 'okey_swap'
        : 'layoff',
  };
}

/**
 * Lays off a valid PAIR (2 matching tiles) from a normal-opened player (`openedMode === 'melds'`)
 * onto another player who opened with pairs (`targetPlayer.openedMode === 'pairs'`).
 * Rules:
 * - Pair openers (`openedMode === 'pairs'`) CANNOT lay off pairs onto others ("çift açınca normal işleme yapılır ama çift işleme yapılmaz").
 * - If target is on the opposing team (not your partner in Eşli), target pays (tile1 + tile2) * 10 penalty!
 * - If target is your partner in Eşli mode, penalty is 0!
 */
export function layoffPairToPlayer(
  state: GameState,
  pairCandidate: ValidatedMeld,
  targetPlayerId: string
): ActionResult {
  if (state.turnPhase !== 'play') {
    return { state, error: 'Çift işlemek için sıranızın gelip taş çekmiş olmanız gerekir.' };
  }
  const player = state.players[state.currentPlayerIndex];
  if (player.openedMode === 'none') {
    return { state, error: 'Çift işlemek için önce elinizi açmalısınız.' };
  }
  if (player.openedMode === 'pairs') {
    return {
      state,
      error:
        'Çift açan oyuncu başka oyuncuya çift işleyemez (serilere normal taş işleyebilir veya kendi önüne Çift İndir yapabilir)!',
    };
  }

  const targetPlayer = state.players.find((p) => p.id === targetPlayerId);
  if (!targetPlayer || targetPlayer.id === player.id) {
    return { state, error: 'Geçerli bir hedef oyuncu bulunamadı.' };
  }
  if (targetPlayer.openedMode !== 'pairs') {
    return {
      state,
      error: `${targetPlayer.name} çift açmadığı için ona çift işleyemezsiniz.`,
    };
  }

  const rawTiles = pairCandidate.tiles.map((mt) => mt.tile);
  if (rawTiles.length !== 2) {
    return { state, error: 'Çift işlemek için 2 taşlık geçerli bir çift gerekir.' };
  }

  const rackIds = new Set(getRackTiles(player.rack).map((t) => t.id));
  if (!rackIds.has(rawTiles[0].id) || !rackIds.has(rawTiles[1].id) || rawTiles[0].id === rawTiles[1].id) {
    return { state, error: 'Seçilen çift taşları ıstakada bulunamadı.' };
  }

  const reval = validateMeld(rawTiles, state.okeyConfig, ['pair'], false);
  if (!reval) {
    return { state, error: 'Seçilen taşlar geçerli bir çift oluşturmuyor.' };
  }

  const usedIds = new Set([rawTiles[0].id, rawTiles[1].id]);
  const nextRack = player.rack.map((t) => (t && usedIds.has(t.id) ? null : t));

  const newPairMeld: TableMeld = {
    ...reval,
    id: `pair-layoff-${state.roundNumber}-${state.tableMelds.length + 1}-${Date.now()}`,
    ownerId: targetPlayer.id,
  };

  const isOpponent =
    !(state.settings.gameMode === 'team' && targetPlayer.teamId === player.teamId);
  // Sum of both tiles * 10 (e.g. 10 + 10 = 20 -> 200 penalty onto opposing pair-opener; 0 for partner!)
  const pairPenalty = isOpponent ? reval.rawSum * 10 : 0;

  const usedSideTile = Boolean(
    state.tookFromDiscard && usedIds.has(state.tookFromDiscard.tileId)
  );
  const sideThrower =
    usedSideTile &&
    state.tookFromDiscard &&
    !state.tookFromDiscard.throwerPenalized &&
    !state.tookFromDiscard.wasPendingOkeyDiscard
      ? state.players.find((p) => p.id === state.tookFromDiscard!.fromPlayerId)
      : undefined;
  const sideThrowerPenalty =
    usedSideTile && state.tookFromDiscard && sideThrower
      ? state.tookFromDiscard.tileValue * 10
      : 0;

  const extraEvents: PenaltyEvent[] = [];
  if (isOpponent && pairPenalty > 0) {
    extraEvents.push({
      id: `pen-pair-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: targetPlayer.id,
      playerName: targetPlayer.name,
      reason: `Çift İşleme Cezası (${formatTileShort(rawTiles[0], state.okeyConfig)} + ${formatTileShort(rawTiles[1], state.okeyConfig)})`,
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: pairPenalty,
    });
  }
  if (sideThrowerPenalty > 0 && sideThrower && state.tookFromDiscard) {
    extraEvents.push({
      id: `pen-side-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.roundNumber,
      playerId: sideThrower.id,
      playerName: sideThrower.name,
      reason: `Yandan Taş Verme (${state.tookFromDiscard.tileLabel})`,
      okeyColor: state.okeyConfig.okeyColor,
      okeyLabel: state.okeyConfig.colorLabel,
      amount: sideThrowerPenalty,
    });
  }

  const updatedPlayers = state.players.map((p, idx) => {
    if (idx === state.currentPlayerIndex) {
      return {
        ...p,
        rack: nextRack,
        lastActionText: `${targetPlayer.name} önüne çift işledi`,
      };
    }
    let delta = 0;
    if (isOpponent && p.id === targetPlayer.id) delta += pairPenalty;
    if (sideThrowerPenalty > 0 && sideThrower && p.id === sideThrower.id) {
      delta += sideThrowerPenalty;
    }
    if (delta > 0) {
      return {
        ...p,
        midRoundPenalty: p.midRoundPenalty + delta,
        totalPenalty: p.totalPenalty + delta,
      };
    }
    return p;
  });

  let nextState: GameState = {
    ...state,
    players: updatedPlayers,
    tableMelds: [...state.tableMelds, newPairMeld],
    penaltyEvents: [...state.penaltyEvents, ...extraEvents],
    tookFromDiscard: usedSideTile ? null : state.tookFromDiscard,
    actionLog: [
      ...state.actionLog.slice(-18),
      `${player.name}, ${targetPlayer.name} önüne çift işledi (${formatTileShort(rawTiles[0], state.okeyConfig)} + ${formatTileShort(rawTiles[1], state.okeyConfig)})${
        isOpponent && pairPenalty > 0 ? ` — ${targetPlayer.name} +${pairPenalty} ceza!` : ' (Ortak · 0 ceza)'
      }`,
    ],
  };

  if (getRackTiles(nextRack).length === 0) {
    nextState = finalizeRound(nextState, player.id, false, false);
    return {
      state: nextState,
      event: 'round_over',
      opponentPenalized:
        isOpponent && pairPenalty > 0
          ? { playerName: targetPlayer.name, amount: pairPenalty }
          : undefined,
    };
  }

  return {
    state: nextState,
    event: 'layoff',
    opponentPenalized:
      isOpponent && pairPenalty > 0
        ? { playerName: targetPlayer.name, amount: pairPenalty }
        : undefined,
  };
}

/**
 * Sets or clears a player's disconnected / bot-takeover state so an AI bot seamlessly covers
 * their seat while offline, and returns control immediately when they reconnect.
 */
export function setPlayerConnectionState(
  state: GameState,
  playerId: string,
  disconnected: boolean
): GameState {
  const target = state.players.find((p) => p.id === playerId);
  if (!target) return state;
  if (Boolean(target.disconnected) === disconnected && Boolean(target.botTakeover) === disconnected) {
    return state;
  }

  const updatedPlayers = state.players.map((p) =>
    p.id === playerId
      ? {
          ...p,
          disconnected,
          botTakeover: disconnected,
          lastActionText: disconnected ? '🤖 Bot devraldı' : '🟢 Oyuna geri döndü',
        }
      : p
  );

  return {
    ...state,
    players: updatedPlayers,
    actionLog: [
      ...state.actionLog.slice(-18),
      disconnected
        ? `${target.name} bağlantısı koptu — yerine Bot devraldı.`
        : `${target.name} oyuna geri döndü ve koltuğunu devraldı!`,
    ],
  };
}

/**
 * Automatic 30-second turn timeout handler:
 * - If the player has not drawn yet, automatically draws from the center deck.
 * - If the player took a side tile while unopened and timed out, returns it with the side penalty and draws from deck.
 * - Automatically discards a tile from the player's rack (preferring an ungrouped non-Okey tile).
 */
export function autoTimeoutTurn(state: GameState): ActionResult {
  if (state.turnPhase === 'round_over') {
    return { state };
  }

  let working = state;
  let accumulatedPenalty = 0;
  let unusedSideTileLabel: string | undefined;

  const activePlayer = working.players[working.currentPlayerIndex];
  if (
    working.turnPhase === 'play' &&
    working.tookFromDiscard !== null &&
    activePlayer.openedMode === 'none'
  ) {
    // Unopened player took from side and timed out without opening -> apply side penalty & return to draw
    const penRes = discardTile(working, working.tookFromDiscard.tileId);
    working = penRes.state;
    accumulatedPenalty += penRes.penaltyApplied ?? 0;
  }

  if (working.turnPhase === 'draw') {
    const drawn = drawFromDeck(working);
    working = drawn.state;
    if (drawn.event === 'round_over') {
      return {
        ...drawn,
        penaltyApplied: accumulatedPenalty > 0 ? accumulatedPenalty : undefined,
      };
    }
  }

  if (working.turnPhase !== 'play') {
    return { state: working };
  }

  const player = working.players[working.currentPlayerIndex];
  const analysis = analyzeRackGroups(player.rack, working.okeyConfig);
  const groupedIds = new Set<string>();
  for (const g of analysis.groups) {
    if (g.validation) {
      for (const t of g.tiles) groupedIds.add(t.id);
    }
  }

  const rackTiles = getRackTiles(player.rack);
  if (rackTiles.length === 0) {
    return { state: working };
  }

  // Pick a safe non-Okey tile to auto-discard (preferring ungrouped rightmost tile on rack)
  const ungroupedNonOkey = [...rackTiles]
    .reverse()
    .find((t) => !groupedIds.has(t.id) && !isRealOkey(t, working.okeyConfig));
  const anyNonOkey = [...rackTiles]
    .reverse()
    .find((t) => !isRealOkey(t, working.okeyConfig));
  const chosen = ungroupedNonOkey ?? anyNonOkey ?? rackTiles[rackTiles.length - 1];
  const chosenLabel = formatTileShort(chosen, working.okeyConfig);

  const discRes = discardTile(working, chosen.id);
  accumulatedPenalty += discRes.penaltyApplied ?? 0;
  unusedSideTileLabel = discRes.unusedSideTileLabel ?? unusedSideTileLabel;

  return {
    ...discRes,
    penaltyApplied: accumulatedPenalty > 0 ? accumulatedPenalty : undefined,
    unusedSideTileLabel,
    autoDiscardedLabel: chosenLabel,
  };
}
