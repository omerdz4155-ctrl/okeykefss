import {
  get,
  onDisconnect,
  onValue,
  push,
  ref,
  runTransaction,
  serverTimestamp,
  set,
  Unsubscribe,
} from 'firebase/database';
import { ChatMessage, GameMode, GameState } from '../engine/types';
import {
  loadWaitingRoom,
  saveAndBroadcastRoom,
  subscribeWaitingRoom,
  WaitingRoomState,
  WaitingSeatPlayer,
} from '../utils/roomSync';
import { getRealtimeDb, isFirebaseConfigured } from './firebase';

export interface OnlineMatchSnapshot {
  roomCode: string;
  version: number;
  gameState: GameState;
  seatUids: (string | null)[];
  seatKinds: ('human' | 'bot')[];
  updatedAt: number;
  updatedBy: string;
}

export interface SeatPresenceInfo {
  uid: string;
  name: string;
  online: boolean;
  updatedAt: number;
}

export type PresenceMap = Record<number, SeatPresenceInfo>;

export interface JoinOnlineResult {
  status: 'waiting' | 'active_match' | 'not_found' | 'full' | 'error';
  seatIndex?: number;
  waitingRoom?: WaitingRoomState;
  matchSnapshot?: OnlineMatchSnapshot;
  error?: string;
}

const LOCAL_MATCH_PREFIX = 'okey17_local_mp_match_';
const LOCAL_CHAT_PREFIX = 'okey17_local_mp_chat_';
const LOCAL_MP_CHANNEL = 'okey17_local_mp_sync';

function postLocalMpMessage(payload: unknown): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(LOCAL_MP_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore unsupported environments
  }
}

