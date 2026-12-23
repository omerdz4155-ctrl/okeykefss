import { getTilePenaltyValue } from './tiles';
import {
  GameMode,
  OkeyConfig,
  Player,
  RoundPenaltyRow,
  RoundSummary,
  TeamId,
  TeamSummaryRow,
  Tile,
} from './types';

/**
 * Calculates end-of-round penalties and Biter credits for both Eşli (2-team) and Tekli (solo) modes:
 * - Mavi Okey:    6x multiplier, 600 no-open penalty, base 6 Biter (-600)
 * - Kırmızı Okey: 5x multiplier, 500 no-open penalty, base 5 Biter (-500)
 * - Siyah Okey:   4x multiplier, 400 no-open penalty, base 4 Biter (-400)
 * - Sarı Okey:    3x multiplier, 300 no-open penalty, base 3 Biter (-300)
 *
 * Special Multipliers:
 * - Çift Bitiş (openedMode === 'pairs'): 2x Biter
 * - Okeyle Bitiş (finishedWithOkey): 2x Biter
 * - Kimse Açmadan Bitiş (no opposing player opened): 1.5x opponent no-open penalty (900/750/600/450)
 *
 * In Eşli (team) mode:
 * - South & North = Takım A; East & West = Takım B.
 * - Teammate of the round winner pays 0 end-of-hand penalty (team won the hand!).
 * - All penalties and Biter credits are shared per team: Team Net Score = Team Ceza - Team Biter * 100.
 */
