import {
  discardTile,
  drawFromDeck,
  drawFromDiscard,
  getPrevSeat,
  getRackTiles,
  layoffPairToPlayer,
  layoffTileToMeld,
  openMelds,
  openPairs,
  stealGroupOkeyWithBothColors,
} from './gameState';
import {
  findBestMelds,
  findBestPairs,
  formatOpeningValue,
  tryDualGroupOkeySteal,
  tryLayoffTile,
} from './melds';
import { getEffectiveTile, isRealOkey } from './tiles';
import { GameState, Tile } from './types';

export interface BotStepOutcome {
  state: GameState;
  chatLine?: string;
  event?: string;
}

/**
 * Evaluates whether a bot should take the previous player's top discard.
 */
function shouldBotTakeDiscard(state: GameState): boolean {
  const player = state.players[state.currentPlayerIndex];
  const prevSeat = getPrevSeat(player.seat);
  const pile = state.discards[prevSeat];
  if (pile.length === 0) return false;

  const topTile = pile[pile.length - 1];
  const currentHand = getRackTiles(player.rack);
  const withTile = [...currentHand, topTile];

  // If unopened: ONLY take from discard if it allows immediate opening!
  if (player.openedMode === 'none') {
    const bestMelds = findBestMelds(withTile, state.okeyConfig, true);
    if (bestMelds.totalRawSum >= state.currentMeldThresholdRaw) {
      // Make sure the taken tile actually participates in the opening melds
      const usedIds = new Set(
        bestMelds.melds.flatMap((m) => m.tiles.map((mt) => mt.tile.id))
      );
      if (usedIds.has(topTile.id)) return true;
    }

    const bestPairs = findBestPairs(withTile, state.okeyConfig, true);
    const bestPairsRaw = bestPairs.pairs.reduce((s, p) => s + p.rawSum, 0);
    if (
      bestPairs.pairs.length >= state.currentPairsThreshold &&
      bestPairsRaw >= state.currentMeldThresholdRaw
    ) {
      const usedIds = new Set(
        bestPairs.pairs.flatMap((p) => p.tiles.map((mt) => mt.tile.id))
      );
      if (usedIds.has(topTile.id)) return true;
    }
    return false;
  }

  // If already opened in melds: take if it can be immediately laid off or completes a new meld or is real Okey
  if (player.openedMode === 'melds') {
    if (isRealOkey(topTile, state.okeyConfig)) return true;
    for (const tm of state.tableMelds) {
      if (tryLayoffTile(topTile, tm, state.okeyConfig)) return true;
    }
    const before = findBestMelds(currentHand, state.okeyConfig, true);
    const after = findBestMelds(withTile, state.okeyConfig, true);
    if (after.totalPoints > before.totalPoints + 2) return true;
  }

  // If already opened in pairs: take if it completes a new pair
  if (player.openedMode === 'pairs') {
    const before = findBestPairs(currentHand, state.okeyConfig, true);
    const after = findBestPairs(withTile, state.okeyConfig, true);
    if (after.pairs.length > before.pairs.length) return true;
  }

  return false;
}

/**
 * Chooses the best tile to discard from the bot's remaining hand.
 * Preserves real Okeys, active meld tiles, and close near-meld neighbors.
 */
function chooseBotDiscard(state: GameState): Tile {
  const player = state.players[state.currentPlayerIndex];
  const hand = getRackTiles(player.rack);
  if (hand.length === 1) return hand[0];

  const anyOpponentOpened = state.players.some(
    (p, idx) => idx !== state.currentPlayerIndex && p.openedMode !== 'none'
  );

  const effs = hand.map((t) => getEffectiveTile(t, state.okeyConfig));

  // Protect tiles that are already in optimal melds (if unopened)
  const protectedIds = new Set<string>();
  if (player.openedMode === 'none') {
    const bestM = findBestMelds(hand, state.okeyConfig, true);
    for (const m of bestM.melds) {
      for (const mt of m.tiles) protectedIds.add(mt.tile.id);
    }
  } else if (player.openedMode === 'pairs') {
    const bestP = findBestPairs(hand, state.okeyConfig, true);
    for (const p of bestP.pairs) {
      for (const mt of p.tiles) protectedIds.add(mt.tile.id);
    }
  }

  let worstTile = hand[0];
  let lowestKeepScore = Infinity;

  for (let i = 0; i < effs.length; i++) {
    const e = effs[i];
    if (e.isJoker) {
      // Never discard a real Okey unless forced
      continue;
    }

    let keepScore = 0;

    if (protectedIds.has(e.tile.id)) {
      keepScore += 45;
    }

    // Synergy with other tiles in hand
    for (let j = 0; j < effs.length; j++) {
      if (i === j) continue;
      const o = effs[j];
      if (o.isJoker) continue;

      // Same color consecutive neighbors
      if (o.color === e.color) {
        const diff = Math.abs(o.value - e.value);
        if (diff === 1) keepScore += 14;
        else if (diff === 2) keepScore += 6;
        else if (diff === 0) {
          // Exact duplicate (useful for pairs, slightly less for pure runs)
          keepScore += player.openedMode === 'pairs' ? 30 : 5;
        }
      }

      // Same number different color (group synergy)
      if (o.value === e.value && o.color !== e.color) {
        keepScore += 11;
      }
    }

    // If player already opened (or opponents opened), penalize keeping high-value deadwood
    const penaltyWeight =
      player.openedMode !== 'none' ? 1.4 : anyOpponentOpened ? 0.6 : 0.25;
    keepScore -= e.value * penaltyWeight;

    // Slight bonus if tile can almost lay off on a table meld (if already opened)
    if (player.openedMode === 'melds') {
      for (const tm of state.tableMelds) {
        if (tm.type === 'run' && tm.tiles[0].representedColor === e.color) {
          const first = tm.tiles[0].representedValue;
          const last = tm.tiles[tm.tiles.length - 1].representedValue;
          if (Math.abs(e.value - first) <= 2 || Math.abs(e.value - last) <= 2) {
            keepScore += 4;
          }
        }
      }
    }

    if (keepScore < lowestKeepScore) {
      lowestKeepScore = keepScore;
      worstTile = e.tile;
    }
  }

  return worstTile;
}