function loadLocalMpMatch(roomCode: string): OnlineMatchSnapshot | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_MATCH_PREFIX}${roomCode.toUpperCase()}`);
    if (!raw) return null;
    return JSON.parse(raw) as OnlineMatchSnapshot;
  } catch {
    return null;
  }
}

function saveLocalMpMatch(snap: OnlineMatchSnapshot): void {
  try {
    localStorage.setItem(
      `${LOCAL_MATCH_PREFIX}${snap.roomCode.toUpperCase()}`,
      JSON.stringify(snap)
    );
  } catch {
    // Ignore quota errors
  }
  postLocalMpMessage({ type: 'match_update', snapshot: snap });
}

export function isOnlineMultiplayerEnabled(): boolean {
  return isFirebaseConfigured() && getRealtimeDb() !== null;
}

function normalizeSeatsFromDb(rawSeats: unknown): (WaitingSeatPlayer | null)[] {
  const result: (WaitingSeatPlayer | null)[] = [null, null, null, null];
  if (!rawSeats || typeof rawSeats !== 'object') return result;
  const record = rawSeats as Record<string, WaitingSeatPlayer | null | undefined>;
  for (let i = 0; i < 4; i++) {
    const item = record[String(i)] ?? (Array.isArray(rawSeats) ? rawSeats[i] : null);
    result[i] = item && typeof item === 'object' ? item : null;
  }
  return result;
}

function seatsToDbMap(
  seats: (WaitingSeatPlayer | null)[]
): Record<string, WaitingSeatPlayer | null> {
  return {
    '0': seats[0] ?? null,
    '1': seats[1] ?? null,
    '2': seats[2] ?? null,
    '3': seats[3] ?? null,
  };
}

function normalizeArray4<T>(raw: unknown, fallback: T): T[] {
  const out: T[] = [fallback, fallback, fallback, fallback];
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, T | undefined>;
  for (let i = 0; i < 4; i++) {
    const val = rec[String(i)] ?? (Array.isArray(raw) ? raw[i] : undefined);
    if (val !== undefined) out[i] = val;
  }
  return out;
}

function parseMatchSnapshot(
  roomCode: string,
  val: Record<string, unknown> | null
): OnlineMatchSnapshot | null {
  if (!val || typeof val.stateJson !== 'string') return null;
  try {
    const parsedState = JSON.parse(val.stateJson) as GameState;
    if (!parsedState || !Array.isArray(parsedState.players)) return null;
    return {
      roomCode: roomCode.toUpperCase(),
      version: typeof val.version === 'number' ? val.version : 1,
      gameState: parsedState,
      seatUids: normalizeArray4<string | null>(val.seatUids, null),
      seatKinds: normalizeArray4<'human' | 'bot'>(val.seatKinds, 'bot'),
      updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
      updatedBy: typeof val.updatedBy === 'string' ? val.updatedBy : '',
    };
  } catch {
    return null;
  }
}

/**
 * Creates a brand-new Waiting Room in Firebase Realtime Database (or local sync fallback).
 */
export async function createOnlineWaitingRoom(params: {
  roomCode: string;
  gameMode: GameMode;
  host: WaitingSeatPlayer;
}): Promise<WaitingRoomState> {
  const code = params.roomCode.toUpperCase();
  const room: WaitingRoomState = {
    roomCode: code,
    gameMode: params.gameMode,
    seats: [{ ...params.host, isHost: true, ready: true }, null, null, null],
    started: false,
    updatedAt: Date.now(),
  };

  const db = getRealtimeDb();
  if (!db) {
    try {
      localStorage.removeItem(`${LOCAL_MATCH_PREFIX}${code}`);
      localStorage.removeItem(`${LOCAL_CHAT_PREFIX}${code}`);
    } catch {
      // Ignore storage errors
    }
    saveAndBroadcastRoom(room);
    return room;
  }

  // Clear any stale room data under this code and write fresh waiting room
  await set(ref(db, `rooms/${code}`), {
    waiting: {
      roomCode: code,
      gameMode: room.gameMode,
      hostUid: params.host.id,
      seats: seatsToDbMap(room.seats),
      started: false,
      updatedAt: room.updatedAt,
    },
    match: null,
    presence: {
      '0': {
        uid: params.host.id,
        name: params.host.name,
        online: true,
        updatedAt: room.updatedAt,
      },
    },
    chat: null,
  });

  return room;
}

/**
 * Joins an existing room by code:
 * - If the match is ALREADY active and this client (by UID or disconnected username) owns a seat -> instant RECONNECT!
 * - If the room is in Waiting phase -> atomically claims the first open seat!
 */
export async function joinOnlineRoomByCode(params: {
  roomCode: string;
  player: WaitingSeatPlayer;
  fallbackGameMode: GameMode;
}): Promise<JoinOnlineResult> {
  const code = params.roomCode.toUpperCase();
  const db = getRealtimeDb();

  if (!db) {
    // Local / Multi-tab fallback: check if an active multi-tab match already exists for reconnect!
    const activeLocalSnap = loadLocalMpMatch(code);
    if (activeLocalSnap) {
      let seatIdx = activeLocalSnap.seatUids.findIndex((uid) => uid === params.player.id);
      if (seatIdx === -1) {
        const cleanName = params.player.name.trim().toLowerCase();
        seatIdx = activeLocalSnap.gameState.players.findIndex(
          (p, idx) =>
            activeLocalSnap.seatKinds[idx] === 'human' &&
            Boolean(p.disconnected || p.botTakeover) &&
            p.name.trim().toLowerCase() === cleanName
        );
      }
      if (seatIdx !== -1) {
        return {
          status: 'active_match',
          seatIndex: seatIdx,
          matchSnapshot: activeLocalSnap,
        };
      }
    }

    const existing = loadWaitingRoom(code);
    if (!existing) {
      return {
        status: 'not_found',
        error: `#${code} kodlu oda bu tarayıcıda bulunamadı. Farklı cihazdan bağlanıyorsan Firebase (.env) ayarlı olmalıdır!`,
      };
    }
    const alreadyIdx = existing.seats.findIndex((s) => s?.id === params.player.id);
    if (alreadyIdx !== -1) {
      const nextSeats = [...existing.seats];
      nextSeats[alreadyIdx] = {
        ...nextSeats[alreadyIdx]!,
        name: params.player.name,
        avatar: params.player.avatar,
        ready: true,
      };
      const updated: WaitingRoomState = {
        ...existing,
        seats: nextSeats,
        updatedAt: Date.now(),
      };
      saveAndBroadcastRoom(updated);
      return { status: 'waiting', seatIndex: alreadyIdx, waitingRoom: updated };
    }
    const emptyIdx = existing.seats.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      return { status: 'full', error: `#${code} odası şu an dolu (4/4)!` };
    }
    const nextSeats = [...existing.seats];
    nextSeats[emptyIdx] = {
      ...params.player,
      kind: 'friend',
      isHost: false,
      ready: true,
    };
    const updated: WaitingRoomState = {
      ...existing,
      seats: nextSeats,
      updatedAt: Date.now(),
    };
    saveAndBroadcastRoom(updated);
    return { status: 'waiting', seatIndex: emptyIdx, waitingRoom: updated };
  }

  try {
    const roomSnap = await get(ref(db, `rooms/${code}`));
    if (!roomSnap.exists()) {
      return {
        status: 'not_found',
        error: `#${code} kodlu aktif bir oda bulunamadı. Kodu kontrol et veya yeni oda kur!`,
      };
    }

    const roomVal = roomSnap.val() as Record<string, unknown>;
    const matchSnap = parseMatchSnapshot(
      code,
      (roomVal.match as Record<string, unknown> | null) ?? null
    );

    // 1. Check if the match is ALREADY running -> allow seamless RECONNECT by UID or disconnected player name!
    if (matchSnap) {
      let seatIdx = matchSnap.seatUids.findIndex((uid) => uid === params.player.id);
      if (seatIdx === -1) {
        // Fallback: match by username on a disconnected human seat (e.g. opened from another browser/incognito)
        const cleanName = params.player.name.trim().toLowerCase();
        seatIdx = matchSnap.gameState.players.findIndex(
          (p, idx) =>
            matchSnap.seatKinds[idx] === 'human' &&
            Boolean(p.disconnected || p.botTakeover) &&
            p.name.trim().toLowerCase() === cleanName
        );
      }

      if (seatIdx !== -1) {
        return {
          status: 'active_match',
          seatIndex: seatIdx,
          matchSnapshot: matchSnap,
        };
      }

      return {
        status: 'full',
        error: `#${code} odasında oyun zaten başlamış ve tüm koltuklar dolu.`,
      };
    }

    // 2. Room is in Waiting phase -> read current seats and atomically claim an empty seat!
    const waitingSnap = await get(ref(db, `rooms/${code}/waiting`));
    if (!waitingSnap.exists()) {
      return {
        status: 'not_found',
        error: `#${code} kodlu bekleme odası bulunamadı.`,
      };
    }

    const waitingVal = waitingSnap.val() as Record<string, unknown>;
    const currentSeats = normalizeSeatsFromDb(waitingVal.seats);

    // Check if already seated in this room
    let assignedSeat = currentSeats.findIndex((s) => s?.id === params.player.id);
    const guestRecord: WaitingSeatPlayer = {
      ...params.player,
      kind: 'friend',
      isHost: assignedSeat !== -1 ? Boolean(currentSeats[assignedSeat]?.isHost) : false,
      ready: true,
    };

    if (assignedSeat !== -1) {
      await set(ref(db, `rooms/${code}/waiting/seats/${assignedSeat}`), guestRecord);
    } else {
      // Try claiming the first open seat atomically so two friends joining simultaneously never collide
      for (let i = 0; i < 4; i++) {
        if (currentSeats[i] !== null) continue;
        const claimTx = await runTransaction(
          ref(db, `rooms/${code}/waiting/seats/${i}`),
          (cur) => {
            if (cur !== null && cur !== undefined) {
              return; // Seat already claimed by someone else, abort and try next
            }
            return guestRecord;
          },
          { applyLocally: false }
        );
        if (claimTx.committed) {
          assignedSeat = i;
          break;
        }
      }
    }

    if (assignedSeat === -1) {
      return { status: 'full', error: `#${code} odası şu an dolu (4/4)!` };
    }

    // Touch server timestamp & presence so host's onValue listener fires immediately!
    await set(ref(db, `rooms/${code}/waiting/updatedAt`), serverTimestamp());
    await set(ref(db, `rooms/${code}/presence/${assignedSeat}`), {
      uid: params.player.id,
      name: params.player.name,
      online: true,
      updatedAt: Date.now(),
    });

    const refreshedSnap = await get(ref(db, `rooms/${code}/waiting`));
    const val = refreshedSnap.val() as Record<string, unknown> | null;
    if (!val) {
      return { status: 'error', error: 'Odaya bağlanırken bir hata oluştu.' };
    }

    const waitingRoom: WaitingRoomState = {
      roomCode: code,
      gameMode: val.gameMode === 'solo' ? 'solo' : 'team',
      seats: normalizeSeatsFromDb(val.seats),
      started: Boolean(val.started),
      updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
    };

    return {
      status: 'waiting',
      seatIndex: assignedSeat,
      waitingRoom,
    };
  } catch (err) {
    console.error('[17 Açar] Odaya katılma hatası:', err);
    return {
      status: 'error',
      error: 'Firebase bağlantı hatası! İnternet bağlantını ve kuralları kontrol et.',
    };
  }
}

