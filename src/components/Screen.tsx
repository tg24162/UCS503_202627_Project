import React from 'react';
import { RefreshControl, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '../state/AppContext';
import { spacing } from '../theme/theme';
import { KeyboardAwareView } from './KeyboardAware';

/**
 * Standard screen container: theme background, safe-area insets, keyboard handling
 * (see KeyboardAware.tsx) and an optional pull-to-refresh scroll view. A `footer`
 * (typically the submit button) stays pinned above the keyboard while it is open.
 */
export function Screen({
  children,
  scroll = true,
  edges = ['bottom'],
  contentStyle,
  refreshing,
  onRefresh,
  footer,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  contentStyle?: StyleProp<ViewStyle>;
  refreshing?: boolean;
  onRefresh?: () => void;
  footer?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={edges} style={[styles.flex, { backgroundColor: colors.background }]}>
      <KeyboardAwareView
        scroll={scroll}
        contentContainerStyle={scroll ? [styles.content, contentStyle] : contentStyle}
        refreshControl={
          scroll && onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined
        }
        footer={
          footer ? <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>{footer}</View> : undefined
        }
      >
        {children}
      </KeyboardAwareView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl },
  footer: { padding: spacing.lg, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
});
