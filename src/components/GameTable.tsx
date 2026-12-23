import React, { useMemo } from 'react';
import { Clock, MessageCircle, Sparkles } from 'lucide-react';
import { getRackTiles } from '../engine/gameState';
import {
  analyzeRackGroups,
  formatOpeningValue,
  tryDualGroupOkeySteal,
  tryLayoffTile,
} from '../engine/melds';
import { GameState, Player, TableMeld, Tile, ValidatedMeld } from '../engine/types';
import { RackStylePreset } from '../themes/presets';
import { OkeyTile } from './OkeyTile';
import { OpeningTray } from './OpeningTray';

export interface FloatingChatBubble {
  id: string;
  text: string;
}

interface GameTableProps {
  gameState: GameState;
  rackStyle: RackStylePreset;
  turnTimeLeftMs: number;
  turnTimeLimitMs: number;
  chatBubbles: Record<string, FloatingChatBubble>;
  selectedTile: Tile | null;
  draggingTile: Tile | null;
  hoverDropDiscard: boolean;
  hoverDropMeldId: string | null;
  openingTray: {
    mode: 'melds' | 'pairs';
    candidates: ValidatedMeld[];
  } | null;
  onDrawFromDeck: () => void;
  onDrawFromDiscard: () => void;
  onDiscardTile: (tileId: string) => void;
  onLayoffTile: (tileId: string, meldId: string) => void;
  onLayoffPairToPlayer: (pair: ValidatedMeld, targetPlayerId: string) => void;
  onConfirmOpeningTray: (selected: ValidatedMeld[]) => void;
  onCloseOpeningTray: () => void;
}

