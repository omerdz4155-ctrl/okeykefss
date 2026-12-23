import React from 'react';
import { AlertTriangle, Crown, Maximize2, Sparkles, Trophy, Users, X } from 'lucide-react';
import { formatOpeningValue } from '../engine/melds';
import { OKEY_COLOR_RULES, TILE_COLORS } from '../engine/tiles';
import { GameState, Player, TeamId } from '../engine/types';

function getNetScore(p: Player): number {
  return p.totalPenalty - p.totalBiter * 100;
}

interface LiveTeamAggregate {
  teamId: TeamId;
  label: string;
  members: Player[];
  totalPenalty: number;
  totalBiter: number;
  midRoundPenalty: number;
  netScore: number;
  isMyTeam: boolean;
}

function getLiveTeams(players: Player[]): LiveTeamAggregate[] {
  const build = (teamId: TeamId): LiveTeamAggregate => {
    const members = players.filter((p) => p.teamId === teamId);
    const totalPenalty = members.reduce((s, p) => s + p.totalPenalty, 0);
    const totalBiter = members.reduce((s, p) => s + p.totalBiter, 0);
    const midRoundPenalty = members.reduce((s, p) => s + p.midRoundPenalty, 0);
    return {
      teamId,
      label:
        members.length >= 2
          ? `${members[0].name} & ${members[1].name}`
          : teamId === 'teamA'
          ? 'Takım A'
          : 'Takım B',
      members,
      totalPenalty,
      totalBiter,
      midRoundPenalty,
      netScore: totalPenalty - totalBiter * 100,
      isMyTeam: members.some((m) => m.isHuman),
    };
  };
  return [build('teamA'), build('teamB')];
}

interface MiniScoreboardProps {
  gameState: GameState;
  onExpand: () => void;
}

/**
 * Always-visible sleek compact live scoreboard card tucked in the top-left corner of the table.
 * Automatically renders 2 Teams in Eşli mode or 4 Players in Tekli mode!
 */
export const MiniScoreboardWidget: React.FC<MiniScoreboardProps> = ({
  gameState,
  onExpand,
}) => {
  const isTeamMode = gameState.settings.gameMode === 'team';

  if (isTeamMode) {
    const rankedTeams = getLiveTeams(gameState.players).sort(
      (a, b) => a.netScore - b.netScore
    );
    return (
      <button
        type="button"
        className="mini-scoreboard-card"
        onClick={onExpand}
        title="Detaylı Eşli 7 El Yazboz Tablosunu Aç"
      >
        <div className="mini-sb-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Users size={12} color="#fbbf24" />
            <span>
              Eşli • El {gameState.roundNumber}/{gameState.settings.maxRounds}
            </span>
          </span>
          <Maximize2 size={11} style={{ opacity: 0.65 }} />
        </div>

        <div className="mini-sb-rows">
          {rankedTeams.map((t, idx) => (
            <div
              key={t.teamId}
              className={`mini-sb-row ${t.isMyTeam ? 'is-me' : ''} ${
                idx === 0 ? 'is-leader' : ''
              }`}
            >
              <span className="mini-sb-rank">
                {idx === 0 ? <Crown size={10} color="#fbbf24" /> : '2.'}
              </span>
              <span className="mini-sb-name" title={t.label}>
                {t.label}
              </span>
              {t.totalBiter > 0 && (
                <span
                  className="mini-biter-pill"
                  title={`${t.totalBiter} Biter (-${t.totalBiter * 100})`}
                >
                  {t.totalBiter}B
                </span>
              )}
              <span
                className="mini-sb-score"
                style={{
                  color: t.netScore <= 0 ? '#6ee7b7' : idx === 1 ? '#fca5a5' : '#e2e8f0',
                }}
              >
                {t.netScore}
              </span>
            </div>
          ))}
        </div>
      </button>
    );
  }

  const ranked = [...gameState.players].sort(
    (a, b) => getNetScore(a) - getNetScore(b)
  );

  return (
    <button
      type="button"
      className="mini-scoreboard-card"
      onClick={onExpand}
      title="Detaylı 7 El Yazboz Tablosunu Aç"
    >
      <div className="mini-sb-header">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Trophy size={12} color="#fbbf24" />
          <span>
            Tablo • {gameState.roundNumber}/{gameState.settings.maxRounds}
          </span>
        </span>
        <Maximize2 size={11} style={{ opacity: 0.65 }} />
      </div>

      <div className="mini-sb-rows">
        {ranked.map((p, idx) => {
          const net = getNetScore(p);
          return (
            <div
              key={p.id}
              className={`mini-sb-row ${p.isHuman ? 'is-me' : ''} ${
                idx === 0 ? 'is-leader' : ''
              }`}
            >
              <span className="mini-sb-rank">
                {idx === 0 ? <Crown size={10} color="#fbbf24" /> : `${idx + 1}.`}
              </span>
              <span className="mini-sb-name">
                {p.avatar} {p.name}
              </span>
              {p.totalBiter > 0 && (
                <span
                  className="mini-biter-pill"
                  title={`${p.totalBiter} Biter (-${p.totalBiter * 100})`}
                >
                  {p.totalBiter}B
                </span>
              )}
              <span
                className="mini-sb-score"
                style={{
                  color:
                    net <= 0
                      ? '#6ee7b7'
                      : idx === ranked.length - 1
                      ? '#fca5a5'
                      : '#e2e8f0',
                }}
              >
                {net}
              </span>
            </div>
          );
        })}
      </div>
    </button>
  );
};

