import { getRackTiles, insertTileIntoRack, SEATS } from './gameState';
import { RACK_SIZE } from './tiles';
import { GameState, Player, SeatPosition, Tile } from './types';

function rotateSeatPosition(seat: SeatPosition, viewerSeatIndex: number): SeatPosition {
  const canonicalIdx = SEATS.indexOf(seat);
  if (canonicalIdx === -1) return seat;
  const visualIdx = (canonicalIdx - viewerSeatIndex + 4) % 4;
  return SEATS[visualIdx];
}

/**
 * Rotates a canonical GameState (where seat 0..3 are canonical table seats) into a viewer's
 * perspective where `viewerSeatIndex` ALWAYS sits at index 0 (`south`), their partner sits at
 * index 2 (`north`), next clockwise player sits at index 1 (`east`), and previous player sits at
 * index 3 (`west`).
 *
 * Player `id` and `teamId` remain canonical so `tableMelds.ownerId`, `roundSummary`, and
 * `penaltyEvents` match identically on every client!
 */
export function rotateGameStateForSeat(
  canonical: GameState,
  viewerSeatIndex: number
): GameState {
  const shift = ((viewerSeatIndex % 4) + 4) % 4;
  if (shift === 0) return canonical;

  const rotatedPlayers: Player[] = [0, 1, 2, 3].map((visualIdx) => {
    const canonicalIdx = (visualIdx + shift) % 4;
    const p = canonical.players[canonicalIdx];
    return {
      ...p,
      seat: SEATS[visualIdx],
    };
  });

  const rotatedDiscards: Record<SeatPosition, Tile[]> = {
    south: canonical.discards[SEATS[(0 + shift) % 4]],
    east: canonical.discards[SEATS[(1 + shift) % 4]],
    north: canonical.discards[SEATS[(2 + shift) % 4]],
    west: canonical.discards[SEATS[(3 + shift) % 4]],
  };

  const rotatedCurrentIndex = (canonical.currentPlayerIndex - shift + 4) % 4;

  const rotatedTook = canonical.tookFromDiscard
    ? {
        ...canonical.tookFromDiscard,
        fromSeat: rotateSeatPosition(canonical.tookFromDiscard.fromSeat, shift),
      }
    : null;

  const rotatedLastDiscardedBy = canonical.lastDiscardedBy
    ? rotateSeatPosition(canonical.lastDiscardedBy, shift)
    : null;

  return {
    ...canonical,
    players: rotatedPlayers,
    currentPlayerIndex: rotatedCurrentIndex,
    discards: rotatedDiscards,
    tookFromDiscard: rotatedTook,
    lastDiscardedBy: rotatedLastDiscardedBy,
  };
}

/**
 * Preserves the viewer's custom 32-slot ıstaka arrangement when a new server GameState arrives:
 * - Any tile still in the player's hand stays in its exact local slot.
 * - Any tile removed by opening/layoff/discard is cleared from its slot.
 * - Any newly drawn or swapped tile is cleanly inserted into an isolated empty slot.
 */
export function reconcileLocalRack(
  localRack: (Tile | null)[] | null,
  serverRack: (Tile | null)[]
): (Tile | null)[] {
  if (!localRack || localRack.length !== RACK_SIZE) {
    return [...serverRack];
  }

  const serverTiles = getRackTiles(serverRack);
  const serverById = new Map<string, Tile>();
  for (const t of serverTiles) {
    serverById.set(t.id, t);
  }

  const placedIds = new Set<string>();
  let nextRack: (Tile | null)[] = localRack.map((slotTile) => {
    if (!slotTile) return null;
    const fresh = serverById.get(slotTile.id);
    if (!fresh) return null;
    placedIds.add(fresh.id);
    return fresh;
  });

  // Insert any brand-new tiles from the server (e.g. newly drawn tile or stolen Okey)
  for (const t of serverTiles) {
    if (!placedIds.has(t.id)) {
      nextRack = insertTileIntoRack(nextRack, t);
      placedIds.add(t.id);
    }
  }

  return nextRack;
}

/**
 * Applies a player's locally arranged 32-slot rack onto their canonical seat in `canonical`
 * (verifying exact tile-ID multiset equality so no tile can ever be duplicated or lost).
 */
export function applyLocalRackToCanonical(
  canonical: GameState,
  seatIndex: number,
  localRack: (Tile | null)[] | null
): GameState {
  if (!localRack || localRack.length !== RACK_SIZE) return canonical;
  const target = canonical.players[seatIndex];
  if (!target) return canonical;

  const canonicalIds = getRackTiles(target.rack)
    .map((t) => t.id)
    .sort();
  const localIds = getRackTiles(localRack)
    .map((t) => t.id)
    .sort();

  if (canonicalIds.length !== localIds.length) return canonical;
  for (let i = 0; i < canonicalIds.length; i++) {
    if (canonicalIds[i] !== localIds[i]) return canonical;
  }

  return {
    ...canonical,
    players: canonical.players.map((p, idx) =>
      idx === seatIndex ? { ...p, rack: [...localRack] } : p
    ),
  };
}
