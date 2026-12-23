import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Bot,
  Check,
  Copy,
  Crown,
  Globe,
  GripVertical,
  Laptop,
  Link2,
  Palette,
  Play,
  Sparkles,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { DEFAULT_SETTINGS, SeatProfileInput, startNewRound } from '../engine/gameState';
import { GameMode, GameSettings, GameState } from '../engine/types';
import {
  createOnlineWaitingRoom,
  fetchOnlineMatchSnapshot,
  isOnlineMultiplayerEnabled,
  OnlineMatchSnapshot,
  publishOnlineMatchStart,
  subscribeOnlineWaitingRoom,
  updateOnlineWaitingRoom,
} from '../online/multiplayerService';
import {
  buildOrderedSeatProfiles,
  DEFAULT_BOT_POOL,
  loadWaitingRoom,
  SAMPLE_FRIEND_POOL,
  WaitingRoomState,
  WaitingSeatPlayer,
} from '../utils/roomSync';

export interface StartOnlineGamePayload {
  roomCode: string;
  gameMode: GameMode;
  seatProfiles: SeatProfileInput[];
  /** Present when launching a real-time synchronized online match */
  onlineSnapshot?: OnlineMatchSnapshot;
  mySeatIndex: number;
  isOnlineRoom: boolean;
}

interface WaitingRoomProps {
  roomCode: string;
  initialGameMode: GameMode;
  initialWaitingRoom?: WaitingRoomState | null;
  baseSettings: GameSettings;
  selfPlayer: {
    id: string;
    name: string;
    avatar: string;
  };
  isHost: boolean;
  themeName: string;
  themeSwatch: string;
  rackName: string;
  onLeaveRoom: () => void;
  onOpenCustomize: () => void;
  onStartGame: (payload: StartOnlineGamePayload) => void;
}

const SEAT_LABELS: Record<number, { short: string; dir: string }> = {
  0: { short: '1. Koltuk', dir: 'Güney' },
  1: { short: '2. Koltuk', dir: 'Doğu' },
  2: { short: '3. Koltuk', dir: 'Kuzey' },
  3: { short: '4. Koltuk', dir: 'Batı' },
};

const FRIEND_AVATARS = ['🦁', '🌟', '🃏', '💎', '🔥', '🎯', '⚡', '👑'];

