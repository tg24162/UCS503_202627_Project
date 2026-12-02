import type { Feather } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { CATEGORIES, getCategory } from '../constants/categories';
import { useTheme } from '../state/AppContext';
import { spacing } from '../theme/theme';
import { AppText } from './AppText';
import { Chip } from './Chips';

/**
 * Two-level picker: main category, then (for Household Bills / Groceries) a required
 * subcategory. Selecting a category without subcategories clears the subcategory.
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
    <View>
      <View style={styles.wrap}>
        {CATEGORIES.map((c) => (
          <Chip
            key={c.id}
            label={c.name}
            icon={c.icon as keyof typeof Feather.glyphMap}
            color={colors.category[c.id]}
            selected={categoryId === c.id}
            onPress={() => onChange(c.id, c.subcategories.length ? (categoryId === c.id ? subcategoryId : null) : null)}
          />
        ))}
      </View>
      {selected && selected.subcategories.length > 0 ? (
        <View style={[styles.subBox, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}>
          <AppText variant="caption" tone="muted" style={{ marginBottom: spacing.sm }}>
            {selected.name.toUpperCase()} · SUBCATEGORY
          </AppText>
          <View style={styles.wrap}>
            {selected.subcategories.map((s) => (
              <Chip
                key={s.id}
                label={s.name}
                selected={subcategoryId === s.id}
                color={colors.category[selected.id]}
                onPress={() => onChange(selected.id, s.id)}
              />
            ))}
          </View>
        </View>
      ) : null}
      {error ? (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  subBox: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: spacing.md, paddingBottom: 4, marginTop: 4, marginBottom: spacing.sm },
});
