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
  headerFrom: '#FCE4EC',
  headerTo: '#FFFFFF',
  page: '#F5F5F5',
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
} as const;

export type ColorToken = keyof typeof colors;

export const radii = {
  card: 8,
  sheet: 12,
} as const;

export const fontSizes = {
  caption: { fontSize: 11, lineHeight: 16 },
  small: { fontSize: 12, lineHeight: 18 },
  body: { fontSize: 14, lineHeight: 21 },
  title: { fontSize: 16, lineHeight: 24 },
  h2: { fontSize: 20, lineHeight: 28 },
  h1: { fontSize: 24, lineHeight: 32 },
} as const;