/**
 * Saves Waiting Room changes (drag-and-drop team swap, mode toggle, add/remove bot or friend) to Firebase or local sync.
 */
export async function updateOnlineWaitingRoom(
  roomState: WaitingRoomState
): Promise<void> {
  const code = roomState.roomCode.toUpperCase();
  const db = getRealtimeDb();
  if (!db) {
    saveAndBroadcastRoom(roomState);
    return;
  }

  await set(ref(db, `rooms/${code}/waiting`), {
    roomCode: code,
    gameMode: roomState.gameMode,
    seats: seatsToDbMap(roomState.seats),
    started: roomState.started,
    updatedAt: roomState.updatedAt,
  });
}

/**
 * Subscribes to live Waiting Room updates (friends joining, drag-and-drop seat swaps, game start).
 */
export function subscribeOnlineWaitingRoom(
  roomCode: string,
  onUpdate: (room: WaitingRoomState) => void
): () => void {
  const code = roomCode.toUpperCase();
  const db = getRealtimeDb();
  if (!db) {
    return subscribeWaitingRoom(code, onUpdate);
  }

  const unsub: Unsubscribe = onValue(ref(db, `rooms/${code}/waiting`), (snap) => {
    const val = snap.val();
    if (!val) return;
    onUpdate({
      roomCode: code,
      gameMode: val.gameMode === 'solo' ? 'solo' : 'team',
      seats: normalizeSeatsFromDb(val.seats),
      started: Boolean(val.started),
      updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
    });
  });

  return () => unsub();
}

