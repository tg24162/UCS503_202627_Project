import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { CATEGORIES, getCategory, type CategoryDef } from '../constants/categories';
import { useTheme } from '../state/AppContext';
import { haptic } from '../theme/haptics';
import { pressScale, spring, springs } from '../theme/motion';
import { radius, spacing } from '../theme/theme';
import { AppText } from './AppText';
import { Chip } from './Chips';
import { FadeIn } from './Misc';
import { PressableScale } from './Pressables';

/**
 * Two-level picker: a grid of category tiles, then (for Household Bills / Groceries) a
 * required subcategory. Selecting a category without subcategories clears the subcategory.
 */
export function CategoryPicker({
  categoryId,
  subcategoryId,
  onChange,
  error,
}: {
  categoryId: string | null;
  subcategoryId: string | null;
  onChange: (categoryId: string, subcategoryId: string | null) => void;
  error?: string | null;
}) {
  const { colors } = useTheme();
  const selected = categoryId ? getCategory(categoryId) : undefined;
  return (
    <View accessibilityRole="radiogroup">
      <View style={styles.grid}>
        {CATEGORIES.map((c) => (
          <CategoryTile
            key={c.id}
            category={c}
            selected={categoryId === c.id}
            onPress={() => {
              if (categoryId !== c.id) haptic.select();
              onChange(c.id, c.subcategories.length ? (categoryId === c.id ? subcategoryId : null) : null);
            }}
          />
        ))}
      </View>
      {selected && selected.subcategories.length > 0 ? (
        <FadeIn key={selected.id} style={[styles.subBox, { backgroundColor: colors.surfaceAlt }]}>
          <AppText variant="overline" tone="muted" style={{ marginBottom: spacing.sm }}>
            {selected.name.toUpperCase()} · SUBCATEGORY
          </AppText>
          <View style={styles.wrap}>
            {selected.subcategories.map((s) => (
              <Chip
                key={s.id}
                label={s.name}
                selected={subcategoryId === s.id}
                color={colors.category[selected.id]}
                onPress={() => {
                  if (subcategoryId !== s.id) haptic.select();
                  onChange(selected.id, s.id);
                }}
              />
            ))}
          </View>
        </FadeIn>
      ) : null}
      {error ? (
        <View style={styles.err}>
          <Feather name="alert-circle" size={13} color={colors.danger} style={{ marginRight: 5, marginTop: 2 }} />
          <AppText variant="small" tone="danger" style={{ flex: 1 }} accessibilityLiveRegion="polite">
            {error}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

function CategoryTile({ category, selected, onPress }: { category: CategoryDef; selected: boolean; onPress: () => void }) {
  const { colors, dark } = useTheme();
  const tint = colors.category[category.id] ?? colors.primary;
  const [v] = useState(() => new Animated.Value(selected ? 1 : 0));
  useEffect(() => {
    spring(v, selected ? 1 : 0, springs.snappy).start();
  }, [selected, v]);
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={category.name}
      onPress={onPress}
      scaleTo={pressScale.card}
      style={[
        styles.tile,
        {
          backgroundColor: selected ? tint + (dark ? '2E' : '1C') : colors.surface,
          borderColor: selected ? tint : colors.border,
          borderWidth: selected ? 1.5 : 1,
        },
      ]}
    >
      <View style={[styles.tileIcon, { backgroundColor: tint + (dark ? '33' : '1F') }]}>
        <Feather name={category.icon as keyof typeof Feather.glyphMap} size={18} color={tint} />
      </View>
      <AppText variant="caption" numberOfLines={2} style={{ marginTop: 6, textAlign: 'center', color: selected ? colors.text : colors.textMuted, fontWeight: selected ? '700' : '500' }}>
        {category.name}
      </AppText>
      <Animated.View style={[styles.tick, { backgroundColor: tint, opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }]}>
        <Feather name="check" size={10} color="#FFFFFF" />
      </Animated.View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  tile: { flexBasis: '30%', flexGrow: 1, minHeight: 84, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: spacing.sm },
  tileIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tick: { position: 'absolute', top: 6, right: 6, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  subBox: { borderRadius: radius.md, padding: spacing.md, paddingBottom: 4, marginBottom: spacing.sm },
  err: { flexDirection: 'row', marginTop: 2, marginBottom: spacing.xs },
});
