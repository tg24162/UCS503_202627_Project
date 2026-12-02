/**
 * Central design tokens. Deep forest green conveys trust and financial discipline;
 * warm off-white backgrounds keep the interface calm; status colours are muted.
 */

export interface Palette {
  primary: string;
  primaryPressed: string;
  primarySoft: string;
  onPrimary: string;
  background: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  textFaint: string;
  border: string;
  positive: string;
  positiveSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  shadow: string;
  overlay: string;
  category: Record<string, string>;
}

export const lightPalette: Palette = {
  primary: '#1F4D3F',
  primaryPressed: '#173B30',
  primarySoft: '#E2ECE6',
  onPrimary: '#FFFFFF',
  background: '#F6F4EF',
  surface: '#FFFFFF',
  surfaceAlt: '#EFECE5',
  text: '#1D2420',
  textMuted: '#5C655F',
  textFaint: '#8C948F',
  border: '#E3DFD6',
  positive: '#2E7D5B',
  positiveSoft: '#E1F0E8',
  warning: '#B7791F',
  warningSoft: '#F8EDD9',
  danger: '#B3412F',
  dangerSoft: '#F7E3DF',
  info: '#2D5F7A',
  infoSoft: '#E1ECF2',
  shadow: '#1D2420',
  overlay: 'rgba(16, 24, 20, 0.45)',
  category: {
    food: '#C27A3E',
    clothing: '#7A5C99',
    transport: '#3F7CA6',
    household_bills: '#2F6F62',
    groceries: '#6E8B3D',
    miscellaneous: '#8A8178',
  },
};

export const darkPalette: Palette = {
  primary: '#6FB496',
  primaryPressed: '#5A9E81',
  primarySoft: '#1E3229',
  onPrimary: '#0E1512',
  background: '#0F1513',
  surface: '#171F1C',
  surfaceAlt: '#1F2925',
  text: '#E7ECE9',
  textMuted: '#A3AEA8',
  textFaint: '#6F7A74',
  border: '#2A3531',
  positive: '#66BE93',
  positiveSoft: '#1B2F25',
  warning: '#E2A64F',
  warningSoft: '#33281A',
  danger: '#E5806D',
  dangerSoft: '#3A221D',
  info: '#7DB2D0',
  infoSoft: '#1A2A33',
  shadow: '#000000',
  overlay: 'rgba(0, 0, 0, 0.6)',
  category: {
    food: '#DB9558',
    clothing: '#A486C2',
    transport: '#6AA3CC',
    household_bills: '#5CA593',
    groceries: '#97B45F',
    miscellaneous: '#ADA49B',
  },
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 40 } as const;
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const typography = {
  display: { fontSize: 32, fontWeight: '700' as const, letterSpacing: -0.5 },
  h1: { fontSize: 24, fontWeight: '700' as const, letterSpacing: -0.3 },
  h2: { fontSize: 19, fontWeight: '600' as const },
  h3: { fontSize: 16, fontWeight: '600' as const },
  body: { fontSize: 15, fontWeight: '400' as const },
  bodyStrong: { fontSize: 15, fontWeight: '600' as const },
  small: { fontSize: 13, fontWeight: '400' as const },
  caption: { fontSize: 12, fontWeight: '500' as const, letterSpacing: 0.2 },
  overline: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 1 },
};

export interface Theme {
  dark: boolean;
  colors: Palette;
}
