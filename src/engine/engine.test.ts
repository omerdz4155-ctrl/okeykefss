import { describe, expect, it } from 'vitest';
import { runBotStep } from './bot';
import {
  autoLayoffAllPlayableTiles,
  autoTimeoutTurn,
  cancelDiscardTake,
  DEFAULT_SETTINGS,
  discardTile,
  drawFromDeck,
  drawFromDiscard,
  getRackTiles,
  layoffPairToPlayer,
  layoffTileToMeld,
  moveRackTile,
  openMelds,
  openPairs,
  setPlayerConnectionState,
  startNewRound,
} from './gameState';
import {
  analyzeRackGroups,
  findBestMelds,
  formatOpeningValue,
  sortRackByPairs,
  sortRackByRuns,
  tryLayoffTile,
  validateMeld,
} from './melds';
import { calculateRoundSummary } from './scoring';
import {
  applyLocalRackToCanonical,
  reconcileLocalRack,
  rotateGameStateForSeat,
} from './perspective';
import {
  buildOkeyConfig,
  createDeck,
  getEffectiveTile,
  RACK_SIZE,
} from './tiles';
import { Player, TableMeld, Tile, TileColor } from './types';

function makeTile(color: TileColor, value: number, copyIndex: 0 | 1 = 0): Tile {
  return {
    id: `${color}-${value}-${copyIndex}`,
    color,
    value,
    copyIndex,
    isFalseJoker: false,
  };
}

function makeFalseJoker(copyIndex: 0 | 1 = 0): Tile {
  return {
    id: `false-${copyIndex}`,
    color: null,
    value: null,
    copyIndex,
    isFalseJoker: true,
  };
}

