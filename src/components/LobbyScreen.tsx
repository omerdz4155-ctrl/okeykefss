import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Copy,
  DoorOpen,
  Globe,
  Hash,
  Laptop,
  Palette,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { OKEY_COLOR_RULES, TILE_COLORS } from '../engine/tiles';
import { GameMode } from '../engine/types';
import { isOnlineMultiplayerEnabled } from '../online/multiplayerService';
import { PersistedMatchSession } from '../utils/sessionPersistence';

export interface RoomSessionInfo {
  roomCode: string;
  gameMode: GameMode;
  playerName: string;
  playerAvatar: string;
  isHost: boolean;
  quickBotStart?: boolean;
}

interface StoredRoomRecord {
  code: string;
  gameMode: GameMode;
  hostName: string;
  createdAt: number;
}

const AVATARS = ['👑', '🦁', '🎯', '⚡', '💎', '🃏', '🔥', '🌟'];

export function generateRoomCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function loadStoredRooms(): StoredRoomRecord[] {
  try {
    const raw = localStorage.getItem('okey17_rooms');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredRoom(record: StoredRoomRecord) {
  const existing = loadStoredRooms().filter((r) => r.code !== record.code);
  const next = [record, ...existing].slice(0, 6);
  localStorage.setItem('okey17_rooms', JSON.stringify(next));
}

interface LobbyScreenProps {
  initialName: string;
  initialAvatar: string;
  initialGameMode: GameMode;
  themeName: string;
  themeSwatch: string;
  rackName: string;
  resumableMatch: PersistedMatchSession | null;
  joinLoading?: boolean;
  externalJoinError?: string | null;
  onResumeMatch: () => void;
  onDismissResumableMatch: () => void;
  onEnterWaitingRoom: (session: RoomSessionInfo) => void;
  onQuickPlayBots: (session: RoomSessionInfo) => void;
  onOpenCustomize: () => void;
  onOpenRules: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  initialName,
  initialAvatar,
  initialGameMode,
  themeName,
  themeSwatch,
  rackName,
  resumableMatch,
  joinLoading,
  externalJoinError,
  onResumeMatch,
  onDismissResumableMatch,
  onEnterWaitingRoom,
  onQuickPlayBots,
  onOpenCustomize,
  onOpenRules,
}) => {
  const [playerName, setPlayerName] = useState(initialName);
  const [playerAvatar, setPlayerAvatar] = useState(initialAvatar);
  const [gameMode, setGameMode] = useState<GameMode>(initialGameMode);
  const [activeTab, setActiveTab] = useState<'create' | 'join'>('create');

  const [createdCode, setCreatedCode] = useState<string>(() => generateRoomCode());
  const [copied, setCopied] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [recentRooms] = useState<StoredRoomRecord[]>(() => loadStoredRooms());

  // Auto-detect ?oda=XXXXXX invite link in URL
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const invited = params.get('oda');
      if (invited && invited.trim().length >= 4) {
        setJoinCode(invited.trim().toUpperCase());
        setActiveTab('join');
      }
    } catch {
      // Ignore invalid URL
    }
  }, []);

  const onlineEnabled = isOnlineMultiplayerEnabled();
  const displayName = playerName.trim() || 'Sen';

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(createdCode).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleCreateFriendsRoom = () => {
    saveStoredRoom({
      code: createdCode,
      gameMode,
      hostName: displayName,
      createdAt: Date.now(),
    });
    onEnterWaitingRoom({
      roomCode: createdCode,
      gameMode,
      playerName: displayName,
      playerAvatar,
      isHost: true,
    });
  };

  const handleJoinFriendsRoom = (e?: React.FormEvent, presetCode?: string) => {
    e?.preventDefault();
    const raw = (presetCode ?? joinCode).replace(/\s+/g, '').toUpperCase();
    if (raw.length < 4 || raw.length > 10) {
      setJoinError('Lütfen geçerli bir oda kodu girin (örn. 482917).');
      return;
    }
    setJoinError(null);
    const found = loadStoredRooms().find((r) => r.code.toUpperCase() === raw);
    const resolvedMode: GameMode = found ? found.gameMode : gameMode;

    saveStoredRoom({
      code: raw,
      gameMode: resolvedMode,
      hostName: found?.hostName ?? displayName,
      createdAt: Date.now(),
    });

    onEnterWaitingRoom({
      roomCode: raw,
      gameMode: resolvedMode,
      playerName: displayName,
      playerAvatar,
      isHost: false,
    });
  };

  const handleQuickBots = () => {
    const code = generateRoomCode();
    onQuickPlayBots({
      roomCode: code,
      gameMode,
      playerName: displayName,
      playerAvatar,
      isHost: true,
      quickBotStart: true,
    });
  };

  return (
    <div className="lobby-shell">
      {/* Ambient spotlights */}
      <div className="lobby-ambient-orb lobby-orb-1" aria-hidden="true" />
      <div className="lobby-ambient-orb lobby-orb-2" aria-hidden="true" />

      {/* Top Floating Bar */}
      <header className="lobby-topbar">
        <div className="lobby-brand-pill">
          <span className="lobby-brand-dot" />
          <span>VIP OKEY SALONU</span>
          <span className="lobby-brand-sep">•</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {onlineEnabled ? (
              <>
                <Globe size={11} color="#34d399" />
                <span style={{ color: '#6ee7b7' }}>ONLINE (FIREBASE)</span>
              </>
            ) : (
              <>
                <Laptop size={11} color="#fde68a" />
                <span>YEREL MOD</span>
              </>
            )}
          </span>
        </div>

        <div className="lobby-topbar-actions">
          <button
            type="button"
            className="lobby-util-btn"
            onClick={onOpenCustomize}
            title="Masa Teması ve Istaka Seç"
          >
            <span
              className="lobby-util-swatch"
              style={{ background: themeSwatch }}
            />
            <Palette size={15} />
            <span>
              {themeName} · {rackName}
            </span>
          </button>

          <button
            type="button"
            className="lobby-util-btn"
            onClick={onOpenRules}
            title="Oyun Kuralları"
          >
            <BookOpen size={15} />
            <span>Kurallar</span>
          </button>
        </div>
      </header>

      {/* Main 2-Column Stage */}
      <div className="lobby-stage">
        {/* LEFT COLUMN: Hero, 3D Tile Showcase, Live Table Preview, Okey Plaques */}
        <section className="lobby-hero-col">
          {/* Tactile 3D Okey Tile Fan */}
          <div className="lobby-tile-fan" aria-hidden="true">
            <div className="hero-okey-tile tile-pos-1">
              <span className="hero-tile-num" style={{ color: '#dc2626' }}>
                7
              </span>
              <span className="hero-tile-dot" style={{ background: '#dc2626' }} />
            </div>

            <div className="hero-okey-tile tile-pos-2">
              <span className="hero-tile-num" style={{ color: '#0f172a' }}>
                11
              </span>
              <span className="hero-tile-dot" style={{ background: '#0f172a' }} />
            </div>

            <div className="hero-okey-tile tile-pos-3 is-star-okey">
              <span className="hero-tile-star-band">★</span>
              <span className="hero-tile-num" style={{ color: '#2563eb' }}>
                13
              </span>
              <span className="hero-tile-dot" style={{ background: '#2563eb' }} />
            </div>

            <div className="hero-okey-tile tile-pos-4">
              <span className="hero-tile-num" style={{ color: '#d97706' }}>
                5
              </span>
              <span className="hero-tile-dot" style={{ background: '#d97706' }} />
            </div>

            <div className="hero-okey-tile tile-pos-5 is-fake-showcase">
              <span className="hero-tile-diamond" style={{ color: '#2563eb' }}>
                ❖
              </span>
            </div>
          </div>

          <div className="lobby-hero-text">
            <div className="lobby-kicker">
              <Sparkles size={13} />
              <span>KLASİK 17 AÇAR • ARTIRMALI BARAJ</span>
            </div>
            <h1 className="lobby-hero-title">
              17 Açar <span>Okey</span>
            </h1>
            <p className="lobby-hero-desc">
              Özel okey rengi çarpanları, çift &amp; okey biter katları, gerçekçi 3D ıstaka ve
              arkadaşlarınla sürükle-bırak eş seçimiyle VIP masadaki yerini al.
            </p>
          </div>

          {/* Live Mini Table Preview */}
          <div className="lobby-table-preview">
            <div className="lobby-preview-head">
              <span className="lobby-preview-label">MASA DÜZENİ ÖNİZLEME</span>
              <span className={`lobby-preview-badge ${gameMode === 'team' ? 'is-team' : 'is-solo'}`}>
                {gameMode === 'team' ? 'Eşli • 2 Takım (2v2)' : 'Tekli • 4 Oyuncu'}
              </span>
            </div>

            <div className="lobby-mini-felt">
              {gameMode === 'team' && (
                <>
                  <div className="mini-bond-vertical" aria-hidden="true" />
                  <div className="mini-bond-horizontal" aria-hidden="true" />
                </>
              )}

              <div className={`mini-seat seat-n ${gameMode === 'team' ? 'team-a' : ''}`}>
                <span className="mini-seat-av">⚡</span>
                <span className="mini-seat-name">Eşin</span>
                {gameMode === 'team' && <span className="mini-seat-tag tag-a">Takım A</span>}
              </div>

              <div className={`mini-seat seat-w ${gameMode === 'team' ? 'team-b' : ''}`}>
                <span className="mini-seat-av">✨</span>
                <span className="mini-seat-name">Oyuncu 4</span>
              </div>

              <div className="mini-table-emblem">
                <span className="mini-emblem-num">17</span>
                <span className="mini-emblem-sub">
                  {gameMode === 'team' ? 'ORTAK' : 'TEKLİ'}
                </span>
              </div>

              <div className={`mini-seat seat-e ${gameMode === 'team' ? 'team-b' : ''}`}>
                <span className="mini-seat-av">💎</span>
                <span className="mini-seat-name">Oyuncu 2</span>
              </div>

              <div className="mini-seat seat-s is-you">
                <span className="mini-seat-av">{playerAvatar}</span>
                <span className="mini-seat-name">{displayName}</span>
                {gameMode === 'team' && <span className="mini-seat-tag tag-a">Takım A</span>}
              </div>
            </div>
          </div>

          {/* 4 Okey Color Multiplier Plaques */}
          <div className="lobby-okey-cards">
            {TILE_COLORS.map((c) => {
              const r = OKEY_COLOR_RULES[c];
              return (
                <div
                  key={c}
                  className="lobby-okey-plaque"
                  style={{ '--okey-accent': r.accentHex } as React.CSSProperties}
                >
                  <div className="lobby-plaque-top">
                    <span
                      className="lobby-plaque-dot"
                      style={{ background: r.accentHex }}
                    />
                    <span className="lobby-plaque-name">{r.label}</span>
                  </div>
                  <div className="lobby-plaque-stats">
                    <strong>{r.multiplier}×</strong>
                    <span>{r.noOpenPenalty}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* RIGHT COLUMN: Interactive Room & Profile Console */}
        <section className="lobby-console-card">
          {/* Active Match Reconnect Banner (if player disconnected or left mid-game while Bot covered) */}
          {resumableMatch && (
            <div className="lobby-resume-banner">
              <div className="lobby-resume-top">
                <div className="lobby-resume-title">
                  <Bot size={15} color="#fde68a" />
                  <span>
                    Devam Eden Maç · <strong>#{resumableMatch.roomCode}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  className="lobby-resume-close"
                  onClick={onDismissResumableMatch}
                  title="Kayıtlı maçı kapat"
                >
                  <X size={13} />
                </button>
              </div>
              <div className="lobby-resume-desc">
                El {resumableMatch.gameState.roundNumber}/
                {resumableMatch.gameState.settings.maxRounds} (
                {resumableMatch.gameState.settings.gameMode === 'team' ? 'Eşli' : 'Tekli'}) •
                Yerine <strong>Bot</strong> devraldı, kaldığın yerden devam edebilirsin!
              </div>
              <button
                type="button"
                className="lobby-resume-cta"
                onClick={onResumeMatch}
              >
                <RotateCcw size={15} />
                <span>Oyuna Geri Dön (#{resumableMatch.roomCode})</span>
              </button>
            </div>
          )}

          {/* Profile Block */}
          <div className="console-section">
            <div className="console-section-head">
              <span className="lobby-label">OYUNCU PROFİLİ</span>
              <span className="console-hint">Bekleme odasında &amp; masada görünür</span>
            </div>

            <div className="lobby-profile-box">
              <div className="lobby-active-avatar" aria-hidden="true">
                {playerAvatar}
              </div>
              <input
                type="text"
                className="lobby-input"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Kullanıcı adını yaz..."
                maxLength={16}
              />
            </div>

            <div className="lobby-avatar-row">
              {AVATARS.map((av) => (
                <button
                  key={av}
                  type="button"
                  className={`lobby-avatar-btn ${playerAvatar === av ? 'selected' : ''}`}
                  onClick={() => setPlayerAvatar(av)}
                  aria-label={`Avatar ${av}`}
                >
                  {av}
                </button>
              ))}
            </div>
          </div>

          {/* Game Mode Block: Eşli vs Tekli */}
          <div className="console-section">
            <div className="console-section-head">
              <span className="lobby-label">EŞLİ / TEKLİ MOD SEÇİMİ</span>
              <span className="console-hint">Odada da değiştirilebilir</span>
            </div>

            <div className="lobby-mode-grid">
              <button
                type="button"
                className={`lobby-mode-card ${gameMode === 'team' ? 'selected team-selected' : ''}`}
                onClick={() => setGameMode('team')}
              >
                <div className="lobby-mode-top">
                  <span className="lobby-mode-icon is-emerald">
                    <Users size={16} />
                  </span>
                  <div className="lobby-mode-title-wrap">
                    <span className="lobby-mode-name">Eşli (2 Takım)</span>
                    <span className="lobby-mode-pill">Sürükle-Bırak Eş Seç</span>
                  </div>
                </div>
                <div className="lobby-mode-desc">
                  2’şerli takımlar; cezalar ve biterler ortak hesaplanır.
                </div>
              </button>

              <button
                type="button"
                className={`lobby-mode-card ${gameMode === 'solo' ? 'selected solo-selected' : ''}`}
                onClick={() => setGameMode('solo')}
              >
                <div className="lobby-mode-top">
                  <span className="lobby-mode-icon is-blue">
                    <User size={16} />
                  </span>
                  <div className="lobby-mode-title-wrap">
                    <span className="lobby-mode-name">Tekli (4 Kişi)</span>
                  </div>
                </div>
                <div className="lobby-mode-desc">
                  4 oyuncu bireysel yarışır; 7 el sonunda en düşük skor kazanır.
                </div>
              </button>
            </div>
          </div>

          {/* Arkadaşlarınla Oyna Section */}
          <div className="console-section">
            <div className="console-section-head">
              <span className="lobby-label">ARKADAŞLARINLA OYNA</span>
              <span className="console-hint">Oda kur, bekle &amp; eşini seç</span>
            </div>

            <div className="lobby-tabs">
              <button
                type="button"
                className={`lobby-tab-btn ${activeTab === 'create' ? 'active' : ''}`}
                onClick={() => setActiveTab('create')}
              >
                <PlusCircle size={16} />
                <span>Oda Kur &amp; Bekle</span>
              </button>
              <button
                type="button"
                className={`lobby-tab-btn ${activeTab === 'join' ? 'active' : ''}`}
                onClick={() => setActiveTab('join')}
              >
                <DoorOpen size={16} />
                <span>Odaya Katıl</span>
              </button>
            </div>

            {activeTab === 'create' ? (
              <div className="lobby-action-box">
                <div className="lobby-code-ticket">
                  <div className="lobby-ticket-top">
                    <span className="lobby-code-caption">
                      <Hash size={11} />
                      <span>ODA KODUN</span>
                    </span>
                    <div className="lobby-ticket-btns">
                      <button
                        type="button"
                        className="lobby-mini-btn"
                        onClick={handleCopyCode}
                        title="Oda kodunu kopyala"
                      >
                        {copied ? <Check size={13} color="#34d399" /> : <Copy size={13} />}
                        <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
                      </button>
                      <button
                        type="button"
                        className="lobby-mini-btn icon-only"
                        onClick={() => setCreatedCode(generateRoomCode())}
                        title="Yeni oda kodu üret"
                      >
                        <RefreshCw size={13} />
                      </button>
                    </div>
                  </div>

                  <div className="lobby-digit-row" aria-label={`Oda kodu ${createdCode}`}>
                    {createdCode.split('').map((digit, idx) => (
                      <span key={idx} className="lobby-digit-cell">
                        {digit}
                      </span>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  className="lobby-primary-cta"
                  onClick={handleCreateFriendsRoom}
                >
                  <Users size={18} />
                  <span>
                    Arkadaşlarınla Oyna • Oda Kur ({gameMode === 'team' ? 'Eşli' : 'Tekli'})
                  </span>
                </button>
              </div>
            ) : (
              <form className="lobby-action-box" onSubmit={handleJoinFriendsRoom}>
                <div className="lobby-join-input-wrap">
                  <span className="lobby-join-hash">#</span>
                  <input
                    type="text"
                    className="lobby-join-input"
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.toUpperCase());
                      if (joinError) setJoinError(null);
                    }}
                    placeholder="482917"
                    maxLength={10}
                  />
                </div>

                {(joinError || externalJoinError) && (
                  <div className="lobby-error-msg">{joinError || externalJoinError}</div>
                )}

                <button
                  type="submit"
                  className="lobby-primary-cta"
                  disabled={joinLoading}
                >
                  <DoorOpen size={18} />
                  <span>{joinLoading ? 'Odaya Bağlanılıyor...' : 'Arkadaş Odasına Katıl'}</span>
                </button>

                {recentRooms.length > 0 && (
                  <div className="lobby-recent-wrap">
                    <div className="lobby-recent-label">Son Odalar (Tek Tıkla Katıl)</div>
                    <div className="lobby-recent-chips">
                      {recentRooms.map((rm) => (
                        <button
                          key={rm.code}
                          type="button"
                          className="lobby-recent-chip"
                          onClick={() => handleJoinFriendsRoom(undefined, rm.code)}
                        >
                          <span className="recent-code">#{rm.code}</span>
                          <span className="recent-mode">
                            {rm.gameMode === 'team' ? 'Eşli' : 'Tekli'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            )}

            {/* Quick Bot Game Secondary Option */}
            <button
              type="button"
              className="lobby-quick-bots-btn"
              onClick={handleQuickBots}
            >
              <Bot size={15} />
              <span>
                Hızlı Oyna (Botlarla Direkt {gameMode === 'team' ? 'Eşli' : 'Tekli'} Başla)
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
