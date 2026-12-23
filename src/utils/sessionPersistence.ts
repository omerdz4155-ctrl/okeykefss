import { ChatMessage, GameState } from '../engine/types';

export interface PersistedMatchSession {
  roomCode: string;
  playerName: string;
  playerAvatar: string;
  gameState: GameState;
  messages: ChatMessage[];
  savedAt: number;
  disconnected: boolean;
}

const MATCH_PREFIX = 'okey17_active_match_';
const LAST_ACTIVE_KEY = 'okey17_last_active_room';
const LIVE_MATCH_CHANNEL = 'okey17_live_match_channel';

export function saveActiveMatch(session: PersistedMatchSession): void {
  const code = session.roomCode.toUpperCase();
  try {
    localStorage.setItem(`${MATCH_PREFIX}${code}`, JSON.stringify(session));
    localStorage.setItem(LAST_ACTIVE_KEY, code);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveMatch(roomCode: string): PersistedMatchSession | null {
  try {
    const raw = localStorage.getItem(`${MATCH_PREFIX}${roomCode.toUpperCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedMatchSession;
    if (!parsed || !parsed.gameState || !Array.isArray(parsed.gameState.players)) {
      return null;
    }
    // Expire matches older than 4 hours
    if (Date.now() - parsed.savedAt > 4 * 60 * 60 * 1000) {
      clearActiveMatch(roomCode);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loadLastActiveMatch(): PersistedMatchSession | null {
  try {
    const code = localStorage.getItem(LAST_ACTIVE_KEY);
    if (!code) return null;
    return loadActiveMatch(code);
  } catch {
    return null;
  }
}

export function clearActiveMatch(roomCode?: string): void {
  try {
    const code = roomCode?.toUpperCase() ?? localStorage.getItem(LAST_ACTIVE_KEY);
    if (code) {
      localStorage.removeItem(`${MATCH_PREFIX}${code}`);
    }
    if (!roomCode || localStorage.getItem(LAST_ACTIVE_KEY) === code) {
      localStorage.removeItem(LAST_ACTIVE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export type LiveMatchSyncMessage =
  | { type: 'player_disconnected'; roomCode: string; playerName: string }
  | { type: 'player_reconnected'; roomCode: string; playerName: string }
  | { type: 'match_state_sync'; roomCode: string; gameState: GameState };

export function broadcastLiveMatchEvent(msg: LiveMatchSyncMessage): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(LIVE_MATCH_CHANNEL);
      ch.postMessage(msg);
      ch.close();
    }
  } catch {
    // Ignore unsupported environments
  }
}

export function subscribeLiveMatchEvents(
  roomCode: string,
  onEvent: (msg: LiveMatchSyncMessage) => void
): () => void {
  const normalized = roomCode.toUpperCase();
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(LIVE_MATCH_CHANNEL);
      ch.onmessage = (ev) => {
        const data = ev.data as LiveMatchSyncMessage | undefined;
        if (data && data.roomCode?.toUpperCase() === normalized) {
          onEvent(data);
        }
      };
    }
  } catch {
    ch = null;
  }
  return () => {
    ch?.close();
  };
}
