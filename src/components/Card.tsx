import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../state/AppContext';
import { pressScale } from '../theme/motion';
import { elevation, radius, spacing } from '../theme/theme';
import { PressableScale } from './Pressables';

/**
 * The one surface container. Light mode: white on warm paper with a soft shadow and no
 * outline. Dark mode: a lighter layer with a hairline border (shadows don't read on dark).
 * `onPress` makes the whole card tactile (spring compression) – only use it when the
 * card genuinely leads somewhere.
 */
export function Card({
  children,
  style,
  onPress,
  accessibilityLabel,
  flat,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** no shadow (for cards nested in other surfaces or tinted banners) */
  flat?: boolean;
}) {
  const theme = useTheme();
  const { colors, dark } = theme;
  const base = [
    styles.card,
    { backgroundColor: colors.surface, borderColor: dark ? colors.border : 'transparent' },
    !flat && elevation(theme, 1),
    style,
  ];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} scaleTo={pressScale.card} style={base}>
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
  },
});