export function calculateRoundSummary(params: {
  roundNumber: number;
  maxRounds?: number;
  gameMode?: GameMode;
  players: Player[];
  winnerId: string | null;
  endedByDeckEmpty: boolean;
  finishedWithOkey: boolean;
  okeyConfig: OkeyConfig;
}): RoundSummary {
  const {
    roundNumber,
    maxRounds = 7,
    gameMode = 'team',
    players,
    winnerId,
    endedByDeckEmpty,
    finishedWithOkey,
    okeyConfig,
  } = params;

  const winnerPlayer = players.find((p) => p.id === winnerId) ?? null;
  const winningTeamId: TeamId | null = winnerPlayer ? winnerPlayer.teamId : null;
  const finishedByPairs = winnerPlayer?.openedMode === 'pairs';

  // Nobody on the opposing side opened -> 1.5x penalty!
  const nobodyElseOpened =
    winnerPlayer !== null &&
    players.every((p) => {
      if (p.id === winnerId) return true;
      if (gameMode === 'team' && p.teamId === winningTeamId) return true;
      return p.openedMode === 'none';
    });

  // Compute winner's Biter credit with 2x multipliers for pair finish and/or Okey finish
  let winnerBiter = 0;
  if (winnerPlayer) {
    winnerBiter = okeyConfig.multiplier;
    if (finishedByPairs) winnerBiter *= 2;
    if (finishedWithOkey) winnerBiter *= 2;
  }

  const rows: RoundPenaltyRow[] = players.map((player) => {
    const remainingTiles = player.rack.filter((t): t is Tile => t !== null);
    const remainingSum = remainingTiles.reduce(
      (sum, tile) => sum + getTilePenaltyValue(tile, okeyConfig),
      0
    );

    const isWinner = winnerId !== null && player.id === winnerId;
    const isWinnersPartner =
      gameMode === 'team' &&
      !isWinner &&
      winningTeamId !== null &&
      player.teamId === winningTeamId;

    let endPenalty = 0;
    let biterEarned = 0;
    let reason = 'Elde Kalan Taşlar';

    if (isWinner) {
      endPenalty = 0;
      biterEarned = winnerBiter;
      if (finishedByPairs && finishedWithOkey) {
        reason = `Çift + Okeyle Bitirdi! (+${biterEarned} Biter)`;
      } else if (finishedByPairs) {
        reason = `Çift Bitirdi (2×)! (+${biterEarned} Biter)`;
      } else if (finishedWithOkey) {
        reason = `Okeyle Bitirdi (2×)! (+${biterEarned} Biter)`;
      } else {
        reason = `Eli Bitirdi! (+${biterEarned} Biter)`;
      }
    } else if (isWinnersPartner) {
      endPenalty = 0;
      reason = 'Eşi Bitirdi (Takım Kazandı)';
    } else if (player.openedMode === 'none') {
      endPenalty = nobodyElseOpened
        ? Math.round(okeyConfig.noOpenPenalty * 1.5)
        : okeyConfig.noOpenPenalty;
      reason = nobodyElseOpened
        ? `Hiç Açmadı (${okeyConfig.noOpenPenalty} × 1.5)`
        : 'Hiç Açmadı';
    } else {
      endPenalty = remainingSum * okeyConfig.multiplier;
      reason = `${remainingSum} × ${okeyConfig.multiplier} (${okeyConfig.colorLabel} Okey)`;
    }

    if (player.midRoundPenalty > 0) {
      reason += ` + ${player.midRoundPenalty} el içi ceza`;
    }

    const nextTotalPenalty = player.totalPenalty + endPenalty;
    const nextTotalBiter = player.totalBiter + biterEarned;
    const netScore = nextTotalPenalty - nextTotalBiter * 100;

    return {
      playerId: player.id,
      playerName: player.name,
      avatar: player.avatar,
      seat: player.seat,
      isWinner,
      openedMode: player.openedMode,
      remainingTiles,
      remainingSum,
      multiplier: okeyConfig.multiplier,
      noOpenPenalty: okeyConfig.noOpenPenalty,
      midRoundPenalty: player.midRoundPenalty,
      roundPenalty: endPenalty + player.midRoundPenalty,
      biterEarned,
      totalPenalty: nextTotalPenalty,
      totalBiter: nextTotalBiter,
      netScore,
      reason,
    };
  });

  // Aggregate shared Team Summary Rows (Takım A: south+north, Takım B: east+west)
  const buildTeamRow = (teamId: TeamId): TeamSummaryRow => {
    const members = players.filter((p) => p.teamId === teamId);
    const memberRows = rows.filter((r) =>
      members.some((m) => m.id === r.playerId)
    );
    const roundPenalty = memberRows.reduce((s, r) => s + r.roundPenalty, 0);
    const biterEarned = memberRows.reduce((s, r) => s + r.biterEarned, 0);
    const totalPenalty = memberRows.reduce((s, r) => s + r.totalPenalty, 0);
    const totalBiter = memberRows.reduce((s, r) => s + r.totalBiter, 0);
    return {
      teamId,
      teamName:
        members.length >= 2
          ? `${members[0].name} & ${members[1].name}`
          : teamId === 'teamA'
          ? 'Takım A'
          : 'Takım B',
      memberNames: members.map((m) => m.name),
      memberAvatars: members.map((m) => m.avatar),
      isWinningTeam: winningTeamId === teamId,
      roundPenalty,
      biterEarned,
      totalPenalty,
      totalBiter,
      netScore: totalPenalty - totalBiter * 100,
    };
  };

  const isMatchOver = roundNumber >= maxRounds;

  const teamRows = [buildTeamRow('teamA'), buildTeamRow('teamB')].sort((a, b) => {
    if (isMatchOver) return a.netScore - b.netScore;
    if (a.isWinningTeam !== b.isWinningTeam) return a.isWinningTeam ? -1 : 1;
    return a.netScore - b.netScore;
  });

  const sortedRows = [...rows].sort((a, b) => {
    if (isMatchOver) {
      return a.netScore - b.netScore;
    }
    if (a.isWinner !== b.isWinner) return a.isWinner ? -1 : 1;
    return a.roundPenalty - b.roundPenalty;
  });

  return {
    roundNumber,
    maxRounds,
    isMatchOver,
    winnerId,
    winnerName: winnerPlayer ? winnerPlayer.name : null,
    winnerBiter,
    endedByDeckEmpty,
    finishedWithOkey,
    finishedByPairs,
    nobodyElseOpened,
    gameMode,
    okeyConfig,
    rows: sortedRows,
    teamRows,
  };
}
