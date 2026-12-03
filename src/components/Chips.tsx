import { Feather } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../state/AppContext';
import { haptic } from '../theme/haptics';
import { pressScale, spring, springs } from '../theme/motion';
import { FONT_FAMILY, radius, spacing } from '../theme/theme';
import { AppText } from './AppText';
import { PressableScale } from './Pressables';

/**
 * Selectable pill. Selected: filled with its accent colour (category colour or brand),
 * unselected: quiet outline. Compresses on press.
 */
export function Chip({
  label,
  selected,
  onPress,
  icon,
  color,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: keyof typeof Feather.glyphMap;
  color?: string;
}) {
  const { colors } = useTheme();
  const accent = color ?? colors.primary;
  // onPrimary is white in light mode and near-black in dark mode, which keeps contrast
  // on both the deep light-mode accents and the lighter dark-mode ones.
  const fg = selected ? colors.onPrimary : colors.text;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      scaleTo={pressScale.button}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? accent : colors.surface,
          borderColor: selected ? accent : colors.border,
        },
      ]}
    >
      {icon ? <Feather name={icon} size={14} color={selected ? fg : colors.textMuted} style={{ marginRight: 6 }} /> : null}
      <AppText variant="small" style={{ color: fg, fontWeight: selected ? '600' : '500' }}>
        {label}
      </AppText>
    </PressableScale>
  );
}

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { id: T; name: string; icon?: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.group}>
      {options.map((o) => (
        <Chip
          key={o.id}
          label={o.name}
          icon={o.icon as keyof typeof Feather.glyphMap | undefined}
          selected={value === o.id}
          onPress={() => onChange(o.id)}
        />
      ))}
    </View>
  );
}

/**
 * Segmented control with a sliding thumb. The thumb springs to the selected segment on
 * the native driver; labels change weight/colour instantly so the state is never ambiguous.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { id: T; name: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { colors, dark } = useTheme();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.id === value));
  const [x] = useState(() => new Animated.Value(0));
  const seg = options.length ? (width - 6) / options.length : 0;
  const placed = useRef(false);

  useEffect(() => {
    if (!seg) return;
    if (!placed.current) {
      // First layout: put the thumb in place without animating from the left edge.
      x.setValue(index * seg);
      placed.current = true;
    } else {
      spring(x, index * seg, springs.snappy).start();
    }
  }, [index, seg, x]);

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.segment, { backgroundColor: colors.surfaceAlt }]}
    >
      {seg > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: seg,
              backgroundColor: dark ? colors.primarySoft : colors.surface,
              borderColor: dark ? colors.primary + '55' : 'transparent',
              transform: [{ translateX: x }],
            },
          ]}
        />
      ) : null}
      {options.map((o) => {
        const active = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="tab"
            accessibilityLabel={o.name}
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                haptic.select();
                onChange(o.id);
              }
            }}
            style={styles.segItem}
          >
            <AppText
              variant="small"
              numberOfLines={1}
              style={{ fontFamily: FONT_FAMILY, fontWeight: active ? '600' : '500', color: active ? (dark ? colors.primary : colors.text) : colors.textMuted }}
            >
              {o.name}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    minHeight: 36,
    borderRadius: radius.pill,
    borderWidth: 1,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
  group: { flexDirection: 'row', flexWrap: 'wrap' },
  segment: { flexDirection: 'row', borderRadius: radius.md, padding: 3 },
  thumb: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 36, paddingHorizontal: 4 },
});
