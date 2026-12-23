import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Clock,
  Copy,
  Layers,
  ListOrdered,
  MessageCircle,
  RotateCcw,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { getRackTiles } from '../engine/gameState';
import {
  analyzeRackGroups,
  findBestMelds,
  formatOpeningValue,
  tryDualGroupOkeySteal,
  tryLayoffTile,
} from '../engine/melds';
import { isRealOkey, RACK_ROW_LENGTH } from '../engine/tiles';
import { GameState, Tile, ValidatedMeld } from '../engine/types';
import { RackStylePreset } from '../themes/presets';
import { OkeyTile } from './OkeyTile';

interface PlayerRackProps {
  gameState: GameState;
  rackStyle: RackStylePreset;
  turnTimeLeftMs: number;
  turnTimeLimitMs: number;
  selfChatBubble?: { id: string; text: string } | null;
  turnAlertFlash?: boolean;
  selectedSlot: number | null;
  onSelectSlot: (slot: number | null) => void;
  onMoveTile: (fromSlot: number, toSlot: number, mode?: 'insert' | 'swap') => void;
  onSortRuns: () => void;
  onSortPairs: () => void;
  onRequestOpenMelds: (melds: ValidatedMeld[]) => void;
  onRequestOpenPairs: (pairs: ValidatedMeld[]) => void;
  onQuickDropSingleMeld: (meld: ValidatedMeld) => void;
  onQuickLayoffSelected: (tileId: string, meldId: string) => void;
  onLayoffPairToPlayer: (pair: ValidatedMeld, targetPlayerId: string) => void;
  onAutoLayoffAll: () => void;
  onDiscardSelected: (tileId: string) => void;
  onCancelTake: () => void;
  onReconnectSelf: () => void;
  onDragFeedback: (info: {
    tile: Tile | null;
    hoverDiscard: boolean;
    hoverMeldId: string | null;
  }) => void;
}

interface PointerDragState {
  fromSlot: number;
  tile: Tile;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  isDragging: boolean;
  hoverSlot: number | null;
  hoverDiscard: boolean;
  hoverMeldId: string | null;
}

