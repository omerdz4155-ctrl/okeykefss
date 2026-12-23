import { EffectiveTile, OkeyColorRule, OkeyConfig, Tile, TileColor } from './types';

export const TILE_COLORS: TileColor[] = ['blue', 'red', 'black', 'yellow'];

export const OKEY_COLOR_RULES: Record<TileColor, OkeyColorRule> = {
  blue: {
    color: 'blue',
    label: 'Mavi',
    multiplier: 6,
    noOpenPenalty: 600,
    accentHex: '#3b82f6',
    badgeBg: 'linear-gradient(135deg, #1d4ed8, #3b82f6)',
  },
  red: {
    color: 'red',
    label: 'Kırmızı',
    multiplier: 5,
    noOpenPenalty: 500,
    accentHex: '#ef4444',
    badgeBg: 'linear-gradient(135deg, #b91c1c, #ef4444)',
  },
  black: {
    color: 'black',
    label: 'Siyah',
    multiplier: 4,
    noOpenPenalty: 400,
    accentHex: '#475569',
    badgeBg: 'linear-gradient(135deg, #0f172a, #334155)',
  },
  yellow: {
    color: 'yellow',
    label: 'Sarı',
    multiplier: 3,
    noOpenPenalty: 300,
    accentHex: '#f59e0b',
    badgeBg: 'linear-gradient(135deg, #b45309, #f59e0b)',
  },
};

export const RACK_ROW_LENGTH = 16;
export const RACK_SIZE = 32;

/**
 * Generates the classic 106-tile Okey set:
 * 4 colors x 13 values x 2 copies = 104 tiles + 2 false jokers = 106 tiles.
 */
export function createDeck(): Tile[] {
  const deck: Tile[] = [];
  for (const color of TILE_COLORS) {
    for (let value = 1; value <= 13; value++) {
      for (const copyIndex of [0, 1] as const) {
        deck.push({
          id: `${color}-${value}-${copyIndex}`,
          color,
          value,
          copyIndex,
          isFalseJoker: false,
        });
      }
    }
  }
  deck.push({
    id: 'false-0',
    color: null,
    value: null,
    copyIndex: 0,
    isFalseJoker: true,
  });
  deck.push({
    id: 'false-1',
    color: null,
    value: null,
    copyIndex: 1,
    isFalseJoker: true,
  });
  return deck;
}

export function shuffleDeck<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildOkeyConfig(indicator: Tile): OkeyConfig {
  if (indicator.isFalseJoker || !indicator.color || indicator.value === null) {
    throw new Error('Gösterge taşı sahte okey olamaz.');
  }
  const okeyColor = indicator.color;
  const okeyValue = (indicator.value % 13) + 1;
  const rule = OKEY_COLOR_RULES[okeyColor];
  return {
    indicator,
    okeyColor,
    okeyValue,
    multiplier: rule.multiplier,
    noOpenPenalty: rule.noOpenPenalty,
    colorLabel: rule.label,
    accentHex: rule.accentHex,
  };
}

export function isRealOkey(tile: Tile, config: OkeyConfig): boolean {
  return (
    !tile.isFalseJoker &&
    tile.color === config.okeyColor &&
    tile.value === config.okeyValue
  );
}

/**
 * Resolves a tile into its effective color, number, and wildcard status.
 * - False joker strictly adopts the Okey's real color and value (NOT a wildcard).
 * - Real Okey is a wildcard (joker).
 * - Normal tiles keep their color and value.
 */
export function getEffectiveTile(tile: Tile, config: OkeyConfig): EffectiveTile {
  if (tile.isFalseJoker) {
    return {
      tile,
      color: config.okeyColor,
      value: config.okeyValue,
      isJoker: false,
    };
  }
  if (isRealOkey(tile, config)) {
    return {
      tile,
      color: config.okeyColor,
      value: config.okeyValue,
      isJoker: true,
    };
  }
  return {
    tile,
    color: tile.color!,
    value: tile.value!,
    isJoker: false,
  };
}

/**
 * Numeric value of a tile when remaining in hand at the end of a round.
 */
export function getTilePenaltyValue(tile: Tile, config: OkeyConfig): number {
  if (tile.isFalseJoker) {
    return config.okeyValue;
  }
  if (isRealOkey(tile, config)) {
    return config.okeyValue;
  }
  return tile.value ?? 0;
}

export function formatTileShort(tile: Tile, config?: OkeyConfig): string {
  if (tile.isFalseJoker) {
    return config
      ? `Sahte (${OKEY_COLOR_RULES[config.okeyColor].label} ${config.okeyValue})`
      : 'Sahte Okey';
  }
  const colorLabel = tile.color ? OKEY_COLOR_RULES[tile.color].label : '';
  const suffix = config && isRealOkey(tile, config) ? ' ★OKEY' : '';
  return `${colorLabel} ${tile.value}${suffix}`;
}
