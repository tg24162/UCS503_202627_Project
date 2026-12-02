import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Screen } from '../../components/Screen';
import { useTheme } from '../../state/AppContext';
import { spacing } from '../../theme/theme';

export function BrandMark({ size = 56 }: { size?: number }) {
  const { colors } = useTheme();
  // Simple geometric logo: three rising bars inside a rounded square.
  const bar = (h: number, key: number) => (
    <View key={key} style={{ width: size * 0.13, height: size * h, backgroundColor: colors.onPrimary, borderRadius: 2, marginHorizontal: size * 0.04 }} />
  );
  return (
    <View
      accessibilityElementsHidden
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        backgroundColor: colors.primary,
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'center',
        paddingBottom: size * 0.22,
      }}
    >
      {[0.28, 0.42, 0.58].map(bar)}
    </View>
  );
}

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <Screen edges={['top', 'bottom']} contentStyle={styles.content}>
      <View style={styles.brand}>
        <BrandMark />
        <AppText variant="h2" tone="primary" style={{ marginTop: spacing.md, letterSpacing: 0.3 }}>
          PrudenceMoney
        </AppText>
      </View>
      <AppText variant="h1" style={{ marginTop: spacing.xl }}>
        {title}
      </AppText>
      <AppText tone="muted" style={{ marginTop: 4, marginBottom: spacing.xl }}>
        {subtitle}
      </AppText>
      {children}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.xl, paddingTop: spacing.xxl, flexGrow: 1 },
  brand: { alignItems: 'center', marginTop: spacing.lg },
});
