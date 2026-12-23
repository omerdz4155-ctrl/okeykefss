import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { ChatPanel } from './components/ChatPanel';
import { CustomizationDrawer } from './components/CustomizationDrawer';
import { FloatingChatBubble, GameTable } from './components/GameTable';
import {
  generateRoomCode,
  LobbyScreen,
  RoomSessionInfo,
} from './components/LobbyScreen';
import { PlayerRack } from './components/PlayerRack';
import { RoundSummaryModal } from './components/RoundSummaryModal';
import { RulesModal } from './components/RulesModal';
import { MiniScoreboardWidget, ScoreboardModal } from './components/ScoreboardPanel';
import { TopBar } from './components/TopBar';
import { StartOnlineGamePayload, WaitingRoom } from './components/WaitingRoom';
import { runBotStep } from './engine/bot';
import {
  autoLayoffAllPlayableTiles,
  autoTimeoutTurn,
  cancelDiscardTake,
  DEFAULT_SETTINGS,
  discardTile,
  drawFromDeck,
  drawFromDiscard,
  layoffPairToPlayer,
  layoffTileToMeld,
  moveRackTile,
  openMelds,
  openPairs,
  replacePlayerRack,
  SeatProfileInput,
  setPlayerConnectionState,
  startNewRound,
} from './engine/gameState';
import { sortRackByPairs, sortRackByRuns } from './engine/melds';
import {
  applyLocalRackToCanonical,
  reconcileLocalRack,
  rotateGameStateForSeat,
} from './engine/perspective';
import {
  ChatMessage,
  GameSettings,
  GameState,
  Tile,
  ValidatedMeld,
} from './engine/types';
import { getOrCreateClientUid } from './online/firebase';
import {
  attachOnlineSeatPresence,
  commitOnlineMatchState,
  isOnlineMultiplayerEnabled,
  joinOnlineRoomByCode,
  OnlineMatchSnapshot,
  PresenceMap,
  sendOnlineChat,
  subscribeOnlineChat,
  subscribeOnlineMatch,
  subscribeOnlinePresence,
} from './online/multiplayerService';
import {
  RACK_STYLES,
  RackStyleId,
  TABLE_THEMES,
  TableThemeId,
} from './themes/presets';
import { WaitingRoomState } from './utils/roomSync';
import {
  broadcastLiveMatchEvent,
  clearActiveMatch,
  loadActiveMatch,
  loadLastActiveMatch,
  PersistedMatchSession,
  saveActiveMatch,
  subscribeLiveMatchEvents,
} from './utils/sessionPersistence';

const TURN_TIME_LIMIT_MS = 60_000;

