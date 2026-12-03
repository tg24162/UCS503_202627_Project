import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useTheme } from '../state/AppContext';
import { haptic } from '../theme/haptics';
import { pressScale, spring, springs } from '../theme/motion';
import { radius, spacing } from '../theme/theme';
import { AppText } from './AppText';
import { CategoryIcon } from './Misc';
import { PressableScale } from './Pressables';

/**
 * Multi-select option row (checkbox semantics). Selecting tints the row and pops the
 * check mark in with a small spring; a light selection haptic confirms the change.
 */
export function SelectRow({
  title,
  subtitle,
  categoryId,
  selected,
  onToggle,
}: {
  title: string;
  subtitle?: string;
  categoryId?: string;
  selected: boolean;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  const [v] = useState(() => new Animated.Value(selected ? 1 : 0));
  useEffect(() => {
    spring(v, selected ? 1 : 0, springs.snappy).start();
  }, [selected, v]);
  return (
    <PressableScale
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      onPress={() => {
        haptic.select();
        onToggle();
      }}
      scaleTo={pressScale.card}
      style={[
        styles.row,
        { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primarySoft : colors.surface },
      ]}
    >
      {categoryId ? <CategoryIcon categoryId={categoryId} size={36} /> : null}
      <View style={{ flex: 1, marginLeft: categoryId ? spacing.md : 0 }}>
        <AppText variant="body" style={{ fontWeight: selected ? '600' : '500' }}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" tone="muted" style={{ marginTop: 2 }}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <View style={[styles.check, { borderColor: selected ? colors.primary : colors.border }]}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.checkFill,
            { backgroundColor: colors.primary, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] },
          ]}
        >
          <Feather name="check" size={14} color={colors.onPrimary} />
        </Animated.View>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 12, marginBottom: spacing.sm, minHeight: 60 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, overflow: 'hidden' },
  checkFill: { alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
});