const OpponentCard: React.FC<{
  player: Player;
  isActive: boolean;
  isPartner: boolean;
  turnTimeLeftMs: number;
  turnTimeLimitMs: number;
  chatBubble?: FloatingChatBubble;
}> = ({ player, isActive, isPartner, turnTimeLeftMs, turnTimeLimitMs, chatBubble }) => {
  const secs = Math.ceil(turnTimeLeftMs / 1000);
  const pct = Math.max(0, Math.min(100, (turnTimeLeftMs / turnTimeLimitMs) * 100));
  const timerUrgency = secs <= 10 ? 'critical' : secs <= 20 ? 'warn' : 'normal';

  return (
    <div className="opponent-seat-stack">
      {chatBubble && (
        <div key={chatBubble.id} className="seat-chat-bubble" role="status">
          <MessageCircle size={11} style={{ flexShrink: 0, opacity: 0.85 }} />
          <span>{chatBubble.text}</span>
        </div>
      )}

      <div
        className={`player-card ${isActive ? 'active-turn' : ''} ${
          isPartner ? 'partner-card' : ''
        }`}
      >
        <div className="player-avatar">{player.avatar}</div>
        <div className="player-name-row">
          <span>{player.name}</span>
          {(player.disconnected || player.botTakeover) && (
            <span className="opponent-bot-tag" title="Bağlantısı koptu — yerine Bot oynuyor">
              🤖 Bot
            </span>
          )}
          {isActive && (
            <span className={`opponent-timer-num ${timerUrgency}`}>
              <Clock size={10} />
              {secs}s
            </span>
          )}
        </div>
        {isActive && (
          <div className="opponent-timer-track" aria-label={`Kalan süre ${secs} saniye`}>
            <div
              className={`opponent-timer-fill ${timerUrgency}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      {player.lastActionText && (
        <div className="action-bubble" title={player.lastActionText}>
          {player.lastActionText}
        </div>
      )}
    </div>
  );
};

export const GameTable: React.FC<GameTableProps> = ({
  gameState,
  rackStyle,
  turnTimeLeftMs,
  turnTimeLimitMs,
  chatBubbles,
  selectedTile,
  draggingTile,
  hoverDropDiscard,
  hoverDropMeldId,
  openingTray,
  onDrawFromDeck,
  onDrawFromDiscard,
  onDiscardTile,
  onLayoffTile,
  onLayoffPairToPlayer,
  onConfirmOpeningTray,
  onCloseOpeningTray,
}) => {
  const human = gameState.players[0];
  const east = gameState.players[1];
  const north = gameState.players[2];
  const west = gameState.players[3];

  const isHumanTurn = gameState.currentPlayerIndex === 0;
  const canHumanDraw = isHumanTurn && gameState.turnPhase === 'draw';
  const canHumanPlay = isHumanTurn && gameState.turnPhase === 'play';

  const westTopDiscard =
    gameState.discards.west[gameState.discards.west.length - 1] ?? null;
  const southTopDiscard =
    gameState.discards.south[gameState.discards.south.length - 1] ?? null;
  const eastTopDiscard =
    gameState.discards.east[gameState.discards.east.length - 1] ?? null;
  const northTopDiscard =
    gameState.discards.north[gameState.discards.north.length - 1] ?? null;

  const activeTileForLayoff = draggingTile ?? selectedTile;
  // BOTH 'melds' AND 'pairs' openers can lay off normal tiles onto opened runs/groups!
  const canCheckLayoff =
    canHumanPlay && human.openedMode !== 'none' && activeTileForLayoff !== null;

  // Normal ('melds') openers can ALSO lay off a valid pair from their rack onto any player who opened pairs!
  const humanArrangedPairs = useMemo(() => {
    if (!canHumanPlay || human.openedMode !== 'melds') return [];
    return analyzeRackGroups(human.rack, gameState.okeyConfig).validPairs;
  }, [canHumanPlay, human.openedMode, human.rack, gameState.okeyConfig]);

  // Pick pair matching selectedTile if any, otherwise first arranged pair on rack
  const activePairForLayoff = useMemo(() => {
    if (humanArrangedPairs.length === 0) return null;
    if (selectedTile) {
      const matching = humanArrangedPairs.find((p) =>
        p.tiles.some((mt) => mt.tile.id === selectedTile.id)
      );
      if (matching) return matching;
    }
    return humanArrangedPairs[0];
  }, [humanArrangedPairs, selectedTile]);

  // Group opened melds by their owner so every player's opened melds appear directly IN FRONT of them!
  const meldsByOwner = {
    south: gameState.tableMelds.filter((m) => m.ownerId === human.id),
    east: gameState.tableMelds.filter((m) => m.ownerId === east.id),
    north: gameState.tableMelds.filter((m) => m.ownerId === north.id),
    west: gameState.tableMelds.filter((m) => m.ownerId === west.id),
  };

  const renderMeldCard = (meld: TableMeld, compact = false) => {
    const meldOwner = gameState.players.find((p) => p.id === meld.ownerId);
    const isOpponentMeld =
      meld.ownerId !== human.id &&
      !(
        gameState.settings.gameMode === 'team' &&
        meldOwner &&
        meldOwner.teamId === human.teamId
      );
    const isOpponentRunCapped =
      isOpponentMeld &&
      meld.type === 'run' &&
      (gameState.turnLayoffCounts[meld.id] ?? 0) >= 2;

    const dualStealPreview =
      canCheckLayoff && activeTileForLayoff
        ? tryDualGroupOkeySteal(
            getRackTiles(human.rack),
            meld,
            gameState.okeyConfig
          )
        : null;
    const isDualSteal =
      Boolean(dualStealPreview) &&
      activeTileForLayoff !== null &&
      dualStealPreview!.usedTiles.some((t) => t.id === activeTileForLayoff.id);

    const layoffPreview =
      !isOpponentRunCapped && canCheckLayoff && activeTileForLayoff
        ? tryLayoffTile(activeTileForLayoff, meld, gameState.okeyConfig)
        : null;

    // Can a normal-opened player ('melds') lay off a valid pair onto this pair-opener?
    const canPairLayoffHere =
      canHumanPlay &&
      human.openedMode === 'melds' &&
      meld.type === 'pair' &&
      meld.ownerId !== human.id &&
      meldOwner?.openedMode === 'pairs' &&
      activePairForLayoff !== null;

    const canInteract = isDualSteal || Boolean(layoffPreview) || canPairLayoffHere;
    const isSwap = isDualSteal || Boolean(layoffPreview?.swappedOkey);
    const isHovered = hoverDropMeldId === meld.id && canInteract;
    const penaltyHint = canPairLayoffHere && activePairForLayoff
      ? activePairForLayoff.rawSum * 10
      : isDualSteal
      ? dualStealPreview!.laidValueSum * 10
      : layoffPreview
      ? layoffPreview.laidValue * 10
      : 0;

    return (
      <div
        key={meld.id}
        data-drop-meld-id={meld.id}
        className={`table-meld-group ${compact ? 'compact-meld' : ''} ${
          canInteract
            ? isSwap
              ? 'layoff-swap'
              : 'layoff-target'
            : ''
        } ${isHovered ? 'layoff-hovered' : ''}`}
        onClick={() => {
          if (canPairLayoffHere && activePairForLayoff && meldOwner) {
            onLayoffPairToPlayer(activePairForLayoff, meldOwner.id);
          } else if (canInteract && selectedTile) {
            onLayoffTile(selectedTile.id, meld.id);
          }
        }}
        title={
          canPairLayoffHere && meldOwner
            ? `Tıkla: Çiftini ${meldOwner.name} önüne işle!${
                isOpponentMeld ? ` (${meldOwner.name} +${penaltyHint} ceza)` : ' (Ortak · 0 ceza)'
              }`
            : isDualSteal
            ? `2 eksik rengi aynı anda işleyip OKEY al!${isOpponentMeld ? ` (Rakibe +${penaltyHint} ceza)` : ''}`
            : layoffPreview
            ? isSwap
              ? `Tıkla / bırak: OKEY taşını al!${isOpponentMeld ? ` (Rakibe +${penaltyHint} ceza)` : ''}`
              : `Tıkla / bırak: Taşı bu pere işle${isOpponentMeld ? ` (Rakibe +${penaltyHint} ceza)` : ''}`
            : meld.type === 'pair'
            ? 'Açılan Çift'
            : `Per (${formatOpeningValue(meld.rawSum)})`
        }
      >
        {canInteract && (
          <span className={`layoff-float-pill ${isSwap ? 'swap' : ''}`}>
            <Sparkles size={10} />
            {canPairLayoffHere
              ? isOpponentMeld
                ? `+ÇİFT İŞLE (+${penaltyHint})`
                : '+ÇİFT İŞLE'
              : isDualSteal
              ? 'OKEY AL (2 Taş)'
              : isSwap
              ? 'OKEY AL!'
              : isOpponentMeld
              ? `+İŞLE (+${penaltyHint})`
              : '+İŞLE'}
          </span>
        )}
        <div className="table-meld-tiles">
          {meld.tiles.map((mt) => (
            <OkeyTile
              key={mt.tile.id}
              tile={mt.tile}
              okeyConfig={gameState.okeyConfig}
              size={compact ? 'xs' : 'sm'}
              faceDown={mt.isWildcard}
              representedColor={mt.representedColor}
              representedValue={mt.representedValue}
            />
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="table-grid">
      {/* North Player */}
      <div className="seat-north">
        <OpponentCard
          player={north}
          isActive={gameState.currentPlayerIndex === 2 && gameState.turnPhase !== 'round_over'}
          isPartner={gameState.settings.gameMode === 'team'}
          turnTimeLeftMs={turnTimeLeftMs}
          turnTimeLimitMs={turnTimeLimitMs}
          chatBubble={chatBubbles[north.id]}
        />
      </div>

      {/* West Player */}
      <div className="seat-west">
        <OpponentCard
          player={west}
          isActive={gameState.currentPlayerIndex === 3 && gameState.turnPhase !== 'round_over'}
          isPartner={false}
          turnTimeLeftMs={turnTimeLeftMs}
          turnTimeLimitMs={turnTimeLimitMs}
          chatBubble={chatBubbles[west.id]}
        />
      </div>

      {/* Center Felt Play Area — 4-Quadrant Real Okey Table */}
      <div className="center-felt">
        {/* TOP ROW: Kerem's Discard | Kerem's Front Melds | Ece's Discard */}
        <div className="felt-row-top">
          <div className="discard-slot corner-sm">
            <div className="discard-box mini-box">
              {northTopDiscard ? (
                <OkeyTile tile={northTopDiscard} okeyConfig={gameState.okeyConfig} size="xs" />
              ) : (
                <span className="empty-box-label">Boş</span>
              )}
            </div>
            <span className="discard-caption">{north.name} Attı</span>
          </div>

          <div className="seat-melds-zone north-melds">
            {meldsByOwner.north.length > 0 ? (
              <div className="melds-rotator rot-north">
                {meldsByOwner.north.map((m) => renderMeldCard(m, true))}
              </div>
            ) : (
              <span className="zone-watermark">{north.name} Önü</span>
            )}
          </div>

          <div className="discard-slot corner-sm">
            <div className="discard-box mini-box">
              {eastTopDiscard ? (
                <OkeyTile tile={eastTopDiscard} okeyConfig={gameState.okeyConfig} size="xs" />
              ) : (
                <span className="empty-box-label">Boş</span>
              )}
            </div>
            <span className="discard-caption">{east.name} Attı</span>
          </div>
        </div>

        {/* MIDDLE ROW: Selin's Front Melds | Center Deck & Indicator | Ece's Front Melds */}
        <div className="felt-row-middle">
          <div className="seat-melds-zone side-melds west-melds">
            {meldsByOwner.west.length > 0 ? (
              <div className="melds-rotator rot-west">
                {meldsByOwner.west.map((m) => renderMeldCard(m, true))}
              </div>
            ) : (
              <span className="zone-watermark rot-label-west">{west.name} Önü</span>
            )}
          </div>

          {/* Exact Center: Draw Deck + Gösterge */}
          <div className="deck-hub">
            <div
              className={`draw-stack ${canHumanDraw ? 'can-draw' : ''}`}
              onClick={() => {
                if (canHumanDraw) onDrawFromDeck();
              }}
              title={
                canHumanDraw
                  ? 'Desteden taş çek'
                  : `Destede ${gameState.drawPile.length} taş kaldı`
              }
            >
              <span className="draw-stack-count">{gameState.drawPile.length}</span>
              <span className="draw-stack-label">
                {canHumanDraw ? 'ÇEK' : 'DESTE'}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
              <OkeyTile
                tile={gameState.okeyConfig.indicator}
                okeyConfig={gameState.okeyConfig}
                size="sm"
              />
              <span className="discard-caption">Gösterge</span>
            </div>
          </div>

          <div className="seat-melds-zone side-melds east-melds">
            {meldsByOwner.east.length > 0 ? (
              <div className="melds-rotator rot-east">
                {meldsByOwner.east.map((m) => renderMeldCard(m, true))}
              </div>
            ) : (
              <span className="zone-watermark rot-label-east">{east.name} Önü</span>
            )}
          </div>
        </div>

        {/* BOTTOM ROW (RIGHT NEXT TO YOUR ISTAKA!): Selin's Discard (Yandan Al) | Your Front Melds | YOUR Discard Box */}
        <div className="felt-row-bottom">
          {/* Bottom-Left: West's Discard right near left side of your ıstaka */}
          <div className="discard-slot">
            <span className="discard-caption">
              {canHumanDraw && westTopDiscard ? '← Yandan Al' : `${west.name} Attı`}
            </span>
            <div
              className={`discard-box ${canHumanDraw && westTopDiscard ? 'can-take' : ''}`}
              onClick={() => {
                if (canHumanDraw && westTopDiscard) onDrawFromDiscard();
              }}
              title={
                canHumanDraw && westTopDiscard
                  ? 'Yandan taş al (El açma şartıyla)'
                  : 'Sol oyuncunun attığı taş'
              }
            >
              {westTopDiscard ? (
                <OkeyTile
                  tile={westTopDiscard}
                  okeyConfig={gameState.okeyConfig}
                  size="sm"
                />
              ) : (
                <span className="empty-box-label">Boş</span>
              )}
            </div>
          </div>

          {/* Bottom-Center: YOUR Opened Melds right in front of your ıstaka */}
          <div className="seat-melds-zone south-melds">
            {meldsByOwner.south.length > 0 ? (
              <div className="melds-rotator rot-south">
                {meldsByOwner.south.map((m) => renderMeldCard(m, false))}
              </div>
            ) : (
              <span className="zone-watermark">
                Senin Önün • Baraj: {formatOpeningValue(gameState.currentMeldThresholdRaw)} veya{' '}
                {gameState.currentPairsThreshold} Çift
              </span>
            )}
          </div>

          {/* Bottom-Right: YOUR Discard Drop Zone right next to your ıstaka! */}
          <div className="discard-slot">
            <span
              className="discard-caption"
              style={{ color: canHumanPlay ? '#fde68a' : undefined }}
            >
              {hoverDropDiscard
                ? 'Bırak: Taş At!'
                : canHumanPlay
                ? 'Taş At →'
                : 'Senin Attığın'}
            </span>
            <div
              data-drop-discard="true"
              className={`discard-box ${
                hoverDropDiscard
                  ? 'drop-hover'
                  : canHumanPlay && (selectedTile || draggingTile)
                  ? 'drop-active'
                  : ''
              }`}
              onClick={() => {
                if (canHumanPlay && selectedTile) {
                  onDiscardTile(selectedTile.id);
                }
              }}
              title="Taş atmak için taşı buraya sürükle veya seçip tıkla"
            >
              {southTopDiscard ? (
                <OkeyTile
                  tile={southTopDiscard}
                  okeyConfig={gameState.okeyConfig}
                  size="sm"
                />
              ) : (
                <span className="empty-box-label">
                  {hoverDropDiscard ? 'Bırak!' : canHumanPlay ? 'Buraya At' : 'Boş'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Inline Interactive Opening Tray */}
        {openingTray && (
          <OpeningTray
            mode={openingTray.mode}
            candidates={openingTray.candidates}
            thresholdRaw={gameState.currentMeldThresholdRaw}
            pairsMinCount={gameState.currentPairsThreshold}
            alreadyOpened={human.openedMode !== 'none'}
            totalTilesInHand={getRackTiles(human.rack).length}
            okeyConfig={gameState.okeyConfig}
            onConfirm={onConfirmOpeningTray}
            onClose={onCloseOpeningTray}
          />
        )}
      </div>

      {/* East Player */}
      <div className="seat-east">
        <OpponentCard
          player={east}
          isActive={gameState.currentPlayerIndex === 1 && gameState.turnPhase !== 'round_over'}
          isPartner={false}
          turnTimeLeftMs={turnTimeLeftMs}
          turnTimeLimitMs={turnTimeLimitMs}
          chatBubble={chatBubbles[east.id]}
        />
      </div>
    </div>
  );
};