function getTimeStr(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const App: React.FC = () => {
  const [tableThemeId, setTableThemeId] = useState<TableThemeId>(() => {
    const saved = localStorage.getItem('okey17_table_theme') as TableThemeId | null;
    return saved && TABLE_THEMES.some((t) => t.id === saved) ? saved : 'emerald';
  });

  const [rackStyleId, setRackStyleId] = useState<RackStyleId>(() => {
    const saved = localStorage.getItem('okey17_rack_style') as RackStyleId | null;
    return saved && RACK_STYLES.some((r) => r.id === saved) ? saved : 'walnut';
  });

  const [screen, setScreen] = useState<'lobby' | 'waiting' | 'game'>('lobby');
  const [roomCode, setRoomCode] = useState<string>(() => generateRoomCode());
  const [isRoomHost, setIsRoomHost] = useState(true);
  const [initialWaitingRoom, setInitialWaitingRoom] = useState<WaitingRoomState | null>(null);
  const [joinLoading, setJoinLoading] = useState(false);
  const [externalJoinError, setExternalJoinError] = useState<string | null>(null);

  const [resumableMatch, setResumableMatch] = useState<PersistedMatchSession | null>(
    () => loadLastActiveMatch()
  );

  // Persistent client UID so Firebase reconnect always recognizes our seat!
  const [selfSessionId] = useState<string>(() => getOrCreateClientUid());

  const [playerProfile, setPlayerProfile] = useState<{
    name: string;
    avatar: string;
  }>(() => ({
    name: localStorage.getItem('okey17_player_name') || 'Sen',
    avatar: localStorage.getItem('okey17_player_avatar') || '👑',
  }));

  // Canonical 4-seat GameState + viewer seat index (0..3) + zero-lag local rack order
  const [gameState, setGameState] = useState<GameState>(() =>
    startNewRound({ roundNumber: 1, starterIndex: 0, settings: DEFAULT_SETTINGS })
  );
  const [mySeatIndex, setMySeatIndex] = useState<number>(0);
  const [localRack, setLocalRack] = useState<(Tile | null)[] | null>(null);

  // Real-Time Online Multiplayer Metadata (when Firebase RTDB is active)
  const [isOnlineMatch, setIsOnlineMatch] = useState<boolean>(false);
  const [onlineSeatKinds, setOnlineSeatKinds] = useState<('human' | 'bot')[]>([
    'human',
    'bot',
    'bot',
    'bot',
  ]);
  const [onlinePresence, setOnlinePresence] = useState<PresenceMap>({});
  const matchVersionRef = useRef<number>(1);

  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [dragFeedback, setDragFeedback] = useState<{
    tile: Tile | null;
    hoverDiscard: boolean;
    hoverMeldId: string | null;
  }>({ tile: null, hoverDiscard: false, hoverMeldId: null });

  const [openingTray, setOpeningTray] = useState<{
    mode: 'melds' | 'pairs';
    candidates: ValidatedMeld[];
  } | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(1);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  const [toast, setToast] = useState<{
    text: string;
    kind: 'error' | 'info';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Floating chat speech bubbles displayed above each player's seat
  const [chatBubbles, setChatBubbles] = useState<Record<string, FloatingChatBubble>>({});
  const chatBubbleTimersRef = useRef<Record<string, number>>({});
  const seenChatIdsRef = useRef<Set<string>>(new Set(['sys-welcome']));

  // Turn arrival "Dınk!" flash state
  const [turnAlertFlash, setTurnAlertFlash] = useState(false);
  const prevTurnKeyRef = useRef<string | null>(null);

  // 30-second turn timer for active player
  const [turnTimeLeftMs, setTurnTimeLeftMs] = useState<number>(TURN_TIME_LIMIT_MS);
  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;
  const localRackRef = useRef<(Tile | null)[] | null>(localRack);
  localRackRef.current = localRack;

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'sys-welcome',
      senderId: 'system',
      senderName: 'Sistem',
      senderAvatar: '🎲',
      isSystem: true,
      text: '17 Açar (Göbek 17) masasına hoş geldiniz! İyi oyunlar.',
      timestamp: getTimeStr(),
    },
  ]);

  const tableTheme = useMemo(
    () => TABLE_THEMES.find((t) => t.id === tableThemeId) ?? TABLE_THEMES[0],
    [tableThemeId]
  );

  const rackStyle = useMemo(
    () => RACK_STYLES.find((r) => r.id === rackStyleId) ?? RACK_STYLES[0],
    [rackStyleId]
  );

  // View-rotated GameState where YOU are ALWAYS at visual index 0 (south), partner at 2 (north)
  const viewGameState = useMemo(() => {
    const rotated = rotateGameStateForSeat(gameState, mySeatIndex);
    if (!localRack) return rotated;
    return {
      ...rotated,
      players: rotated.players.map((p, idx) =>
        idx === 0 ? { ...p, rack: localRack } : p
      ),
    };
  }, [gameState, mySeatIndex, localRack]);

  const myPlayerId = gameState.players[mySeatIndex]?.id ?? 'p-south';

  // Determine active match coordinator for running AI bots, disconnected-player bot takeovers, & 30s timeouts.
  // Automatic failover: lowest-indexed ONLINE human seat acts as coordinator!
  const isMatchCoordinator = useMemo(() => {
    if (!isOnlineMatch) return true;
    let lowestOnlineHuman = -1;
    for (let i = 0; i < 4; i++) {
      if (onlineSeatKinds[i] === 'human') {
        const pres = onlinePresence[i];
        const isOnline = pres ? pres.online : i === mySeatIndex;
        if (isOnline) {
          lowestOnlineHuman = i;
          break;
        }
      }
    }
    return lowestOnlineHuman === -1 || lowestOnlineHuman === mySeatIndex;
  }, [isOnlineMatch, onlineSeatKinds, onlinePresence, mySeatIndex]);

  useEffect(() => {
    localStorage.setItem('okey17_table_theme', tableThemeId);
  }, [tableThemeId]);

  useEffect(() => {
    localStorage.setItem('okey17_rack_style', rackStyleId);
  }, [rackStyleId]);

  useEffect(() => {
    soundEngine.enabled = gameState.settings.soundEnabled;
  }, [gameState.settings.soundEnabled]);

  const showToast = useCallback((text: string, kind: 'error' | 'info' = 'info') => {
    setToast({ text, kind });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  // Display floating speech bubbles directly above the sender's seat whenever a new chat message arrives!
  useEffect(() => {
    if (screen !== 'game') return;
    for (const msg of messages) {
      if (seenChatIdsRef.current.has(msg.id)) continue;
      seenChatIdsRef.current.add(msg.id);
      if (msg.isSystem) continue;

      const matchedPlayer =
        gameStateRef.current.players.find((p) => p.id === msg.senderId) ??
        gameStateRef.current.players.find(
          (p) => p.name.trim().toLowerCase() === msg.senderName.trim().toLowerCase()
        );
      if (!matchedPlayer) continue;

      const pid = matchedPlayer.id;
      setChatBubbles((prev) => ({
        ...prev,
        [pid]: { id: msg.id, text: msg.text },
      }));

      if (chatBubbleTimersRef.current[pid]) {
        window.clearTimeout(chatBubbleTimersRef.current[pid]);
      }
      chatBubbleTimersRef.current[pid] = window.setTimeout(() => {
        setChatBubbles((prev) => {
          if (prev[pid]?.id !== msg.id) return prev;
          const next = { ...prev };
          delete next[pid];
          return next;
        });
      }, 4600);
    }
  }, [messages, screen]);

  // Play crisp "Dınk!" chime & show notification whenever the turn arrives at YOUR seat!
  useEffect(() => {
    if (screen !== 'game') {
      prevTurnKeyRef.current = null;
      return;
    }
    if (viewGameState.turnPhase === 'round_over') return;

    const turnKey = `${viewGameState.roundNumber}:${gameState.currentPlayerIndex}`;
    if (prevTurnKeyRef.current === turnKey) return;
    prevTurnKeyRef.current = turnKey;

    const isMyManualTurn =
      viewGameState.currentPlayerIndex === 0 && !viewGameState.players[0]?.botTakeover;
    if (!isMyManualTurn) return;

    soundEngine.playTurnDing();
    setTurnAlertFlash(true);
    const flashTimer = window.setTimeout(() => setTurnAlertFlash(false), 1600);
    showToast(
      viewGameState.turnPhase === 'draw'
        ? '🔔 Sıra sende! Desteden çek veya yandan taş al.'
        : '🔔 Sıra sende! İlk hamle senin — taş diz, aç veya at.',
      'info'
    );
    return () => window.clearTimeout(flashTimer);
  }, [
    screen,
    viewGameState.roundNumber,
    viewGameState.currentPlayerIndex,
    viewGameState.turnPhase,
    viewGameState.players,
    gameState.currentPlayerIndex,
    showToast,
  ]);

  // Keep localRack cleanly reconciled whenever canonical state changes (e.g. new round, draw, remote sync)
  useEffect(() => {
    const serverRack = gameState.players[mySeatIndex]?.rack;
    if (!serverRack) return;
    setLocalRack((prev) => reconcileLocalRack(prev, serverRack));
  }, [gameState, mySeatIndex]);

  const pushChat = useCallback(
    (msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
      const fullMsg: ChatMessage = {
        ...msg,
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: getTimeStr(),
      };
      if (isOnlineMatch) {
        sendOnlineChat(roomCode, fullMsg).catch(() => {});
        if (!isOnlineMultiplayerEnabled()) {
          setMessages((prev) => [...prev.slice(-48), fullMsg]);
        }
        return;
      }
      setMessages((prev) => [...prev.slice(-48), fullMsg]);
      if (!chatOpen && msg.senderId !== myPlayerId) {
        setUnreadChat((c) => c + 1);
      }
      if (msg.senderId !== myPlayerId && !msg.isSystem) {
        soundEngine.playChatPing();
      }
    },
    [chatOpen, isOnlineMatch, myPlayerId, roomCode]
  );

  /**
   * Commits a canonical GameState update locally AND atomically to Firebase RTDB when in online mode.
   */
  const commitCanonicalState = useCallback(
    (nextState: GameState) => {
      setGameState(nextState);
      const myNextRack = nextState.players[mySeatIndex]?.rack;
      if (myNextRack) {
        setLocalRack((prev) => reconcileLocalRack(prev, myNextRack));
      }
      if (isOnlineMatch) {
        const expectedVer = matchVersionRef.current;
        matchVersionRef.current = expectedVer + 1;
        commitOnlineMatchState({
          roomCode,
          nextState,
          expectedVersion: expectedVer,
          actorUid: selfSessionId,
        }).catch((err) => {
          console.error('[17 Açar] Online hamle senkronizasyon hatası:', err);
        });
      }
    },
    [isOnlineMatch, mySeatIndex, roomCode, selfSessionId]
  );

  // Real-Time Match, Presence (`onDisconnect`), & Chat Subscriptions (Firebase OR Local Multi-Tab!)
  useEffect(() => {
    if (screen !== 'game' || !isOnlineMatch) {
      return;
    }

    const unsubMatch = subscribeOnlineMatch(roomCode, (snap: OnlineMatchSnapshot) => {
      if (snap.version < matchVersionRef.current) return;
      matchVersionRef.current = snap.version;
      setOnlineSeatKinds(snap.seatKinds);
      setGameState(snap.gameState);
    });

    const unsubPresence = subscribeOnlinePresence(roomCode, (presMap) => {
      setOnlinePresence(presMap);
    });

    const detachOwnPresence = attachOnlineSeatPresence({
      roomCode,
      seatIndex: mySeatIndex,
      uid: selfSessionId,
      name: playerProfile.name,
    });

    let lastMsgCount = 0;
    const unsubChat = subscribeOnlineChat(roomCode, (list) => {
      setMessages(list);
      if (list.length > lastMsgCount && lastMsgCount > 0) {
        const newest = list[list.length - 1];
        if (newest && newest.senderId !== myPlayerId) {
          if (!chatOpen) setUnreadChat((c) => c + 1);
          if (!newest.isSystem) soundEngine.playChatPing();
        }
      }
      lastMsgCount = list.length;
    });

    return () => {
      unsubMatch();
      unsubPresence();
      detachOwnPresence();
      unsubChat();
    };
  }, [
    screen,
    isOnlineMatch,
    roomCode,
    mySeatIndex,
    selfSessionId,
    playerProfile.name,
    myPlayerId,
    chatOpen,
  ]);

  // Coordinator syncs Firebase `onDisconnect()` presence into `disconnected / botTakeover` state
  // so any offline human player is IMMEDIATELY covered by Bot and restored on return!
  useEffect(() => {
    if (screen !== 'game' || !isOnlineMatch || !isMatchCoordinator) return;

    let working = gameStateRef.current;
    let changed = false;
    const announcements: string[] = [];

    for (let idx = 0; idx < 4; idx++) {
      if (onlineSeatKinds[idx] !== 'human') continue;
      const pres = onlinePresence[idx];
      if (!pres) continue;
      const seatPlayer = working.players[idx];
      if (!seatPlayer) continue;

      const shouldBeDisconnected = !pres.online;
      if (Boolean(seatPlayer.disconnected) !== shouldBeDisconnected) {
        working = setPlayerConnectionState(working, seatPlayer.id, shouldBeDisconnected);
        changed = true;
        announcements.push(
          shouldBeDisconnected
            ? `🤖 ${seatPlayer.name} bağlantısı koptu — oyun bölünmesin diye Bot devraldı!`
            : `🟢 ${seatPlayer.name} oyuna geri döndü ve koltuğunu devraldı!`
        );
      }
    }

    if (changed) {
      commitCanonicalState(working);
      for (const txt of announcements) {
        pushChat({
          senderId: 'system',
          senderName: 'Sistem',
          senderAvatar: txt.startsWith('🤖') ? '🤖' : '🟢',
          isSystem: true,
          text: txt,
        });
      }
    }
  }, [
    screen,
    isOnlineMatch,
    isMatchCoordinator,
    onlinePresence,
    onlineSeatKinds,
    commitCanonicalState,
    pushChat,
  ]);

  // Bot turn orchestration loop (only coordinator runs AI bot turns & disconnected-human Bot takeovers!)
  useEffect(() => {
    if (screen !== 'game' || !isMatchCoordinator) return;
    if (gameState.turnPhase === 'round_over') return;
    const activePlayer = gameState.players[gameState.currentPlayerIndex];
    if (activePlayer.isHuman && !activePlayer.botTakeover) return;

    const timer = window.setTimeout(() => {
      const outcome = runBotStep(gameStateRef.current);
      commitCanonicalState(outcome.state);

      if (outcome.event === 'draw' || outcome.event === 'discard') {
        soundEngine.playTileClack();
      } else if (
        outcome.event === 'open_melds' ||
        outcome.event === 'open_pairs' ||
        outcome.event === 'layoff' ||
        outcome.event === 'okey_swap'
      ) {
        soundEngine.playMeldOpen();
      } else if (outcome.event === 'round_over') {
        const iWon = outcome.state.roundSummary?.winnerId === myPlayerId;
        soundEngine.playRoundWin(iWon);
      }

      if (outcome.chatLine) {
        pushChat({
          senderId: activePlayer.id,
          senderName: activePlayer.name,
          senderAvatar: activePlayer.avatar,
          text: outcome.chatLine,
        });
      }
    }, gameState.settings.botSpeedMs);

    return () => window.clearTimeout(timer);
  }, [screen, isMatchCoordinator, gameState, commitCanonicalState, myPlayerId, pushChat]);

  // 60-second (1 min) per-turn countdown timer -> warns at 10s left & auto-discards if time expires!
  const isRoundOver = gameState.turnPhase === 'round_over';
  useEffect(() => {
    if (screen !== 'game' || isRoundOver) {
      setTurnTimeLeftMs(TURN_TIME_LIMIT_MS);
      return;
    }

    const deadline = Date.now() + TURN_TIME_LIMIT_MS;
    setTurnTimeLeftMs(TURN_TIME_LIMIT_MS);
    let fired = false;
    let warned10 = false;

    const intervalId = window.setInterval(() => {
      const remaining = Math.max(0, deadline - Date.now());
      setTurnTimeLeftMs(remaining);

      if (remaining <= 10_000 && remaining > 0 && !warned10) {
        warned10 = true;
        const latest = gameStateRef.current;
        const isMyManualTurn =
          latest.turnPhase !== 'round_over' &&
          latest.currentPlayerIndex === mySeatIndex &&
          !latest.players[mySeatIndex]?.botTakeover;
        if (isMyManualTurn) {
          soundEngine.playLowTimeWarning();
          showToast(
            '⏰ Son 10 saniye! Taş atmazsan ıstakadan otomatik taş atılacak!',
            'error'
          );
        }
      }

      if (remaining <= 0 && !fired) {
        fired = true;
        window.clearInterval(intervalId);

        const latest = gameStateRef.current;
        if (latest.turnPhase === 'round_over') return;
        const isMyTurn = latest.currentPlayerIndex === mySeatIndex;
        // Either the active player or the online coordinator triggers timeout cleanly
        if (!isMyTurn && !isMatchCoordinator) return;

        const synced = isMyTurn
          ? applyLocalRackToCanonical(latest, mySeatIndex, localRackRef.current)
          : latest;
        const timedOutPlayer = synced.players[synced.currentPlayerIndex];
        const res = autoTimeoutTurn(synced);
        setSelectedSlot(null);
        setOpeningTray(null);
        setDragFeedback({ tile: null, hoverDiscard: false, hoverMeldId: null });
        commitCanonicalState(res.state);

        if (res.event === 'round_over') {
          const iWon = res.state.roundSummary?.winnerId === myPlayerId;
          soundEngine.playRoundWin(iWon);
        } else if (res.penaltyApplied) {
          soundEngine.playError();
        } else {
          soundEngine.playTileClack();
        }

        const tileTag = res.autoDiscardedLabel ?? 'bir taş';
        if (res.unusedSideTileLabel && res.penaltyApplied) {
          showToast(
            `⏱ 1 dk süre doldu! ${timedOutPlayer.name} için ${tileTag} otomatik atıldı ve kullanılmayan ${res.unusedSideTileLabel} için +${res.penaltyApplied} ceza yazıldı.`,
            'error'
          );
        } else if (res.penaltyApplied) {
          showToast(
            `⏱ 1 dk süre doldu! +${res.penaltyApplied} ceza yazıldı ve ıstakadan ${tileTag} otomatik atıldı.`,
            'error'
          );
        } else {
          showToast(
            `⏱ 1 dk süre doldu! ${isMyTurn ? 'Istakandan' : `${timedOutPlayer.name} için`} ${tileTag} otomatik atıldı.`,
            'info'
          );
        }
      }
    }, 100);

    return () => window.clearInterval(intervalId);
  }, [
    screen,
    isRoundOver,
    gameState.roundNumber,
    gameState.currentPlayerIndex,
    mySeatIndex,
    isMatchCoordinator,
    commitCanonicalState,
    myPlayerId,
    showToast,
  ]);

  // Persist active match locally so disconnected / refreshed players can always rejoin!
  useEffect(() => {
    if (screen !== 'game') return;
    const isMatchFinished =
      gameState.turnPhase === 'round_over' &&
      Boolean(gameState.roundSummary?.isMatchOver);
    if (isMatchFinished) {
      clearActiveMatch(roomCode);
      setResumableMatch(null);
      return;
    }
    const snapshot: PersistedMatchSession = {
      roomCode,
      playerName: playerProfile.name,
      playerAvatar: playerProfile.avatar,
      gameState,
      messages,
      savedAt: Date.now(),
      disconnected: Boolean(gameState.players[mySeatIndex]?.botTakeover),
    };
    saveActiveMatch(snapshot);
  }, [
    screen,
    roomCode,
    playerProfile.name,
    playerProfile.avatar,
    gameState,
    mySeatIndex,
    messages,
  ]);

  // Real browser offline / online & cross-tab disconnect -> instant Bot takeover & seamless reconnect!
  useEffect(() => {
    if (screen !== 'game') return;

    const handleOffline = () => {
      setGameState((prev) => setPlayerConnectionState(prev, myPlayerId, true));
      broadcastLiveMatchEvent({
        type: 'player_disconnected',
        roomCode,
        playerName: playerProfile.name,
      });
      showToast(
        'Bağlantın koptu! Oyun bölünmesin diye yerine Bot devraldı — geri döndüğünde koltuğunu alabilirsin.',
        'error'
      );
      pushChat({
        senderId: 'system',
        senderName: 'Sistem',
        senderAvatar: '🤖',
        isSystem: true,
        text: `${playerProfile.name} bağlantısı koptu — oyun bölünmesin diye Bot devraldı!`,
      });
    };

    const handleOnline = () => {
      showToast(
        '🟢 İnternet bağlantın geri geldi! "Oyuna Geri Dön" butonuna basarak koltuğunu geri alabilirsin.',
        'info'
      );
    };

    const handleBeforeUnload = () => {
      const latest = gameStateRef.current;
      const withBot = setPlayerConnectionState(latest, myPlayerId, true);
      saveActiveMatch({
        roomCode,
        playerName: playerProfile.name,
        playerAvatar: playerProfile.avatar,
        gameState: withBot,
        messages,
        savedAt: Date.now(),
        disconnected: true,
      });
      broadcastLiveMatchEvent({
        type: 'player_disconnected',
        roomCode,
        playerName: playerProfile.name,
      });
    };

    const unsubSync = subscribeLiveMatchEvents(roomCode, (ev) => {
      if (isOnlineMatch) return; // Firebase handles online sync directly
      if (ev.type === 'player_disconnected') {
        const match = gameStateRef.current.players.find(
          (p) => p.name === ev.playerName && p.id !== myPlayerId
        );
        if (match) {
          setGameState((prev) => setPlayerConnectionState(prev, match.id, true));
          pushChat({
            senderId: 'system',
            senderName: 'Sistem',
            senderAvatar: '🤖',
            isSystem: true,
            text: `${match.name} bağlantısı koptu — oyun bölünmesin diye Bot devraldı!`,
          });
        }
      } else if (ev.type === 'player_reconnected') {
        const match = gameStateRef.current.players.find(
          (p) => p.name === ev.playerName && p.id !== myPlayerId
        );
        if (match) {
          setGameState((prev) => setPlayerConnectionState(prev, match.id, false));
          pushChat({
            senderId: 'system',
            senderName: 'Sistem',
            senderAvatar: '🟢',
            isSystem: true,
            text: `${match.name} oyuna geri döndü ve koltuğunu devraldı!`,
          });
        }
      }
    });

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unsubSync();
    };
  }, [
    screen,
    isOnlineMatch,
    roomCode,
    myPlayerId,
    playerProfile.name,
    playerProfile.avatar,
    messages,
    pushChat,
    showToast,
  ]);

  const launchLocalGameTable = useCallback(
    (payload: {
      roomCode: string;
      gameMode: GameSettings['gameMode'];
      seatProfiles?: SeatProfileInput[];
      playerName: string;
      playerAvatar: string;
    }) => {
      soundEngine.playSort();
      localStorage.setItem('okey17_player_name', payload.playerName);
      localStorage.setItem('okey17_player_avatar', payload.playerAvatar);
      setPlayerProfile({ name: payload.playerName, avatar: payload.playerAvatar });
      setRoomCode(payload.roomCode);
      setMySeatIndex(0);
      setIsOnlineMatch(false);
      setSelectedSlot(null);
      setOpeningTray(null);
      setScoreboardOpen(false);
      const nextSettings: GameSettings = {
        ...gameState.settings,
        gameMode: payload.gameMode,
      };
      const fresh = startNewRound({
        roundNumber: 1,
        starterIndex: 0,
        humanProfile: { name: payload.playerName, avatar: payload.playerAvatar },
        seatProfiles: payload.seatProfiles,
        settings: nextSettings,
      });
      setGameState(fresh);
      setLocalRack(fresh.players[0].rack);
      const partner = fresh.players[2];
      setMessages([
        {
          id: `sys-join-${Date.now()}`,
          senderId: 'system',
          senderName: 'Sistem',
          senderAvatar: '🎲',
          isSystem: true,
          text: `Oda #${payload.roomCode} (${payload.gameMode === 'team' ? 'Eşli • 2 Takım' : 'Tekli'}) başladı! İyi oyunlar.`,
          timestamp: getTimeStr(),
        },
        {
          id: `bot-hi-${Date.now()}`,
          senderId: partner.id,
          senderName: partner.name,
          senderAvatar: partner.avatar,
          text:
            payload.gameMode === 'team'
              ? `Hoş geldin ortak ${payload.playerName}! Bu tur bizim 🤝🔥`
              : `Hoş geldin ${payload.playerName}, bol şans! 👋`,
          timestamp: getTimeStr(),
        },
      ]);
      setScreen('game');
    },
    [gameState.settings]
  );

  const enterOnlineMatchSnapshot = useCallback(
    (snap: OnlineMatchSnapshot, seatIdx: number, profile: { name: string; avatar: string }) => {
      soundEngine.playSort();
      matchVersionRef.current = snap.version;
      setRoomCode(snap.roomCode);
      setMySeatIndex(seatIdx);
      setIsOnlineMatch(true);
      setOnlineSeatKinds(snap.seatKinds);
      setSelectedSlot(null);
      setOpeningTray(null);
      setScoreboardOpen(false);
      setResumableMatch(null);

      // Clear any Bot takeover on our own seat upon entering/reconnecting
      const seatId = snap.gameState.players[seatIdx]?.id;
      const restoredState = seatId
        ? setPlayerConnectionState(snap.gameState, seatId, false)
        : snap.gameState;
      setGameState(restoredState);
      setLocalRack(restoredState.players[seatIdx]?.rack ?? null);

      if (seatId && snap.gameState.players[seatIdx]?.botTakeover) {
        commitOnlineMatchState({
          roomCode: snap.roomCode,
          nextState: restoredState,
          expectedVersion: snap.version,
          actorUid: selfSessionId,
        }).catch(() => {});
      }

      setScreen('game');
      showToast(
        `🌐 Oda #${snap.roomCode} canlı masasına bağlandın (${profile.name})!`,
        'info'
      );
    },
    [selfSessionId, showToast]
  );

  const handleEnterWaitingRoom = async (session: RoomSessionInfo) => {
    soundEngine.playTileMove();
    setExternalJoinError(null);
    localStorage.setItem('okey17_player_name', session.playerName);
    localStorage.setItem('okey17_player_avatar', session.playerAvatar);
    setPlayerProfile({ name: session.playerName, avatar: session.playerAvatar });

    // HOST creating a brand-new room -> go straight into WaitingRoom!
    if (session.isHost) {
      setRoomCode(session.roomCode);
      setIsRoomHost(true);
      setInitialWaitingRoom(null);
      setGameState((prev) => ({
        ...prev,
        settings: { ...prev.settings, gameMode: session.gameMode },
      }));
      setScreen('waiting');
      return;
    }

    // GUEST joining by room code (works uniformly in BOTH Firebase Online mode AND Local Multi-Tab mode!)
    setJoinLoading(true);
    try {
      const res = await joinOnlineRoomByCode({
        roomCode: session.roomCode,
        player: {
          id: selfSessionId,
          name: session.playerName,
          avatar: session.playerAvatar,
          kind: 'friend',
          isHost: false,
          ready: true,
        },
        fallbackGameMode: session.gameMode,
      });

      if (res.status === 'active_match' && res.matchSnapshot) {
        enterOnlineMatchSnapshot(res.matchSnapshot, res.seatIndex ?? 0, {
          name: session.playerName,
          avatar: session.playerAvatar,
        });
        return;
      }

      if (res.status === 'waiting' && res.waitingRoom) {
        setRoomCode(res.waitingRoom.roomCode);
        setIsRoomHost(false);
        setInitialWaitingRoom(res.waitingRoom);
        setGameState((prev) => ({
          ...prev,
          settings: { ...prev.settings, gameMode: res.waitingRoom!.gameMode },
        }));
        setScreen('waiting');
        return;
      }

      // Local reconnect fallback if single-player match was paused in localStorage
      if (!isOnlineMultiplayerEnabled()) {
        const active = loadActiveMatch(session.roomCode);
        if (active) {
          const restored = setPlayerConnectionState(active.gameState, 'p-south', false);
          setRoomCode(active.roomCode);
          setMySeatIndex(0);
          setIsOnlineMatch(false);
          setGameState(restored);
          setLocalRack(restored.players[0].rack);
          setMessages([
            ...active.messages,
            {
              id: `sys-rejoin-${Date.now()}`,
              senderId: 'system',
              senderName: 'Sistem',
              senderAvatar: '🟢',
              isSystem: true,
              text: `${session.playerName} oda #${active.roomCode} maçına geri döndü ve koltuğunu devraldı!`,
              timestamp: getTimeStr(),
            },
          ]);
          setResumableMatch(null);
          setScreen('game');
          broadcastLiveMatchEvent({
            type: 'player_reconnected',
            roomCode: active.roomCode,
            playerName: session.playerName,
          });
          showToast(`🟢 Oda #${active.roomCode} maçına geri döndün!`, 'info');
          return;
        }
      }

      setExternalJoinError(
        res.error ?? `#${session.roomCode} odasına katılınamadı.`
      );
    } finally {
      setJoinLoading(false);
    }
  };

  const handleQuickPlayBots = (session: RoomSessionInfo) => {
    launchLocalGameTable({
      roomCode: session.roomCode,
      gameMode: session.gameMode,
      playerName: session.playerName,
      playerAvatar: session.playerAvatar,
    });
  };

  const handleStartFromWaitingRoom = useCallback(
    (payload: StartOnlineGamePayload) => {
      if (payload.isOnlineRoom && payload.onlineSnapshot) {
        enterOnlineMatchSnapshot(
          payload.onlineSnapshot,
          payload.mySeatIndex,
          playerProfile
        );
        sendOnlineChat(payload.roomCode, {
          id: `sys-start-${Date.now()}`,
          senderId: 'system',
          senderName: 'Sistem',
          senderAvatar: '🎲',
          isSystem: true,
          text: `Oda #${payload.roomCode} (${payload.gameMode === 'team' ? 'Eşli • 2 Takım' : 'Tekli'}) başladı! İyi oyunlar.`,
          timestamp: getTimeStr(),
        }).catch(() => {});
        return;
      }

      launchLocalGameTable({
        roomCode: payload.roomCode,
        gameMode: payload.gameMode,
        seatProfiles: payload.seatProfiles,
        playerName: playerProfile.name,
        playerAvatar: playerProfile.avatar,
      });
    },
    [enterOnlineMatchSnapshot, launchLocalGameTable, playerProfile]
  );

  const handleResumeSavedMatch = async () => {
    const saved = resumableMatch ?? loadLastActiveMatch();
    if (!saved) return;

    // If online Firebase mode is active, try fetching latest live match from Firebase first!
    if (isOnlineMultiplayerEnabled()) {
      const res = await joinOnlineRoomByCode({
        roomCode: saved.roomCode,
        player: {
          id: selfSessionId,
          name: saved.playerName,
          avatar: saved.playerAvatar,
          kind: 'self',
          ready: true,
        },
        fallbackGameMode: saved.gameState.settings.gameMode,
      });
      if (res.status === 'active_match' && res.matchSnapshot) {
        enterOnlineMatchSnapshot(res.matchSnapshot, res.seatIndex ?? 0, {
          name: saved.playerName,
          avatar: saved.playerAvatar,
        });
        return;
      }
    }

    soundEngine.playSort();
    const restored = setPlayerConnectionState(saved.gameState, 'p-south', false);
    setRoomCode(saved.roomCode);
    setMySeatIndex(0);
    setIsOnlineMatch(false);
    setPlayerProfile({ name: saved.playerName, avatar: saved.playerAvatar });
    setGameState(restored);
    setLocalRack(restored.players[0].rack);
    setMessages([
      ...saved.messages,
      {
        id: `sys-resume-${Date.now()}`,
        senderId: 'system',
        senderName: 'Sistem',
        senderAvatar: '🟢',
        isSystem: true,
        text: `${saved.playerName} oyuna geri döndü — Bot koltuğu devretti!`,
        timestamp: getTimeStr(),
      },
    ]);
    setResumableMatch(null);
    setScreen('game');
    broadcastLiveMatchEvent({
      type: 'player_reconnected',
      roomCode: saved.roomCode,
      playerName: saved.playerName,
    });
    showToast(`🟢 Oda #${saved.roomCode} maçına kaldığın yerden geri döndün!`, 'info');
  };

  const handleDismissResumableMatch = () => {
    clearActiveMatch(resumableMatch?.roomCode);
    setResumableMatch(null);
  };

  const handleToggleSelfBotTakeover = () => {
    const currentlyBot = Boolean(gameState.players[mySeatIndex]?.botTakeover);
    if (currentlyBot) {
      soundEngine.playSort();
      const next = setPlayerConnectionState(gameStateRef.current, myPlayerId, false);
      commitCanonicalState(next);
      broadcastLiveMatchEvent({
        type: 'player_reconnected',
        roomCode,
        playerName: playerProfile.name,
      });
      showToast('🟢 Oyuna geri döndün! Kontrol tekrar sende.', 'info');
      pushChat({
        senderId: 'system',
        senderName: 'Sistem',
        senderAvatar: '🟢',
        isSystem: true,
        text: `${playerProfile.name} oyuna geri döndü ve koltuğunu devraldı!`,
      });
    } else {
      soundEngine.playTileClack();
      const next = setPlayerConnectionState(gameStateRef.current, myPlayerId, true);
      commitCanonicalState(next);
      broadcastLiveMatchEvent({
        type: 'player_disconnected',
        roomCode,
        playerName: playerProfile.name,
      });
      showToast(
        '🤖 Bağlantı kesildi modu — Oyun bölünmesin diye yerine Bot devraldı! İstediğin an geri dönebilirsin.',
        'info'
      );
      pushChat({
        senderId: 'system',
        senderName: 'Sistem',
        senderAvatar: '🤖',
        isSystem: true,
        text: `${playerProfile.name} bağlantısı koptu — oyun bölünmesin diye Bot devraldı!`,
      });
    }
  };

  const handleLeaveRoom = () => {
    if (
      screen === 'game' &&
      !(gameState.turnPhase === 'round_over' && gameState.roundSummary?.isMatchOver)
    ) {
      const withBot = setPlayerConnectionState(gameState, myPlayerId, true);
      if (isOnlineMatch) {
        commitCanonicalState(withBot);
      }
      const saved: PersistedMatchSession = {
        roomCode,
        playerName: playerProfile.name,
        playerAvatar: playerProfile.avatar,
        gameState: withBot,
        messages,
        savedAt: Date.now(),
        disconnected: true,
      };
      saveActiveMatch(saved);
      setResumableMatch(saved);
      broadcastLiveMatchEvent({
        type: 'player_disconnected',
        roomCode,
        playerName: playerProfile.name,
      });
    }
    setScreen('lobby');
    setChatOpen(false);
    setScoreboardOpen(false);
    setOpeningTray(null);
    setSelectedSlot(null);
  };

  // Helper: prepares canonical state synced with viewer's locally arranged ıstaka
  const getCanonicalSynced = useCallback(
    () => applyLocalRackToCanonical(gameStateRef.current, mySeatIndex, localRackRef.current),
    [mySeatIndex]
  );

  // Human Actions (all run cleanly on canonical state at mySeatIndex & sync online!)
  const handleDrawFromDeck = () => {
    const synced = getCanonicalSynced();
    if (synced.currentPlayerIndex !== mySeatIndex) return;
    const res = drawFromDeck(synced);
    if (res.error) {
      showToast(res.error, 'error');
      return;
    }
    soundEngine.playTileClack();
    commitCanonicalState(res.state);
    if (res.opponentPenalized) {
      soundEngine.playError();
      showToast(
        `⚠️ ${res.opponentPenalized.playerName} yere attığı OKEY alınmadığı için +${res.opponentPenalized.amount} ceza yedi!`,
        'info'
      );
      pushChat({
        senderId: 'system',
        senderName: 'Sistem',
        senderAvatar: '⚠️',
        isSystem: true,
        text: `${res.opponentPenalized.playerName} yere attığı OKEY alınmadığı için +${res.opponentPenalized.amount} ceza yedi!`,
      });
    }
    if (res.event === 'round_over') {
      soundEngine.playRoundWin(false);
    }
  };

  const handleDrawFromDiscard = () => {
    const synced = getCanonicalSynced();
    if (synced.currentPlayerIndex !== mySeatIndex) return;
    const res = drawFromDiscard(synced);
    if (res.error) {
      showToast(res.error, 'error');
      return;
    }
    soundEngine.playTileClack();
    commitCanonicalState(res.state);
    if (res.opponentPenalized) {
      showToast(
        `Yandan taş aldın! ${res.opponentPenalized.playerName} +${res.opponentPenalized.amount} ceza yedi.`,
        'info'
      );
    } else if (synced.players[mySeatIndex].openedMode === 'none') {
      showToast(
        'Yandan taş aldın! Elini aç veya açmadan cezasız "Geri Bırak" yapabilirsin.',
        'info'
      );
    }
  };

  const handleCancelTake = () => {
    const synced = getCanonicalSynced();
    if (synced.currentPlayerIndex !== mySeatIndex) return;
    const res = cancelDiscardTake(synced);
    if (res.error) {
      showToast(res.error, 'error');
      return;
    }
    soundEngine.playTileMove();
    setSelectedSlot(null);
    setOpeningTray(null);
    commitCanonicalState(res.state);
    showToast('Yandan aldığın taş cezasız geri bırakıldı, desteden çekebilirsin.', 'info');
  };

  // Zero-lag local rack rearranging (works smoothly even off-turn in online multiplayer!)
  const handleMoveTile = useCallback(
    (fromSlot: number, toSlot: number, mode: 'insert' | 'swap' = 'insert') => {
      if (fromSlot === toSlot) return;
      soundEngine.playTileMove();
      const baseCanonical = applyLocalRackToCanonical(
        gameStateRef.current,
        mySeatIndex,
        localRackRef.current
      );
      const moved = moveRackTile(baseCanonical, mySeatIndex, fromSlot, toSlot, mode);
      const nextRack = moved.players[mySeatIndex].rack;
      setLocalRack(nextRack);
      if (!isOnlineMatch) {
        setGameState(moved);
      }
    },
    [isOnlineMatch, mySeatIndex]
  );

  const handleSortRuns = () => {
    soundEngine.playSort();
    setSelectedSlot(null);
    setOpeningTray(null);
    const curRack = localRack ?? gameState.players[mySeatIndex].rack;
    const sorted = sortRackByRuns(curRack, gameState.okeyConfig);
    setLocalRack(sorted);
    if (!isOnlineMatch) {
      setGameState((prev) => replacePlayerRack(prev, mySeatIndex, sorted));
    }
  };

  const handleSortPairs = () => {
    soundEngine.playSort();
    setSelectedSlot(null);
    setOpeningTray(null);
    const curRack = localRack ?? gameState.players[mySeatIndex].rack;
    const sorted = sortRackByPairs(curRack, gameState.okeyConfig);
    setLocalRack(sorted);
    if (!isOnlineMatch) {
      setGameState((prev) => replacePlayerRack(prev, mySeatIndex, sorted));
    }
  };

  const executeOpenMelds = useCallback(
    (selectedMelds: ValidatedMeld[]) => {
      const synced = getCanonicalSynced();
      if (synced.currentPlayerIndex !== mySeatIndex) return;
      const res = openMelds(synced, selectedMelds);
      if (res.event === 'under_open_penalty') {
        commitCanonicalState(res.state);
        setOpeningTray(null);
        showToast(res.error ?? 'Barajın altında açtın, ceza yedin!', 'error');
        pushChat({
          senderId: 'system',
          senderName: 'Sistem',
          senderAvatar: '⚠️',
          isSystem: true,
          text: res.error ?? `Baraj altı açılış cezası (+${res.penaltyApplied})`,
        });
        return;
      }
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      soundEngine.playMeldOpen();
      setSelectedSlot(null);
      setOpeningTray(null);
      commitCanonicalState(res.state);
      if (res.event === 'round_over') {
        soundEngine.playRoundWin(true);
      } else {
        const myAction = res.state.players[mySeatIndex].lastActionText;
        showToast(
          res.opponentPenalized
            ? `${myAction ?? 'Perler açıldı!'} (${res.opponentPenalized.playerName} +${res.opponentPenalized.amount} yandan taş verme cezası)`
            : myAction ?? 'Perler masaya açıldı!',
          'info'
        );
      }
    },
    [getCanonicalSynced, mySeatIndex, commitCanonicalState, showToast, pushChat]
  );

  const executeOpenPairs = useCallback(
    (selectedPairs: ValidatedMeld[]) => {
      const synced = getCanonicalSynced();
      if (synced.currentPlayerIndex !== mySeatIndex) return;
      const res = openPairs(synced, selectedPairs);
      if (res.event === 'under_open_penalty') {
        commitCanonicalState(res.state);
        setOpeningTray(null);
        showToast(res.error ?? 'Eksik çift açtın, ceza yedin!', 'error');
        pushChat({
          senderId: 'system',
          senderName: 'Sistem',
          senderAvatar: '⚠️',
          isSystem: true,
          text: res.error ?? `Eksik çift açılış cezası (+${res.penaltyApplied})`,
        });
        return;
      }
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      soundEngine.playMeldOpen();
      setSelectedSlot(null);
      setOpeningTray(null);
      commitCanonicalState(res.state);
      if (res.event === 'round_over') {
        soundEngine.playRoundWin(true);
      } else {
        showToast(
          res.opponentPenalized
            ? `Çift açtın! (${res.opponentPenalized.playerName} +${res.opponentPenalized.amount} yandan taş verme cezası)`
            : 'Çift açtın! (Bu elde artık seri/per açamazsın)',
          'info'
        );
      }
    },
    [getCanonicalSynced, mySeatIndex, commitCanonicalState, showToast, pushChat]
  );

  const handleRequestOpenMelds = (melds: ValidatedMeld[]) => {
    if (melds.length === 0) return;
    if (gameState.players[mySeatIndex].openedMode === 'melds' && melds.length === 1) {
      executeOpenMelds(melds);
      return;
    }
    setOpeningTray({ mode: 'melds', candidates: melds });
  };

  const handleRequestOpenPairs = (pairs: ValidatedMeld[]) => {
    if (pairs.length === 0) return;
    if (gameState.players[mySeatIndex].openedMode === 'pairs' && pairs.length === 1) {
      executeOpenPairs(pairs);
      return;
    }
    setOpeningTray({ mode: 'pairs', candidates: pairs });
  };

  const handleConfirmOpeningTray = (selected: ValidatedMeld[]) => {
    if (!openingTray) return;
    if (openingTray.mode === 'melds') {
      executeOpenMelds(selected);
    } else {
      executeOpenPairs(selected);
    }
  };

  const handleLayoffTile = useCallback(
    (tileId: string, meldId: string) => {
      const synced = getCanonicalSynced();
      if (synced.currentPlayerIndex !== mySeatIndex) return;
      const res = layoffTileToMeld(synced, tileId, meldId);
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      soundEngine.playMeldOpen();
      setSelectedSlot(null);
      setDragFeedback({ tile: null, hoverDiscard: false, hoverMeldId: null });
      commitCanonicalState(res.state);
      if (res.event === 'okey_swap') {
        showToast(
          res.opponentPenalized
            ? `Yerden OKEY aldın! ★ (${res.opponentPenalized.playerName} +${res.opponentPenalized.amount} ceza)`
            : 'Harika hamle! Yerden OKEY taşını aldın! ★',
          'info'
        );
      } else if (res.event === 'round_over') {
        soundEngine.playRoundWin(true);
      } else {
        showToast(
          res.opponentPenalized
            ? `Taş işlendi! ${res.opponentPenalized.playerName} +${res.opponentPenalized.amount} işleme cezası yedi.`
            : 'Taş başarıyla işlendi!',
          'info'
        );
      }
    },
    [getCanonicalSynced, mySeatIndex, commitCanonicalState, showToast]
  );

  const handleLayoffPairToPlayer = useCallback(
    (pair: ValidatedMeld, targetPlayerId: string) => {
      const synced = getCanonicalSynced();
      if (synced.currentPlayerIndex !== mySeatIndex) return;
      const res = layoffPairToPlayer(synced, pair, targetPlayerId);
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      soundEngine.playMeldOpen();
      setSelectedSlot(null);
      setOpeningTray(null);
      setDragFeedback({ tile: null, hoverDiscard: false, hoverMeldId: null });
      commitCanonicalState(res.state);
      if (res.event === 'round_over') {
        soundEngine.playRoundWin(true);
        showToast('🎉 Çift işleyip eli bitirdin!', 'info');
      } else if (res.opponentPenalized) {
        showToast(
          `Çift işlendi! ${res.opponentPenalized.playerName} +${res.opponentPenalized.amount} ceza yedi!`,
          'info'
        );
      } else {
        showToast('Ortağına çift işledin (0 ceza)!', 'info');
      }
    },
    [getCanonicalSynced, mySeatIndex, commitCanonicalState, showToast]
  );

  const handleAutoLayoffAll = useCallback(() => {
    const synced = getCanonicalSynced();
    if (synced.currentPlayerIndex !== mySeatIndex) return;
    const res = autoLayoffAllPlayableTiles(synced);
    if (res.error) {
      showToast(res.error, 'error');
      return;
    }
    soundEngine.playMeldOpen();
    setSelectedSlot(null);
    setOpeningTray(null);
    setDragFeedback({ tile: null, hoverDiscard: false, hoverMeldId: null });
    commitCanonicalState(res.state);

    if (res.event === 'round_over') {
      soundEngine.playRoundWin(true);
      showToast(
        `🎉 ${res.laidCount} işlek taş otomatik işlendi ve eli bitirdin!`,
        'info'
      );
      return;
    }

    const penaltyNote =
      res.totalOpponentPenalty > 0
        ? ` • Rakibe +${res.totalOpponentPenalty} ceza!`
        : '';
    const okeyNote = res.okeysStolen > 0 ? ` ★ ${res.okeysStolen} OKEY alındı!` : '';
    showToast(
      `⚡ ${res.laidCount} işlek taş otomatik işlendi (${res.laidLabels.join(', ')})${okeyNote}${penaltyNote}`,
      'info'
    );
  }, [getCanonicalSynced, mySeatIndex, commitCanonicalState, showToast]);

  const handleDiscardTile = useCallback(
    (tileId: string) => {
      const synced = getCanonicalSynced();
      if (synced.currentPlayerIndex !== mySeatIndex) return;
      const res = discardTile(synced, tileId);
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      soundEngine.playTileClack();
      setSelectedSlot(null);
      setOpeningTray(null);
      setDragFeedback({ tile: null, hoverDiscard: false, hoverMeldId: null });
      commitCanonicalState(res.state);
      if (res.penaltyApplied) {
        soundEngine.playError();
        if (res.unusedSideTileLabel) {
          showToast(
            `Yandan aldığın ${res.unusedSideTileLabel} taşını kullanmadın! +${res.penaltyApplied} ceza yazıldı.`,
            'error'
          );
          pushChat({
            senderId: 'system',
            senderName: 'Sistem',
            senderAvatar: '⚠️',
            isSystem: true,
            text: `${playerProfile.name} yandan aldığı ${res.unusedSideTileLabel} taşını kullanmadan taş attığı için +${res.penaltyApplied} ceza yedi!`,
          });
        } else {
          showToast(
            `Yandan taş alıp elini açmadın! +${res.penaltyApplied} (${synced.okeyConfig.colorLabel} Okey) ceza yazıldı ve yan taş geri iade edildi.`,
            'error'
          );
          pushChat({
            senderId: 'system',
            senderName: 'Sistem',
            senderAvatar: '⚠️',
            isSystem: true,
            text: `${playerProfile.name} yandan taş alıp açmadan taş atmaya çalıştığı için +${res.penaltyApplied} (${synced.okeyConfig.colorLabel} Okey) ceza yedi ve yan taş geri iade edildi!`,
          });
        }
      }
      if (res.event === 'round_over') {
        const iWon = res.state.roundSummary?.winnerId === myPlayerId;
        soundEngine.playRoundWin(iWon);
      }
    },
    [
      getCanonicalSynced,
      mySeatIndex,
      commitCanonicalState,
      showToast,
      pushChat,
      playerProfile.name,
      myPlayerId,
    ]
  );

  const handleNextRound = () => {
    soundEngine.playSort();
    setSelectedSlot(null);
    setOpeningTray(null);
    if (gameState.roundNumber >= gameState.settings.maxRounds) {
      handleResetGame();
      return;
    }
    const nextRoundNum = gameState.roundNumber + 1;
    const nextState = startNewRound({
      roundNumber: nextRoundNum,
      existingPlayers: gameState.players,
      existingHistory: gameState.roundHistory,
      existingPenaltyEvents: gameState.penaltyEvents,
      settings: gameState.settings,
      starterIndex: (nextRoundNum - 1) % 4,
    });
    setLocalRack(nextState.players[mySeatIndex].rack);
    commitCanonicalState(nextState);
    showToast(
      `El ${nextRoundNum}/${gameState.settings.maxRounds} başladı • Açma barajı 17'ye sıfırlandı!`,
      'info'
    );
    pushChat({
      senderId: 'system',
      senderName: 'Sistem',
      senderAvatar: '🎲',
      isSystem: true,
      text: `El ${nextRoundNum}/${gameState.settings.maxRounds} başladı! Okey: ${nextState.okeyConfig.colorLabel} ${nextState.okeyConfig.okeyValue} (${nextState.okeyConfig.multiplier} Biter / Açmama ${nextState.okeyConfig.noOpenPenalty})`,
    });
  };

  const handleResetGame = () => {
    soundEngine.playSort();
    setSelectedSlot(null);
    setOpeningTray(null);
    const fresh = startNewRound({
      roundNumber: 1,
      starterIndex: 0,
      seatProfiles: gameState.players.map((p) => ({
        name: p.name,
        avatar: p.avatar,
        isHuman: p.isHuman,
      })),
      settings: gameState.settings,
    });
    setLocalRack(fresh.players[mySeatIndex].rack);
    commitCanonicalState(fresh);
    pushChat({
      senderId: 'system',
      senderName: 'Sistem',
      senderAvatar: '🔄',
      isSystem: true,
      text: 'Yeni oyun başlatıldı! Tüm cezalar sıfırlandı.',
    });
  };

  const handleSendMessage = (text: string) => {
    const me = gameState.players[mySeatIndex];
    pushChat({
      senderId: me.id,
      senderName: me.name,
      senderAvatar: me.avatar,
      text,
    });

    // Only auto-reply from bots in local / bot-filled rooms
    if (isOnlineMatch) return;

    const lower = text.toLocaleLowerCase('tr-TR');
    let replyText: string | null = null;
    if (lower.includes('iyi oyun')) replyText = 'Sana da iyi oyunlar! 🎲';
    else if (lower.includes('hızlı')) replyText = 'Geliyor geliyor, hemen atıyorum ⚡';
    else if (lower.includes('eyvah')) replyText = 'Haha, okey rengi fena bu el 😅';
    else if (lower.includes('tebrik')) replyText = 'Teşekkürler, güzel eldi! 👏';

    if (replyText) {
      const bots = gameState.players.filter((p) => !p.isHuman);
      if (bots.length === 0) return;
      const responder = bots[Math.floor(Math.random() * bots.length)];
      window.setTimeout(() => {
        pushChat({
          senderId: responder.id,
          senderName: responder.name,
          senderAvatar: responder.avatar,
          text: replyText!,
        });
      }, 900);
    }
  };

  const handleUpdateSettings = (partial: Partial<GameSettings>) => {
    setGameState((prev) => {
      const nextSettings = { ...prev.settings, ...partial };
      return {
        ...prev,
        settings: nextSettings,
        currentMeldThresholdRaw:
          partial.progressiveMode === false
            ? nextSettings.initialThreshold * 3
            : prev.currentMeldThresholdRaw,
        currentPairsThreshold:
          partial.progressiveMode === false
            ? nextSettings.initialPairsThreshold
            : prev.currentPairsThreshold,
      };
    });
  };

  const selectedTile =
    selectedSlot !== null ? viewGameState.players[0].rack[selectedSlot] : null;

  return (
    <div
      className="app-shell"
      style={{ background: tableTheme.bgGradient }}
    >
      <div
        className="table-pattern-overlay"
        style={{ opacity: tableTheme.patternOpacity }}
      />
      <div
        className="table-ambient-glow"
        style={{ background: tableTheme.feltGlow }}
      />

      {screen === 'lobby' ? (
        <LobbyScreen
          initialName={playerProfile.name}
          initialAvatar={playerProfile.avatar}
          initialGameMode={gameState.settings.gameMode}
          themeName={tableTheme.name}
          themeSwatch={tableTheme.swatch}
          rackName={rackStyle.name}
          resumableMatch={resumableMatch}
          joinLoading={joinLoading}
          externalJoinError={externalJoinError}
          onResumeMatch={handleResumeSavedMatch}
          onDismissResumableMatch={handleDismissResumableMatch}
          onEnterWaitingRoom={handleEnterWaitingRoom}
          onQuickPlayBots={handleQuickPlayBots}
          onOpenCustomize={() => setCustomizeOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
        />
      ) : screen === 'waiting' ? (
        <WaitingRoom
          roomCode={roomCode}
          initialGameMode={gameState.settings.gameMode}
          initialWaitingRoom={initialWaitingRoom}
          baseSettings={gameState.settings}
          selfPlayer={{
            id: selfSessionId,
            name: playerProfile.name,
            avatar: playerProfile.avatar,
          }}
          isHost={isRoomHost}
          themeName={tableTheme.name}
          themeSwatch={tableTheme.swatch}
          rackName={rackStyle.name}
          onLeaveRoom={handleLeaveRoom}
          onOpenCustomize={() => setCustomizeOpen(true)}
          onStartGame={handleStartFromWaitingRoom}
        />
      ) : (
        <>
          <TopBar
            gameState={viewGameState}
            roomCode={roomCode}
            soundEnabled={gameState.settings.soundEnabled}
            chatOpen={chatOpen}
            unreadChat={unreadChat}
            onToggleSound={() =>
              handleUpdateSettings({ soundEnabled: !gameState.settings.soundEnabled })
            }
            onToggleChat={() => {
              setChatOpen((open) => {
                if (!open) setUnreadChat(0);
                return !open;
              });
            }}
            onOpenScoreboard={() => setScoreboardOpen(true)}
            onOpenCustomize={() => setCustomizeOpen(true)}
            onOpenRules={() => setRulesOpen(true)}
            onLeaveRoom={handleLeaveRoom}
            onToggleBotTakeover={handleToggleSelfBotTakeover}
          />

          {toast && (
            <div className={`toast-banner ${toast.kind}`}>{toast.text}</div>
          )}

          <main className="arena-wrapper">
            <MiniScoreboardWidget
              gameState={viewGameState}
              onExpand={() => setScoreboardOpen(true)}
            />

            <GameTable
              gameState={viewGameState}
              rackStyle={rackStyle}
              turnTimeLeftMs={turnTimeLeftMs}
              turnTimeLimitMs={TURN_TIME_LIMIT_MS}
              chatBubbles={chatBubbles}
              selectedTile={selectedTile}
              draggingTile={dragFeedback.tile}
              hoverDropDiscard={dragFeedback.hoverDiscard}
              hoverDropMeldId={dragFeedback.hoverMeldId}
              openingTray={openingTray}
              onDrawFromDeck={handleDrawFromDeck}
              onDrawFromDiscard={handleDrawFromDiscard}
              onDiscardTile={handleDiscardTile}
              onLayoffTile={handleLayoffTile}
              onLayoffPairToPlayer={handleLayoffPairToPlayer}
              onConfirmOpeningTray={handleConfirmOpeningTray}
              onCloseOpeningTray={() => setOpeningTray(null)}
            />

            <PlayerRack
              gameState={viewGameState}
              rackStyle={rackStyle}
              turnTimeLeftMs={turnTimeLeftMs}
              turnTimeLimitMs={TURN_TIME_LIMIT_MS}
              selfChatBubble={chatBubbles[myPlayerId] ?? null}
              turnAlertFlash={turnAlertFlash}
              selectedSlot={selectedSlot}
              onSelectSlot={setSelectedSlot}
              onMoveTile={handleMoveTile}
              onSortRuns={handleSortRuns}
              onSortPairs={handleSortPairs}
              onRequestOpenMelds={handleRequestOpenMelds}
              onRequestOpenPairs={handleRequestOpenPairs}
              onQuickDropSingleMeld={(meld) => executeOpenMelds([meld])}
              onQuickLayoffSelected={handleLayoffTile}
              onLayoffPairToPlayer={handleLayoffPairToPlayer}
              onAutoLayoffAll={handleAutoLayoffAll}
              onDiscardSelected={handleDiscardTile}
              onCancelTake={handleCancelTake}
              onReconnectSelf={handleToggleSelfBotTakeover}
              onDragFeedback={setDragFeedback}
            />
          </main>

          <ChatPanel
            isOpen={chatOpen}
            messages={messages}
            onClose={() => setChatOpen(false)}
            onSendMessage={handleSendMessage}
          />

          <ScoreboardModal
            isOpen={scoreboardOpen}
            gameState={viewGameState}
            onClose={() => setScoreboardOpen(false)}
          />

          {viewGameState.turnPhase === 'round_over' && viewGameState.roundSummary && (
            <RoundSummaryModal
              summary={viewGameState.roundSummary}
              onNextRound={handleNextRound}
              onResetGame={handleResetGame}
            />
          )}
        </>
      )}

      <RulesModal isOpen={rulesOpen} onClose={() => setRulesOpen(false)} />

      <CustomizationDrawer
        isOpen={customizeOpen}
        tableThemeId={tableThemeId}
        rackStyleId={rackStyleId}
        settings={gameState.settings}
        onSelectTableTheme={(id) => {
          setTableThemeId(id);
          soundEngine.playTileMove();
        }}
        onSelectRackStyle={(id) => {
          setRackStyleId(id);
          soundEngine.playTileMove();
        }}
        onUpdateSettings={handleUpdateSettings}
        onClose={() => setCustomizeOpen(false)}
      />
    </div>
  );
};

export default App;
