/**
 * Central color tokens — mirrors `tailwind.config.js`. Use these wherever a color *value* (not a
 * className) is required: icon `color` props, `ActivityIndicator`, `react-native-svg` fills, etc.
 * Never hardcode a hex color in a component; import from here or use the matching Tailwind class.
 */
export const colors = {
  brand: '#2E7D32',
  brandDark: '#1B5E20',
  brandSoft: '#E8F5E9',
  brandLine: '#C8E6C9',
  sale: '#D92D20',
  saleSoft: '#FEECEB',
  /** Background gradient stops (top → bottom). The last stop equals `page` so the gradient melts
   * into the page with no visible seam. */
  headerFrom: '#F8BBD0',
  headerMid: '#FDE3EC',
  /** Lighter top stop for seller / staff work screens. */
  headerSoft: '#FFF1F5',
  headerTo: '#F6F6F6',
  page: '#F6F6F6',
  card: '#FFFFFF',
  line: '#EEEEEE',
  ink: '#1F1F1F',
  ink2: '#424242',
  ink3: '#666666',
  ink4: '#9E9E9E',
  warn: '#B45309',
  warnSoft: '#FEF3C7',
  info: '#1D4ED8',
  infoSoft: '#DBEAFE',
  /** Rating-star fill; not in the phase-0 palette spec, added here (not hardcoded in a screen) since
   * `ProductCard`/`ProductSlideSheet`-style star ratings need a gold tone. */
  star: '#F59E0B',
  /** Pastel tile fills for designed promo tiles and category circles. */
  tileGreen: '#DDF3D9',
  tileYellow: '#FFF1C2',
  tilePink: '#FFDCE7',
} as const;

export type ColorToken = keyof typeof colors;

export const radii = {
  card: 8,
  sheet: 12,
  section: 14,
} as const;

export const fontSizes = {
  caption: { fontSize: 11, lineHeight: 16 },
  small: { fontSize: 12, lineHeight: 18 },
  body: { fontSize: 14, lineHeight: 21 },
  title: { fontSize: 16, lineHeight: 24 },
  h2: { fontSize: 20, lineHeight: 28 },
  h1: { fontSize: 24, lineHeight: 32 },
} as const;
