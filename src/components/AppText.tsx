import React from 'react';
import { Text, type TextProps } from 'react-native';
import { useTheme } from '../state/AppContext';
import { typography, type Palette } from '../theme/theme';

type Variant = keyof typeof typography;
type Tone = 'default' | 'muted' | 'faint' | 'primary' | 'positive' | 'warning' | 'danger' | 'onPrimary';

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
  })[tone];

export function AppText({
  variant = 'body',
  tone = 'default',
  style,
  ...rest
}: TextProps & { variant?: Variant; tone?: Tone }) {
  const { colors } = useTheme();
  return <Text {...rest} style={[typography[variant], { color: toneColor(colors, tone) }, style]} />;
}
