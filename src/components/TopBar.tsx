import React, { useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Hash,
  HelpCircle,
  LogOut,
  MessageSquare,
  Palette,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { OKEY_COLOR_RULES, TILE_COLORS } from '../engine/tiles';
import { GameState } from '../engine/types';
import { OkeyTile } from './OkeyTile';

interface TopBarProps {
  gameState: GameState;
  roomCode: string;
  soundEnabled: boolean;
  chatOpen: boolean;
  unreadChat: number;
  onToggleSound: () => void;
  onToggleChat: () => void;
  onOpenScoreboard: () => void;
  onOpenCustomize: () => void;
  onOpenRules: () => void;
  onNewRound: () => void;
  onLeaveRoom: () => void;
  onToggleBotTakeover: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  gameState,
  roomCode,
  soundEnabled,
  chatOpen,
  unreadChat,
  onToggleSound,
  onToggleChat,
  onOpenScoreboard,
  onOpenCustomize,
  onOpenRules,
  onNewRound,
  onLeaveRoom,
  onToggleBotTakeover,
}) => {
  const isHumanBotTakeover = Boolean(gameState.players[0]?.botTakeover);
  const [showOkeyInfo, setShowOkeyInfo] = useState(false);
  const [copiedRoom, setCopiedRoom] = useState(false);
  const { okeyConfig, settings } = gameState;
  const activeRule = OKEY_COLOR_RULES[okeyConfig.okeyColor];

  const okeyPreviewTile = {
    id: 'okey-preview',
    color: okeyConfig.okeyColor,
    value: okeyConfig.okeyValue,
    copyIndex: 0 as const,
    isFalseJoker: false,
  };

  const handleCopyRoom = () => {
    navigator.clipboard?.writeText(roomCode).catch(() => {});
    setCopiedRoom(true);
    window.setTimeout(() => setCopiedRoom(false), 1500);
  };

  return (
    <header className="top-hud">
      {/* Left: Clean Room Code Pill + Leave Lobby */}
      <div className="hud-room-box">
        <button
          type="button"
          className="room-code-pill"
          onClick={handleCopyRoom}
          title="Oda kodunu kopyalamak için tıkla"
        >
          <Hash size={14} color="#fde68a" />
          <span className="room-code-label">ODA</span>
          <strong className="room-code-num">{roomCode}</strong>
          {copiedRoom ? (
            <Check size={13} color="#34d399" />
          ) : (
            <Copy size={12} style={{ opacity: 0.65 }} />
          )}
        </button>

        <span className="pill-tag" style={{ fontSize: 11, color: settings.gameMode === 'team' ? '#6ee7b7' : '#93c5fd' }}>
          {settings.gameMode === 'team' ? 'Eşli' : 'Tekli'}
        </span>

        <button
          type="button"
          className={`hud-conn-pill ${isHumanBotTakeover ? 'is-bot-cover' : 'is-online'}`}
          onClick={onToggleBotTakeover}
          title={
            isHumanBotTakeover
              ? 'Bot şu an senin yerine oynuyor — oyuna geri dönmek için tıkla'
              : 'Bağlısın — bağlantın koparsa Bot otomatik devralır (test etmek için tıkla)'
          }
        >
          {isHumanBotTakeover ? <Bot size={13} /> : <Wifi size={13} />}
          <span>{isHumanBotTakeover ? 'Bot Devraldı' : 'Bağlı'}</span>
        </button>

        <button
          type="button"
          className="hud-btn"
          style={{ height: 32, padding: '0 9px' }}
          onClick={onLeaveRoom}
          title="Lobiye Dön (Devam eden maçta yerine Bot oynar, istediğin an geri dönebilirsin)"
        >
          <LogOut size={14} />
        </button>
      </div>

      {/* Center: Prominent Okey Color Multiplier & Penalty Badge */}
      <div
        className="okey-rule-badge"
        onClick={() => setShowOkeyInfo((v) => !v)}
        title="Okey rengi ceza ve çarpan tablosunu görmek için tıklayın"
      >
        <OkeyTile tile={okeyPreviewTile} okeyConfig={okeyConfig} size="xs" />

        <div
          className="okey-color-chip"
          style={{ background: activeRule.badgeBg }}
        >
          <span>★</span>
          <span>{okeyConfig.colorLabel} OKEY</span>
        </div>

        <div className="okey-rule-metrics">
          <div className="okey-metric">
            <span className="okey-metric-label">Çarpan</span>
            <span className="okey-metric-value" style={{ color: '#fde68a' }}>
              {okeyConfig.multiplier}x
            </span>
          </div>
          <div className="okey-metric">
            <span className="okey-metric-label">Açmama</span>
            <span className="okey-metric-value" style={{ color: '#fca5a5' }}>
              {okeyConfig.noOpenPenalty}
            </span>
          </div>
        </div>

        {showOkeyInfo && (
          <div
            className="okey-rule-popover"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: 13,
                marginBottom: 8,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>Okey Rengi Ceza &amp; Çarpan Tablosu</span>
              <span style={{ fontSize: 11, opacity: 0.6 }}>7 El Tur</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {TILE_COLORS.map((c) => {
                const r = OKEY_COLOR_RULES[c];
                const isCurrent = c === okeyConfig.okeyColor;
                return (
                  <div
                    key={c}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '6px 9px',
                      borderRadius: 10,
                      background: isCurrent
                        ? 'rgba(255,255,255,0.14)'
                        : 'rgba(255,255,255,0.04)',
                      border: isCurrent
                        ? `1px solid ${r.accentHex}`
                        : '1px solid rgba(255,255,255,0.06)',
                      fontSize: 12,
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        fontWeight: 700,
                      }}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: r.accentHex,
                        }}
                      />
                      {r.label} Okey {isCurrent ? ' (Aktif)' : ''}
                    </span>
                    <span style={{ fontWeight: 700, color: '#fde68a' }}>
                      {r.multiplier}x • Açmama {r.noOpenPenalty}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Right Controls */}
      <div className="hud-actions">
        <button
          className="hud-btn"
          onClick={onOpenScoreboard}
          title="Canlı Puan Tablosu"
        >
          <Trophy size={16} color="#fbbf24" />
          <span className="btn-label">Tablo</span>
        </button>

        <button
          className="hud-btn"
          onClick={onOpenCustomize}
          title="Tema ve Istaka Özelleştir"
        >
          <Palette size={16} />
          <span className="btn-label">Tema &amp; Istaka</span>
        </button>

        <button
          className={`hud-btn ${chatOpen ? 'active' : ''}`}
          onClick={onToggleChat}
          title="Sohbet Paneli"
        >
          <MessageSquare size={16} />
          <span className="btn-label">Sohbet</span>
          {unreadChat > 0 && !chatOpen && (
            <span className="unread-dot">{unreadChat}</span>
          )}
        </button>

        <button
          className="hud-btn"
          onClick={onToggleSound}
          title={soundEnabled ? 'Sesi Kapat' : 'Sesi Aç'}
        >
          {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>

        <button
          className="hud-btn"
          onClick={onOpenRules}
          title="17 Açar Kuralları"
        >
          <HelpCircle size={16} />
        </button>

        <button className="hud-btn" onClick={onNewRound} title="Yeni El Dağıt">
          <RotateCcw size={16} />
        </button>
      </div>
    </header>
  );
};