interface ScoreboardModalProps {
  isOpen: boolean;
  gameState: GameState;
  onClose: () => void;
}

/**
 * Full Modern 7-Round Yazboz Scoreboard Table Modal (supports both Eşli 2-Team & Tekli 4-Player modes).
 */
export const ScoreboardModal: React.FC<ScoreboardModalProps> = ({
  isOpen,
  gameState,
  onClose,
}) => {
  if (!isOpen) return null;

  const {
    players,
    roundHistory,
    penaltyEvents,
    roundNumber,
    settings,
    okeyConfig,
  } = gameState;

  const isTeamMode = settings.gameMode === 'team';
  const activeOkeyRule = OKEY_COLOR_RULES[okeyConfig.okeyColor];
  const liveTeams = getLiveTeams(players);
  const rankedTeams = [...liveTeams].sort((a, b) => a.netScore - b.netScore);
  const rankedPlayers = [...players].sort((a, b) => getNetScore(a) - getNetScore(b));

  const maxTeamPenalty = Math.max(1, ...liveTeams.map((t) => t.totalPenalty));
  const maxPlayerPenalty = Math.max(1, ...players.map((p) => p.totalPenalty));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card scoreboard-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sb-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
            <div className="sb-modal-icon">
              {isTeamMode ? <Users size={20} /> : <Trophy size={20} />}
            </div>
            <div>
              <h2 className="sb-modal-title">
                {isTeamMode ? 'Eşli Puan Tablosu' : 'Canlı Puan Tablosu'} (El{' '}
                {roundNumber} / {settings.maxRounds})
              </h2>
              <div className="sb-modal-sub">
                {isTeamMode
                  ? '2 Takım • Cezalar ve Biterler ortak • '
                  : '7 el sonunda Biterler (×100) cezalardan düşülür • '}
                Aktif:{' '}
                <strong style={{ color: activeOkeyRule.accentHex }}>
                  {okeyConfig.colorLabel} Okey ({okeyConfig.multiplier} Biter /{' '}
                  {okeyConfig.noOpenPenalty} Ceza)
                </strong>
              </div>
            </div>
          </div>

          <button
            className="hud-btn"
            style={{ width: 34, height: 34, padding: 0 }}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {/* Ranking Cards: 2 Team Cards (Eşli) or 4 Player Cards (Tekli) */}
        {isTeamMode ? (
          <div className="sb-team-grid">
            {rankedTeams.map((t, idx) => {
              const barWidth =
                t.totalPenalty === 0
                  ? 4
                  : Math.min(100, Math.round((t.totalPenalty / maxTeamPenalty) * 100));
              return (
                <div
                  key={t.teamId}
                  className={`sb-rank-card ${idx === 0 ? 'leader' : ''} ${
                    t.isMyTeam ? 'is-me' : ''
                  }`}
                >
                  <div className="sb-rank-card-top">
                    <span className="sb-rank-badge">
                      {idx === 0 ? (
                        <>
                          <Crown size={13} color="#fbbf24" /> 1. Takım
                        </>
                      ) : (
                        '2. Takım'
                      )}
                    </span>
                    <span className="sb-status-mini">
                      {t.isMyTeam ? 'Bizim Takım' : 'Rakip Takım'}
                    </span>
                  </div>

                  <div className="sb-rank-player">
                    <span style={{ fontSize: 19 }}>
                      {t.members.map((m) => m.avatar).join('')}
                    </span>
                    <span className="sb-rank-name">{t.label}</span>
                  </div>

                  <div className="sb-rank-score-row">
                    <span
                      className="sb-rank-score"
                      style={{ color: t.netScore <= 0 ? '#34d399' : '#f8fafc' }}
                    >
                      {t.netScore}
                    </span>
                    <span style={{ fontSize: 11, opacity: 0.65 }}>net skor</span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11.5,
                      opacity: 0.88,
                    }}
                  >
                    <span>Ortak Ceza: {t.totalPenalty}</span>
                    <span style={{ color: '#6ee7b7', fontWeight: 700 }}>
                      Ortak Biter: {t.totalBiter} (−{t.totalBiter * 100})
                    </span>
                  </div>

                  <div className="sb-bar-track">
                    <div
                      className="sb-bar-fill"
                      style={{
                        width: `${barWidth}%`,
                        background:
                          idx === 0
                            ? 'linear-gradient(90deg, #10b981, #34d399)'
                            : 'linear-gradient(90deg, #f59e0b, #ef4444)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="sb-rank-grid">
            {rankedPlayers.map((p, idx) => {
              const net = getNetScore(p);
              const barWidth =
                p.totalPenalty === 0
                  ? 4
                  : Math.min(100, Math.round((p.totalPenalty / maxPlayerPenalty) * 100));
              return (
                <div
                  key={p.id}
                  className={`sb-rank-card ${idx === 0 ? 'leader' : ''} ${
                    p.isHuman ? 'is-me' : ''
                  }`}
                >
                  <div className="sb-rank-card-top">
                    <span className="sb-rank-badge">
                      {idx === 0 ? (
                        <>
                          <Crown size={12} color="#fbbf24" /> 1.
                        </>
                      ) : (
                        `${idx + 1}.`
                      )}
                    </span>
                    <span className="sb-status-mini">
                      {p.openedMode === 'melds'
                        ? `Açtı (${formatOpeningValue(p.openedScore)})`
                        : p.openedMode === 'pairs'
                        ? `${p.openedScore} Çift`
                        : 'Kapalı'}
                    </span>
                  </div>

                  <div className="sb-rank-player">
                    <span style={{ fontSize: 20 }}>{p.avatar}</span>
                    <span className="sb-rank-name">{p.name}</span>
                  </div>

                  <div className="sb-rank-score-row">
                    <span
                      className="sb-rank-score"
                      style={{ color: net <= 0 ? '#34d399' : '#f8fafc' }}
                    >
                      {net}
                    </span>
                    <span style={{ fontSize: 11, opacity: 0.65 }}>net</span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      opacity: 0.85,
                    }}
                  >
                    <span>Ceza: {p.totalPenalty}</span>
                    <span style={{ color: '#6ee7b7', fontWeight: 700 }}>
                      Biter: {p.totalBiter}
                    </span>
                  </div>

                  <div className="sb-bar-track">
                    <div
                      className="sb-bar-fill"
                      style={{
                        width: `${barWidth}%`,
                        background:
                          idx === 0
                            ? 'linear-gradient(90deg, #10b981, #34d399)'
                            : 'linear-gradient(90deg, #f59e0b, #ef4444)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Round-by-Round 7-El Yazboz Matrix Table */}
        <div className="sb-section-title">
          <Sparkles size={13} color="#fde68a" />
          <span>7 El Yazboz Tablosu (Ceza &amp; Biter)</span>
        </div>
        <div className="sb-matrix-wrap">
          <table className="sb-matrix-table">
            <thead>
              <tr>
                <th>El</th>
                <th>Okey</th>
                {isTeamMode
                  ? liveTeams.map((t) => (
                      <th key={t.teamId} style={{ textAlign: 'right' }}>
                        {t.label}
                      </th>
                    ))
                  : players.map((p) => (
                      <th key={p.id} style={{ textAlign: 'right' }}>
                        {p.avatar} {p.name}
                      </th>
                    ))}
              </tr>
              <tr className="sb-subtotal-row">
                <td colSpan={2} style={{ color: '#6ee7b7' }}>
                  BİTERLER
                </td>
                {isTeamMode
                  ? liveTeams.map((t) => (
                      <td
                        key={t.teamId}
                        style={{ textAlign: 'right', color: '#6ee7b7' }}
                      >
                        {t.totalBiter > 0
                          ? `${t.totalBiter} (−${t.totalBiter * 100})`
                          : '0'}
                      </td>
                    ))
                  : players.map((p) => (
                      <td
                        key={p.id}
                        style={{ textAlign: 'right', color: '#6ee7b7' }}
                      >
                        {p.totalBiter > 0
                          ? `${p.totalBiter} (−${p.totalBiter * 100})`
                          : '0'}
                      </td>
                    ))}
              </tr>
            </thead>
            <tbody>
              {roundHistory.map((summary) => {
                const rule = OKEY_COLOR_RULES[summary.okeyConfig.okeyColor];
                return (
                  <tr key={summary.roundNumber}>
                    <td style={{ fontWeight: 700 }}>
                      El {summary.roundNumber}/{summary.maxRounds}
                    </td>
                    <td>
                      <span
                        className="sb-okey-pill"
                        style={{ background: rule.badgeBg }}
                      >
                        {rule.label} ({rule.multiplier})
                      </span>
                    </td>
                    {isTeamMode
                      ? liveTeams.map((t) => {
                          const tr = summary.teamRows.find(
                            (r) => r.teamId === t.teamId
                          );
                          const val = tr?.roundPenalty ?? 0;
                          const biter = tr?.biterEarned ?? 0;
                          const won = tr?.isWinningTeam;
                          return (
                            <td
                              key={t.teamId}
                              style={{
                                textAlign: 'right',
                                fontFamily: 'var(--font-display)',
                                fontWeight: 800,
                                color: won
                                  ? '#34d399'
                                  : val > 0
                                  ? '#fca5a5'
                                  : '#e2e8f0',
                              }}
                            >
                              {won
                                ? `${biter} Biter 🏆${val > 0 ? ` (+${val})` : ''}`
                                : `+${val}`}
                            </td>
                          );
                        })
                      : players.map((p) => {
                          const row = summary.rows.find(
                            (r) => r.playerId === p.id
                          );
                          const val = row?.roundPenalty ?? 0;
                          const biter = row?.biterEarned ?? 0;
                          const won = row?.isWinner;
                          return (
                            <td
                              key={p.id}
                              style={{
                                textAlign: 'right',
                                fontFamily: 'var(--font-display)',
                                fontWeight: 800,
                                color: won
                                  ? '#34d399'
                                  : val > 0
                                  ? '#fca5a5'
                                  : '#e2e8f0',
                              }}
                            >
                              {won
                                ? `${biter} Biter 🏆${val > 0 ? ` (+${val})` : ''}`
                                : `+${val}`}
                            </td>
                          );
                        })}
                  </tr>
                );
              })}

              {/* Live Active Round Row */}
              {gameState.turnPhase !== 'round_over' && (
                <tr className="sb-active-row">
                  <td style={{ fontWeight: 800, color: '#fde68a' }}>
                    El {roundNumber}/{settings.maxRounds} (Canlı)
                  </td>
                  <td>
                    <span
                      className="sb-okey-pill"
                      style={{ background: activeOkeyRule.badgeBg }}
                    >
                      {activeOkeyRule.label} ({activeOkeyRule.multiplier})
                    </span>
                  </td>
                  {isTeamMode
                    ? liveTeams.map((t) => (
                        <td
                          key={t.teamId}
                          style={{
                            textAlign: 'right',
                            fontFamily: 'var(--font-display)',
                            fontWeight: 700,
                            color: t.midRoundPenalty > 0 ? '#f87171' : '#94a3b8',
                          }}
                        >
                          {t.midRoundPenalty > 0 ? `+${t.midRoundPenalty}` : '—'}
                        </td>
                      ))
                    : players.map((p) => (
                        <td
                          key={p.id}
                          style={{
                            textAlign: 'right',
                            fontFamily: 'var(--font-display)',
                            fontWeight: 700,
                            color: p.midRoundPenalty > 0 ? '#f87171' : '#94a3b8',
                          }}
                        >
                          {p.midRoundPenalty > 0 ? `+${p.midRoundPenalty}` : '—'}
                        </td>
                      ))}
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="sb-subtotal-row">
                <td colSpan={2}>TOPLAM CEZA</td>
                {isTeamMode
                  ? liveTeams.map((t) => (
                      <td
                        key={t.teamId}
                        style={{ textAlign: 'right', color: '#fca5a5' }}
                      >
                        {t.totalPenalty}
                      </td>
                    ))
                  : players.map((p) => (
                      <td
                        key={p.id}
                        style={{ textAlign: 'right', color: '#fca5a5' }}
                      >
                        {p.totalPenalty}
                      </td>
                    ))}
              </tr>
              <tr className="sb-total-row">
                <td colSpan={2}>NET SKOR</td>
                {isTeamMode
                  ? liveTeams.map((t) => (
                      <td
                        key={t.teamId}
                        style={{
                          textAlign: 'right',
                          color:
                            t.teamId === rankedTeams[0].teamId
                              ? '#34d399'
                              : t.netScore > 0
                              ? '#fef2f2'
                              : '#6ee7b7',
                        }}
                      >
                        {t.netScore}
                      </td>
                    ))
                  : players.map((p) => {
                      const net = getNetScore(p);
                      return (
                        <td
                          key={p.id}
                          style={{
                            textAlign: 'right',
                            color:
                              p.id === rankedPlayers[0].id
                                ? '#34d399'
                                : net > 0
                                ? '#fef2f2'
                                : '#6ee7b7',
                          }}
                        >
                          {net}
                        </td>
                      );
                    })}
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Mid-Round Penalty Events Log */}
        {penaltyEvents.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div className="sb-section-title">
              <AlertTriangle size={13} color="#f87171" />
              <span>Ceza Geçmişi (İşleme, Eksik Açma &amp; Yandan Alma)</span>
            </div>
            <div className="sb-penalty-list">
              {[...penaltyEvents]
                .reverse()
                .slice(0, 10)
                .map((ev) => {
                  const r = OKEY_COLOR_RULES[ev.okeyColor];
                  return (
                    <div key={ev.id} className="sb-penalty-item">
                      <span style={{ opacity: 0.65, fontSize: 11 }}>
                        El {ev.roundNumber}
                      </span>
                      <strong style={{ color: '#fff' }}>{ev.playerName}</strong>
                      <span style={{ flex: 1, opacity: 0.85 }}>{ev.reason}</span>
                      <span
                        className="sb-okey-pill"
                        style={{ background: r.badgeBg, fontSize: 10 }}
                      >
                        {ev.okeyLabel}
                      </span>
                      <strong
                        style={{
                          color: '#f87171',
                          fontFamily: 'var(--font-display)',
                        }}
                      >
                        +{ev.amount}
                      </strong>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Okey Color Reference Footer */}
        <div className="sb-okey-legend">
          {TILE_COLORS.map((c) => {
            const r = OKEY_COLOR_RULES[c];
            const isCurrent = c === okeyConfig.okeyColor;
            return (
              <div
                key={c}
                className={`sb-legend-chip ${isCurrent ? 'active' : ''}`}
                style={{
                  borderColor: isCurrent ? r.accentHex : 'rgba(255,255,255,0.1)',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: r.accentHex,
                  }}
                />
                <strong>{r.label}</strong>
                <span>
                  {r.multiplier} Biter • {r.multiplier}x • {r.noOpenPenalty}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
