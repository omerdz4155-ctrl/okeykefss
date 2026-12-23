export type TableThemeId =
  | 'emerald'
  | 'midnight'
  | 'anthracite'
  | 'burgundy'
  | 'cyber';

export type RackStyleId =
  | 'walnut'
  | 'oak'
  | 'carbon'
  | 'marble'
  | 'neon-glass';

export interface TableThemePreset {
  id: TableThemeId;
  name: string;
  subtitle: string;
  swatch: string;
  bgGradient: string;
  feltGlow: string;
  tableBorder: string;
  accentColor: string;
  accentSoft: string;
  patternOpacity: number;
}

export interface RackStylePreset {
  id: RackStyleId;
  name: string;
  subtitle: string;
  swatch: string;
  /** Main outer wooden/material chassis */
  frameBg: string;
  /** Recessed back-wall behind each row of standing tiles */
  railBg: string;
  /** 3D front raised lip/ledge that holds the tiles from slipping forward */
  ledgeBg: string;
  /** Side end-cap / cheek finish */
  endCapBg: string;
  /** Decorative thin metallic/accent inlay */
  trimColor: string;
  /** Subtle hover/drop landing indicator color */
  hoverSlotBg: string;
  borderColor: string;
  shadow: string;
  labelColor: string;
  isLight?: boolean;
}

export const TABLE_THEMES: TableThemePreset[] = [
  {
    id: 'emerald',
    name: 'Zümrüt Yeşil Çuha',
    subtitle: 'Klasik VIP salon atmosferi',
    swatch: 'linear-gradient(135deg, #064e3b, #10b981)',
    bgGradient:
      'radial-gradient(ellipse at 50% 42%, #115e46 0%, #093b2c 52%, #041d16 100%)',
    feltGlow: 'rgba(16, 185, 129, 0.14)',
    tableBorder: 'rgba(217, 179, 108, 0.32)',
    accentColor: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.16)',
    patternOpacity: 0.06,
  },
  {
    id: 'midnight',
    name: 'Koyu Gece Laciverti',
    subtitle: 'Derin safir & gümüş parlaklık',
    swatch: 'linear-gradient(135deg, #0f172a, #1d4ed8)',
    bgGradient:
      'radial-gradient(ellipse at 50% 42%, #172d59 0%, #0c1936 55%, #060b1a 100%)',
    feltGlow: 'rgba(59, 130, 246, 0.16)',
    tableBorder: 'rgba(147, 197, 253, 0.28)',
    accentColor: '#60a5fa',
    accentSoft: 'rgba(96, 165, 250, 0.16)',
    patternOpacity: 0.05,
  },
  {
    id: 'anthracite',
    name: 'Antrasit Minimal',
    subtitle: 'Sade mimari mat karbon gri',
    swatch: 'linear-gradient(135deg, #18181b, #52525b)',
    bgGradient:
      'radial-gradient(ellipse at 50% 42%, #2c2f36 0%, #191b20 55%, #0d0e11 100%)',
    feltGlow: 'rgba(228, 228, 231, 0.08)',
    tableBorder: 'rgba(255, 255, 255, 0.16)',
    accentColor: '#e4e4e7',
    accentSoft: 'rgba(228, 228, 231, 0.14)',
    patternOpacity: 0.04,
  },
  {
    id: 'burgundy',
    name: 'Bordo Kadife',
    subtitle: 'Asil şarap kırmızısı & altın',
    swatch: 'linear-gradient(135deg, #4c0519, #be123c)',
    bgGradient:
      'radial-gradient(ellipse at 50% 42%, #68132b 0%, #3d0919 54%, #1f040d 100%)',
    feltGlow: 'rgba(244, 63, 94, 0.16)',
    tableBorder: 'rgba(251, 191, 36, 0.3)',
    accentColor: '#fbbf24',
    accentSoft: 'rgba(251, 191, 36, 0.16)',
    patternOpacity: 0.06,
  },
  {
    id: 'cyber',
    name: 'Siber Karanlık Mod',
    subtitle: 'Fütüristik neon cam atmosferi',
    swatch: 'linear-gradient(135deg, #09091a, #06b6d4, #8b5cf6)',
    bgGradient:
      'radial-gradient(ellipse at 50% 35%, #19133a 0%, #0b0c1e 55%, #05050f 100%)',
    feltGlow: 'rgba(34, 211, 238, 0.18)',
    tableBorder: 'rgba(34, 211, 238, 0.34)',
    accentColor: '#22d3ee',
    accentSoft: 'rgba(34, 211, 238, 0.18)',
    patternOpacity: 0.09,
  },
];