export const WaitingRoom: React.FC<WaitingRoomProps> = ({
  roomCode,
  initialGameMode,
  initialWaitingRoom,
  baseSettings,
  selfPlayer,
  isHost,
  themeName,
  themeSwatch,
  rackName,
  onLeaveRoom,
  onOpenCustomize,
  onStartGame,
}) => {
  const onlineEnabled = isOnlineMultiplayerEnabled();

  const [roomState, setRoomState] = useState<WaitingRoomState>(() => {
    if (initialWaitingRoom) return initialWaitingRoom;
    const existing = !onlineEnabled ? loadWaitingRoom(roomCode) : null;
    if (existing && !isHost) return existing;
    return {
      roomCode: roomCode.toUpperCase(),
      gameMode: initialGameMode,
      seats: [
        {
          id: selfPlayer.id,
          name: selfPlayer.name,
          avatar: selfPlayer.avatar,
          kind: 'self',
          isHost: isHost,
          ready: true,
        },
        null,
        null,
        null,
      ],
      started: false,
      updatedAt: Date.now(),
    };
  });

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [friendNameInput, setFriendNameInput] = useState('');
  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const [swapBanner, setSwapBanner] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  const startedTriggeredRef = useRef(false);

  // Pointer Drag-and-Drop State
  const [dragState, setDragState] = useState<{
    fromSeat: number;
    player: WaitingSeatPlayer;
    startX: number;
    startY: number;
    x: number;
    y: number;
    isDragging: boolean;
    hoverSeat: number | null;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const bannerTimerRef = useRef<number | null>(null);

  const showSwapBanner = useCallback((msg: string) => {
    setSwapBanner(msg);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setSwapBanner(null), 2600);
  }, []);

  // Ensure initial host room is persisted to Firebase / local sync on mount
  useEffect(() => {
    if (isHost && !initialWaitingRoom) {
      createOnlineWaitingRoom({
        roomCode,
        gameMode: initialGameMode,
        host: {
          id: selfPlayer.id,
          name: selfPlayer.name,
          avatar: selfPlayer.avatar,
          kind: 'self',
          isHost: true,
          ready: true,
        },
      }).catch((err) => {
        console.error('[17 Açar] Oda oluşturma hatası:', err);
      });
    }
  }, [isHost, initialWaitingRoom, roomCode, initialGameMode, selfPlayer.id, selfPlayer.name, selfPlayer.avatar]);

  const commitRoomUpdate = useCallback(
    (updater: (prev: WaitingRoomState) => WaitingRoomState) => {
      setRoomState((prev) => {
        const next = { ...updater(prev), updatedAt: Date.now() };
        updateOnlineWaitingRoom(next).catch((err) => {
          console.error('[17 Açar] Oda güncelleme hatası:', err);
        });
        return next;
      });
    },
    []
  );

  // Subscribe to live Waiting Room updates (friends joining, drag-and-drop seat swaps, match start!)
  useEffect(() => {
    const unsub = subscribeOnlineWaitingRoom(roomCode, async (incoming) => {
      // Never compare client Date.now() clocks across different devices — always trust incoming snapshot!
      setRoomState(incoming);

      if (incoming.started && !startedTriggeredRef.current) {
        startedTriggeredRef.current = true;
        const snap = await fetchOnlineMatchSnapshot(incoming.roomCode);
        if (snap) {
          const myIdx = snap.seatUids.findIndex((uid) => uid === selfPlayer.id);
          onStartGame({
            roomCode: incoming.roomCode,
            gameMode: incoming.gameMode,
            seatProfiles: snap.gameState.players.map((p) => ({
              name: p.name,
              avatar: p.avatar,
              isHuman: p.isHuman,
            })),
            onlineSnapshot: snap,
            mySeatIndex: myIdx >= 0 ? myIdx : 0,
            isOnlineRoom: true,
          });
          return;
        }

        const ordered = buildOrderedSeatProfiles(incoming.seats, selfPlayer.id);
        onStartGame({
          roomCode: incoming.roomCode,
          gameMode: incoming.gameMode,
          seatProfiles: ordered,
          mySeatIndex: 0,
          isOnlineRoom: false,
        });
      }
    });
    return unsub;
  }, [roomCode, selfPlayer.id, onStartGame]);

  const swapSeats = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx > 3 || toIdx > 3) {
        return;
      }
      soundEngine.playTileMove();
      let msg = '';
      commitRoomUpdate((prev) => {
        const nextSeats = [...prev.seats];
        const a = nextSeats[fromIdx];
        const b = nextSeats[toIdx];
        nextSeats[fromIdx] = b;
        nextSeats[toIdx] = a;
        if (a && b) {
          msg = `${a.name} ↔ ${b.name} yer değiştirdi!`;
        } else if (a) {
          const teamLabel =
            prev.gameMode === 'team'
              ? toIdx === 0 || toIdx === 2
                ? 'Takım A'
                : 'Takım B'
              : SEAT_LABELS[toIdx].short;
          msg = `${a.name} → ${teamLabel} koltuğuna geçti!`;
        }
        return { ...prev, seats: nextSeats };
      });
      if (msg) showSwapBanner(msg);
      setSelectedSeat(null);
    },
    [commitRoomUpdate, showSwapBanner]
  );

  // Global pointer move / up listeners for silky pointer Drag & Drop
  useEffect(() => {
    if (!dragState) return;

    const findSeatUnderPoint = (clientX: number, clientY: number): number | null => {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        const seatEl = (el as HTMLElement).closest?.('[data-waiting-seat]') as HTMLElement | null;
        if (seatEl?.dataset.waitingSeat !== undefined) {
          const parsed = Number(seatEl.dataset.waitingSeat);
          if (!Number.isNaN(parsed)) return parsed;
        }
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      const movedEnough = dragState.isDragging || Math.hypot(dx, dy) > 6;
      const hoverSeat = movedEnough ? findSeatUnderPoint(e.clientX, e.clientY) : null;
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              x: e.clientX,
              y: e.clientY,
              isDragging: movedEnough,
              hoverSeat,
            }
          : null
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      if (dragState.isDragging) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
        const dropSeat = findSeatUnderPoint(e.clientX, e.clientY);
        if (dropSeat !== null && dropSeat !== dragState.fromSeat) {
          swapSeats(dragState.fromSeat, dropSeat);
        }
      }
      setDragState(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [dragState, swapSeats]);

  const handleSeatPointerDown = (
    e: React.PointerEvent,
    seatIdx: number,
    player: WaitingSeatPlayer | null
  ) => {
    if (!player) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setDragState({
      fromSeat: seatIdx,
      player,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      isDragging: false,
      hoverSeat: null,
    });
  };

  const handleSeatClick = (seatIdx: number) => {
    if (suppressClickRef.current) return;
    const occupant = roomState.seats[seatIdx];
    if (selectedSeat === null) {
      if (occupant) setSelectedSeat(seatIdx);
      return;
    }
    if (selectedSeat === seatIdx) {
      setSelectedSeat(null);
      return;
    }
    swapSeats(selectedSeat, seatIdx);
  };

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(roomState.roomCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const handleCopyInviteLink = () => {
    const url = `${window.location.origin}${window.location.pathname}?oda=${roomState.roomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
    showSwapBanner('Davet linki kopyalandı! Arkadaşlarına gönderip aynı odaya çağırabilirsin.');
  };

  const handleModeChange = (mode: GameMode) => {
    soundEngine.playTileMove();
    commitRoomUpdate((prev) => ({ ...prev, gameMode: mode }));
  };

  const addFriendToSeat = (customName?: string, targetSeat?: number) => {
    const usedNames = new Set(
      roomState.seats.filter((s): s is WaitingSeatPlayer => s !== null).map((s) => s.name)
    );
    const emptyIdx =
      targetSeat !== undefined && roomState.seats[targetSeat] === null
        ? targetSeat
        : roomState.seats.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      showSwapBanner('Masa dolu (4/4)! Yeni arkadaş için önce bir koltuğu boşalt.');
      return;
    }

    const cleanCustom = customName?.trim();
    const poolPick =
      SAMPLE_FRIEND_POOL.find((f) => !usedNames.has(f.name)) ?? {
        name: `Arkadaş ${emptyIdx + 1}`,
        avatar: FRIEND_AVATARS[emptyIdx % FRIEND_AVATARS.length],
      };

    const name = cleanCustom || poolPick.name;
    const avatar = cleanCustom
      ? FRIEND_AVATARS[(name.length + emptyIdx) % FRIEND_AVATARS.length]
      : poolPick.avatar;

    soundEngine.playMeldOpen();
    commitRoomUpdate((prev) => {
      const nextSeats = [...prev.seats];
      nextSeats[emptyIdx] = {
        id: `sim-friend-${Date.now()}-${emptyIdx}`,
        name,
        avatar,
        kind: 'friend',
        ready: true,
      };
      return { ...prev, seats: nextSeats };
    });
    setFriendNameInput('');
    showSwapBanner(`${name} odaya eklendi! Sürükleyip eşini değiştirebilirsin.`);
  };

  const addBotToSeat = (targetSeat?: number) => {
    const usedNames = new Set(
      roomState.seats.filter((s): s is WaitingSeatPlayer => s !== null).map((s) => s.name)
    );
    const emptyIdx =
      targetSeat !== undefined && roomState.seats[targetSeat] === null
        ? targetSeat
        : roomState.seats.findIndex((s) => s === null);
    if (emptyIdx === -1) return;

    const botPick =
      DEFAULT_BOT_POOL.find((b) => !usedNames.has(b.name)) ?? {
        name: `Bot ${emptyIdx + 1}`,
        avatar: '🤖',
      };

    soundEngine.playTileClack();
    commitRoomUpdate((prev) => {
      const nextSeats = [...prev.seats];
      nextSeats[emptyIdx] = {
        id: `bot-${Date.now()}-${emptyIdx}`,
        name: botPick.name,
        avatar: botPick.avatar,
        kind: 'bot',
        ready: true,
      };
      return { ...prev, seats: nextSeats };
    });
  };

  const fillEmptyWithBots = () => {
    soundEngine.playSort();
    commitRoomUpdate((prev) => {
      const usedNames = new Set(
        prev.seats.filter((s): s is WaitingSeatPlayer => s !== null).map((s) => s.name)
      );
      const available = DEFAULT_BOT_POOL.filter((b) => !usedNames.has(b.name));
      let bi = 0;
      const nextSeats = prev.seats.map((s, idx) => {
        if (s) return s;
        const bot = available[bi++] ?? { name: `Bot ${idx + 1}`, avatar: '🤖' };
        return {
          id: `bot-${Date.now()}-${idx}`,
          name: bot.name,
          avatar: bot.avatar,
          kind: 'bot' as const,
          ready: true,
        };
      });
      return { ...prev, seats: nextSeats };
    });
  };

  const removeSeatPlayer = (seatIdx: number) => {
    const p = roomState.seats[seatIdx];
    if (!p || p.id === selfPlayer.id) return;
    soundEngine.playTileClack();
    commitRoomUpdate((prev) => {
      const nextSeats = [...prev.seats];
      nextSeats[seatIdx] = null;
      return { ...prev, seats: nextSeats };
    });
    if (selectedSeat === seatIdx) setSelectedSeat(null);
  };

  const handleLaunchGame = async () => {
    if (launching) return;
    setLaunching(true);
    startedTriggeredRef.current = true;

    try {
      // Fill empty seats with bots while preserving EXACT canonical seats [0,1,2,3]!
      const usedNames = new Set(
        roomState.seats
          .filter((s): s is WaitingSeatPlayer => s !== null)
          .map((s) => s.name)
      );
      const availableBots = DEFAULT_BOT_POOL.filter((b) => !usedNames.has(b.name));
      let botIdx = 0;

      const filledSeats: WaitingSeatPlayer[] = roomState.seats.map((s, idx) => {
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

      // Distinguish real remote/multi-tab human clients (UIDs starting with 'u_') from local bots / test friends
      const seatKinds: ('human' | 'bot')[] = filledSeats.map((s) =>
        s.id.startsWith('u_') || s.id === selfPlayer.id ? 'human' : 'bot'
      );
      const seatUids: (string | null)[] = filledSeats.map((s, idx) =>
        seatKinds[idx] === 'human' ? s.id : null
      );
      const seatProfiles: SeatProfileInput[] = filledSeats.map((s, idx) => ({
        name: s.name,
        avatar: s.avatar,
        isHuman: seatKinds[idx] === 'human',
      }));

      const humanCount = seatKinds.filter((k) => k === 'human').length;
      const shouldSyncMultiplayer = onlineEnabled || humanCount > 1;

      if (shouldSyncMultiplayer) {
        const nextSettings: GameSettings = {
          ...DEFAULT_SETTINGS,
          ...baseSettings,
          gameMode: roomState.gameMode,
        };

        const canonicalInitial: GameState = startNewRound({
          roundNumber: 1,
          starterIndex: 0,
          seatProfiles,
          settings: nextSettings,
        });

        const snap = await publishOnlineMatchStart({
          roomCode: roomState.roomCode,
          initialState: canonicalInitial,
          seatUids,
          seatKinds,
          hostUid: selfPlayer.id,
        });

        await updateOnlineWaitingRoom({
          ...roomState,
          seats: filledSeats,
          started: true,
          updatedAt: Date.now(),
        });

        const myIdx = seatUids.findIndex((uid) => uid === selfPlayer.id);
        onStartGame({
          roomCode: roomState.roomCode,
          gameMode: roomState.gameMode,
          seatProfiles,
          onlineSnapshot: snap,
          mySeatIndex: myIdx >= 0 ? myIdx : 0,
          isOnlineRoom: true,
        });
        return;
      }

      // Single human vs 3 bots
      const orderedProfiles = buildOrderedSeatProfiles(roomState.seats, selfPlayer.id);
      const startedState: WaitingRoomState = {
        ...roomState,
        started: true,
        updatedAt: Date.now(),
      };
      await updateOnlineWaitingRoom(startedState);
      onStartGame({
        roomCode: roomState.roomCode,
        gameMode: roomState.gameMode,
        seatProfiles: orderedProfiles,
        mySeatIndex: 0,
        isOnlineRoom: false,
      });
    } finally {
      setLaunching(false);
    }
  };

  const filledCount = roomState.seats.filter(Boolean).length;
  const isTeamMode = roomState.gameMode === 'team';
  const amIHost =
    isHost || roomState.seats.some((s) => s?.id === selfPlayer.id && s.isHost);

  const renderSeatCard = (seatIdx: number, teamAccent?: 'teamA' | 'teamB') => {
    const player = roomState.seats[seatIdx];
    const isOriginDragging = dragState?.isDragging && dragState.fromSeat === seatIdx;
    const isDropHovered =
      dragState?.isDragging &&
      dragState.hoverSeat === seatIdx &&
      dragState.fromSeat !== seatIdx;
    const isSelected = selectedSeat === seatIdx;
    const isSelf = player?.id === selfPlayer.id;

    return (
      <div
        key={seatIdx}
        data-waiting-seat={seatIdx}
        className={`wr-seat-slot ${player ? 'is-occupied' : 'is-empty'} ${
          teamAccent ? `accent-${teamAccent}` : ''
        } ${isOriginDragging ? 'is-dragging-source' : ''} ${
          isDropHovered ? 'is-drop-target' : ''
        } ${isSelected ? 'is-selected' : ''}`}
        onPointerDown={(e) => handleSeatPointerDown(e, seatIdx, player)}
        onClick={() => handleSeatClick(seatIdx)}
      >
        {player ? (
          <>
            <div className="wr-seat-grip" title="Sürükle & Eş Değiştir">
              <GripVertical size={16} />
            </div>

            <div className="wr-seat-avatar">{player.avatar}</div>

            <div className="wr-seat-info">
              <div className="wr-seat-name-row">
                <span className="wr-seat-name">{player.name}</span>
                {player.isHost && (
                  <span className="wr-role-pill is-host">
                    <Crown size={10} />
                    <span>Kurucu</span>
                  </span>
                )}
                {!player.isHost && isSelf && (
                  <span className="wr-role-pill is-self">Sen</span>
                )}
                {!isSelf && player.kind === 'friend' && (
                  <span className="wr-role-pill is-friend">Arkadaş</span>
                )}
                {player.kind === 'bot' && (
                  <span className="wr-role-pill is-bot">Bot</span>
                )}
              </div>
              <div className="wr-seat-sub">
                <span>
                  {SEAT_LABELS[seatIdx].dir} Koltuğu • Hazır ✓
                </span>
              </div>
            </div>

            {!isSelf && (
              <button
                type="button"
                className="wr-remove-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  removeSeatPlayer(seatIdx);
                }}
                title="Koltuğu Boşalt"
              >
                <X size={14} />
              </button>
            )}
          </>
        ) : (
          <div className="wr-empty-inner">
            <div className="wr-empty-status">
              <span className="wr-waiting-pulse" />
              <div>
                <div className="wr-empty-title">Arkadaş Bekleniyor...</div>
                <div className="wr-empty-sub">
                  {SEAT_LABELS[seatIdx].dir} Koltuğu • Kod #{roomState.roomCode}
                </div>
              </div>
            </div>

            <div className="wr-empty-actions">
              <button
                type="button"
                className="wr-slot-mini-btn is-friend-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  addFriendToSeat(undefined, seatIdx);
                }}
                title="Bu koltuğa test arkadaşı ekle"
              >
                <UserPlus size={12} />
                <span>Arkadaş</span>
              </button>
              <button
                type="button"
                className="wr-slot-mini-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  addBotToSeat(seatIdx);
                }}
                title="Bu koltuğa yapay zeka bot ekle"
              >
                <Bot size={12} />
                <span>Bot</span>
              </button>
            </div>
          </div>
        )}

        {isDropHovered && (
          <div className="wr-drop-overlay">
            <ArrowLeftRight size={14} />
            <span>{player ? 'Yer Değiştir' : 'Buraya Taşı'}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="lobby-shell wr-shell">
      <div className="lobby-ambient-orb lobby-orb-1" aria-hidden="true" />
      <div className="lobby-ambient-orb lobby-orb-2" aria-hidden="true" />

      {/* Top Navigation & Room Code Bar */}
      <header className="lobby-topbar wr-topbar">
        <button type="button" className="lobby-util-btn" onClick={onLeaveRoom}>
          <ArrowLeft size={15} />
          <span>Lobiye Dön</span>
        </button>

        <div className="wr-code-hero-pill">
          <span
            className={`online-net-badge ${onlineEnabled ? 'is-firebase' : 'is-local'}`}
            title={
              onlineEnabled
                ? 'Firebase Realtime Database aktif — farklı cihazlardan gerçek zamanlı bağlanılabilir'
                : 'Firebase .env ayarlanmadığı için yerel çoklu-sekme modunda çalışıyor'
            }
          >
            {onlineEnabled ? <Globe size={11} /> : <Laptop size={11} />}
            <span>{onlineEnabled ? 'ONLINE' : 'YEREL'}</span>
          </span>
          <span className="wr-code-tag">ODA</span>
          <strong className="wr-code-digits">#{roomState.roomCode}</strong>
          <button
            type="button"
            className="lobby-mini-btn"
            onClick={handleCopyCode}
            title="Oda kodunu kopyala"
          >
            {copiedCode ? <Check size={13} color="#34d399" /> : <Copy size={13} />}
            <span>{copiedCode ? 'Kopyalandı' : 'Kodu Kopyala'}</span>
          </button>
          <button
            type="button"
            className="lobby-mini-btn"
            onClick={handleCopyInviteLink}
            title="Arkadaşların için doğrudan davet linkini kopyala"
          >
            {copiedLink ? <Check size={13} color="#34d399" /> : <Link2 size={13} />}
            <span>{copiedLink ? 'Link Kopyalandı' : 'Davet Linki'}</span>
          </button>
        </div>

        <button
          type="button"
          className="lobby-util-btn"
          onClick={onOpenCustomize}
        >
          <span className="lobby-util-swatch" style={{ background: themeSwatch }} />
          <Palette size={15} />
          <span>
            {themeName} · {rackName}
          </span>
        </button>
      </header>

      {/* Main Waiting Room Card */}
      <main className="wr-card">
        {/* Card Header: Title + Live Eşli / Tekli Switcher */}
        <div className="wr-header">
          <div>
            <div className="lobby-kicker">
              <Sparkles size={13} />
              <span>BEKLEME ODASI • {filledCount}/4 OYUNCU MASADA</span>
            </div>
            <h1 className="wr-title">
              Arkadaşlarını Bekle &amp; <span>Eşini Ayarla</span>
            </h1>
          </div>

          <div className="wr-mode-switcher">
            <button
              type="button"
              className={`wr-mode-pill ${isTeamMode ? 'active is-team' : ''}`}
              onClick={() => handleModeChange('team')}
            >
              <Users size={15} />
              <span>Eşli (2 Takım)</span>
            </button>
            <button
              type="button"
              className={`wr-mode-pill ${!isTeamMode ? 'active is-solo' : ''}`}
              onClick={() => handleModeChange('solo')}
            >
              <User size={15} />
              <span>Tekli (4 Kişi)</span>
            </button>
          </div>
        </div>

        {/* Local-Mode Info Banner when Firebase .env is not configured yet */}
        {!onlineEnabled && (
          <div className="wr-local-warning-bar">
            <Laptop size={15} color="#fde68a" style={{ flexShrink: 0 }} />
            <span>
              <strong>Yerel Mod Aktif (Firebase bağlı değil):</strong> Aynı cihazda farklı
              sekmeler arasında canlı oynayabilirsin. <strong>Farklı telefon/bilgisayardaki</strong>{' '}
              arkadaşının odada görünmesi için <code>.env</code> (veya Vercel Environment Variables)
              içine ücretsiz Firebase bilgilerini eklemelisin.
            </span>
          </div>
        )}

        {/* Drag & Drop Instruction Strip */}
        <div className="wr-drag-hint-bar">
          <ArrowLeftRight size={15} color="#fbbf24" />
          <span>
            {swapBanner ? (
              <strong style={{ color: '#6ee7b7' }}>{swapBanner}</strong>
            ) : isTeamMode ? (
              <>
                <strong>Sürükle &amp; Bırak:</strong> Herhangi bir oyuncuyu tutup başka bir
                koltuğa veya karşı takıma sürükleyerek eşleri anında değiştirebilirsin.
              </>
            ) : (
              <>
                <strong>Sürükle &amp; Bırak:</strong> Oyuncuları koltuklar arasında sürükleyerek
                masa oturma sırasını ayarlayabilirsin.
              </>
            )}
          </span>
        </div>

        {/* Interactive Team / Seat Zones */}
        {isTeamMode ? (
          <div className="wr-teams-grid">
            {/* Team A: Seat 0 (South) & Seat 2 (North) */}
            <div className="wr-team-panel team-a-panel">
              <div className="wr-team-head">
                <div className="wr-team-title-wrap">
                  <span className="wr-team-dot dot-a" />
                  <span className="wr-team-title">Takım A</span>
                  <span className="wr-team-subtitle">Güney ↔ Kuzey (Ortak)</span>
                </div>
                <span className="wr-team-count">
                  {[roomState.seats[0], roomState.seats[2]].filter(Boolean).length}/2
                </span>
              </div>
              <div className="wr-seat-stack">
                {renderSeatCard(0, 'teamA')}
                {renderSeatCard(2, 'teamA')}
              </div>
            </div>

            {/* Center VS Divider */}
            <div className="wr-vs-column" aria-hidden="true">
              <div className="wr-vs-badge">VS</div>
            </div>

            {/* Team B: Seat 1 (East) & Seat 3 (West) */}
            <div className="wr-team-panel team-b-panel">
              <div className="wr-team-head">
                <div className="wr-team-title-wrap">
                  <span className="wr-team-dot dot-b" />
                  <span className="wr-team-title">Takım B</span>
                  <span className="wr-team-subtitle">Doğu ↔ Batı (Ortak)</span>
                </div>
                <span className="wr-team-count">
                  {[roomState.seats[1], roomState.seats[3]].filter(Boolean).length}/2
                </span>
              </div>
              <div className="wr-seat-stack">
                {renderSeatCard(1, 'teamB')}
                {renderSeatCard(3, 'teamB')}
              </div>
            </div>
          </div>
        ) : (
          <div className="wr-solo-grid">
            {[0, 1, 2, 3].map((idx) => renderSeatCard(idx))}
          </div>
        )}

        {/* Quick Friend Invite / Fill Bots Bar */}
        <form
          className="wr-add-friend-bar"
          onSubmit={(e) => {
            e.preventDefault();
            addFriendToSeat(friendNameInput);
          }}
        >
          <div className="wr-add-friend-input-group">
            <UserPlus size={16} color="#6ee7b7" />
            <input
              type="text"
              className="wr-friend-input"
              value={friendNameInput}
              onChange={(e) => setFriendNameInput(e.target.value)}
              placeholder={
                onlineEnabled
                  ? 'Arkadaşların #kod ile bağlanabilir — veya test için isim ekle...'
                  : 'Arkadaş kullanıcı adı ekle (veya başka sekmeden #kod ile katıl)...'
              }
              maxLength={16}
              disabled={filledCount >= 4}
            />
          </div>
          <div className="wr-add-friend-btns">
            <button
              type="submit"
              className="wr-secondary-btn"
              disabled={filledCount >= 4}
            >
              <UserPlus size={14} />
              <span>{friendNameInput.trim() ? 'Odaya Ekle' : 'Arkadaş Geldi (Test)'}</span>
            </button>
            {filledCount < 4 && (
              <button
                type="button"
                className="wr-secondary-btn"
                onClick={fillEmptyWithBots}
              >
                <Bot size={14} />
                <span>Boşları Botla Doldur</span>
              </button>
            )}
          </div>
        </form>

        {/* Bottom Start Bar */}
        <div className="wr-footer">
          <div className="wr-footer-info">
            <div className="wr-footer-status">
              {filledCount === 4 ? (
                <span style={{ color: '#6ee7b7' }}>
                  ✓ Tüm koltuklar dolu (4/4) — Masa başlamaya hazır!
                </span>
              ) : (
                <span>
                  <strong>{4 - filledCount} koltuk</strong> arkadaş bekliyor. Başlatırsan boş
                  koltuklar otomatik bot ile tamamlanır.
                </span>
              )}
            </div>
            {isTeamMode && (
              <div className="wr-footer-matchup">
                Takım A:{' '}
                <strong>
                  {roomState.seats[0]?.name ?? 'Boş'} &amp; {roomState.seats[2]?.name ?? 'Boş'}
                </strong>{' '}
                vs Takım B:{' '}
                <strong>
                  {roomState.seats[1]?.name ?? 'Boş'} &amp; {roomState.seats[3]?.name ?? 'Boş'}
                </strong>
              </div>
            )}
          </div>

          {amIHost || !onlineEnabled ? (
            <button
              type="button"
              className="lobby-primary-cta wr-start-cta"
              onClick={handleLaunchGame}
              disabled={launching}
            >
              <Play size={18} fill="currentColor" />
              <span>
                {launching
                  ? 'Masa Hazırlanıyor...'
                  : filledCount === 4
                  ? `Oyunu Başlat (${isTeamMode ? 'Eşli' : 'Tekli'})`
                  : `Oyunu Başlat (${filledCount}/4 · Boşlar Bot)`}
              </span>
            </button>
          ) : (
            <div className="wr-guest-wait-pill">
              <span className="wr-waiting-pulse" />
              <span>Oda kurucusunun başlatması bekleniyor...</span>
            </div>
          )}
        </div>
      </main>

      {/* Floating Drag Ghost Card */}
      {dragState?.isDragging && (
        <div
          className="wr-drag-ghost"
          style={{
            left: dragState.x,
            top: dragState.y,
          }}
        >
          <span className="wr-seat-avatar">{dragState.player.avatar}</span>
          <div>
            <div className="wr-seat-name">{dragState.player.name}</div>
            <div className="wr-seat-sub">Bırakacağın koltuğu seç</div>
          </div>
        </div>
      )}
    </div>
  );
};