describe('17 Açar (Göbek 17) Okey Engine', () => {
  it('creates exactly 106 tiles (104 colored + 2 false jokers)', () => {
    const deck = createDeck();
    expect(deck.length).toBe(106);
    expect(deck.filter((t) => t.isFalseJoker).length).toBe(2);
    expect(deck.filter((t) => t.color === 'blue').length).toBe(26);
    expect(deck.filter((t) => t.color === 'red').length).toBe(26);
    expect(deck.filter((t) => t.color === 'black').length).toBe(26);
    expect(deck.filter((t) => t.color === 'yellow').length).toBe(26);
  });

  it('deals 15 tiles to starter, 14 to others, 1 indicator, and 48 in draw pile', () => {
    const state = startNewRound({ starterIndex: 0 });
    expect(getRackTiles(state.players[0].rack).length).toBe(15);
    expect(getRackTiles(state.players[1].rack).length).toBe(14);
    expect(getRackTiles(state.players[2].rack).length).toBe(14);
    expect(getRackTiles(state.players[3].rack).length).toBe(14);
    expect(state.drawPile.length).toBe(48);
    expect(state.okeyConfig.indicator.isFalseJoker).toBe(false);
    expect(state.turnPhase).toBe('play');
  });

  it('calculates exact Okey multipliers and no-open penalties for all 4 colors', () => {
    const blueCfg = buildOkeyConfig(makeTile('blue', 7));
    expect(blueCfg.okeyValue).toBe(8);
    expect(blueCfg.multiplier).toBe(6);
    expect(blueCfg.noOpenPenalty).toBe(600);

    const redCfg = buildOkeyConfig(makeTile('red', 13));
    expect(redCfg.okeyValue).toBe(1); // wraps 13 -> 1
    expect(redCfg.multiplier).toBe(5);
    expect(redCfg.noOpenPenalty).toBe(500);

    const blackCfg = buildOkeyConfig(makeTile('black', 4));
    expect(blackCfg.multiplier).toBe(4);
    expect(blackCfg.noOpenPenalty).toBe(400);

    const yellowCfg = buildOkeyConfig(makeTile('yellow', 9));
    expect(yellowCfg.multiplier).toBe(3);
    expect(yellowCfg.noOpenPenalty).toBe(300);
  });

  it('scores end-of-round penalties accurately (10 remaining x 6 = 60, unopened = 600)', () => {
    const blueCfg = buildOkeyConfig(makeTile('blue', 6)); // Blue 7 is Okey (6x / 600)
    const mkPlayer = (
      id: string,
      openedMode: 'none' | 'melds' | 'pairs',
      tiles: Tile[]
    ): Player => {
      const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
      tiles.forEach((t, i) => (rack[i] = t));
      return {
        id,
        name: id,
        avatar: '🎯',
        seat: 'south',
        teamId: id === 'winner' ? 'teamA' : 'teamB',
        isHuman: false,
        rack,
        openedMode,
        openedScore: 0,
        midRoundPenalty: 0,
        totalPenalty: 0,
        totalBiter: 0,
      };
    };

    const players: Player[] = [
      mkPlayer('winner', 'melds', []),
      mkPlayer('opened-10', 'melds', [makeTile('red', 4), makeTile('black', 6)]), // sum = 10 -> 10*6 = 60
      mkPlayer('unopened', 'none', [makeTile('yellow', 2)]), // unopened -> 600
      mkPlayer('opened-pair', 'pairs', [makeTile('blue', 5)]), // sum = 5 -> 5*6 = 30
    ];

    const summary = calculateRoundSummary({
      roundNumber: 1,
      gameMode: 'solo',
      players,
      winnerId: 'winner',
      endedByDeckEmpty: false,
      finishedWithOkey: false,
      okeyConfig: blueCfg,
    });

    const byId = Object.fromEntries(summary.rows.map((r) => [r.playerId, r]));
    expect(byId['winner'].roundPenalty).toBe(0);
    expect(byId['opened-10'].remainingSum).toBe(10);
    expect(byId['opened-10'].roundPenalty).toBe(60);
    expect(byId['unopened'].roundPenalty).toBe(600);
    expect(byId['opened-pair'].roundPenalty).toBe(30);
  });

  it('handles real Okey wildcards, Sahte Okey identity, and 12-13-1 wrap runs', () => {
    const cfg = buildOkeyConfig(makeTile('blue', 7)); // Okey = Blue 8
    const realOkey = makeTile('blue', 8, 0);
    const falseJoker = makeFalseJoker(0);

    expect(getEffectiveTile(realOkey, cfg).isJoker).toBe(true);
    expect(getEffectiveTile(falseJoker, cfg)).toMatchObject({
      color: 'blue',
      value: 8,
      isJoker: false,
    });

    // Sahte Okey acts as Blue 8 in 7-8-9 -> middle number (Göbek) = 8
    const runWithFalse = validateMeld(
      [makeTile('blue', 7), falseJoker, makeTile('blue', 9)],
      cfg,
      ['run']
    );
    expect(runWithFalse).not.toBeNull();
    expect(runWithFalse!.points).toBe(8);

    // Real Okey substitutes in Red 10-[Okey=11]-12 -> middle number (Göbek) = 11
    const runWithOkey = validateMeld(
      [makeTile('red', 10), realOkey, makeTile('red', 12)],
      cfg,
      ['run']
    );
    expect(runWithOkey).not.toBeNull();
    expect(runWithOkey!.points).toBe(11);

    // 12-13-1 is NOT allowed in this Okey variant (1 cannot follow 13)
    const wrapRun = validateMeld(
      [makeTile('black', 12), makeTile('black', 13), makeTile('black', 1)],
      cfg,
      ['run']
    );
    expect(wrapRun).toBeNull();

    // 13-1-2 is also invalid
    const invalidWrap = validateMeld(
      [makeTile('black', 13), makeTile('black', 1), makeTile('black', 2)],
      cfg,
      ['run']
    );
    expect(invalidWrap).toBeNull();

    // Laying off 1 onto 11-12-13 must also be rejected
    const run11to13 = validateMeld(
      [makeTile('black', 11), makeTile('black', 12), makeTile('black', 13)],
      cfg,
      ['run']
    )!;
    const layoffOneAfter13 = tryLayoffTile(
      makeTile('black', 1),
      { ...run11to13, id: 'tm-13', ownerId: 'p-east' },
      cfg
    );
    expect(layoffOneAfter13).toBeNull();
  });

  it('escalates threshold by +1 raw unit on opening (17 -> 17.1 -> 17.2 -> 18) and supports fixed mode', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    const tRun1 = [makeTile('blue', 4), makeTile('blue', 5), makeTile('blue', 6)]; // raw 15 (5)
    const tGrp = [makeTile('blue', 12), makeTile('red', 12), makeTile('black', 12)]; // raw 36 (12)
    const tLow = [makeTile('red', 2), makeTile('red', 3), makeTile('red', 4)]; // raw 9 (3)
    const extra = makeTile('black', 1);

    // 1. Default progressive mode: opening 17 (51) raises baraj to 17.1 (52)!
    let stateProg = startNewRound({ starterIndex: 0 });
    stateProg = { ...stateProg, okeyConfig: cfg };
    const rack1: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...tRun1, ...tGrp, ...tLow, extra].forEach((t, i) => (rack1[i] = t));
    stateProg.players[0].rack = rack1;

    const mRun1 = validateMeld(tRun1, cfg, ['run'])!;
    const mLow = validateMeld(tLow, cfg, ['run'])!;
    const mGrp = validateMeld(tGrp, cfg, ['group'])!;

    // 5 + 3 = 8 < 17 -> rejected
    expect(openMelds(stateProg, [mRun1, mLow]).error).toBeDefined();

    // 5 + 12 = 17 (raw 51) -> succeeds, next baraj becomes 52 -> "17.1"!
    const okProg = openMelds(stateProg, [mRun1, mGrp]);
    expect(okProg.error).toBeUndefined();
    expect(okProg.state.currentMeldThresholdRaw).toBe(52);
    expect(formatOpeningValue(okProg.state.currentMeldThresholdRaw)).toBe('17.1');
    expect(formatOpeningValue(53)).toBe('17.2');
    expect(formatOpeningValue(54)).toBe('18');

    // 2. Fixed mode (progressiveMode: false): baraj stays 17 (51)
    let stateFixed = startNewRound({
      starterIndex: 0,
      settings: { ...DEFAULT_SETTINGS, progressiveMode: false },
    });
    stateFixed = { ...stateFixed, okeyConfig: cfg };
    stateFixed.players[0].rack = [...rack1];
    const okFixed = openMelds(stateFixed, [mRun1, mGrp]);
    expect(okFixed.error).toBeUndefined();
    expect(okFixed.state.currentMeldThresholdRaw).toBe(51);
  });

  it('enforces 4-pair opening and forbids pair openers from opening runs/groups', () => {
    let state = startNewRound({
      starterIndex: 0,
      settings: { ...DEFAULT_SETTINGS, progressiveMode: true },
    });
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    state = { ...state, okeyConfig: cfg };

    const pairsTiles = [
      [makeTile('blue', 5, 0), makeTile('blue', 5, 1)],
      [makeTile('red', 8, 0), makeTile('red', 8, 1)],
      [makeTile('black', 11, 0), makeTile('black', 11, 1)],
      [makeTile('yellow', 9, 0), makeTile('yellow', 9, 1)],
    ];
    const extraRun = [makeTile('blue', 10), makeTile('blue', 11), makeTile('blue', 12)];
    const discardable = makeTile('red', 3);

    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...pairsTiles.flat(), ...extraRun, discardable].forEach((t, i) => (rack[i] = t));
    state.players[0].rack = rack;

    const validatedPairs = pairsTiles.map((pt) => validateMeld(pt, cfg, ['pair'])!);
    const openPairRes = openPairs(state, validatedPairs);
    expect(openPairRes.error).toBeUndefined();
    expect(openPairRes.state.players[0].openedMode).toBe('pairs');
    expect(openPairRes.state.currentPairsThreshold).toBe(5); // progressive

    // Now attempting to open a run/group MUST be rejected!
    const runMeld = validateMeld(extraRun, cfg, ['run'])!;
    const blockedRun = openMelds(openPairRes.state, [runMeld]);
    expect(blockedRun.error).toContain('Çift açan');
  });

  it('supports layoff (taş işleme) and Okey swap (okey çalma)', () => {
    const cfg = buildOkeyConfig(makeTile('blue', 7)); // Okey = Blue 8
    const realOkey = makeTile('blue', 8, 0);

    const runWithOkey = validateMeld(
      [makeTile('red', 5), realOkey, makeTile('red', 7)],
      cfg,
      ['run']
    )!;

    const tableMeld: TableMeld = {
      ...runWithOkey,
      id: 'tm-1',
      ownerId: 'p-east',
    };

    // Extending with Red 8 works
    const ext = tryLayoffTile(makeTile('red', 8), tableMeld, cfg);
    expect(ext).not.toBeNull();
    expect(ext!.updatedMeld.tiles.length).toBe(4);
    expect(ext!.swappedOkey).toBeNull();

    // Swapping Red 6 takes the real Okey back!
    const swap = tryLayoffTile(makeTile('red', 6), tableMeld, cfg);
    expect(swap).not.toBeNull();
    expect(swap!.swappedOkey?.id).toBe(realOkey.id);
    expect(swap!.updatedMeld.tiles.every((t) => !t.isWildcard)).toBe(true);

    // Full state layoff integration check
    let state = startNewRound({ starterIndex: 0 });
    state = {
      ...state,
      okeyConfig: cfg,
      tableMelds: [tableMeld],
    };
    state.players[0].openedMode = 'melds';
    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rack[0] = makeTile('red', 6);
    rack[1] = makeTile('black', 2);
    state.players[0].rack = rack;

    const res = layoffTileToMeld(state, 'red-6-0', 'tm-1');
    expect(res.event).toBe('okey_swap');
    expect(getRackTiles(res.state.players[0].rack).some((t) => t.id === realOkey.id)).toBe(
      true
    );
  });

  it('auto-sorters preserve exact tile counts and group valid melds/pairs', () => {
    const state = startNewRound({ starterIndex: 0 });
    const orig = getRackTiles(state.players[0].rack);

    const byRuns = sortRackByRuns(state.players[0].rack, state.okeyConfig);
    expect(getRackTiles(byRuns).length).toBe(orig.length);

    const byPairs = sortRackByPairs(state.players[0].rack, state.okeyConfig);
    expect(getRackTiles(byPairs).length).toBe(orig.length);

    // Verify findBestMelds finds optimal non-overlapping melds
    const cfg = buildOkeyConfig(makeTile('yellow', 1));
    const hand = [
      makeTile('blue', 10),
      makeTile('blue', 11),
      makeTile('blue', 12),
      makeTile('red', 9),
      makeTile('black', 9),
      makeTile('yellow', 9),
    ];
    const best = findBestMelds(hand, cfg, false);
    expect(best.melds.length).toBe(2);
    expect(best.totalPoints).toBe(11 + 9); // 10-11-12 (11) + 9-9-9 (9) = 20 Göbek
  });

  it('simulates a complete 4-bot round cleanly to round_over without stalling', () => {
    let state = startNewRound({ starterIndex: 0 });
    // Temporarily make all 4 seats bots to test complete automated game flow
    state = {
      ...state,
      players: state.players.map((p) => ({ ...p, isHuman: false })),
    };

    let steps = 0;
    while (state.turnPhase !== 'round_over' && steps < 400) {
      const outcome = runBotStep(state);
      state = outcome.state;
      steps++;
    }

    expect(state.turnPhase).toBe('round_over');
    expect(state.roundSummary).not.toBeNull();
    expect(state.roundSummary!.rows.length).toBe(4);
    expect(steps).toBeLessThan(400);
  });

  it('wins the round when discarding the final tile', () => {
    let state = startNewRound({ starterIndex: 0 });
    state.players[0].openedMode = 'melds';
    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rack[0] = makeTile('blue', 3);
    state.players[0].rack = rack;

    const res = discardTile(state, 'blue-3-0');
    expect(res.event).toBe('round_over');
    expect(res.state.roundSummary?.winnerId).toBe(state.players[0].id);
  });

  it('auto-segments touching valid melds without a blank gap on the rack', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1));
    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    // Place [4-5-6 blue] immediately touching [10-10-10] with NO empty slot between them
    rack[0] = makeTile('blue', 4);
    rack[1] = makeTile('blue', 5);
    rack[2] = makeTile('blue', 6);
    rack[3] = makeTile('blue', 10);
    rack[4] = makeTile('red', 10);
    rack[5] = makeTile('black', 10);

    const analysis = analyzeRackGroups(rack, cfg);
    expect(analysis.validMelds.length).toBe(2);
    expect(analysis.meldsScore).toBe(5 + 10); // 4-5-6 (5) + 10-10-10 (10) = 15 Göbek
  });

  it('allows placing a tile into any empty slot and shift-inserting between tiles', () => {
    let state = startNewRound({ starterIndex: 0 });
    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rack[0] = makeTile('blue', 4);
    rack[1] = makeTile('blue', 6);
    rack[10] = makeTile('blue', 5);
    state.players[0].rack = rack;

    // Place tile at slot 10 into an arbitrary far empty slot (slot 27 on bottom row)
    state = moveRackTile(state, 0, 10, 27, 'insert');
    expect(state.players[0].rack[27]?.id).toBe('blue-5-0');
    expect(state.players[0].rack[10]).toBeNull();

    // Shift-insert Blue 5 from slot 27 into slot 1 (between Blue 4 and Blue 6)
    state = moveRackTile(state, 0, 27, 1, 'insert');
    expect(state.players[0].rack[0]?.id).toBe('blue-4-0');
    expect(state.players[0].rack[1]?.id).toBe('blue-5-0');
    expect(state.players[0].rack[2]?.id).toBe('blue-6-0');
  });

  it('scores 4+ tile melds with extra tiles divided by 3 (e.g. 3-4-5-6 = 6, + 12-12-12 = 18)', () => {
    const cfg = buildOkeyConfig(makeTile('blue', 1)); // Okey = Blue 2
    const run4 = validateMeld(
      [makeTile('yellow', 3), makeTile('yellow', 4), makeTile('yellow', 5), makeTile('yellow', 6)],
      cfg,
      ['run']
    )!;
    const grp3 = validateMeld(
      [makeTile('blue', 12), makeTile('red', 12), makeTile('black', 12)],
      cfg,
      ['group']
    )!;

    // 3+4+5+6 = 18 -> 18/3 = 6 (5 + 3/3 = 6 or 4 + 6/3 = 6)
    expect(run4.rawSum).toBe(18);
    expect(run4.points).toBe(6);
    // 12+12+12 = 36 -> 36/3 = 12
    expect(grp3.rawSum).toBe(36);
    expect(grp3.points).toBe(12);
    // Together = 18!
    expect((run4.rawSum + grp3.rawSum) / 3).toBe(18);
  });

  it('allows penalty-free return on direct Geri Bırak, but penalizes AND auto-returns side tile on failed open or discard', () => {
    let state = startNewRound({ starterIndex: 0 });
    const blueCfg = buildOkeyConfig(makeTile('blue', 6)); // Blue Okey -> 600 penalty
    const lowMeldTiles = [makeTile('red', 2), makeTile('red', 3), makeTile('red', 4)]; // only 3 < 17
    const r0: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    lowMeldTiles.forEach((t, i) => (r0[i] = t));
    state.players[0].rack = r0;

    state = {
      ...state,
      okeyConfig: blueCfg,
      turnPhase: 'draw',
      discards: {
        ...state.discards,
        west: [makeTile('black', 10)],
      },
    };

    // Take from left discard while unopened
    const taken = drawFromDiscard(state);
    expect(taken.state.tookFromDiscard).not.toBeNull();

    // Case A: Direct Geri Bırak (cancelDiscardTake) without attempting to open -> ZERO penalty, tile returned!
    const cancelled = cancelDiscardTake(taken.state);
    expect(cancelled.penaltyApplied).toBeUndefined();
    expect(cancelled.state.players[0].totalPenalty).toBe(0);
    expect(cancelled.state.discards.west.length).toBe(1);
    expect(cancelled.state.turnPhase).toBe('draw');

    // Case B: Attempting to open below baraj after taking from side -> +600 Blue Okey penalty AND side tile auto-returned!
    const lowMeld = validateMeld(lowMeldTiles, blueCfg, ['run'])!;
    const failedOpen = openMelds(taken.state, [lowMeld]);
    expect(failedOpen.event).toBe('under_open_penalty');
    expect(failedOpen.penaltyApplied).toBe(600);
    expect(failedOpen.state.players[0].totalPenalty).toBe(600);
    expect(failedOpen.state.tookFromDiscard).toBeNull();
    expect(failedOpen.state.turnPhase).toBe('draw');
    expect(failedOpen.state.discards.west.some((t) => t.id === 'black-10-0')).toBe(true);

    // Case C: Trying to discard without opening after taking from side -> +600 penalty AND side tile auto-returned!
    const discarded = discardTile(taken.state, 'red-2-0');
    expect(discarded.event).toBe('side_take_penalty');
    expect(discarded.penaltyApplied).toBe(600);
    expect(discarded.state.players[0].totalPenalty).toBe(600);
    expect(discarded.state.tookFromDiscard).toBeNull();
    expect(discarded.state.turnPhase).toBe('draw');
    expect(discarded.state.discards.west.some((t) => t.id === 'black-10-0')).toBe(true);
  });

  it('applies Okey-color penalty when attempting to open below current baraj (e.g. 17 when baraj is 18 under Black Okey -> +400)', () => {
    let state = startNewRound({ starterIndex: 0 });
    const blackCfg = buildOkeyConfig(makeTile('black', 4)); // Black Okey -> 400 penalty
    state = {
      ...state,
      okeyConfig: blackCfg,
      currentMeldThresholdRaw: 54, // Baraj is 18!
    };

    // Player tries to open with 17 (4-5-6 = 5 + 12-12-12 = 12) when baraj is 18
    const tRun = [makeTile('blue', 4), makeTile('blue', 5), makeTile('blue', 6)];
    const tGrp = [makeTile('blue', 12), makeTile('red', 12), makeTile('yellow', 12)];
    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...tRun, ...tGrp, makeTile('red', 2)].forEach((t, i) => (rack[i] = t));
    state.players[0].rack = rack;

    const mRun = validateMeld(tRun, blackCfg, ['run'])!;
    const mGrp = validateMeld(tGrp, blackCfg, ['group'])!;

    const res = openMelds(state, [mRun, mGrp]);
    expect(res.event).toBe('under_open_penalty');
    expect(res.penaltyApplied).toBe(400);
    expect(res.state.players[0].openedMode).toBe('none');
    expect(res.state.players[0].totalPenalty).toBe(400);
    expect(res.state.players[0].midRoundPenalty).toBe(400);
    expect(res.state.penaltyEvents.length).toBe(1);
    expect(res.state.penaltyEvents[0].reason).toContain('17 < 18');
  });

  it('tracks 7-round match, awards Okey-color Biter credits (Mavi=6), and computes Net Score = Ceza - Biter*100 (700 - 600 = 100)', () => {
    const blueCfg = buildOkeyConfig(makeTile('blue', 6)); // Blue Okey -> 6x -> 6 Biter
    const mkP = (id: string, totalPenalty: number, tiles: Tile[]): Player => {
      const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
      tiles.forEach((t, i) => (rack[i] = t));
      return {
        id,
        name: id,
        avatar: '👑',
        seat: 'south',
        teamId: id === 'winner' ? 'teamA' : 'teamB',
        isHuman: false,
        rack,
        openedMode: 'melds',
        openedScore: 51,
        midRoundPenalty: 0,
        totalPenalty,
        totalBiter: 0,
      };
    };

    const players: Player[] = [
      mkP('winner', 700, []), // Had 700 penalty, wins Mavi round -> earns 6 Biter -> 700 - 600 = 100 net!
      mkP('other', 0, [makeTile('red', 5)]), // 5 * 6 = 30
    ];

    const summary = calculateRoundSummary({
      roundNumber: 7,
      maxRounds: 7,
      players,
      winnerId: 'winner',
      endedByDeckEmpty: false,
      finishedWithOkey: false,
      okeyConfig: blueCfg,
    });

    expect(summary.isMatchOver).toBe(true);
    expect(summary.winnerBiter).toBe(6);
    const wRow = summary.rows.find((r) => r.playerId === 'winner')!;
    expect(wRow.biterEarned).toBe(6);
    expect(wRow.totalBiter).toBe(6);
    expect(wRow.totalPenalty).toBe(700);
    expect(wRow.netScore).toBe(100);
  });

  it('inflicts tileValue * 10 penalty onto opponent when laying off (13 -> +130, 4 -> +40) and caps opponent run layoffs at 2 per turn', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    let state = startNewRound({ starterIndex: 0 });
    state = { ...state, okeyConfig: cfg };
    state.players[0].openedMode = 'melds';
    state.players[1].openedMode = 'melds';

    // Opponent (Ece) opened Yellow/Red/Black 13 group AND Blue 1-2-3 run
    const grp13 = validateMeld(
      [makeTile('yellow', 13), makeTile('red', 13), makeTile('black', 13)],
      cfg,
      ['group']
    )!;
    const run123 = validateMeld(
      [makeTile('blue', 1), makeTile('blue', 2), makeTile('blue', 3)],
      cfg,
      ['run']
    )!;

    state.tableMelds = [
      { ...grp13, id: 'tm-grp13', ownerId: 'p-east' },
      { ...run123, id: 'tm-run123', ownerId: 'p-east' },
    ];

    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rack[0] = makeTile('blue', 13);
    rack[1] = makeTile('blue', 4);
    rack[2] = makeTile('blue', 5);
    rack[3] = makeTile('blue', 6);
    rack[4] = makeTile('red', 9);
    state.players[0].rack = rack;

    // 1. Lay off Blue 13 onto Ece's 13-13-13 -> Ece gets +130 penalty!
    const r1 = layoffTileToMeld(state, 'blue-13-0', 'tm-grp13');
    expect(r1.error).toBeUndefined();
    expect(r1.opponentPenalized?.amount).toBe(130);
    expect(r1.state.players[1].totalPenalty).toBe(130);

    // 2. Lay off Blue 4 onto Ece's 1-2-3 -> Ece gets +40 (total 170)
    const r2 = layoffTileToMeld(r1.state, 'blue-4-0', 'tm-run123');
    expect(r2.error).toBeUndefined();
    expect(r2.opponentPenalized?.amount).toBe(40);
    expect(r2.state.players[1].totalPenalty).toBe(170);

    // 3. Lay off Blue 5 onto Ece's 1-2-3-4 -> Ece gets +50 (total 220)
    const r3 = layoffTileToMeld(r2.state, 'blue-5-0', 'tm-run123');
    expect(r3.error).toBeUndefined();
    expect(r3.opponentPenalized?.amount).toBe(50);
    expect(r3.state.players[1].totalPenalty).toBe(220);

    // 4. Attempting to lay off Blue 6 (3rd tile onto same opponent run in same turn) MUST BE BLOCKED!
    const r4 = layoffTileToMeld(r3.state, 'blue-6-0', 'tm-run123');
    expect(r4.error).toContain('en fazla 2 taş');
    expect(r4.state.players[1].totalPenalty).toBe(220);
  });

  it('requires BOTH missing colors to steal Okey from a 3-tile group, while 1 tile suffices on a run', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 5)); // Okey = Yellow 6
    const realOkey = makeTile('yellow', 6, 0);

    // Opponent has Red 13 + Black 13 + OKEY (missing BOTH Yellow 13 and Blue 13)
    const grpWithOkey = validateMeld(
      [makeTile('red', 13), makeTile('black', 13), realOkey],
      cfg,
      ['group']
    )!;
    // Opponent has Blue 1 + OKEY + Blue 3 (missing ONLY Blue 2)
    const runWithOkey = validateMeld(
      [makeTile('blue', 1), realOkey, makeTile('blue', 3)],
      cfg,
      ['run']
    )!;

    // A) Holding ONLY Yellow 13 does NOT steal Okey from 3-tile group — it extends to 4 tiles!
    let stateSingle = startNewRound({ starterIndex: 0 });
    stateSingle = {
      ...stateSingle,
      okeyConfig: cfg,
      tableMelds: [{ ...grpWithOkey, id: 'tm-g', ownerId: 'p-east' }],
    };
    stateSingle.players[0].openedMode = 'melds';
    const rSingle: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rSingle[0] = makeTile('yellow', 13);
    rSingle[1] = makeTile('red', 4);
    stateSingle.players[0].rack = rSingle;

    const extOnly = layoffTileToMeld(stateSingle, 'yellow-13-0', 'tm-g');
    expect(extOnly.event).toBe('layoff'); // NOT okey_swap!
    expect(extOnly.state.tableMelds[0].tiles.length).toBe(4);
    expect(getRackTiles(extOnly.state.players[0].rack).some((t) => t.id === realOkey.id)).toBe(false);

    // B) Holding BOTH Yellow 13 AND Blue 13 steals the Okey simultaneously!
    let stateDual = startNewRound({ starterIndex: 0 });
    stateDual = {
      ...stateDual,
      okeyConfig: cfg,
      tableMelds: [{ ...grpWithOkey, id: 'tm-g2', ownerId: 'p-east' }],
    };
    stateDual.players[0].openedMode = 'melds';
    const rDual: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rDual[0] = makeTile('yellow', 13);
    rDual[1] = makeTile('blue', 13);
    rDual[2] = makeTile('red', 4);
    stateDual.players[0].rack = rDual;

    const dualSteal = layoffTileToMeld(stateDual, 'yellow-13-0', 'tm-g2');
    expect(dualSteal.event).toBe('okey_swap');
    expect(dualSteal.state.tableMelds[0].tiles.length).toBe(4);
    expect(dualSteal.state.tableMelds[0].tiles.every((mt) => !mt.isWildcard)).toBe(true);
    expect(getRackTiles(dualSteal.state.players[0].rack).some((t) => t.id === realOkey.id)).toBe(true);
    expect(dualSteal.state.players[1].totalPenalty).toBe(260); // 13*10 + 13*10

    // C) On a RUN (Blue 1 - OKEY - Blue 3), laying off JUST Blue 2 steals the Okey!
    let stateRun = startNewRound({ starterIndex: 0 });
    stateRun = {
      ...stateRun,
      okeyConfig: cfg,
      tableMelds: [{ ...runWithOkey, id: 'tm-r', ownerId: 'p-east' }],
    };
    stateRun.players[0].openedMode = 'melds';
    const rRun: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rRun[0] = makeTile('blue', 2);
    rRun[1] = makeTile('red', 4);
    stateRun.players[0].rack = rRun;

    const runSteal = layoffTileToMeld(stateRun, 'blue-2-0', 'tm-r');
    expect(runSteal.event).toBe('okey_swap');
    expect(getRackTiles(runSteal.state.players[0].rack).some((t) => t.id === realOkey.id)).toBe(true);
    expect(runSteal.state.players[1].totalPenalty).toBe(20); // 2 * 10
  });

  it('caps single opening runs at 5 tiles (1-2-3-4-5 = 5) and splits 6+ runs into separate melds (1-2-3 & 4-5-6)', () => {
    const cfg = buildOkeyConfig(makeTile('blue', 1)); // Okey = Blue 2
    const fiveRun = [
      makeTile('yellow', 1),
      makeTile('yellow', 2),
      makeTile('yellow', 3),
      makeTile('yellow', 4),
      makeTile('yellow', 5),
    ];
    const sixRun = [...fiveRun, makeTile('yellow', 6)];

    // 1-2-3-4-5 is valid and scores (1+2+3+4+5)/3 = 15/3 = 5 (i.e. 1-2-3 middle 2 + (4+5)/3 = 3 -> 5)
    const v5 = validateMeld(fiveRun, cfg, ['run']);
    expect(v5).not.toBeNull();
    expect(v5!.rawSum).toBe(15);
    expect(formatOpeningValue(v5!.rawSum)).toBe('5');

    // 1-2-3-4-5-6 cannot be opened as a single 6-tile meld
    const v6 = validateMeld(sixRun, cfg, ['run']);
    expect(v6).toBeNull();

    // Auto-solver & rack analyzer automatically split 1-2-3-4-5-6 into TWO melds: 1-2-3 (2) and 4-5-6 (5)
    const best = findBestMelds(sixRun, cfg, false);
    expect(best.melds.length).toBe(2);
    expect(best.totalRawSum).toBe(21); // 6 + 15 = 21 -> 7

    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    sixRun.forEach((t, i) => (rack[i] = t));
    const rackAnalysis = analyzeRackGroups(rack, cfg);
    expect(rackAnalysis.validMelds.length).toBe(2);
    expect(rackAnalysis.meldsRawSum).toBe(21);
  });

  it('keeps initial openedScore frozen after opening and updates baraj to beat the highest opener (17 -> 17.1 -> 20 -> 20.1)', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    let state = startNewRound({ starterIndex: 0 });
    state = { ...state, okeyConfig: cfg };

    // Player 0 opens with 17 (4-5-6 = 5, 12-12-12 = 12), plus holds extra 7-8-9 (8) for later
    const m1 = validateMeld([makeTile('blue', 4), makeTile('blue', 5), makeTile('blue', 6)], cfg, ['run'])!;
    const m2 = validateMeld([makeTile('blue', 12), makeTile('red', 12), makeTile('black', 12)], cfg, ['group'])!;
    const mExtra = validateMeld([makeTile('red', 7), makeTile('red', 8), makeTile('red', 9)], cfg, ['run'])!;
    const r0: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...m1.tiles, ...m2.tiles, ...mExtra.tiles].map((mt) => mt.tile).forEach((t, i) => (r0[i] = t));
    r0[12] = makeTile('black', 2);
    state.players[0].rack = r0;

    // 1. Player 0 opens 17 (raw 51) -> baraj becomes 17.1 (52)
    const open1 = openMelds(state, [m1, m2]);
    expect(open1.state.players[0].openedScore).toBe(51);
    expect(formatOpeningValue(open1.state.currentMeldThresholdRaw)).toBe('17.1');

    // 2. Player 0 drops another meld (7-8-9 = 8) -> openedScore MUST stay 51 (17) and baraj stays 17.1!
    const dropExtra = openMelds(open1.state, [mExtra]);
    expect(dropExtra.state.players[0].openedScore).toBe(51);
    expect(formatOpeningValue(dropExtra.state.currentMeldThresholdRaw)).toBe('17.1');

    // 3. Player 1 (next unopened player) opens 20 (9-10-11 = 10, 10-10-10 = 10 -> raw 60) -> baraj becomes 20.1 (61)!
    let s2 = { ...dropExtra.state, currentPlayerIndex: 1, turnPhase: 'play' as const };
    const p1m1 = validateMeld([makeTile('blue', 9), makeTile('blue', 10), makeTile('blue', 11)], cfg, ['run'])!;
    const p1m2 = validateMeld([makeTile('red', 10), makeTile('black', 10), makeTile('yellow', 10)], cfg, ['group'])!;
    const r1: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...p1m1.tiles, ...p1m2.tiles].map((mt) => mt.tile).forEach((t, i) => (r1[i] = t));
    r1[10] = makeTile('blue', 2);
    s2.players[1].rack = r1;

    const open2 = openMelds(s2, [p1m1, p1m2]);
    expect(open2.error).toBeUndefined();
    expect(open2.state.players[1].openedScore).toBe(60);
    expect(formatOpeningValue(open2.state.currentMeldThresholdRaw)).toBe('20.1');

    // 4. Starting the next hand (El 2) MUST reset opening baraj back to 17 (51) and 4 pairs!
    const nextHand = startNewRound({
      roundNumber: 2,
      existingPlayers: open2.state.players,
      settings: open2.state.settings,
    });
    expect(nextHand.currentMeldThresholdRaw).toBe(51);
    expect(formatOpeningValue(nextHand.currentMeldThresholdRaw)).toBe('17');
    expect(nextHand.currentPairsThreshold).toBe(4);
  });

  it('penalizes the thrower by tileValue * 10 when their discarded tile is taken from side (e.g. Blue 10 -> +100)', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    let state = startNewRound({ starterIndex: 0 });
    state = {
      ...state,
      okeyConfig: cfg,
      turnPhase: 'draw',
      discards: {
        ...state.discards,
        west: [makeTile('blue', 10)], // Selin threw Blue 10!
      },
    };

    // Give human Blue 9, Blue 11 + Red/Black/Yellow 8 (group 8) so taking Blue 10 forms 9-10-11 (10) + 8-8-8 (8) = 18 >= 17!
    const r0: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [
      makeTile('blue', 9),
      makeTile('blue', 11),
      makeTile('red', 8),
      makeTile('black', 8),
      makeTile('yellow', 8),
      makeTile('red', 3),
    ].forEach((t, i) => (r0[i] = t));
    state.players[0].rack = r0;

    // Step 1: Take Blue 10 from Selin while unopened -> Selin NOT penalized yet (in case user cancels)
    const taken = drawFromDiscard(state);
    expect(taken.state.players[3].totalPenalty).toBe(0);

    // If user clicks Geri Bırak -> Selin stays at 0!
    const cancelled = cancelDiscardTake(taken.state);
    expect(cancelled.state.players[3].totalPenalty).toBe(0);

    // Step 2: User opens with Blue 9-10-11 (10) + 8-8-8 (8) = 18 -> Selin immediately gets +100 penalty!
    const m1 = validateMeld([makeTile('blue', 9), makeTile('blue', 10), makeTile('blue', 11)], cfg, ['run'])!;
    const m2 = validateMeld([makeTile('red', 8), makeTile('black', 8), makeTile('yellow', 8)], cfg, ['group'])!;
    const opened = openMelds(taken.state, [m1, m2]);
    expect(opened.error).toBeUndefined();
    expect(opened.opponentPenalized).toEqual({ playerName: 'Selin', amount: 100 });
    expect(opened.state.players[3].totalPenalty).toBe(100);
    expect(opened.state.penaltyEvents.some((e) => e.playerId === 'p-west' && e.amount === 100)).toBe(true);

    // Step 3: If ALREADY opened, taking a side tile (e.g. Red 7) immediately penalizes Selin by +70!
    const openedDrawState: typeof state = {
      ...opened.state,
      currentPlayerIndex: 0,
      turnPhase: 'draw',
      discards: {
        ...opened.state.discards,
        west: [makeTile('red', 7)],
      },
    };
    const takenOpened = drawFromDiscard(openedDrawState);
    expect(takenOpened.opponentPenalized).toEqual({ playerName: 'Selin', amount: 70 });
    expect(takenOpened.state.players[3].totalPenalty).toBe(170);
  });

  it('scores pair opening by (pairValue * 2) / 3 vs baraj and awards 2x Biter for pair finish and Okey finish', () => {
    const blueCfg = buildOkeyConfig(makeTile('blue', 6)); // Blue Okey -> base 6 Biter, 600 penalty

    // 1. 4 pairs of 13 -> (13*2 * 4) = 104 rawSum -> 104 / 3 = 34.2 (>= 17, opens!)
    let stateHigh = startNewRound({ starterIndex: 0 });
    stateHigh = { ...stateHigh, okeyConfig: blueCfg };
    const highPairs = [
      [makeTile('blue', 13, 0), makeTile('blue', 13, 1)],
      [makeTile('red', 13, 0), makeTile('red', 13, 1)],
      [makeTile('black', 13, 0), makeTile('black', 13, 1)],
      [makeTile('yellow', 13, 0), makeTile('yellow', 13, 1)],
    ];
    const rHigh: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...highPairs.flat(), makeTile('red', 2)].forEach((t, i) => (rHigh[i] = t));
    stateHigh.players[0].rack = rHigh;

    const valHigh = highPairs.map((p) => validateMeld(p, blueCfg, ['pair'])!);
    expect(valHigh.reduce((s, p) => s + p.rawSum, 0)).toBe(104);
    expect(formatOpeningValue(104)).toBe('34.2');

    const resHigh = openPairs(stateHigh, valHigh);
    expect(resHigh.error).toBeUndefined();
    expect(resHigh.state.players[0].openedMode).toBe('pairs');

    // 2. 4 low pairs (1,2,3,4 -> 2+4+6+8 = 20 rawSum = 6.2 < 17) -> rejected with Blue Okey +600 penalty!
    let stateLow = startNewRound({ starterIndex: 0 });
    stateLow = { ...stateLow, okeyConfig: blueCfg };
    const lowPairs = [
      [makeTile('blue', 1, 0), makeTile('blue', 1, 1)],
      [makeTile('red', 2, 0), makeTile('red', 2, 1)],
      [makeTile('black', 3, 0), makeTile('black', 3, 1)],
      [makeTile('yellow', 4, 0), makeTile('yellow', 4, 1)],
    ];
    const rLow: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...lowPairs.flat(), makeTile('red', 9)].forEach((t, i) => (rLow[i] = t));
    stateLow.players[0].rack = rLow;
    const valLow = lowPairs.map((p) => validateMeld(p, blueCfg, ['pair'])!);
    const resLow = openPairs(stateLow, valLow);
    expect(resLow.event).toBe('under_open_penalty');
    expect(resLow.penaltyApplied).toBe(600);

    // 3. Pair finish on Blue Okey -> 2x Biter = 12 Biter (-1200)!
    const pairFinishSummary = calculateRoundSummary({
      roundNumber: 1,
      maxRounds: 7,
      players: [
        {
          ...resHigh.state.players[0],
          rack: Array(RACK_SIZE).fill(null),
          totalPenalty: 1200,
          totalBiter: 0,
        },
        resHigh.state.players[1],
      ],
      winnerId: resHigh.state.players[0].id,
      endedByDeckEmpty: false,
      finishedWithOkey: false,
      okeyConfig: blueCfg,
    });
    expect(pairFinishSummary.finishedByPairs).toBe(true);
    expect(pairFinishSummary.winnerBiter).toBe(12);
    expect(pairFinishSummary.rows[0].biterEarned).toBe(12);
    expect(pairFinishSummary.rows[0].netScore).toBe(0); // 1200 - 12*100 = 0!

    // 4. Okey finish (melds mode) on Blue Okey -> 2x Biter = 12 Biter (-1200)!
    const okeyFinishSummary = calculateRoundSummary({
      roundNumber: 1,
      maxRounds: 7,
      players: [
        {
          ...resHigh.state.players[0],
          openedMode: 'melds',
          rack: Array(RACK_SIZE).fill(null),
          totalPenalty: 1300,
          totalBiter: 0,
        },
        resHigh.state.players[1],
      ],
      winnerId: resHigh.state.players[0].id,
      endedByDeckEmpty: false,
      finishedWithOkey: true,
      okeyConfig: blueCfg,
    });
    expect(okeyFinishSummary.finishedWithOkey).toBe(true);
    expect(okeyFinishSummary.winnerBiter).toBe(12);
    expect(okeyFinishSummary.rows[0].netScore).toBe(100); // 1300 - 1200 = 100!
  });

  it('applies 1.5x penalty to all opponents when a player finishes before anyone else opens (900/750/600/450)', () => {
    const mkP = (id: string, openedMode: 'none' | 'melds'): Player => ({
      id,
      name: id,
      avatar: '👑',
      seat: 'south',
      teamId: id === 'winner' ? 'teamA' : 'teamB',
      isHuman: false,
      rack: Array(RACK_SIZE).fill(null),
      openedMode,
      openedScore: 0,
      midRoundPenalty: 0,
      totalPenalty: 0,
      totalBiter: 0,
    });

    const cases: { color: TileColor; expected: number }[] = [
      { color: 'blue', expected: 900 },   // 600 * 1.5
      { color: 'red', expected: 750 },    // 500 * 1.5
      { color: 'black', expected: 600 },  // 400 * 1.5
      { color: 'yellow', expected: 450 }, // 300 * 1.5
    ];

    for (const { color, expected } of cases) {
      const cfg = buildOkeyConfig(makeTile(color, 5));
      const summary = calculateRoundSummary({
        roundNumber: 1,
        players: [
          mkP('winner', 'melds'),
          mkP('opp1', 'none'),
          mkP('opp2', 'none'),
          mkP('opp3', 'none'),
        ],
        winnerId: 'winner',
        endedByDeckEmpty: false,
        finishedWithOkey: false,
        okeyConfig: cfg,
      });

      expect(summary.nobodyElseOpened).toBe(true);
      const opps = summary.rows.filter((r) => !r.isWinner);
      expect(opps.every((o) => o.roundPenalty === expected)).toBe(true);
    }

    // If at least one opponent DID open, normal 1x no-open penalty applies to unopened opponents
    const blueCfg = buildOkeyConfig(makeTile('blue', 5));
    const mixedSummary = calculateRoundSummary({
      roundNumber: 1,
      players: [
        mkP('winner', 'melds'),
        mkP('openedOpp', 'melds'),
        mkP('closedOpp', 'none'),
      ],
      winnerId: 'winner',
      endedByDeckEmpty: false,
      finishedWithOkey: false,
      okeyConfig: blueCfg,
    });
    expect(mixedSummary.nobodyElseOpened).toBe(false);
    expect(mixedSummary.rows.find((r) => r.playerId === 'closedOpp')!.roundPenalty).toBe(600);
  });

  it('aggregates shared penalties and Biter credits across 2 teams in Eşli mode and exempts winner partner', () => {
    const blueCfg = buildOkeyConfig(makeTile('blue', 6)); // Blue Okey -> 6x, 600 no-open, 6 Biter
    const mkTeamPlayer = (
      id: string,
      name: string,
      teamId: 'teamA' | 'teamB',
      openedMode: 'none' | 'melds',
      tiles: Tile[],
      totalPenalty = 0
    ): Player => {
      const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
      tiles.forEach((t, i) => (rack[i] = t));
      return {
        id,
        name,
        avatar: '👑',
        seat: 'south',
        teamId,
        isHuman: false,
        rack,
        openedMode,
        openedScore: 0,
        midRoundPenalty: 0,
        totalPenalty,
        totalBiter: 0,
      };
    };

    const players: Player[] = [
      mkTeamPlayer('p-south', 'Sen', 'teamA', 'melds', [], 400),
      mkTeamPlayer('p-north', 'Kerem', 'teamA', 'none', [makeTile('red', 10)], 300), // Partner of winner! Pays 0 end penalty!
      mkTeamPlayer('p-east', 'Ece', 'teamB', 'melds', [makeTile('red', 5)]), // 5 * 6 = 30
      mkTeamPlayer('p-west', 'Selin', 'teamB', 'none', [makeTile('yellow', 2)]), // Unopened = 600
    ];

    const summary = calculateRoundSummary({
      roundNumber: 1,
      maxRounds: 7,
      gameMode: 'team',
      players,
      winnerId: 'p-south',
      endedByDeckEmpty: false,
      finishedWithOkey: false,
      okeyConfig: blueCfg,
    });

    const teamA = summary.teamRows.find((t) => t.teamId === 'teamA')!;
    const teamB = summary.teamRows.find((t) => t.teamId === 'teamB')!;

    // Team A: Sen(400) + Kerem(300) = 700 total Ceza, 6 Biter (-600) -> Net Score = 100!
    expect(teamA.isWinningTeam).toBe(true);
    expect(teamA.roundPenalty).toBe(0);
    expect(teamA.totalPenalty).toBe(700);
    expect(teamA.totalBiter).toBe(6);
    expect(teamA.netScore).toBe(100);

    // Team B: Ece(30) + Selin(600) = 630 Ceza, 0 Biter -> Net Score = 630!
    expect(teamB.roundPenalty).toBe(630);
    expect(teamB.totalPenalty).toBe(630);
    expect(teamB.netScore).toBe(630);
  });

  it('penalizes the taker by tileValue * 10 (e.g. 11 -> +110) if they take a side tile and do NOT use it before discarding', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2

    // Case 1: Already opened player takes Blue 11 from side, does NOT use it, and discards another tile -> +110 penalty!
    let s1 = startNewRound({ starterIndex: 0 });
    const rOpen: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    const junk = makeTile('red', 4);
    rOpen[0] = junk;
    rOpen[1] = makeTile('black', 5);
    s1 = {
      ...s1,
      okeyConfig: cfg,
      turnPhase: 'draw',
      players: s1.players.map((p, i) =>
        i === 0 ? { ...p, openedMode: 'melds', rack: rOpen } : p
      ),
      discards: {
        ...s1.discards,
        west: [makeTile('blue', 11)],
      },
    };
    const took11 = drawFromDiscard(s1);
    expect(took11.state.tookFromDiscard?.tileValue).toBe(11);
    const discWithoutUse = discardTile(took11.state, junk.id);
    expect(discWithoutUse.penaltyApplied).toBe(110);
    expect(discWithoutUse.state.players[0].totalPenalty).toBe(110);
    expect(
      discWithoutUse.state.penaltyEvents.some(
        (e) => e.playerId === 'p-south' && e.amount === 110
      )
    ).toBe(true);

    // Case 2: Unopened player takes Red 11 from side, opens 17+ with OTHER tiles (never using Red 11), and discards -> +110 penalty!
    let s2 = startNewRound({ starterIndex: 0 });
    const m1 = validateMeld([makeTile('blue', 8), makeTile('blue', 9), makeTile('blue', 10)], cfg, ['run'])!; // 9
    const m2 = validateMeld([makeTile('black', 8), makeTile('red', 8), makeTile('yellow', 8)], cfg, ['group'])!; // 8 -> total 17!
    const extraTrash = makeTile('black', 2);
    const rUnopen: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    [...m1.tiles, ...m2.tiles].map((mt) => mt.tile).forEach((t, i) => (rUnopen[i] = t));
    rUnopen[10] = extraTrash;
    s2 = {
      ...s2,
      okeyConfig: cfg,
      turnPhase: 'draw',
      players: s2.players.map((p, i) => (i === 0 ? { ...p, rack: rUnopen } : p)),
      discards: {
        ...s2.discards,
        west: [makeTile('red', 11)],
      },
    };
    const tookRed11 = drawFromDiscard(s2);
    const openedWithout11 = openMelds(tookRed11.state, [m1, m2]);
    expect(openedWithout11.error).toBeUndefined();
    // Red 11 was NOT used in the opened melds, so tookFromDiscard stays active!
    expect(openedWithout11.state.tookFromDiscard?.tileValue).toBe(11);
    const disc2 = discardTile(openedWithout11.state, extraTrash.id);
    expect(disc2.penaltyApplied).toBe(110);
    expect(disc2.state.players[0].totalPenalty).toBe(110);
  });

  it('autoTimeoutTurn automatically draws if needed and discards a tile from rack when 30s expires', () => {
    let state = startNewRound({ starterIndex: 0 });
    state = { ...state, turnPhase: 'draw' };
    const beforeDeck = state.drawPile.length;
    const timedOut = autoTimeoutTurn(state);
    expect(timedOut.event).toBe('discard');
    expect(timedOut.autoDiscardedLabel).toBeTruthy();
    expect(timedOut.state.drawPile.length).toBe(beforeDeck - 1);
    expect(timedOut.state.currentPlayerIndex).toBe(1); // Turn cleanly passed to next player
    expect(timedOut.state.discards.south.length).toBe(1);
  });

  it('autoLayoffAllPlayableTiles lays off chained işlek tiles, steals Okey, skips real Okey in hand, and enforces opponent 2-tile run cap', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    const oppRun: TableMeld = {
      ...validateMeld([makeTile('blue', 1), makeTile('blue', 2), makeTile('blue', 3)], cfg, ['run'])!,
      id: 'tm-opp-run',
      ownerId: 'p-east',
    };
    const oppRunWithOkey: TableMeld = {
      ...validateMeld([makeTile('red', 7), makeTile('yellow', 2), makeTile('red', 9)], cfg, ['run'])!,
      id: 'tm-opp-okey',
      ownerId: 'p-west',
    };

    let state = startNewRound({ starterIndex: 0 });
    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    // Blue 4, Blue 5, Blue 6 (only 4 & 5 may be laid off onto oppRun due to 2-tile cap!),
    // Red 8 (steals Okey from oppRunWithOkey!), Yellow 2 (real Okey in hand -> must NOT be auto-laid off!), Black 10 (unrelated)
    [
      makeTile('blue', 4),
      makeTile('blue', 5),
      makeTile('blue', 6),
      makeTile('red', 8),
      makeTile('yellow', 2, 1),
      makeTile('black', 10),
    ].forEach((t, i) => (rack[i] = t));

    state = {
      ...state,
      okeyConfig: cfg,
      turnPhase: 'play',
      tableMelds: [oppRun, oppRunWithOkey],
      players: state.players.map((p, i) =>
        i === 0 ? { ...p, openedMode: 'melds', rack } : p
      ),
    };

    const res = autoLayoffAllPlayableTiles(state);
    expect(res.error).toBeUndefined();
    expect(res.okeysStolen).toBe(1); // Stole Okey with Red 8!
    expect(res.laidCount).toBe(3); // Red 8 + Blue 4 + Blue 5 (Blue 6 blocked by 2-tile opponent run cap!)
    expect(res.totalOpponentPenalty).toBe(80 + 40 + 50); // 170 total penalty onto opponents!
    const remaining = getRackTiles(res.state.players[0].rack);
    // Remaining should contain Blue 6, Black 10, original real Okey, AND the stolen real Okey!
    expect(remaining.some((t) => t.color === 'blue' && t.value === 6)).toBe(true);
    expect(remaining.filter((t) => t.color === 'yellow' && t.value === 2).length).toBe(2);
  });

  it('seamlessly hands a disconnected human seat to Bot takeover and restores control when they reconnect', () => {
    let state = startNewRound({ starterIndex: 0 });
    // Before disconnect: runBotStep does NOT play for human
    const before = runBotStep(state);
    expect(before.state.currentPlayerIndex).toBe(0);

    // Human disconnects -> Bot immediately takes over seat 0!
    state = setPlayerConnectionState(state, 'p-south', true);
    expect(state.players[0].disconnected).toBe(true);
    expect(state.players[0].botTakeover).toBe(true);

    // Bot plays seat 0's turn without stalling!
    const afterBot = runBotStep(state);
    expect(afterBot.state.currentPlayerIndex).toBe(1);
    expect(afterBot.state.discards.south.length).toBe(1);

    // Human reconnects -> regains full control!
    const reconnected = setPlayerConnectionState(afterBot.state, 'p-south', false);
    expect(reconnected.players[0].disconnected).toBe(false);
    expect(reconnected.players[0].botTakeover).toBe(false);
  });

  it('inflicts ZERO penalty when laying off onto your partner in Eşli mode (while opponent layoff still penalizes +tileValue*10)', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    const partnerGroup: TableMeld = {
      ...validateMeld(
        [makeTile('yellow', 13), makeTile('red', 13), makeTile('black', 13)],
        cfg,
        ['group']
      )!,
      id: 'tm-partner-13',
      ownerId: 'p-north', // Partner Kerem (teamA)!
    };
    const oppRun: TableMeld = {
      ...validateMeld(
        [makeTile('blue', 1), makeTile('blue', 2), makeTile('blue', 3)],
        cfg,
        ['run']
      )!,
      id: 'tm-opp-run',
      ownerId: 'p-east', // Opponent Ece (teamB)!
    };

    let state = startNewRound({
      starterIndex: 0,
      settings: { ...DEFAULT_SETTINGS, gameMode: 'team' },
    });
    const blue13 = makeTile('blue', 13);
    const blue4 = makeTile('blue', 4);
    const rack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rack[0] = blue13;
    rack[1] = blue4;
    rack[2] = makeTile('red', 5);
    state = {
      ...state,
      okeyConfig: cfg,
      turnPhase: 'play',
      tableMelds: [partnerGroup, oppRun],
      players: state.players.map((p, i) =>
        i === 0 ? { ...p, openedMode: 'melds', rack } : p
      ),
    };

    // 1. Lay off Blue 13 onto partner's meld -> ZERO penalty for partner and ZERO for team!
    const partnerLay = layoffTileToMeld(state, blue13.id, partnerGroup.id);
    expect(partnerLay.error).toBeUndefined();
    expect(partnerLay.opponentPenalized).toBeUndefined();
    expect(partnerLay.state.players[0].totalPenalty).toBe(0);
    expect(partnerLay.state.players[2].totalPenalty).toBe(0);
    expect(partnerLay.state.penaltyEvents.length).toBe(0);

    // 2. Lay off Blue 4 onto opponent Ece's meld -> +40 penalty onto Ece!
    const oppLay = layoffTileToMeld(partnerLay.state, blue4.id, oppRun.id);
    expect(oppLay.error).toBeUndefined();
    expect(oppLay.opponentPenalized).toEqual({ playerName: 'Ece', amount: 40 });
    expect(oppLay.state.players[1].totalPenalty).toBe(40);
  });

  it('rotates canonical multiplayer GameState accurately to each player perspective and reconciles local ıstaka slots', () => {
    const canonical = startNewRound({
      starterIndex: 1, // Canonical seat 1 (Mehmet) has the turn!
      seatProfiles: [
        { name: 'Ömer', avatar: '👑', isHuman: true },
        { name: 'Mehmet', avatar: '🦁', isHuman: true },
        { name: 'Ayşe', avatar: '🌟', isHuman: true },
        { name: 'Can', avatar: '🃏', isHuman: true },
      ],
    });
    const canonicalWithDiscard = {
      ...canonical,
      discards: {
        ...canonical.discards,
        south: [makeTile('blue', 10)], // Seat 0 (Ömer) discarded Blue 10 -> sits on Mehmet's LEFT (west)!
      },
    };

    // Viewer = Seat 1 (Mehmet)
    const mehmetView = rotateGameStateForSeat(canonicalWithDiscard, 1);
    expect(mehmetView.players[0].name).toBe('Mehmet'); // South = Mehmet
    expect(mehmetView.players[1].name).toBe('Ayşe');   // East = next clockwise
    expect(mehmetView.players[2].name).toBe('Can');    // North = Mehmet's partner (teamB)!
    expect(mehmetView.players[3].name).toBe('Ömer');   // West = previous player!
    expect(mehmetView.currentPlayerIndex).toBe(0);     // It's Mehmet's turn in his own view!
    expect(mehmetView.discards.west[0]?.value).toBe(10); // Ömer's Blue 10 is on Mehmet's left (Yandan Al)!

    // Local rack reconciliation preserves custom slot order while adding newly drawn tiles
    const tA = makeTile('red', 5);
    const tB = makeTile('black', 9);
    const tNew = makeTile('blue', 12);
    const localRack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    localRack[4] = tA;
    localRack[19] = tB;
    const serverRack: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    serverRack[0] = tA;
    serverRack[1] = tB;
    serverRack[2] = tNew;

    const reconciled = reconcileLocalRack(localRack, serverRack);
    expect(reconciled[4]?.id).toBe(tA.id);
    expect(reconciled[19]?.id).toBe(tB.id);
    expect(getRackTiles(reconciled).some((t) => t.id === tNew.id)).toBe(true);

    // Syncing valid local rack back to canonical state preserves tile integrity
    const swappedLocal = [...canonical.players[1].rack];
    const tmp = swappedLocal[0];
    swappedLocal[0] = swappedLocal[1];
    swappedLocal[1] = tmp;
    const synced = applyLocalRackToCanonical(canonical, 1, swappedLocal);
    expect(synced.players[1].rack[0]?.id).toBe(canonical.players[1].rack[1]?.id);
  });

  it('allows pair openers to do normal layoffs onto runs/groups, forbids pair-opener pair-layoffs, and lets normal openers lay off pairs onto pair-openers with sum*10 opponent penalty (0 for partner)', () => {
    const cfg = buildOkeyConfig(makeTile('yellow', 1)); // Okey = Yellow 2
    const oppRun: TableMeld = {
      ...validateMeld([makeTile('blue', 1), makeTile('blue', 2), makeTile('blue', 3)], cfg, ['run'])!,
      id: 'tm-blue-run',
      ownerId: 'p-east', // Opponent Ece
    };

    // 1. Pair opener CAN lay off normal tile (Blue 4) onto opponent run (+40 penalty to Ece),
    //    but CANNOT lay off a pair onto another pair-opener ("çift açınca normal işleme yapılır ama çift işleme yapılmaz")!
    let sPairOpener = startNewRound({ starterIndex: 0, settings: { ...DEFAULT_SETTINGS, gameMode: 'team' } });
    const blue4 = makeTile('blue', 4);
    const red7a = makeTile('red', 7, 0);
    const red7b = makeTile('red', 7, 1);
    const r0: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    r0[0] = blue4;
    r0[1] = red7a;
    r0[2] = red7b;
    r0[3] = makeTile('black', 2);
    sPairOpener = {
      ...sPairOpener,
      okeyConfig: cfg,
      turnPhase: 'play',
      tableMelds: [oppRun],
      players: sPairOpener.players.map((p, i) =>
        i === 0
          ? { ...p, openedMode: 'pairs', rack: r0 }
          : i === 1
          ? { ...p, openedMode: 'pairs' }
          : p
      ),
    };

    const normalFromPairs = layoffTileToMeld(sPairOpener, blue4.id, oppRun.id);
    expect(normalFromPairs.error).toBeUndefined();
    expect(normalFromPairs.opponentPenalized).toEqual({ playerName: 'Ece', amount: 40 });

    const red7Pair = validateMeld([red7a, red7b], cfg, ['pair'])!;
    const forbiddenPairLayoff = layoffPairToPlayer(normalFromPairs.state, red7Pair, 'p-east');
    expect(forbiddenPairLayoff.error).toBeTruthy();

    // 2. Normal opener (openedMode === 'melds') CAN lay off a pair onto an OPPONENT pair-opener -> (10+10)*10 = +200 penalty!
    //    AND can lay off a pair onto a PARTNER pair-opener -> 0 penalty!
    let sNormalOpener = startNewRound({ starterIndex: 0, settings: { ...DEFAULT_SETTINGS, gameMode: 'team' } });
    const b10a = makeTile('blue', 10, 0);
    const b10b = makeTile('blue', 10, 1);
    const k8a = makeTile('black', 8, 0);
    const k8b = makeTile('black', 8, 1);
    const rNorm: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rNorm[0] = b10a;
    rNorm[1] = b10b;
    rNorm[2] = k8a;
    rNorm[3] = k8b;
    rNorm[4] = makeTile('red', 3);
    sNormalOpener = {
      ...sNormalOpener,
      okeyConfig: cfg,
      turnPhase: 'play',
      players: sNormalOpener.players.map((p, i) =>
        i === 0
          ? { ...p, openedMode: 'melds', rack: rNorm }
          : i === 1
          ? { ...p, openedMode: 'pairs' } // Ece (opponent teamB) opened pairs
          : i === 2
          ? { ...p, openedMode: 'pairs' } // Kerem (partner teamA) opened pairs
          : p
      ),
    };

    const oppPairRes = layoffPairToPlayer(
      sNormalOpener,
      validateMeld([b10a, b10b], cfg, ['pair'])!,
      'p-east'
    );
    expect(oppPairRes.error).toBeUndefined();
    expect(oppPairRes.opponentPenalized).toEqual({ playerName: 'Ece', amount: 200 }); // (10 + 10) * 10 = 200!
    expect(oppPairRes.state.players[1].totalPenalty).toBe(200);

    const partnerPairRes = layoffPairToPlayer(
      oppPairRes.state,
      validateMeld([k8a, k8b], cfg, ['pair'])!,
      'p-north'
    );
    expect(partnerPairRes.error).toBeUndefined();
    expect(partnerPairRes.opponentPenalized).toBeUndefined();
    expect(partnerPairRes.state.players[2].totalPenalty).toBe(0); // Partner = 0 penalty!
  });

  it('penalizes Okey discard by Okey-color penalty (Blue=600) ONLY if next player does NOT take it (0 penalty if taken), and lets opened players return side-taken tiles via Geri Bırak', () => {
    const blueCfg = buildOkeyConfig(makeTile('blue', 6)); // Blue Okey = Blue 7 -> 600 penalty!

    // 1. Player 0 discards real Blue Okey (Blue 7), Player 1 does NOT take it (draws from deck) -> Player 0 pays +600!
    let s1 = startNewRound({ starterIndex: 0 });
    const realOkey = makeTile('blue', 7, 0);
    const r0: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    r0[0] = realOkey;
    r0[1] = makeTile('red', 5);
    s1 = {
      ...s1,
      okeyConfig: blueCfg,
      turnPhase: 'play',
      players: s1.players.map((p, i) => (i === 0 ? { ...p, rack: r0 } : p)),
    };

    const discOkey = discardTile(s1, realOkey.id);
    expect(discOkey.state.pendingOkeyDiscard?.throwerId).toBe('p-south');
    expect(discOkey.state.players[0].totalPenalty).toBe(0); // Not penalized yet!

    // Player 1 draws from center deck instead of taking the Okey -> Player 0 gets +600!
    const deckDraw = drawFromDeck(discOkey.state);
    expect(deckDraw.opponentPenalized).toEqual({ playerName: 'Sen', amount: 600 });
    expect(deckDraw.state.players[0].totalPenalty).toBe(600);
    expect(deckDraw.state.pendingOkeyDiscard).toBeNull();

    // 2. If Player 1 TAKES the discarded Blue Okey from side -> Player 0 gets ZERO penalty!
    const takeOkey = drawFromDiscard(discOkey.state);
    expect(takeOkey.opponentPenalized).toBeUndefined();
    expect(takeOkey.state.players[0].totalPenalty).toBe(0);
    expect(takeOkey.state.pendingOkeyDiscard).toBeNull();

    // 3. If Player 1 returns that Okey via Geri Bırak and THEN draws from deck -> Player 0 STILL gets +600!
    const returnedOkey = cancelDiscardTake(takeOkey.state);
    expect(returnedOkey.state.turnPhase).toBe('draw');
    expect(returnedOkey.state.pendingOkeyDiscard?.throwerId).toBe('p-south');
    const deckAfterReturn = drawFromDeck(returnedOkey.state);
    expect(deckAfterReturn.state.players[0].totalPenalty).toBe(600);

    // 4. Already-opened player takes Blue 11 from side, changes mind and clicks Geri Bırak -> 0 penalty to both!
    let sOpen = startNewRound({ starterIndex: 0 });
    const rOpen: (Tile | null)[] = Array(RACK_SIZE).fill(null);
    rOpen[0] = makeTile('red', 4);
    rOpen[1] = makeTile('black', 5);
    sOpen = {
      ...sOpen,
      okeyConfig: blueCfg,
      turnPhase: 'draw',
      players: sOpen.players.map((p, i) =>
        i === 0 ? { ...p, openedMode: 'melds', rack: rOpen } : p
      ),
      discards: {
        ...sOpen.discards,
        west: [makeTile('blue', 11)],
      },
    };
    const took11Opened = drawFromDiscard(sOpen);
    expect(took11Opened.state.players[3].totalPenalty).toBe(110); // Pre-applied to Selin
    const cancelledOpened = cancelDiscardTake(took11Opened.state);
    expect(cancelledOpened.error).toBeUndefined();
    expect(cancelledOpened.state.turnPhase).toBe('draw');
    expect(cancelledOpened.state.players[0].totalPenalty).toBe(0);
    expect(cancelledOpened.state.players[3].totalPenalty).toBe(0); // Cleanly refunded on Geri Bırak!
    expect(cancelledOpened.state.discards.west[cancelledOpened.state.discards.west.length - 1]?.value).toBe(11);
  });
});