/**
 * Publishes the initial canonical GameState when the host starts the match in Firebase.
 */
export async function publishOnlineMatchStart(params: {
  roomCode: string;
  initialState: GameState;
  seatUids: (string | null)[];
  seatKinds: ('human' | 'bot')[];
  hostUid: string;
}): Promise<OnlineMatchSnapshot> {
  const code = params.roomCode.toUpperCase();
  const now = Date.now();
  const snapshot: OnlineMatchSnapshot = {
    roomCode: code,
    version: 1,
    gameState: params.initialState,
    seatUids: params.seatUids,
    seatKinds: params.seatKinds,
    updatedAt: now,
    updatedBy: params.hostUid,
  };

  const db = getRealtimeDb();
  if (!db) {
    saveLocalMpMatch(snapshot);
    return snapshot;
  }

  await set(ref(db, `rooms/${code}/match`), {
    version: 1,
    stateJson: JSON.stringify(params.initialState),
    seatUids: {
      '0': params.seatUids[0] ?? null,
      '1': params.seatUids[1] ?? null,
      '2': params.seatUids[2] ?? null,
      '3': params.seatUids[3] ?? null,
    },
    seatKinds: {
      '0': params.seatKinds[0] ?? 'bot',
      '1': params.seatKinds[1] ?? 'bot',
      '2': params.seatKinds[2] ?? 'bot',
      '3': params.seatKinds[3] ?? 'bot',
    },
    updatedAt: now,
    updatedBy: params.hostUid,
  });

  return snapshot;
}

