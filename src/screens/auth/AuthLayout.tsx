import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { AppText } from '../../components/AppText';
import { FadeIn } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { useTheme } from '../../state/AppContext';
import { spacing } from '../../theme/theme';

/** Brand mark: three rising bars in a softly graded rounded square. */
export function BrandMark({ size = 56 }: { size?: number }) {
  const { colors } = useTheme();
  const bar = (h: number, key: number) => (
    <View key={key} style={{ width: size * 0.13, height: size * h, backgroundColor: colors.onHero, borderRadius: size * 0.04, marginHorizontal: size * 0.04, opacity: 0.75 + key * 0.12 }} />
  );
  const r = size * 0.3;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="bm" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colors.heroStart} />
            <Stop offset="1" stopColor={colors.heroEnd} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={size} height={size} rx={r} ry={r} fill="url(#bm)" />
      </Svg>
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: size * 0.22 }]}>
        {[0.28, 0.42, 0.58].map(bar)}
      </View>
    </View>
  );
}

/**
 * Shared frame for login / sign-up / recovery: brand mark and wordmark, a large title,
 * a supporting line, then the form. Content eases in once on arrival.
 */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <Screen edges={['top', 'bottom']} contentStyle={styles.content}>
      <FadeIn style={styles.brand}>
        <BrandMark size={52} />
        <AppText variant="h3" tone="primary" style={{ marginLeft: spacing.md, letterSpacing: 0.2 }}>
          PrudenceMoney
        </AppText>
      </FadeIn>
      <FadeIn index={1}>
        <AppText variant="h1" accessibilityRole="header" style={{ marginTop: spacing.xxl, fontSize: 30, lineHeight: 36 }}>
          {title}
        </AppText>
        <AppText tone="muted" style={{ marginTop: spacing.sm, marginBottom: spacing.xxl }}>
          {subtitle}
        </AppText>
      </FadeIn>
      <FadeIn index={2}>{children}</FadeIn>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.xxl, flexGrow: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md },
});
