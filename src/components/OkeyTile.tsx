import React from 'react';
import { isRealOkey, OKEY_COLOR_RULES } from '../engine/tiles';
import { OkeyConfig, Tile, TileColor } from '../engine/types';

interface OkeyTileProps {
  tile: Tile;
  okeyConfig: OkeyConfig;
  size?: 'normal' | 'sm' | 'xs';
  interactive?: boolean;
  selected?: boolean;
  justDrawn?: boolean;
  /** When true, renders the tile face-down (arkası dönük — classic Turkish Okey style!) */
  faceDown?: boolean;
  /** Highlights tiles on the rack that can be laid off onto an opened table meld ('işlek taş') */
  layoffStatus?: 'none' | 'layoff' | 'okey_steal';
  representedColor?: TileColor;
  representedValue?: number;
  onClick?: () => void;
  onDoubleClick?: () => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
}

export const OkeyTile: React.FC<OkeyTileProps> = ({
  tile,
  okeyConfig,
  size = 'normal',
  interactive = false,
  selected = false,
  justDrawn = false,
  faceDown = false,
  layoffStatus = 'none',
  representedColor,
  representedValue,
  onClick,
  onDoubleClick,
  draggable = false,
  onDragStart,
  onDragEnd,
}) => {
  const realOkey = isRealOkey(tile, okeyConfig);
  const sizeClass = size === 'normal' ? '' : `size-${size}`;

  const classes = [
    'okey-tile',
    sizeClass,
    interactive ? 'interactive' : '',
    selected ? 'selected' : '',
    justDrawn ? 'just-drawn' : '',
    realOkey && !faceDown ? 'is-real-okey' : '',
    faceDown ? 'is-face-down' : '',
    layoffStatus === 'layoff' ? 'is-islek' : '',
    layoffStatus === 'okey_steal' ? 'is-islek-okey' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // Face-down tile (arkası dönük Okey taşı)
  if (faceDown) {
    return (
      <div
        className={classes}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        title={
          realOkey
            ? representedValue
              ? `Arkası dönük OKEY (${OKEY_COLOR_RULES[representedColor ?? okeyConfig.okeyColor].label} ${representedValue} yerine)`
              : 'Arkası dönük OKEY — Kendine çevirmek için basılı tut'
            : 'Kapalı taş'
        }
      />
    );
  }

  if (tile.isFalseJoker) {
    const repColor = okeyConfig.okeyColor;
    return (
      <div
        className={classes}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        title={
          layoffStatus === 'okey_steal'
            ? `Sahte Okey (${OKEY_COLOR_RULES[repColor].label} ${okeyConfig.okeyValue}) — Yerden OKEY alabilir!`
            : layoffStatus === 'layoff'
            ? `Sahte Okey (${OKEY_COLOR_RULES[repColor].label} ${okeyConfig.okeyValue}) — İşlek taş!`
            : `Sahte Okey (${OKEY_COLOR_RULES[repColor].label} ${okeyConfig.okeyValue} yerine geçer)`
        }
      >
        {layoffStatus !== 'none' && (
          <span className={`tile-islek-badge ${layoffStatus === 'okey_steal' ? 'gold' : ''}`}>
            {layoffStatus === 'okey_steal' ? '★' : '↗'}
          </span>
        )}
        <div className={`tile-false-icon tile-color-${repColor}`}>❖</div>
      </div>
    );
  }

  const displayColor = tile.color!;
  const displayValue = tile.value!;

  return (
    <div
      className={classes}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title={
        realOkey
          ? representedValue
            ? `OKEY (Yerine geçtiği: ${OKEY_COLOR_RULES[representedColor ?? displayColor].label} ${representedValue})`
            : `OKEY Taşı — Tekrar ters çevirmek için basılı tut`
          : layoffStatus === 'okey_steal'
          ? `${OKEY_COLOR_RULES[displayColor].label} ${displayValue} — Yerden OKEY alabilir!`
          : layoffStatus === 'layoff'
          ? `${OKEY_COLOR_RULES[displayColor].label} ${displayValue} — İşlek taş! Masaya işlenebilir`
          : `${OKEY_COLOR_RULES[displayColor].label} ${displayValue}`
      }
    >
      {realOkey && <span className="tile-badge-okey">★</span>}
      {!realOkey && layoffStatus !== 'none' && (
        <span className={`tile-islek-badge ${layoffStatus === 'okey_steal' ? 'gold' : ''}`}>
          {layoffStatus === 'okey_steal' ? '★' : '↗'}
        </span>
      )}
      <span className={`tile-number tile-color-${displayColor}`}>
        {displayValue}
      </span>
      {realOkey && representedValue ? (
        <span
          className={`tile-false-hint tile-color-${representedColor ?? displayColor}`}
          style={{ marginTop: 1 }}
        >
          →{representedValue}
        </span>
      ) : (
        <span className={`tile-dimple dimple-${displayColor}`} />
      )}
    </div>
  );
};
