import React from 'react';
import { Text, type TextProps } from 'react-native';
import { useTheme } from '../state/AppContext';
import { FONT_FAMILY, typography, type Palette } from '../theme/theme';

type Variant = keyof typeof typography;
type Tone = 'default' | 'muted' | 'faint' | 'primary' | 'positive' | 'warning' | 'danger' | 'onPrimary' | 'accent';

const toneColor = (c: Palette, tone: Tone) =>
  ({
    default: c.text,
    muted: c.textMuted,
    faint: c.textFaint,
    primary: c.primary,
    positive: c.positive,
    warning: c.warning,
    danger: c.danger,
    onPrimary: c.onPrimary,
    accent: c.accent,
  })[tone];

/**
 * All text in the app. Uses the Inter family (weights pick the face) and the shared
 * type scale; `numeric` switches on tabular figures so amounts line up in columns.
 * Font scaling stays on, capped so layouts survive the largest system sizes.
 */
export function AppText({
  variant = 'body',
  tone = 'default',
  numeric,
  style,
  ...rest
}: TextProps & { variant?: Variant; tone?: Tone; numeric?: boolean }) {
  const { colors } = useTheme();
  return (
    <Text
      maxFontSizeMultiplier={1.6}
      {...rest}
      style={[
        { fontFamily: FONT_FAMILY },
        typography[variant],
        numeric && { fontVariant: ['tabular-nums'] },
        { color: toneColor(colors, tone) },
        style,
      ]}
    />
  );
}
