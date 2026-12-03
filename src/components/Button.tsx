import { Feather } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../state/AppContext';
import { pressScale } from '../theme/motion';
import { radius, sizes, spacing } from '../theme/theme';
import { AppText } from './AppText';
import { PressableScale } from './Pressables';

type Kind = 'primary' | 'secondary' | 'ghost' | 'danger';

/**
 * Buttons: one height (52, or 40 compact), one radius, four kinds.
 *  primary   – the main action of a screen (filled brand colour)
 *  secondary – supporting action (tinted)
 *  ghost     – neutral/outlined (cancel, log out)
 *  danger    – destructive (tinted red)
 * Press compresses with a spring; disabled is clearly flattened, loading keeps the size.
 */
export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  loading,
  disabled,
  style,
  compact,
}: {
  title: string;
  onPress: () => void;
  kind?: Kind;
  icon?: keyof typeof Feather.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const bg = { primary: colors.primary, secondary: colors.primarySoft, ghost: 'transparent', danger: colors.dangerSoft }[kind];
  const fg = { primary: colors.onPrimary, secondary: colors.primary, ghost: colors.text, danger: colors.danger }[kind];
  const inactive = disabled || loading;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      scaleTo={inactive ? 1 : pressScale.button}
      style={[
        styles.base,
        compact && styles.compact,
        { backgroundColor: bg },
        kind === 'ghost' && { borderWidth: 1, borderColor: colors.border },
        disabled && !loading && { opacity: 0.45 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Feather name={icon} size={compact ? 16 : 18} color={fg} style={{ marginRight: spacing.sm }} /> : null}
          <AppText variant="button" style={[{ color: fg }, compact && { fontSize: 14 }]} numberOfLines={1}>
            {title}
          </AppText>
        </View>
      )}
    </PressableScale>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color,
  size = 20,
}: {
  icon: keyof typeof Feather.glyphMap;
  onPress: () => void;
  label: string;
  color?: string;
  size?: number;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      android_ripple={{ color: colors.primarySoft, borderless: true, radius: 22 }}
      style={({ pressed }) => [styles.icon, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Feather name={icon} size={size} color={color ?? colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: sizes.control, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl },
  compact: { minHeight: sizes.controlCompact, paddingHorizontal: spacing.lg, borderRadius: radius.sm },
  row: { flexDirection: 'row', alignItems: 'center' },
  icon: { padding: 8 },
});