export const PlayerRack: React.FC<PlayerRackProps> = ({
  gameState,
  rackStyle,
  turnTimeLeftMs,
  turnTimeLimitMs,
  selfChatBubble,
  turnAlertFlash,
  selectedSlot,
  onSelectSlot,
  onMoveTile,
  onSortRuns,
  onSortPairs,
  onRequestOpenMelds,
  onRequestOpenPairs,
  onQuickDropSingleMeld,
  onQuickLayoffSelected,
  onLayoffPairToPlayer,
  onAutoLayoffAll,
  onDiscardSelected,
  onCancelTake,
  onReconnectSelf,
  onDragFeedback,
}) => {
  const [dragState, setDragState] = useState<PointerDragState | null>(null);
  const [revealedOkeyIds, setRevealedOkeyIds] = useState<Set<string>>(() => new Set());
  const dragRef = useRef<PointerDragState | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef<boolean>(false);
  const lastClickRef = useRef<{ slot: number; time: number } | null>(null);

  // Reset revealed Okey tiles whenever a new round starts
  useEffect(() => {
    setRevealedOkeyIds(new Set());
  }, [gameState.roundNumber]);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const human = gameState.players[0];
  const isHumanTurn = gameState.currentPlayerIndex === 0 && !human.botTakeover;
  const isPlayPhase = isHumanTurn && gameState.turnPhase === 'play';
  const isDrawPhase = isHumanTurn && gameState.turnPhase === 'draw';

  const analysis = useMemo(
    () => analyzeRackGroups(human.rack, gameState.okeyConfig),
    [human.rack, gameState.okeyConfig]
  );

  // Detect if player's unarranged hand mathematically CAN reach the opening threshold
  const handPotential = useMemo(() => {
    if (human.openedMode !== 'none') return null;
    const allTiles = getRackTiles(human.rack);
    const best = findBestMelds(allTiles, gameState.okeyConfig, false);
    if (
      best.totalRawSum >= gameState.currentMeldThresholdRaw &&
      analysis.meldsRawSum < gameState.currentMeldThresholdRaw
    ) {
      return formatOpeningValue(best.totalRawSum);
    }
    return null;
  }, [human.rack, human.openedMode, gameState.okeyConfig, gameState.currentMeldThresholdRaw, analysis.meldsRawSum]);

  // Lookup maps for per highlighting & floating quick-drop badges
  const slotStatus = useMemo(() => {
    const meldSlots = new Set<number>();
    const pairSlots = new Set<number>();
    const groupBadges = new Map<
      number,
      { label: string; isPair: boolean; meld: ValidatedMeld }
    >();

    for (const g of analysis.validMeldSlotGroups) {
      g.slots.forEach((s) => meldSlots.add(s));
      const mid = g.slots[Math.floor(g.slots.length / 2)];
      groupBadges.set(mid, {
        label: '↑ İndir',
        isPair: false,
        meld: g.validation!,
      });
    }
    for (const g of analysis.validPairSlotGroups) {
      g.slots.forEach((s) => pairSlots.add(s));
    }
    return { meldSlots, pairSlots, groupBadges };
  }, [analysis]);

  const selectedTile = selectedSlot !== null ? human.rack[selectedSlot] : null;

  // Compute which non-Okey tiles on the player's rack are currently "işlek" (playable onto any opened table meld)
  const islekMap = useMemo(() => {
    const map = new Map<string, 'layoff' | 'okey_steal'>();
    if (gameState.tableMelds.length === 0) return map;
    const hand = getRackTiles(human.rack);

    // 1. Check 2-tile simultaneous group Okey steals first
    for (const tm of gameState.tableMelds) {
      const dual = tryDualGroupOkeySteal(hand, tm, gameState.okeyConfig);
      if (dual) {
        map.set(dual.usedTiles[0].id, 'okey_steal');
        map.set(dual.usedTiles[1].id, 'okey_steal');
      }
    }

    // 2. Check single-tile layoffs & run/4-group Okey swaps (excluding real Okeys so they don't always light up)
    for (const tile of hand) {
      if (isRealOkey(tile, gameState.okeyConfig)) continue;
      if (map.get(tile.id) === 'okey_steal') continue;

      for (const tm of gameState.tableMelds) {
        const tmOwner = gameState.players.find((p) => p.id === tm.ownerId);
        const isOpponentMeld =
          tm.ownerId !== human.id &&
          !(
            gameState.settings.gameMode === 'team' &&
            tmOwner &&
            tmOwner.teamId === human.teamId
          );
        if (
          isOpponentMeld &&
          tm.type === 'run' &&
          (gameState.turnLayoffCounts[tm.id] ?? 0) >= 2
        ) {
          continue;
        }
        const res = tryLayoffTile(tile, tm, gameState.okeyConfig);
        if (res) {
          if (res.swappedOkey) {
            map.set(tile.id, 'okey_steal');
            break;
          } else if (!map.has(tile.id)) {
            map.set(tile.id, 'layoff');
          }
        }
      }
    }

    return map;
  }, [
    human.rack,
    human.id,
    gameState.tableMelds,
    gameState.turnLayoffCounts,
    gameState.okeyConfig,
  ]);

  // Pointer-based ultra-smooth Drag & Drop across all 32 rack slots + Discard + Table Melds
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;

      const dx = e.clientX - cur.startX;
      const dy = e.clientY - cur.startY;
      const movedEnough = cur.isDragging || Math.hypot(dx, dy) > 6;

      if (!movedEnough) return;
      clearHoldTimer();

      // Hit-test underlying drop targets using elementsFromPoint
      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      let hoverSlot: number | null = null;
      let hoverDiscard = false;
      let hoverMeldId: string | null = null;

      for (const el of elements) {
        const htmlEl = el as HTMLElement;
        if (htmlEl.dataset?.rackSlot !== undefined) {
          hoverSlot = Number(htmlEl.dataset.rackSlot);
          break;
        }
        if (htmlEl.dataset?.dropDiscard === 'true') {
          hoverDiscard = true;
          break;
        }
        if (htmlEl.dataset?.dropMeldId) {
          hoverMeldId = htmlEl.dataset.dropMeldId;
          break;
        }
      }

      const next: PointerDragState = {
        ...cur,
        curX: e.clientX,
        curY: e.clientY,
        isDragging: true,
        hoverSlot,
        hoverDiscard,
        hoverMeldId,
      };
      dragRef.current = next;
      setDragState(next);
      onDragFeedback({
        tile: cur.tile,
        hoverDiscard,
        hoverMeldId,
      });
    };

    const handlePointerUp = () => {
      clearHoldTimer();
      const cur = dragRef.current;
      if (!cur) return;

      dragRef.current = null;
      setDragState(null);
      onDragFeedback({ tile: null, hoverDiscard: false, hoverMeldId: null });

      if (holdTriggeredRef.current) {
        holdTriggeredRef.current = false;
        return;
      }

      if (cur.isDragging) {
        if (cur.hoverSlot !== null && cur.hoverSlot !== cur.fromSlot) {
          onMoveTile(cur.fromSlot, cur.hoverSlot, 'insert');
          onSelectSlot(null);
        } else if (cur.hoverDiscard && isPlayPhase) {
          onDiscardSelected(cur.tile.id);
        } else if (cur.hoverMeldId && isPlayPhase && human.openedMode !== 'none') {
          onQuickLayoffSelected(cur.tile.id, cur.hoverMeldId);
        }
        return;
      }

      // Was a tap/click (not a drag)
      const now = Date.now();
      const prevClick = lastClickRef.current;
      if (prevClick && prevClick.slot === cur.fromSlot && now - prevClick.time < 320) {
        lastClickRef.current = null;
        if (isPlayPhase) {
          onDiscardSelected(cur.tile.id);
        }
        return;
      }
      lastClickRef.current = { slot: cur.fromSlot, time: now };

      if (selectedSlot !== null && selectedSlot !== cur.fromSlot) {
        // Swap clicked tile with selected tile
        onMoveTile(selectedSlot, cur.fromSlot, 'swap');
        onSelectSlot(null);
      } else {
        onSelectSlot(selectedSlot === cur.fromSlot ? null : cur.fromSlot);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    isPlayPhase,
    human.openedMode,
    selectedSlot,
    onMoveTile,
    onSelectSlot,
    onDiscardSelected,
    onQuickLayoffSelected,
    onDragFeedback,
  ]);

  const startTilePointerDown = (
    e: React.PointerEvent,
    slotIdx: number,
    tile: Tile
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    clearHoldTimer();
    holdTriggeredRef.current = false;

    // Long-press (basılı tut) on a real Okey flips it face-up toward you / back face-down!
    if (isRealOkey(tile, gameState.okeyConfig)) {
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        if (dragRef.current && !dragRef.current.isDragging) {
          holdTriggeredRef.current = true;
          soundEngine.playTileMove();
          setRevealedOkeyIds((prev) => {
            const next = new Set(prev);
            if (next.has(tile.id)) next.delete(tile.id);
            else next.add(tile.id);
            return next;
          });
        }
      }, 360);
    }

    const init: PointerDragState = {
      fromSlot: slotIdx,
      tile,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      isDragging: false,
      hoverSlot: null,
      hoverDiscard: false,
      hoverMeldId: null,
    };
    dragRef.current = init;
  };

  const hasValidMeldsToAttempt =
    isPlayPhase &&
    human.openedMode !== 'pairs' &&
    analysis.validMelds.length > 0;

  const canOpenMeldsNow =
    hasValidMeldsToAttempt &&
    (human.openedMode === 'melds' ||
      analysis.meldsRawSum >= gameState.currentMeldThresholdRaw);

  const hasValidPairsToAttempt =
    isPlayPhase &&
    human.openedMode !== 'melds' &&
    analysis.validPairs.length > 0;

  const canOpenPairsNow =
    hasValidPairsToAttempt &&
    (human.openedMode === 'pairs' ||
      (analysis.validPairs.length >= gameState.currentPairsThreshold &&
        analysis.pairsRawSum >= gameState.currentMeldThresholdRaw));

  const progressRatio =
    human.openedMode === 'none'
      ? Math.min(
          100,
          Math.round((analysis.meldsRawSum / gameState.currentMeldThresholdRaw) * 100)
        )
      : 100;

  const formattedRackScore = formatOpeningValue(analysis.meldsRawSum);
  const formattedPairsScore = formatOpeningValue(analysis.pairsRawSum);
  const formattedThreshold = formatOpeningValue(gameState.currentMeldThresholdRaw);

  const isPlacingMode = Boolean(dragState?.isDragging) || selectedSlot !== null;

  const renderSlot = (slotIdx: number) => {
    const tile = human.rack[slotIdx];
    const isMeld = slotStatus.meldSlots.has(slotIdx);
    const isPair = slotStatus.pairSlots.has(slotIdx);
    const badge = slotStatus.groupBadges.get(slotIdx);
    const isBeingDragged =
      dragState?.isDragging && dragState.fromSlot === slotIdx;
    const isHoverTarget =
      dragState?.isDragging && dragState.hoverSlot === slotIdx;

    const canQuickDropThisBadge =
      badge &&
      !badge.isPair &&
      isPlayPhase &&
      human.openedMode === 'melds';

    return (
      <div
        key={slotIdx}
        data-rack-slot={slotIdx}
        className={`real-rack-slot ${isHoverTarget ? 'drag-over' : ''} ${
          isPlacingMode && !tile ? 'can-drop-hint' : ''
        } ${isMeld ? 'in-valid-meld' : isPair ? 'in-valid-pair' : ''}`}
        style={{
          background: isHoverTarget ? rackStyle.hoverSlotBg : 'transparent',
        }}
        onClick={() => {
          // Click ANY empty slot while a tile is selected -> immediately place it right there!
          if (!tile && selectedSlot !== null) {
            onMoveTile(selectedSlot, slotIdx, 'insert');
            onSelectSlot(null);
          }
        }}
      >
        {canQuickDropThisBadge && badge && (
          <button
            type="button"
            className="rack-group-badge clickable"
            onClick={(e) => {
              e.stopPropagation();
              onQuickDropSingleMeld(badge.meld);
            }}
            title="Tıkla: Sadece bu peri masaya indir"
          >
            {badge.label}
          </button>
        )}

        {tile && (
          <div
            className={`rack-tile-holder ${isBeingDragged ? 'ghost-source' : ''}`}
            onPointerDown={(e) => startTilePointerDown(e, slotIdx, tile)}
          >
            <OkeyTile
              tile={tile}
              okeyConfig={gameState.okeyConfig}
              interactive
              selected={selectedSlot === slotIdx && !isBeingDragged}
              justDrawn={gameState.lastDrawnTileId === tile.id}
              faceDown={
                isRealOkey(tile, gameState.okeyConfig) &&
                !revealedOkeyIds.has(tile.id)
              }
              layoffStatus={islekMap.get(tile.id) ?? 'none'}
            />
          </div>
        )}
      </div>
    );
  };

  const activePlayerName = gameState.players[gameState.currentPlayerIndex]?.name;
  const autoLayoffCount = islekMap.size;
  const hasOkeyStealReady = useMemo(
    () => Array.from(islekMap.values()).includes('okey_steal'),
    [islekMap]
  );
  // BOTH 'melds' AND 'pairs' openers can lay off normal işlek tiles onto table runs/groups!
  const canAutoLayoffNow =
    isPlayPhase && human.openedMode !== 'none' && autoLayoffCount > 0;

  // If I opened normal ('melds') and another player opened pairs, I can lay off my arranged pairs onto them!
  const otherPairOpeners = useMemo(() => {
    if (human.openedMode !== 'melds') return [];
    return gameState.players
      .filter((p) => p.id !== human.id && p.openedMode === 'pairs')
      .sort((a, b) => {
        const aOpp = !(gameState.settings.gameMode === 'team' && a.teamId === human.teamId);
        const bOpp = !(gameState.settings.gameMode === 'team' && b.teamId === human.teamId);
        return Number(bOpp) - Number(aOpp);
      });
  }, [gameState.players, gameState.settings.gameMode, human.id, human.openedMode, human.teamId]);

  const canLayoffPairNow =
    isPlayPhase &&
    human.openedMode === 'melds' &&
    otherPairOpeners.length > 0 &&
    analysis.validPairs.length > 0;

  return (
    <section className="rack-section" aria-label="Oyuncu Istakası">
      {/* Floating Chat Speech Bubble above YOUR seat */}
      {selfChatBubble && (
        <div key={selfChatBubble.id} className="self-chat-bubble-wrap">
          <div className="seat-chat-bubble is-self" role="status">
            <MessageCircle size={12} style={{ flexShrink: 0, opacity: 0.9 }} />
            <span>{selfChatBubble.text}</span>
          </div>
        </div>
      )}

      {/* Reconnect Banner when Bot is temporarily covering your disconnected seat */}
      {human.botTakeover && (
        <div className="bot-takeover-banner">
          <div className="bot-takeover-info">
            <Bot size={18} color="#fde68a" />
            <span>
              <strong>Bağlantın koptu — Bot devraldı!</strong> Oyun bölünmeden devam ediyor,
              istediğin an koltuğunu geri alabilirsin.
            </span>
          </div>
          <button
            type="button"
            className="bot-takeover-return-btn"
            onClick={onReconnectSelf}
          >
            <RotateCcw size={14} />
            <span>Oyuna Geri Dön</span>
          </button>
        </div>
      )}

      {/* Turn Status & Live Gobek 17 Opening Progress Bar */}
      <div className="turn-banner-row">
        <div
          className={`turn-prompt ${isHumanTurn ? 'your-turn' : ''} ${
            turnAlertFlash ? 'turn-ding-flash' : ''
          }`}
        >
          <span>
            {gameState.turnPhase === 'round_over'
              ? '🏁 El sona erdi'
              : isDrawPhase
              ? '🎲 Sıra sende! Ortadan taş çek veya soldan (yandan) al.'
              : isPlayPhase
              ? gameState.tookFromDiscard
                ? human.openedMode === 'none'
                  ? `⚡ Yandan ${gameState.tookFromDiscard.tileLabel} aldın! Kullanarak elini aç veya "Geri Bırak" yap (kullanmazsan +${gameState.tookFromDiscard.tileValue * 10} ceza).`
                  : `⚠️ Yandan ${gameState.tookFromDiscard.tileLabel} aldın! Kullanmazsan +${gameState.tookFromDiscard.tileValue * 10} ceza — istemiyorsan "Geri Bırak" yap.`
                : selectedTile
                ? '👆 Istakada istediğin boş yere tıkla/sürükle, ya da sağ köşeden taş at.'
                : '✨ Sıra sende! Taşları sürükleyip diz, per aç veya 1 taş at.'
              : `⏳ ${activePlayerName} düşünüyor...`}
          </span>
          {gameState.tookFromDiscard && isPlayPhase && (
            <button
              type="button"
              className="inline-cancel-take-btn"
              onClick={onCancelTake}
              title="Yandan aldığın taşı kullanmak istemiyorsan cezasız geri bırak"
            >
              <Undo2 size={12} />
              <span>Geri Bırak</span>
            </button>
          )}
        </div>

        {/* 60-Second (1 Min) Turn Countdown Bar for Active Turn (Critical Pulse at <= 10s!) */}
        {isHumanTurn && gameState.turnPhase !== 'round_over' && (() => {
          const secs = Math.ceil(turnTimeLeftMs / 1000);
          const pct = Math.max(0, Math.min(100, (turnTimeLeftMs / turnTimeLimitMs) * 100));
          const urgency = secs <= 10 ? 'critical' : secs <= 20 ? 'warn' : 'normal';
          return (
            <div
              className={`turn-timer-pill ${urgency}`}
              title="1 dakika (60 sn) içinde taş atmazsan ıstakadan otomatik taş atılır"
            >
              <div className="turn-timer-top">
                <span className="turn-timer-label">
                  <Clock size={12} />
                  <span>Süre</span>
                </span>
                <strong className="turn-timer-secs">{secs}s</strong>
              </div>
              <div className="turn-timer-track">
                <div
                  className={`turn-timer-fill ${urgency}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })()}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {handPotential !== null && (
            <button
              type="button"
              className="pill-tag ready-hint-pill"
              onClick={onSortRuns}
              title="Seri Diz ile açılış perlerini otomatik düzenle"
            >
              <Sparkles size={11} />
              <span>El Açılabilir ({handPotential}) • Seri Diz</span>
            </button>
          )}

          {/* Live Opening Threshold Progress Pill */}
          <div className="threshold-meter-pill">
            <div className="threshold-meter-text">
              <span>
                Toplam: <strong>{formattedRackScore}</strong>
                {human.openedMode === 'none' ? ` / ${formattedThreshold}` : ''}
              </span>
              <span style={{ opacity: 0.72 }}>
                {human.openedMode === 'none' &&
                analysis.meldsRawSum >= gameState.currentMeldThresholdRaw
                  ? 'Açabilir ✓'
                  : 'Baraj'}
              </span>
            </div>
            <div className="threshold-meter-track">
              <div
                className="threshold-meter-fill"
                style={{
                  width: `${progressRatio}%`,
                  background:
                    progressRatio >= 100
                      ? 'linear-gradient(90deg, #10b981, #34d399)'
                      : 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                }}
              />
            </div>
          </div>

          <span className="pill-tag" style={{ color: '#d8b4fe' }}>
            Çift: <strong>{analysis.validPairs.length}</strong>
          </span>
          <span
            className="pill-tag"
            style={{ color: human.totalPenalty > 0 ? '#fca5a5' : '#cbd5e1' }}
          >
            Ceza: <strong>{human.totalPenalty}</strong>
          </span>
        </div>
      </div>

      {/* Rack + Ergonomic Side Action Docks */}
      <div className="rack-dock">
        {/* Left Side Controls: Seri Diz & Çift Diz */}
        <div className="rack-side-tools">
          <button
            className="rack-action-btn"
            onClick={onSortRuns}
            title="Istakadaki taşları en yüksek puanlı serilere/perlere göre otomatik diz"
          >
            <ListOrdered size={16} color="#34d399" />
            <span>Seri Diz</span>
            <span className="rack-btn-sub">Otomatik Per</span>
          </button>

          <button
            className="rack-action-btn"
            onClick={onSortPairs}
            title="Istakadaki taşları çiftlere göre otomatik diz"
          >
            <Copy size={16} color="#c084fc" />
            <span>Çift Diz</span>
            <span className="rack-btn-sub">Otomatik Çift</span>
          </button>
        </div>

        {/* REAL 3D Physical 2-Tier Turkish Okey Istaka (32 free slots) */}
        <div
          className="real-istaka-chassis"
          style={{
            background: rackStyle.frameBg,
            borderColor: rackStyle.borderColor,
            boxShadow: rackStyle.shadow,
          }}
        >
          {/* Left Carved Wood/Material End-Cap */}
          <div
            className="istaka-endcap left"
            style={{ background: rackStyle.endCapBg }}
          />

          {/* Two Stepped Physical Shelves */}
          <div className="istaka-shelves">
            {/* Top Shelf */}
            <div className="istaka-shelf">
              <div
                className="istaka-backwall"
                style={{ background: rackStyle.railBg }}
              >
                <div className="istaka-slots-row">
                  {Array.from({ length: RACK_ROW_LENGTH }, (_, i) => renderSlot(i))}
                </div>
              </div>
              <div
                className="istaka-ledge"
                style={{
                  background: rackStyle.ledgeBg,
                  borderTopColor: rackStyle.trimColor,
                }}
              />
            </div>

            {/* Bottom Shelf */}
            <div className="istaka-shelf">
              <div
                className="istaka-backwall"
                style={{ background: rackStyle.railBg }}
              >
                <div className="istaka-slots-row">
                  {Array.from({ length: RACK_ROW_LENGTH }, (_, i) =>
                    renderSlot(RACK_ROW_LENGTH + i)
                  )}
                </div>
              </div>
              <div
                className="istaka-ledge bottom-lip"
                style={{
                  background: rackStyle.ledgeBg,
                  borderTopColor: rackStyle.trimColor,
                }}
              />
            </div>
          </div>

          {/* Right Carved Wood/Material End-Cap */}
          <div
            className="istaka-endcap right"
            style={{ background: rackStyle.endCapBg }}
          />
        </div>

        {/* Right Side Controls: El Aç / Çift Aç / İşle / Taş At / Geri Bırak */}
        <div className="rack-side-tools">
          {human.openedMode !== 'pairs' && (
            <button
              className={`rack-action-btn ${
                canOpenMeldsNow
                  ? 'primary-open'
                  : hasValidMeldsToAttempt
                  ? 'warn-open'
                  : ''
              }`}
              disabled={!hasValidMeldsToAttempt}
              onClick={() => onRequestOpenMelds(analysis.validMelds)}
              title={
                human.openedMode === 'melds'
                  ? 'İndireceğin perleri seçerek masaya aç'
                  : canOpenMeldsNow
                  ? `El açmaya hazır (${formattedRackScore} / ${formattedThreshold})`
                  : `Barajın altında (${formattedRackScore} < ${formattedThreshold}) — açmaya çalışırsan +${gameState.okeyConfig.noOpenPenalty} ceza yersin!`
              }
            >
              <ArrowUpRight size={16} />
              <span>{human.openedMode === 'melds' ? 'Per İndir' : 'El Aç'}</span>
              <span className="rack-btn-sub">
                {human.openedMode === 'melds'
                  ? `${analysis.validMelds.length} per hazır`
                  : `${formattedRackScore}/${formattedThreshold}`}
              </span>
            </button>
          )}

          {human.openedMode !== 'melds' ? (
            <button
              className={`rack-action-btn ${
                canOpenPairsNow
                  ? 'pair-open'
                  : hasValidPairsToAttempt
                  ? 'warn-open'
                  : ''
              }`}
              disabled={!hasValidPairsToAttempt}
              onClick={() => onRequestOpenPairs(analysis.validPairs)}
              title={
                human.openedMode === 'pairs'
                  ? 'Yeni çiftleri seçerek masaya indir'
                  : canOpenPairsNow
                  ? `Çift açmaya hazır (${analysis.validPairs.length} çift • ${formattedPairsScore}/${formattedThreshold})`
                  : `Barajın altında (${analysis.validPairs.length}/${gameState.currentPairsThreshold} çift • ${formattedPairsScore}/${formattedThreshold}) — açarsan +${gameState.okeyConfig.noOpenPenalty} ceza yersin!`
              }
            >
              <Layers size={16} />
              <span>{human.openedMode === 'pairs' ? 'Çift İndir' : 'Çift Aç'}</span>
              <span className="rack-btn-sub">
                {human.openedMode === 'pairs'
                  ? `${analysis.validPairs.length} çift`
                  : `${analysis.validPairs.length}ç • ${formattedPairsScore}/${formattedThreshold}`}
              </span>
            </button>
          ) : otherPairOpeners.length > 0 ? (
            <button
              className={`rack-action-btn ${canLayoffPairNow ? 'pair-open' : ''}`}
              disabled={!canLayoffPairNow}
              onClick={() => {
                if (canLayoffPairNow && otherPairOpeners[0]) {
                  onLayoffPairToPlayer(analysis.validPairs[0], otherPairOpeners[0].id);
                }
              }}
              title={
                canLayoffPairNow
                  ? `Istakandaki çifti ${otherPairOpeners[0].name} önüne işle!`
                  : `${otherPairOpeners[0].name} çift açtı — ıstakanda yan yana bir çift dizip işleyebilirsin`
              }
            >
              <Layers size={16} />
              <span>Çift İşle</span>
              <span className="rack-btn-sub">
                {canLayoffPairNow
                  ? `→ ${otherPairOpeners[0].name}`
                  : 'Çift Diz'}
              </span>
            </button>
          ) : null}

          {gameState.tookFromDiscard && isPlayPhase && !canAutoLayoffNow ? (
            <button
              className="rack-action-btn cancel-btn"
              onClick={onCancelTake}
              title="Yandan aldığın taşı kullanmak istemiyorsan cezasız geri bırak ve desteden çek"
            >
              <Undo2 size={15} />
              <span>Geri Bırak</span>
              <span className="rack-btn-sub">Cezasız İade</span>
            </button>
          ) : (
            <button
              className={`rack-action-btn auto-layoff-btn ${
                canAutoLayoffNow
                  ? hasOkeyStealReady
                    ? 'ready-okey-steal'
                    : 'ready-layoff'
                  : ''
              }`}
              disabled={!canAutoLayoffNow}
              onClick={onAutoLayoffAll}
              title={
                canAutoLayoffNow
                  ? `Istakadaki ${autoLayoffCount} işlek taşı masadaki uygun perlere otomatik olarak işle!`
                  : human.openedMode === 'none'
                  ? 'İşlek taşları otomatik eklemek için önce elini açmalısın'
                  : 'Şu an masaya otomatik işlenebilecek işlek taş yok'
              }
            >
              {hasOkeyStealReady && canAutoLayoffNow ? (
                <Sparkles size={16} />
              ) : (
                <Wand2 size={16} />
              )}
              <span>
                {hasOkeyStealReady && canAutoLayoffNow
                  ? 'OKEY & İşle'
                  : 'İşlekleri İşle'}
              </span>
              <span className="rack-btn-sub">
                {canAutoLayoffNow
                  ? `${autoLayoffCount} taş otomatik`
                  : human.openedMode === 'none'
                  ? 'Önce El Aç'
                  : 'İşlek Yok'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Floating Lifted Tile Layer during Pointer Drag */}
      {dragState?.isDragging && (
        <div
          className="floating-drag-tile"
          style={{
            left: dragState.curX,
            top: dragState.curY,
          }}
        >
          <OkeyTile
            tile={dragState.tile}
            okeyConfig={gameState.okeyConfig}
            faceDown={
              isRealOkey(dragState.tile, gameState.okeyConfig) &&
              !revealedOkeyIds.has(dragState.tile.id)
            }
          />
        </div>
      )}
    </section>
  );
};
