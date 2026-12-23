import React from 'react';
import { Award, Crown, Play, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { OKEY_COLOR_RULES } from '../engine/tiles';
import { RoundSummary } from '../engine/types';
import { OkeyTile } from './OkeyTile';

interface RoundSummaryModalProps {
  summary: RoundSummary;
  onNextRound: () => void;
  onResetGame: () => void;
}

export const RoundSummaryModal: React.FC<RoundSummaryModalProps> = ({
  summary,
  onNextRound,
  onResetGame,
}) => {
  const { okeyConfig, isMatchOver, maxRounds, gameMode, teamRows } = summary;
  const isTeamMode = gameMode === 'team';
  const colorRule = OKEY_COLOR_RULES[okeyConfig.okeyColor];
  const okeyPreviewTile = {
    id: 'summary-okey-tile',
    color: okeyConfig.okeyColor,
    value: okeyConfig.okeyValue,
    copyIndex: 0 as const,
    isFalseJoker: false,
  };

  const matchChampion = isMatchOver ? summary.rows[0] : null;
  const teamChampion = isMatchOver && isTeamMode ? teamRows[0] : null;
  const winningTeam = isTeamMode
    ? teamRows.find((t) => t.isWinningTeam) ?? null
    : null;

  return (
    <div className="modal-backdrop">
      <div className="modal-card scoreboard-modal-card">
        {/* Header Banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                background: 'linear-gradient(135deg, #fde68a, #f59e0b)',
                color: '#111827',
                display: 'grid',
                placeItems: 'center',
                boxShadow: '0 8px 24px rgba(245, 158, 11, 0.42)',
              }}
            >
              {isMatchOver ? <Crown size={26} /> : <Trophy size={24} />}
            </div>
            <div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 900,
                  fontSize: 21,
                  lineHeight: 1.15,
                }}
              >
                {isMatchOver && teamChampion
                  ? `🏆 7 El Şampiyon Takım: ${teamChampion.teamName}!`
                  : isMatchOver && matchChampion
                  ? `🏆 7 El Tur Şampiyonu: ${matchChampion.playerName}!`
                  : isTeamMode && winningTeam && summary.winnerName
                  ? `${winningTeam.teamName} Kazandı! (${summary.winnerName} +${summary.winnerBiter} Biter)`
                  : summary.winnerName
                  ? `${summary.winnerName} Eli Bitirdi! (+${summary.winnerBiter} Biter)`
                  : 'Deste Tükendi — El Sonu'}
              </div>
              <div
                style={{
                  fontSize: 12.5,
                  color: 'rgba(203, 213, 225, 0.8)',
                  marginTop: 3,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <span>
                  El {summary.roundNumber} / {maxRounds}
                </span>
                {isMatchOver && (
                  <span
                    className="pill-tag"
                    style={{
                      background: 'rgba(16, 185, 129, 0.25)',
                      color: '#6ee7b7',
                      borderColor: 'rgba(52, 211, 153, 0.5)',
                    }}
                  >
                    Biterler Cezalardan Düşüldü!
                  </span>
                )}
                {summary.nobodyElseOpened && (
                  <span
                    className="pill-tag"
                    style={{
                      background: 'rgba(239, 68, 68, 0.25)',
                      color: '#fecaca',
                      borderColor: 'rgba(248, 113, 113, 0.55)',
                    }}
                  >
                    ⚡ Kimse Açmadan Bitiş (1.5× Ceza!)
                  </span>
                )}
                {summary.finishedByPairs && (
                  <span
                    className="pill-tag"
                    style={{
                      background: 'rgba(168, 85, 247, 0.28)',
                      color: '#e9d5ff',
                      borderColor: 'rgba(192, 132, 252, 0.55)',
                    }}
                  >
                    <Sparkles size={11} /> Çift Bitiş (2× Biter!)
                  </span>
                )}
                {summary.finishedWithOkey && (
                  <span
                    className="pill-tag"
                    style={{
                      background: 'rgba(245, 158, 11, 0.25)',
                      color: '#fde68a',
                      borderColor: 'rgba(251, 191, 36, 0.5)',
                    }}
                  >
                    <Sparkles size={11} /> Okeyle Bitiş (2× Biter!)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Okey Color Multiplier Summary Card */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 12px',
              borderRadius: 14,
              background: 'rgba(255, 255, 255, 0.06)',
              border: `1.5px solid ${colorRule.accentHex}`,
            }}
          >
            <OkeyTile tile={okeyPreviewTile} okeyConfig={okeyConfig} size="xs" />
            <div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 800,
                  fontSize: 13,
                  color: '#fff',
                }}
              >
                {okeyConfig.colorLabel.toUpperCase()} OKEY
              </div>
              <div style={{ fontSize: 11.5, color: '#fde68a', fontWeight: 700 }}>
                {okeyConfig.multiplier} Biter • {okeyConfig.multiplier}x • Açmama{' '}
                {okeyConfig.noOpenPenalty}
              </div>
            </div>
          </div>
        </div>

        {/* Team Summary Cards in Eşli Mode */}
        {isTeamMode && teamRows.length > 0 && (
          <div className="sb-team-grid" style={{ marginBottom: 14 }}>
            {teamRows.map((t, idx) => (
              <div
                key={t.teamId}
                className={`sb-rank-card ${t.isWinningTeam || (isMatchOver && idx === 0) ? 'leader' : ''}`}
              >
                <div className="sb-rank-card-top">
                  <span className="sb-rank-badge">
                    {t.isWinningTeam ? '🏆 Eli Kazandı' : 'Rakip Takım'}
                  </span>
                  <span className="sb-status-mini">
                    Bu El: {t.isWinningTeam ? `+${t.biterEarned} Biter` : `+${t.roundPenalty}`}
                  </span>
                </div>
                <div className="sb-rank-player">
                  <span>{t.memberAvatars.join('')}</span>
                  <span className="sb-rank-name">{t.teamName}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    fontSize: 12,
                  }}
                >
                  <span>
                    Ceza: <strong style={{ color: '#fca5a5' }}>{t.totalPenalty}</strong> • Biter:{' '}
                    <strong style={{ color: '#6ee7b7' }}>{t.totalBiter}</strong>
                  </span>
                  <span
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 900,
                      fontSize: 17,
                      color: t.netScore <= 0 ? '#34d399' : '#fff',
                    }}
                  >
                    Net: {t.netScore}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Detailed Scoreboard Table */}
        <table className="score-table">
          <thead>
            <tr
              style={{
                textAlign: 'left',
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: 'rgba(148, 163, 184, 0.85)',
              }}
            >
              <th style={{ padding: '0 10px 4px' }}>Oyuncu</th>
              <th style={{ padding: '0 10px 4px' }}>El Sonu Durumu</th>
              <th style={{ padding: '0 10px 4px', textAlign: 'right' }}>Bu El</th>
              <th style={{ padding: '0 10px 4px', textAlign: 'right' }}>Ceza</th>
              <th style={{ padding: '0 10px 4px', textAlign: 'right' }}>Biter</th>
              <th style={{ padding: '0 10px 4px', textAlign: 'right' }}>Net Skor</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((row, idx) => (
              <tr
                key={row.playerId}
                className={`score-row ${
                  isMatchOver ? (idx === 0 ? 'winner' : '') : row.isWinner ? 'winner' : ''
                }`}
              >
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 19 }}>{row.avatar}</span>
                    <div>
                      <div
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontWeight: 800,
                          fontSize: 13.5,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        {row.playerName}
                        {row.isWinner && <Award size={13} color="#fde68a" />}
                      </div>
                      <div style={{ fontSize: 10.5, opacity: 0.72 }}>
                        {row.reason}
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  {row.isWinner ? (
                    <span style={{ color: '#6ee7b7', fontWeight: 700, fontSize: 12 }}>
                      +{row.biterEarned} Biter (−{row.biterEarned * 100}) 🎉
                    </span>
                  ) : row.openedMode === 'none' ? (
                    <span style={{ color: '#fca5a5', fontWeight: 700, fontSize: 12 }}>
                      Hiç Açmadı (+
                      {summary.nobodyElseOpened
                        ? Math.round(row.noOpenPenalty * 1.5)
                        : row.noOpenPenalty}
                      {summary.nobodyElseOpened ? ' • 1.5×' : ''})
                    </span>
                  ) : (
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 2,
                          marginBottom: 3,
                        }}
                      >
                        {row.remainingTiles.slice(0, 7).map((t) => (
                          <OkeyTile
                            key={t.id}
                            tile={t}
                            okeyConfig={okeyConfig}
                            size="xs"
                          />
                        ))}
                        {row.remainingTiles.length > 7 && (
                          <span style={{ fontSize: 10.5, opacity: 0.7, alignSelf: 'center' }}>
                            +{row.remainingTiles.length - 7}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 10.5, color: 'rgba(226, 232, 240, 0.75)' }}>
                        Kalan: <strong>{row.remainingSum}</strong> ×{' '}
                        <strong>{row.multiplier}</strong>
                      </div>
                    </div>
                  )}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <span
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 900,
                      fontSize: 14.5,
                      color: row.isWinner ? '#34d399' : '#f87171',
                    }}
                  >
                    {row.isWinner
                      ? `${row.biterEarned}B`
                      : `+${row.roundPenalty}`}
                  </span>
                </td>
                <td style={{ textAlign: 'right', color: '#fca5a5', fontWeight: 700 }}>
                  {row.totalPenalty}
                </td>
                <td style={{ textAlign: 'right', color: '#6ee7b7', fontWeight: 800 }}>
                  {row.totalBiter > 0 ? `${row.totalBiter} (−${row.totalBiter * 100})` : '0'}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <span
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 900,
                      fontSize: 16,
                      color: row.netScore <= 0 ? '#34d399' : '#f8fafc',
                    }}
                  >
                    {row.netScore}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Action Buttons */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            marginTop: 18,
            flexWrap: 'wrap',
          }}
        >
          <button
            className="hud-btn"
            style={{ height: 42, padding: '0 16px' }}
            onClick={onResetGame}
          >
            <RotateCcw size={15} />
            <span>Yeni 7 El Turu Başlat</span>
          </button>
          {!isMatchOver && (
            <button
              className="hud-btn"
              style={{
                height: 42,
                padding: '0 22px',
                background: 'linear-gradient(135deg, #059669, #10b981)',
                borderColor: 'rgba(167, 243, 208, 0.55)',
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: 14,
              }}
              onClick={onNextRound}
            >
              <Play size={15} />
              <span>
                Sonraki El (El {summary.roundNumber + 1} / {maxRounds})
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
