import React, { useEffect, useMemo, useState } from 'react';
import { Check, Layers, Sparkles, X } from 'lucide-react';
import { formatOpeningValue } from '../engine/melds';
import { OkeyConfig, ValidatedMeld } from '../engine/types';
import { OkeyTile } from './OkeyTile';

interface OpeningTrayProps {
  mode: 'melds' | 'pairs';
  candidates: ValidatedMeld[];
  thresholdRaw: number; // rawSum threshold (e.g. 51 = 17)
  pairsMinCount: number; // e.g. 4 çift
  alreadyOpened: boolean;
  totalTilesInHand: number;
  okeyConfig: OkeyConfig;
  onConfirm: (selected: ValidatedMeld[]) => void;
  onClose: () => void;
}

export const OpeningTray: React.FC<OpeningTrayProps> = ({
  mode,
  candidates,
  thresholdRaw,
  pairsMinCount,
  alreadyOpened,
  totalTilesInHand,
  okeyConfig,
  onConfirm,
  onClose,
}) => {
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(
    () => new Set(candidates.map((_, i) => i))
  );

  // Keep selection synced if candidates change
  useEffect(() => {
    setSelectedIndices(new Set(candidates.map((_, i) => i)));
  }, [candidates]);

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectedMelds = useMemo(
    () => candidates.filter((_, idx) => selectedIndices.has(idx)),
    [candidates, selectedIndices]
  );

  const selectedRawSum = useMemo(
    () => selectedMelds.reduce((sum, m) => sum + m.rawSum, 0),
    [selectedMelds]
  );

  const selectedLabel = formatOpeningValue(selectedRawSum);

  const usedTilesCount = useMemo(
    () => selectedMelds.reduce((sum, m) => sum + m.tiles.length, 0),
    [selectedMelds]
  );

  const remainingAfter = totalTilesInHand - usedTilesCount;

  const meetsRequirement =
    selectedMelds.length > 0 &&
    (alreadyOpened ||
      (mode === 'melds'
        ? selectedRawSum >= thresholdRaw
        : selectedMelds.length >= pairsMinCount && selectedRawSum >= thresholdRaw));

  return (
    <div className="opening-tray-overlay" onClick={onClose}>
      <div className="opening-tray-card" onClick={(e) => e.stopPropagation()}>
        <div className="opening-tray-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {mode === 'melds' ? (
              <Sparkles size={17} color="#34d399" />
            ) : (
              <Layers size={17} color="#c084fc" />
            )}
            <div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 800,
                  fontSize: 15,
                }}
              >
                {mode === 'melds'
                  ? alreadyOpened
                    ? 'Masaya Yeni Per İndir'
                    : 'El Açma Onayı'
                  : alreadyOpened
                  ? 'Masaya Yeni Çift İndir'
                  : 'Çift Açma Onayı'}
              </div>
              <div style={{ fontSize: 11.5, color: 'rgba(203, 213, 225, 0.75)' }}>
                Açmak istediğin perleri seç veya istemediğine tıklayıp çıkar
              </div>
            </div>
          </div>

          <button
            className="hud-btn"
            style={{ width: 30, height: 30, padding: 0 }}
            onClick={onClose}
            title="Vazgeç"
          >
            <X size={15} />
          </button>
        </div>

        {/* Selectable Meld Chips */}
        <div className="opening-tray-list">
          {candidates.map((meld, idx) => {
            const isChecked = selectedIndices.has(idx);
            return (
              <button
                key={idx}
                type="button"
                className={`opening-meld-chip ${isChecked ? 'checked' : ''} ${
                  mode === 'pairs' ? 'pair-chip' : ''
                }`}
                onClick={() => toggleIndex(idx)}
              >
                <div className="opening-meld-chip-top">
                  <span className="opening-check-dot">
                    {isChecked && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span style={{ fontWeight: 800, fontSize: 11.5 }}>
                    {meld.type === 'pair'
                      ? `Çift (${formatOpeningValue(meld.rawSum)})`
                      : meld.type === 'run'
                      ? `Seri (${formatOpeningValue(meld.rawSum)})`
                      : `Per (${formatOpeningValue(meld.rawSum)})`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 2 }}>
                  {meld.tiles.map((mt) => (
                    <OkeyTile
                      key={mt.tile.id}
                      tile={mt.tile}
                      okeyConfig={okeyConfig}
                      size="xs"
                      representedColor={mt.representedColor}
                      representedValue={mt.representedValue}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>

        {/* Summary & Confirm Footer */}
        <div className="opening-tray-footer">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {mode === 'melds' ? (
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                Seçilen Toplam:{' '}
                <span
                  style={{
                    color: meetsRequirement ? '#34d399' : '#fca5a5',
                    fontFamily: 'var(--font-display)',
                    fontSize: 16,
                  }}
                >
                  {selectedLabel}
                </span>{' '}
                {!alreadyOpened && (
                  <span style={{ opacity: 0.78, fontSize: 12 }}>
                    / Baraj {formatOpeningValue(thresholdRaw)}
                  </span>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                Seçilen:{' '}
                <span
                  style={{
                    color: meetsRequirement ? '#d8b4fe' : '#fca5a5',
                    fontFamily: 'var(--font-display)',
                    fontSize: 15,
                  }}
                >
                  {selectedMelds.length} Çift ({selectedLabel})
                </span>{' '}
                {!alreadyOpened && (
                  <span style={{ opacity: 0.75, fontSize: 12 }}>
                    / En az {pairsMinCount} çift ve Baraj {formatOpeningValue(thresholdRaw)} (Çift bitiş 2× Biter!)
                  </span>
                )}
              </div>
            )}
            <div style={{ fontSize: 11, color: !meetsRequirement && selectedMelds.length > 0 ? '#fca5a5' : 'rgba(203, 213, 225, 0.7)' }}>
              {selectedMelds.length === 0
                ? 'Açmak için en az bir per seç.'
                : !meetsRequirement
                ? `⚠️ Barajın altında açarsan +${okeyConfig.noOpenPenalty} (${okeyConfig.colorLabel} Okey) ceza yersin!`
                : remainingAfter === 0
                ? '🏆 Istakada hiç taş kalmıyor — direkt eli kazanırsın!'
                : `Açılış sonrası elinde ${remainingAfter} taş kalır (1 taş atarak turu bitirirsin).`}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="hud-btn"
              style={{ height: 38 }}
              onClick={onClose}
            >
              İptal
            </button>
            <button
              type="button"
              className="hud-btn"
              disabled={selectedMelds.length === 0}
              style={{
                height: 38,
                padding: '0 18px',
                background:
                  selectedMelds.length === 0
                    ? 'rgba(255,255,255,0.08)'
                    : !meetsRequirement
                    ? 'linear-gradient(135deg, #b91c1c, #dc2626)'
                    : mode === 'melds'
                    ? 'linear-gradient(135deg, #059669, #10b981)'
                    : 'linear-gradient(135deg, #7c3aed, #a855f7)',
                borderColor:
                  selectedMelds.length > 0
                    ? 'rgba(255,255,255,0.4)'
                    : 'rgba(255,255,255,0.1)',
                opacity: selectedMelds.length > 0 ? 1 : 0.45,
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
              }}
              onClick={() => onConfirm(selectedMelds)}
            >
              <Check size={15} />
              <span>
                {!meetsRequirement && selectedMelds.length > 0
                  ? `Eksik Aç (+${okeyConfig.noOpenPenalty} Ceza)`
                  : mode === 'melds'
                  ? `Masaya Aç (${selectedLabel})`
                  : `Çift Aç (${selectedMelds.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