/**
 * Atomically commits a new canonical GameState using a monotonic version counter
 * so concurrent actions never overwrite each other.
 */
export async function commitOnlineMatchState(params: {
  roomCode: string;
  nextState: GameState;
  expectedVersion: number;
  actorUid: string;
}): Promise<{ committed: boolean; newVersion: number }> {
  const code = params.roomCode.toUpperCase();
  const db = getRealtimeDb();
  if (!db) {
    const cur = loadLocalMpMatch(code);
    const nextVer = (cur?.version ?? params.expectedVersion) + 1;
    if (cur) {
      saveLocalMpMatch({
        ...cur,
        version: nextVer,
        gameState: params.nextState,
        updatedAt: Date.now(),
        updatedBy: params.actorUid,
      });
    }
    return { committed: true, newVersion: nextVer };
  }

  const nextVersion = params.expectedVersion + 1;
  const result = await runTransaction(
    ref(db, `rooms/${code}/match`),
    (current) => {
      if (!current) return current;
      const curVer = typeof current.version === 'number' ? current.version : 0;
      if (curVer !== params.expectedVersion) {
        // Stale state — abort safely so we don't clobber a newer move!
        return;
      }
      return {
        ...current,
        version: nextVersion,
        stateJson: JSON.stringify(params.nextState),
        updatedAt: Date.now(),
        updatedBy: params.actorUid,
      };
    },
    { applyLocally: false }
  );

  return { committed: result.committed, newVersion: nextVersion };
}

/**
 * Subscribes to live canonical match state updates in Firebase RTDB (or BroadcastChannel fallback).
 */
export function subscribeOnlineMatch(
  roomCode: string,
  onSnapshot: (snap: OnlineMatchSnapshot) => void
): () => void {
  const code = roomCode.toUpperCase();
  const db = getRealtimeDb();
  if (!db) {
    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel(LOCAL_MP_CHANNEL);
        ch.onmessage = (ev) => {
          if (
            ev.data?.type === 'match_update' &&
            ev.data?.snapshot?.roomCode?.toUpperCase() === code
          ) {
            onSnapshot(ev.data.snapshot as OnlineMatchSnapshot);
          }
        };
      }
    } catch {
      ch = null;
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === `${LOCAL_MATCH_PREFIX}${code}` && ev.newValue) {
        try {
          onSnapshot(JSON.parse(ev.newValue) as OnlineMatchSnapshot);
        } catch {
          // Ignore malformed
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      ch?.close();
    };
  }

  const unsub = onValue(ref(db, `rooms/${code}/match`), (snap) => {
    const parsed = parseMatchSnapshot(code, snap.val() as Record<string, unknown> | null);
    if (parsed) onSnapshot(parsed);
  });

  return () => unsub();
}

/**
 * Attaches real Firebase RTDB `onDisconnect()` presence for a player's seat!
 * If the player closes the tab, locks their phone, or loses internet, Firebase servers
 * automatically flip `online: false` so an AI Bot immediately takes over without interrupting the match.
 */
