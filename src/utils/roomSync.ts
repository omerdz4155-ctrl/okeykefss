import { SeatProfileInput } from '../engine/gameState';
import { GameMode } from '../engine/types';

export interface WaitingSeatPlayer {
  id: string;
  name: string;
  avatar: string;
  kind: 'self' | 'friend' | 'bot';
  isHost?: boolean;
  ready: boolean;
}

export interface WaitingRoomState {
  roomCode: string;
  gameMode: GameMode;
  /** 4 table seats: [0=South(Takım A), 1=East(Takım B), 2=North(Takım A), 3=West(Takım B)] */
  seats: (WaitingSeatPlayer | null)[];
  started: boolean;
  updatedAt: number;
}

const ROOM_STORAGE_PREFIX = 'okey17_waiting_room_';
const CHANNEL_NAME = 'okey17_waiting_room_channel';

export const DEFAULT_BOT_POOL: { name: string; avatar: string }[] = [
  { name: 'Kerem', avatar: '🔥' },
  { name: 'Ece', avatar: '💎' },
  { name: 'Selin', avatar: '✨' },
  { name: 'Mert', avatar: '⚡' },
  { name: 'Deniz', avatar: '🎯' },
];

export const SAMPLE_FRIEND_POOL: { name: string; avatar: string }[] = [
  { name: 'Ahmet', avatar: '🦁' },
  { name: 'Zeynep', avatar: '🌟' },
  { name: 'Burak', avatar: '🃏' },
  { name: 'Elif', avatar: '💎' },
  { name: 'Emre', avatar: '🔥' },
  { name: 'Ceren', avatar: '🎯' },
];

export function loadWaitingRoom(roomCode: string): WaitingRoomState | null {
  try {
    const raw = localStorage.getItem(`${ROOM_STORAGE_PREFIX}${roomCode.toUpperCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WaitingRoomState;
    if (!parsed || !Array.isArray(parsed.seats) || parsed.seats.length !== 4) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveAndBroadcastRoom(state: WaitingRoomState): void {
  const key = `${ROOM_STORAGE_PREFIX}${state.roomCode.toUpperCase()}`;
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore quota issues
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'room_update', room: state });
      ch.close();
    }
  } catch {
    // Ignore unsupported environments
  }
}

export function subscribeWaitingRoom(
  roomCode: string,
  onUpdate: (room: WaitingRoomState) => void
): () => void {
  const normalized = roomCode.toUpperCase();
  const key = `${ROOM_STORAGE_PREFIX}${normalized}`;

  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (ev) => {
        if (
          ev.data?.type === 'room_update' &&
          ev.data?.room?.roomCode?.toUpperCase() === normalized
        ) {
          onUpdate(ev.data.room as WaitingRoomState);
        }
      };
    }
  } catch {
    ch = null;
  }

  const handleStorage = (ev: StorageEvent) => {
    if (ev.key === key && ev.newValue) {
      try {
        const parsed = JSON.parse(ev.newValue) as WaitingRoomState;
        if (parsed && Array.isArray(parsed.seats)) {
          onUpdate(parsed);
        }
      } catch {
        // Ignore malformed
      }
    }
  };

  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener('storage', handleStorage);
    ch?.close();
  };
}

/**
 * Fill any remaining empty seats with bots and rotate table perspective so that
 * the local player (`selfId`) sits at index 0 (south), their teammate sits at index 2 (north),
 * and the opposing team sits at index 1 (east) & index 3 (west).
 */
export function buildOrderedSeatProfiles(
  seats: (WaitingSeatPlayer | null)[],
  selfId: string
): SeatProfileInput[] {
  const usedNames = new Set(
    seats.filter((s): s is WaitingSeatPlayer => s !== null).map((s) => s.name)
  );
  const availableBots = DEFAULT_BOT_POOL.filter((b) => !usedNames.has(b.name));
  let botIdx = 0;

  const filled: WaitingSeatPlayer[] = seats.map((s, idx) => {
    if (s) return s;
    const bot = availableBots[botIdx++] ?? {
      name: `Bot ${idx + 1}`,
      avatar: '🤖',
    };
    return {
      id: `bot-auto-${idx}`,
      name: bot.name,
      avatar: bot.avatar,
      kind: 'bot',
      ready: true,
    };
  });

  const selfIdx = filled.findIndex((p) => p.id === selfId);
  const rotation = selfIdx >= 0 ? selfIdx : 0;

  // Rotate clockwise so self is at index 0 (south) and their opposite teammate stays at index 2 (north)
  const rotated = [0, 1, 2, 3].map((offset) => filled[(rotation + offset) % 4]);

  return rotated.map((p) => ({
    name: p.name,
    avatar: p.avatar,
  }));
}
