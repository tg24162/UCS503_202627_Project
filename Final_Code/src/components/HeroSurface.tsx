import React, { useId } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../state/AppContext';
import { elevation, radius } from '../theme/theme';

/**
 * The brand "hero" surface (today card, splash): a diagonal forest-green gradient with a
 * faint brass glow in one corner. Drawn once with SVG, so it costs nothing per frame.
 */
export function HeroSurface({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const { colors } = theme;
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View style={[styles.wrap, elevation(theme, 2), style]}>
      <View style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none">
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.heroStart} />
              <Stop offset="1" stopColor={colors.heroEnd} />
            </LinearGradient>
            <RadialGradient id={`r${id}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={colors.accent} stopOpacity={theme.dark ? 0.18 : 0.28} />
              <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#g${id})`} />
          <Circle cx="92%" cy="0%" r="120" fill={`url(#r${id})`} />
        </Svg>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.lg },
  clip: { borderRadius: radius.lg, overflow: 'hidden' },
});