export function attachOnlineSeatPresence(params: {
  roomCode: string;
  seatIndex: number;
  uid: string;
  name: string;
}): () => void {
  const db = getRealtimeDb();
  if (!db) return () => {};

  const code = params.roomCode.toUpperCase();
  const seatPresRef = ref(db, `rooms/${code}/presence/${params.seatIndex}`);
  const connectedRef = ref(db, '.info/connected');

  const unsub = onValue(connectedRef, (snap) => {
    if (snap.val() !== true) return;

    const offlinePayload: SeatPresenceInfo = {
      uid: params.uid,
      name: params.name,
      online: false,
      updatedAt: Date.now(),
    };
    const onlinePayload: SeatPresenceInfo = {
      uid: params.uid,
      name: params.name,
      online: true,
      updatedAt: Date.now(),
    };

    onDisconnect(seatPresRef)
      .set(offlinePayload)
      .then(() => set(seatPresRef, onlinePayload))
      .catch(() => {});
  });

  return () => {
    unsub();
    set(seatPresRef, {
      uid: params.uid,
      name: params.name,
      online: false,
      updatedAt: Date.now(),
    }).catch(() => {});
  };
}

/**
 * Subscribes to all 4 seats' live online/offline presence in the room.
 */
export function subscribeOnlinePresence(
  roomCode: string,
  onChange: (presence: PresenceMap) => void
): () => void {
  const db = getRealtimeDb();
  if (!db) return () => {};

  const code = roomCode.toUpperCase();
  const unsub = onValue(ref(db, `rooms/${code}/presence`), (snap) => {
    const val = snap.val() as Record<string, SeatPresenceInfo> | null;
    const map: PresenceMap = {};
    if (val && typeof val === 'object') {
      for (const k of Object.keys(val)) {
        const idx = Number(k);
        if (!Number.isNaN(idx) && val[k]) {
          map[idx] = val[k];
        }
      }
    }
    onChange(map);
  });

  return () => unsub();
}

/**
 * Sends a real-time chat message to all players in the room.
 */
export async function sendOnlineChat(
  roomCode: string,
  message: ChatMessage
): Promise<void> {
  const code = roomCode.toUpperCase();
  const db = getRealtimeDb();
  if (!db) {
    try {
      const raw = localStorage.getItem(`${LOCAL_CHAT_PREFIX}${code}`);
      const list: ChatMessage[] = raw ? JSON.parse(raw) : [];
      const next = [...list.slice(-59), message];
      localStorage.setItem(`${LOCAL_CHAT_PREFIX}${code}`, JSON.stringify(next));
      postLocalMpMessage({ type: 'chat_update', roomCode: code, messages: next });
    } catch {
      // Ignore storage errors
    }
    return;
  }
  await push(ref(db, `rooms/${code}/chat`), message);
}

/**
 * Subscribes to the room's real-time chat stream.
 */
export function subscribeOnlineChat(
  roomCode: string,
  onMessages: (messages: ChatMessage[]) => void
): () => void {
  const code = roomCode.toUpperCase();
  const db = getRealtimeDb();
  if (!db) {
    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel(LOCAL_MP_CHANNEL);
        ch.onmessage = (ev) => {
          if (
            ev.data?.type === 'chat_update' &&
            ev.data?.roomCode?.toUpperCase() === code &&
            Array.isArray(ev.data.messages)
          ) {
            onMessages(ev.data.messages as ChatMessage[]);
          }
        };
      }
    } catch {
      ch = null;
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === `${LOCAL_CHAT_PREFIX}${code}` && ev.newValue) {
        try {
          onMessages(JSON.parse(ev.newValue) as ChatMessage[]);
        } catch {
          // Ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      ch?.close();
    };
  }
  const unsub = onValue(ref(db, `rooms/${code}/chat`), (snap) => {
    const val = snap.val() as Record<string, ChatMessage> | null;
    if (!val) return;
    const list = Object.values(val).slice(-60);
    onMessages(list);
  });
  return () => unsub();
}

/**
 * Checks if a room already exists in Firebase or local multi-tab storage.
 */
export async function fetchOnlineMatchSnapshot(
  roomCode: string
): Promise<OnlineMatchSnapshot | null> {
  const code = roomCode.toUpperCase();
  const db = getRealtimeDb();
  if (!db) return loadLocalMpMatch(code);
  try {
    const snap = await get(ref(db, `rooms/${code}/match`));
    return parseMatchSnapshot(code, snap.val() as Record<string, unknown> | null);
  } catch {
    return null;
  }
}
