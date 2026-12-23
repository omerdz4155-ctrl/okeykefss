export type TileColor = 'blue' | 'red' | 'black' | 'yellow';

export interface Tile {
  id: string;
  color: TileColor | null;
  value: number | null; // 1..13, null for false joker
  copyIndex: 0 | 1;
  isFalseJoker: boolean;
}

export interface OkeyColorRule {
  color: TileColor;
  label: string;
  multiplier: number;
  noOpenPenalty: number;
  accentHex: string;
  badgeBg: string;
}

export interface OkeyConfig {
  indicator: Tile;
  okeyColor: TileColor;
  okeyValue: number;
  multiplier: number;
  noOpenPenalty: number;
  colorLabel: string;
  accentHex: string;
}

export interface EffectiveTile {
  tile: Tile;
  color: TileColor;
  value: number;
  isJoker: boolean;
}

export type MeldType = 'run' | 'group' | 'pair';

export interface MeldTile {
  tile: Tile;
  representedColor: TileColor;
  representedValue: number;
  isWildcard: boolean;
}

export interface ValidatedMeld {
  type: MeldType;
  tiles: MeldTile[];
  /** Raw sum of all represented tile numbers in this meld (e.g. 3+4+5+6 = 18) */
  rawSum: number;
  /** Opening value = rawSum / 3 for runs/groups (e.g. 18/3 = 6; 12+12+12 = 36/3 = 12) */
  points: number;
}

export interface TableMeld extends ValidatedMeld {
  id: string;
  ownerId: string;
}

export type SeatPosition = 'south' | 'east' | 'north' | 'west';
export type TeamId = 'teamA' | 'teamB';
export type GameMode = 'team' | 'solo';
export type OpenMode = 'none' | 'melds' | 'pairs';
export type TurnPhase = 'draw' | 'play' | 'round_over';

export interface Player {
  id: string;
  name: string;
  avatar: string;
  seat: SeatPosition;
  teamId: TeamId; // south & north = teamA, east & west = teamB
  isHuman: boolean;
  rack: (Tile | null)[]; // 32 slots (2 rows x 16 columns)
  openedMode: OpenMode;
  openedScore: number; // rawSum if melds (formatted via formatOpeningValue), pair count if pairs
  midRoundPenalty: number; // penalty incurred mid-round (e.g. taking from side, under-open, layoff penalty)
  totalPenalty: number; // gross cumulative penalties across the 7-round match
  totalBiter: number; // cumulative biter points (Mavi=6, Kırmızı=5, Siyah=4, Sarı=3; each biter = -100)
  lastActionText?: string;
  /** True when an online player disconnected and an AI Bot is covering their seat */
  disconnected?: boolean;
  /** True while AI Bot is actively playing turns for this seat so the game never stalls */
  botTakeover?: boolean;
}

export interface GameSettings {
  gameMode: GameMode; // 'team' (Eşli 2x2) or 'solo' (Tekli)
  progressiveMode: boolean; // Artırmalı mod
  initialThreshold: number; // 17
  initialPairsThreshold: number; // 4 çift
  maxRounds: number; // 7 el = 1 tur
  botSpeedMs: number;
  soundEnabled: boolean;
}

export interface TeamSummaryRow {
  teamId: TeamId;
  teamName: string;
  memberNames: string[];
  memberAvatars: string[];
  isWinningTeam: boolean;
  roundPenalty: number;
  biterEarned: number;
  totalPenalty: number;
  totalBiter: number;
  netScore: number;
}

export interface RoundPenaltyRow {
  playerId: string;
  playerName: string;
  avatar: string;
  seat: SeatPosition;
  isWinner: boolean;
  openedMode: OpenMode;
  remainingTiles: Tile[];
  remainingSum: number;
  multiplier: number;
  noOpenPenalty: number;
  midRoundPenalty: number;
  roundPenalty: number;
  biterEarned: number; // 6/5/4/3 for winner, 0 for others
  totalPenalty: number; // gross cumulative penalties
  totalBiter: number; // cumulative biter count
  netScore: number; // totalPenalty - totalBiter * 100
  reason: string;
}

export interface RoundSummary {
  roundNumber: number;
  maxRounds: number;
  isMatchOver: boolean;
  winnerId: string | null; // null if draw pile exhausted
  winnerName: string | null;
  winnerBiter: number; // e.g. 6 on Mavi Okey, 12 on Çift or Okey finish!
  endedByDeckEmpty: boolean;
  finishedWithOkey: boolean;
  finishedByPairs: boolean;
  /** True when a player wins while NO other player has opened yet -> opponent penalties are 1.5x! */
  nobodyElseOpened: boolean;
  gameMode: GameMode;
  okeyConfig: OkeyConfig;
  rows: RoundPenaltyRow[];
  teamRows: TeamSummaryRow[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  isSystem?: boolean;
  text: string;
  timestamp: string;
}

export interface RackGroup {
  startSlot: number;
  endSlot: number;
  slots: number[];
  tiles: Tile[];
  validation: ValidatedMeld | null;
}

export interface PenaltyEvent {
  id: string;
  roundNumber: number;
  playerId: string;
  playerName: string;
  reason: string;
  okeyColor: TileColor;
  okeyLabel: string;
  amount: number;
}

export interface PendingOkeyDiscard {
  tileId: string;
  throwerId: string;
  throwerName: string;
  throwerSeat: SeatPosition;
}

export interface GameState {
  roundNumber: number;
  players: Player[]; // index 0: south (human), 1: east, 2: north, 3: west
  currentPlayerIndex: number;
  turnPhase: TurnPhase;
  okeyConfig: OkeyConfig;
  drawPile: Tile[];
  discards: Record<SeatPosition, Tile[]>;
  tableMelds: TableMeld[];
  /** Number of tiles laid off onto each tableMeld during the current turn (max 2 for opponent runs) */
  turnLayoffCounts: Record<string, number>;
  /** Opening meld threshold in raw tile-sum units (51 = 17, 52 = 17.1, 53 = 17.2, 54 = 18) */
  currentMeldThresholdRaw: number;
  currentPairsThreshold: number; // starts at 4, rises if progressiveMode
  /** Tracks a discarded real Okey waiting for the next player: if NOT taken -> thrower pays Okey-color penalty (600/500/400/300); if taken -> 0 penalty! */
  pendingOkeyDiscard: PendingOkeyDiscard | null;
  tookFromDiscard: {
    tileId: string;
    fromSeat: SeatPosition;
    fromPlayerId: string;
    tileValue: number;
    tileLabel: string;
    throwerPenalized?: boolean;
    wasPendingOkeyDiscard?: PendingOkeyDiscard | null;
  } | null;
  lastDrawnTileId: string | null;
  lastDiscardedBy: SeatPosition | null;
  settings: GameSettings;
  roundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  penaltyEvents: PenaltyEvent[];
  actionLog: string[];
}
