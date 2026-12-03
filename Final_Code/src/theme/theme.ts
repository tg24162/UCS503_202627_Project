import type { TextStyle, ViewStyle } from 'react-native';

/**
 * PrudenceMoney design tokens.
 *
 * Brand: a deep forest green (trust, restraint) with a muted brass accent used sparingly
 * for highlights. Light mode sits on warm, paper-like neutrals; dark mode is a layered
 * green-grey (never pure black) where each elevation step is slightly lighter.
 *
 * Every colour in the app should come from here so both themes stay coherent.
 */

export interface Palette {
  /** brand */
  primary: string;
  primaryPressed: string;
  primarySoft: string;
  onPrimary: string;
  /** secondary brand accent (brass) – highlights only */
  accent: string;
  accentSoft: string;
  /** hero surfaces (today card, splash) */
  heroStart: string;
  heroEnd: string;
  onHero: string;
  onHeroMuted: string;
  /** neutrals, from back to front */
  background: string;
  surface: string;
  /** sunken areas: tracks, segmented controls, inputs at rest */
  surfaceAlt: string;
  /** floating layers: sheets, menus, the tab bar */
  elevated: string;
  text: string;
  textMuted: string;
  textFaint: string;
  border: string;
  divider: string;
  /** states */
  positive: string;
  positiveSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  /** selected / focused */
  selection: string;
  shadow: string;
  overlay: string;
  category: Record<string, string>;
}

export const lightPalette: Palette = {
  primary: '#1D4A3C',
  primaryPressed: '#153A2F',
  primarySoft: '#E3EDE7',
  onPrimary: '#FFFFFF',
  accent: '#A07A3F',
  accentSoft: '#F3EBDD',
  heroStart: '#235746',
  heroEnd: '#173D32',
  onHero: '#FFFFFF',
  onHeroMuted: '#C5DBD0',
  background: '#F5F4F0',
  surface: '#FFFFFF',
  surfaceAlt: '#EEEDE8',
  elevated: '#FFFFFF',
  text: '#16201B',
  textMuted: '#58635D',
  textFaint: '#8B948F',
  border: '#E2E0D9',
  divider: '#ECEAE4',
  positive: '#2B7856',
  positiveSoft: '#E2F0E8',
  warning: '#A66C12',
  warningSoft: '#F7EDD9',
  danger: '#B2402F',
  dangerSoft: '#F8E5E1',
  info: '#2E5E78',
  infoSoft: '#E2ECF2',
  selection: '#1D4A3C',
  shadow: '#1C2A24',
  overlay: 'rgba(14, 22, 18, 0.42)',
  category: {
    food: '#C0773B',
    clothing: '#7B5E9C',
    transport: '#3C78A3',
    household_bills: '#2C6E60',
    groceries: '#6A8A38',
    miscellaneous: '#877E74',
  },
};

export const darkPalette: Palette = {
  primary: '#7CC2A3',
  primaryPressed: '#67AD8E',
  primarySoft: '#1B2F28',
  onPrimary: '#0B1511',
  accent: '#D3B27C',
  accentSoft: '#2D271D',
  heroStart: '#22483B',
  heroEnd: '#183329',
  onHero: '#F1F6F3',
  onHeroMuted: '#A9C6B8',
  background: '#0E1412',
  surface: '#161E1B',
  surfaceAlt: '#1E2824',
  elevated: '#1B2420',
  text: '#E8EDEA',
  textMuted: '#A3AEA8',
  textFaint: '#717C77',
  border: '#27322D',
  divider: '#212B27',
  positive: '#6CC59A',
  positiveSoft: '#18291F',
  warning: '#E3AA55',
  warningSoft: '#2F2617',
  danger: '#EA8774',
  dangerSoft: '#35201B',
  info: '#86B9D6',
  infoSoft: '#172630',
  selection: '#7CC2A3',
  shadow: '#000000',
  overlay: 'rgba(0, 0, 0, 0.58)',
  category: {
    food: '#DB9659',
    clothing: '#A88BC6',
    transport: '#6EA6CF',
    household_bills: '#5DAA96',
    groceries: '#9BB862',
    miscellaneous: '#ACA49B',
  },
};

/** 4-pt spacing scale */
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 40 } as const;

/** Corner radii: controls < cards < sheets. Pills for chips and badges only. */
export const radius = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;

/** Standard component heights so rows, inputs and buttons line up everywhere. */
export const sizes = { control: 52, controlCompact: 40, row: 60, icon: 40, tabBar: 64 } as const;

/** Inter is embedded at build time (app.json → expo-font); weights select the face. */
export const FONT_FAMILY = 'Inter';

const num: TextStyle = { fontVariant: ['tabular-nums'] };

export const typography = {
  /** hero money figure */
  display: { fontSize: 36, lineHeight: 42, fontWeight: '700' as const, letterSpacing: -1, ...num },
  /** screen titles */
  h1: { fontSize: 26, lineHeight: 32, fontWeight: '700' as const, letterSpacing: -0.6 },
  /** section / card titles */
  h2: { fontSize: 20, lineHeight: 26, fontWeight: '600' as const, letterSpacing: -0.3 },
  h3: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const, letterSpacing: -0.15 },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' as const, letterSpacing: -0.1 },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '600' as const, letterSpacing: -0.1 },
  /** amounts in lists */
  money: { fontSize: 15, lineHeight: 21, fontWeight: '600' as const, letterSpacing: -0.2, ...num },
  /** medium figures (card totals) */
  figure: { fontSize: 26, lineHeight: 32, fontWeight: '700' as const, letterSpacing: -0.7, ...num },
  small: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const, letterSpacing: 0.1 },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const, letterSpacing: 0.9 },
  button: { fontSize: 15, lineHeight: 20, fontWeight: '600' as const, letterSpacing: -0.1 },
  tab: { fontSize: 11, lineHeight: 14, fontWeight: '600' as const, letterSpacing: 0.2 },
};

export interface Theme {
  dark: boolean;
  colors: Palette;
}

/**
 * Elevation. Light mode uses a soft, low-contrast shadow; dark mode cannot show shadows
 * well, so layers are separated by a lighter surface and a hairline border instead.
 */
export function elevation(theme: Theme, level: 0 | 1 | 2 | 3): ViewStyle {
  if (level === 0) return {};
  if (theme.dark) return { elevation: 0, shadowOpacity: 0 };
  const map = {
    1: { shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    2: { shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
    3: { shadowOpacity: 0.14, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  } as const;
  return { shadowColor: theme.colors.shadow, ...map[level] };
}