export const RACK_STYLES: RackStylePreset[] = [
  {
    id: 'walnut',
    name: 'Koyu Ceviz Ahşap',
    subtitle: 'Gerçek cilalı ceviz & pirinç pervaz',
    swatch: 'linear-gradient(135deg, #3b1f10, #7c4724)',
    frameBg:
      'repeating-linear-gradient(92deg, rgba(255,215,170,0.03) 0px, rgba(255,215,170,0.03) 3px, rgba(0,0,0,0.06) 3px, rgba(0,0,0,0.06) 9px), linear-gradient(180deg, #744123 0%, #562d15 24%, #3d1e0d 72%, #291206 100%)',
    railBg:
      'repeating-linear-gradient(90deg, rgba(255,210,160,0.025) 0px, rgba(255,210,160,0.025) 4px, transparent 4px, transparent 14px), linear-gradient(180deg, #220f06 0%, #371a0b 48%, #47230f 100%)',
    ledgeBg:
      'linear-gradient(180deg, #8e5630 0%, #633619 38%, #3c1e0c 100%)',
    endCapBg:
      'linear-gradient(90deg, #2f1609 0%, #6c3b1e 55%, #3d1e0d 100%)',
    trimColor: 'rgba(230, 185, 110, 0.55)',
    hoverSlotBg: 'rgba(251, 191, 36, 0.22)',
    borderColor: 'rgba(218, 171, 112, 0.5)',
    shadow:
      '0 26px 52px rgba(0, 0, 0, 0.72), 0 8px 0 #1f0e05, inset 0 2px 1px rgba(255, 224, 178, 0.35)',
    labelColor: '#f5d0a9',
  },
  {
    id: 'oak',
    name: 'Açık Meşe',
    subtitle: 'Doğal kayın/meşe marangoz işçiliği',
    swatch: 'linear-gradient(135deg, #b88754, #e5c396)',
    frameBg:
      'repeating-linear-gradient(91deg, rgba(120,70,20,0.06) 0px, rgba(120,70,20,0.06) 3px, rgba(255,248,230,0.06) 3px, rgba(255,248,230,0.06) 11px), linear-gradient(180deg, #e8c798 0%, #d2a66e 38%, #b6854d 82%, #926635 100%)',
    railBg:
      'repeating-linear-gradient(90deg, rgba(110,64,20,0.05) 0px, rgba(110,64,20,0.05) 5px, transparent 5px, transparent 15px), linear-gradient(180deg, #8b5f30 0%, #ad7d48 52%, #bf8f59 100%)',
    ledgeBg:
      'linear-gradient(180deg, #f3d9b1 0%, #cfa16a 42%, #9b6d3b 100%)',
    endCapBg:
      'linear-gradient(90deg, #986b3a 0%, #e1bc89 55%, #b1814a 100%)',
    trimColor: 'rgba(255, 245, 222, 0.75)',
    hoverSlotBg: 'rgba(255, 255, 255, 0.3)',
    borderColor: 'rgba(255, 244, 220, 0.72)',
    shadow:
      '0 26px 50px rgba(0, 0, 0, 0.58), 0 8px 0 #734c22, inset 0 2px 1px rgba(255, 250, 238, 0.65)',
    labelColor: '#452409',
    isLight: true,
  },
  {
    id: 'carbon',
    name: 'Mat Siyah Karbon',
    subtitle: 'Örgü karbon fiber & titanyum ray',
    swatch: 'linear-gradient(135deg, #09090b, #27272a)',
    frameBg:
      'repeating-linear-gradient(45deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 4px, transparent 4px, transparent 8px), linear-gradient(180deg, #2c2d35 0%, #1a1b20 42%, #0e0f13 100%)',
    railBg:
      'linear-gradient(180deg, #090a0d 0%, #14151a 55%, #1d1e25 100%)',
    ledgeBg:
      'linear-gradient(180deg, #3f414d 0%, #24262e 45%, #121318 100%)',
    endCapBg:
      'linear-gradient(90deg, #101116 0%, #343640 55%, #16171d 100%)',
    trimColor: 'rgba(161, 161, 170, 0.42)',
    hoverSlotBg: 'rgba(56, 189, 248, 0.2)',
    borderColor: 'rgba(161, 161, 170, 0.34)',
    shadow:
      '0 26px 52px rgba(0, 0, 0, 0.82), 0 8px 0 #070709, inset 0 1px 1px rgba(255, 255, 255, 0.2)',
    labelColor: '#d4d4d8',
  },
  {
    id: 'marble',
    name: 'Modern Beyaz Mermer',
    subtitle: 'Carrara mermer & altın şeritli raf',
    swatch: 'linear-gradient(135deg, #f8fafc, #cbd5e1)',
    frameBg:
      'radial-gradient(circle at 22% 35%, rgba(148,163,184,0.22) 0%, transparent 45%), radial-gradient(circle at 78% 70%, rgba(100,116,139,0.16) 0%, transparent 40%), linear-gradient(180deg, #ffffff 0%, #eef2f7 48%, #d7dfe9 100%)',
    railBg:
      'linear-gradient(180deg, #b8c4d4 0%, #cfd8e4 48%, #dde4ee 100%)',
    ledgeBg:
      'linear-gradient(180deg, #ffffff 0%, #e2e8f0 48%, #b9c5d5 100%)',
    endCapBg:
      'linear-gradient(90deg, #cbd5e1 0%, #ffffff 55%, #d6dee9 100%)',
    trimColor: 'rgba(217, 179, 108, 0.85)',
    hoverSlotBg: 'rgba(16, 185, 129, 0.2)',
    borderColor: 'rgba(217, 179, 108, 0.78)',
    shadow:
      '0 26px 50px rgba(0, 0, 0, 0.52), 0 8px 0 #94a3b8, inset 0 2px 2px rgba(255, 255, 255, 0.95)',
    labelColor: '#334155',
    isLight: true,
  },
  {
    id: 'neon-glass',
    name: 'Neon / Glassmorphism',
    subtitle: 'Buzlu kristal cam & siber ışık rayı',
    swatch: 'linear-gradient(135deg, #06b6d4, #8b5cf6)',
    frameBg:
      'linear-gradient(135deg, rgba(15, 23, 42, 0.74) 0%, rgba(30, 27, 75, 0.72) 100%)',
    railBg:
      'linear-gradient(180deg, rgba(6, 12, 28, 0.65) 0%, rgba(14, 30, 56, 0.45) 100%)',
    ledgeBg:
      'linear-gradient(180deg, rgba(34, 211, 238, 0.42) 0%, rgba(99, 102, 241, 0.34) 55%, rgba(15, 23, 42, 0.75) 100%)',
    endCapBg:
      'linear-gradient(90deg, rgba(6, 182, 212, 0.3), rgba(139, 92, 246, 0.35))',
    trimColor: 'rgba(34, 211, 238, 0.75)',
    hoverSlotBg: 'rgba(34, 211, 238, 0.25)',
    borderColor: 'rgba(34, 211, 238, 0.6)',
    shadow:
      '0 24px 50px rgba(0, 0, 0, 0.68), 0 7px 0 rgba(15, 23, 42, 0.9), 0 0 32px rgba(34, 211, 238, 0.24), inset 0 1px 1px rgba(255, 255, 255, 0.3)',
    labelColor: '#a5f3fc',
  },
];