/**
 * Executes a single visible phase step for the current AI bot
 * (so animations and turns feel natural and readable rather than instantaneous).
 *
 * Step 1 ('draw'): Bot draws from deck or discard pile.
 * Step 2 ('play'): Bot opens melds/pairs (if eligible), lays off tiles onto table melds, and discards.
 */
export function runBotStep(state: GameState): BotStepOutcome {
  if (state.turnPhase === 'round_over') return { state };
  const player = state.players[state.currentPlayerIndex];
  if (player.isHuman && !player.botTakeover) return { state };

  // PHASE 1: DRAW
  if (state.turnPhase === 'draw') {
    if (shouldBotTakeDiscard(state)) {
      const res = drawFromDiscard(state);
      return { state: res.state, event: res.event };
    }
    const res = drawFromDeck(state);
    return { state: res.state, event: res.event };
  }

  // PHASE 2: PLAY (Open -> Layoff -> Discard)
  let current = state;
  let chatLine: string | undefined;
  let lastEvent: string | undefined;

  const activePlayer = () => current.players[current.currentPlayerIndex];

  // 2A. Try to OPEN if unopened
  if (activePlayer().openedMode === 'none') {
    const hand = getRackTiles(activePlayer().rack);
    // Allow using all tiles (to win) OR leaving at least 1 tile to discard
    const bestM = findBestMelds(hand, current.okeyConfig, false);
    if (bestM.totalRawSum >= current.currentMeldThresholdRaw) {
      const res = openMelds(current, bestM.melds);
      if (!res.error) {
        current = res.state;
        lastEvent = res.event;
        if (current.turnPhase === 'round_over') {
          return { state: current, chatLine: 'Tek elde bitirdim! 🎉', event: 'round_over' };
        }
        const scoreStr = formatOpeningValue(bestM.totalRawSum);
        const lines = [
          `${scoreStr} ile açtım! 🔥`,
          `17 barajını ${scoreStr} ile geçtim!`,
          `Sıra sizde 😉`,
        ];
        chatLine = lines[Math.floor(Math.random() * lines.length)];
      }
    } else {
      const bestP = findBestPairs(hand, current.okeyConfig, false);
      const bestPRaw = bestP.pairs.reduce((s, p) => s + p.rawSum, 0);
      if (
        bestP.pairs.length >= current.currentPairsThreshold &&
        bestPRaw >= current.currentMeldThresholdRaw
      ) {
        const res = openPairs(current, bestP.pairs);
        if (!res.error) {
          current = res.state;
          lastEvent = res.event;
          if (current.turnPhase === 'round_over') {
            return { state: current, chatLine: 'Çiftle bitirdim! (2× Biter!) ✨', event: 'round_over' };
          }
          chatLine = `${bestP.pairs.length} çift (${formatOpeningValue(bestPRaw)}) ile açtım, dikkatli olun! 👀`;
        }
      }
    }
  }

  // 2B. If already opened in MELDS: open additional valid melds (and optionally lay off pairs onto a pair-opener!)
  if (activePlayer().openedMode === 'melds' && current.turnPhase === 'play') {
    const hand = getRackTiles(activePlayer().rack);
    const extraMelds = findBestMelds(hand, current.okeyConfig, false);
    if (extraMelds.melds.length > 0) {
      const res = openMelds(current, extraMelds.melds);
      if (!res.error) {
        current = res.state;
        lastEvent = res.event;
        if (current.turnPhase === 'round_over') {
          return { state: current, chatLine: 'El bitti, tebrikler herkese! 🏆', event: 'round_over' };
        }
      }
    }

    // If another player opened pairs, bot (in melds mode) can lay off pairs onto them (preferring opponent first!)
    const pairOpeners = current.players
      .filter((p) => p.id !== activePlayer().id && p.openedMode === 'pairs')
      .sort((a, b) => {
        const aIsOpp = !(current.settings.gameMode === 'team' && a.teamId === activePlayer().teamId);
        const bIsOpp = !(current.settings.gameMode === 'team' && b.teamId === activePlayer().teamId);
        return Number(bIsOpp) - Number(aIsOpp);
      });
    if (pairOpeners.length > 0 && current.turnPhase === 'play') {
      const remHand = getRackTiles(activePlayer().rack);
      const availPairs = findBestPairs(remHand, current.okeyConfig, false);
      for (const pair of availPairs.pairs) {
        if (current.turnPhase !== 'play') break;
        const res = layoffPairToPlayer(current, pair, pairOpeners[0].id);
        if (!res.error) {
          current = res.state;
          lastEvent = res.event;
          if (current.turnPhase === 'round_over') {
            return { state: current, chatLine: 'Çift işleyip bitirdim! 🏆', event: 'round_over' };
          }
        }
      }
    }
  }

  // 2C. If already opened in PAIRS: drop any additional pairs onto own front
  if (activePlayer().openedMode === 'pairs' && current.turnPhase === 'play') {
    const hand = getRackTiles(activePlayer().rack);
    const extraPairs = findBestPairs(hand, current.okeyConfig, false);
    if (extraPairs.pairs.length > 0) {
      const res = openPairs(current, extraPairs.pairs);
      if (!res.error) {
        current = res.state;
        lastEvent = res.event;
        if (current.turnPhase === 'round_over') {
          return { state: current, chatLine: 'Çiftlerle bitirdim! 🎉', event: 'round_over' };
        }
      }
    }
  }

  // 2D. Normal İşleme: BOTH 'melds' AND 'pairs' openers can lay off normal tiles onto table runs/groups & steal Okeys!
  if (activePlayer().openedMode !== 'none' && current.turnPhase === 'play') {
    let madeProgress = true;
    let safety = 0;
    while (madeProgress && safety < 20 && current.turnPhase === 'play') {
      madeProgress = false;
      safety++;
      const remaining = getRackTiles(activePlayer().rack);

      for (const tm of current.tableMelds) {
        if (tryDualGroupOkeySteal(remaining, tm, current.okeyConfig)) {
          const res = stealGroupOkeyWithBothColors(current, tm.id);
          if (!res.error) {
            current = res.state;
            lastEvent = res.event;
            madeProgress = true;
            chatLine = '2 taşla yerden OKEY aldım! 😎';
            if (current.turnPhase === 'round_over') {
              return {
                state: current,
                chatLine: 'Taşları işleyip bitirdim! 🏆',
                event: 'round_over',
              };
            }
            break;
          }
        }
      }
      if (madeProgress) continue;

      const ordered = [...remaining].sort(
        (a, b) =>
          Number(isRealOkey(a, current.okeyConfig)) -
          Number(isRealOkey(b, current.okeyConfig))
      );

      for (const tile of ordered) {
        for (const tm of current.tableMelds) {
          const tmOwner = current.players.find((p) => p.id === tm.ownerId);
          const isOpp =
            tm.ownerId !== activePlayer().id &&
            !(current.settings.gameMode === 'team' && tmOwner && tmOwner.teamId === activePlayer().teamId);
          if (
            isOpp &&
            tm.type === 'run' &&
            (current.turnLayoffCounts[tm.id] ?? 0) >= 2
          ) {
            continue;
          }
          const check = tryLayoffTile(tile, tm, current.okeyConfig);
          if (check) {
            const res = layoffTileToMeld(current, tile.id, tm.id);
            if (!res.error) {
              current = res.state;
              lastEvent = res.event;
              madeProgress = true;
              if (res.event === 'okey_swap') {
                chatLine = 'Yerden OKEY aldım! 😎';
              }
              if (current.turnPhase === 'round_over') {
                return {
                  state: current,
                  chatLine: 'Taşları işleyip bitirdim! 🏆',
                  event: 'round_over',
                };
              }
              break;
            }
          }
        }
        if (madeProgress) break;
      }
    }
  }

  // 2D. Discard best tile to end turn
  if (current.turnPhase === 'play') {
    const toDiscard = chooseBotDiscard(current);
    const discRes = discardTile(current, toDiscard.id);
    if (!discRes.error) {
      current = discRes.state;
      lastEvent = discRes.event;
      if (current.turnPhase === 'round_over' && current.roundSummary?.winnerId === player.id) {
        chatLine = current.roundSummary.finishedWithOkey
          ? 'OKEYLE BİTİRDİM!! 🏆🔥'
          : 'El bitti! İyi oyundu 👏';
      }
    }
  }

  return { state: current, chatLine, event: lastEvent };
}
