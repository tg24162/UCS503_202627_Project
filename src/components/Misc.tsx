import { Feather } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { categoryLabel, getCategory, paymentMethodName } from '../constants/categories';
import { useTheme } from '../state/AppContext';
import { radius, spacing } from '../theme/theme';
import type { Transaction } from '../types/models';
import { relativeDayLabel } from '../utils/dates';
import { formatINR } from '../utils/money';
import { AppText } from './AppText';
import { Button } from './Button';

export function ProgressBar({ percent, color, height = 10 }: { percent: number; color: string; height?: number }) {
  const { colors } = useTheme();
  const w = Math.max(0, Math.min(100, percent));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(w) }}
      style={{ height, borderRadius: height / 2, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}
    >
      <View style={{ width: `${w}%`, height: '100%', backgroundColor: color, borderRadius: height / 2 }} />
    </View>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.section}>
      <AppText variant="h3">{title}</AppText>
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}>
          <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
            {action}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function CategoryIcon({ categoryId, size = 40 }: { categoryId: string; size?: number }) {
  const { colors, dark } = useTheme();
  const color = colors.category[categoryId] ?? colors.textMuted;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 3.2,
        backgroundColor: color + (dark ? '33' : '1F'),
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Feather name={(getCategory(categoryId)?.icon ?? 'grid') as keyof typeof Feather.glyphMap} size={size * 0.45} color={color} />
    </View>
  );
}

export function SourceBadge({ source }: { source: Transaction['source'] }) {
  const { colors } = useTheme();
  if (source === 'manual') return null;
  const map = {
    ocr: { label: 'Scanned', bg: colors.infoSoft, fg: colors.info },
    recurring: { label: 'Recurring', bg: colors.primarySoft, fg: colors.primary },
    sample: { label: 'Sample', bg: colors.warningSoft, fg: colors.warning },
  } as const;
  const m = map[source];
  return (
    <View style={[styles.badge, { backgroundColor: m.bg }]}>
      <AppText style={{ color: m.fg, fontSize: 10, fontWeight: '700', letterSpacing: 0.4 }}>{m.label.toUpperCase()}</AppText>
    </View>
  );
}

export function TransactionRow({ t, onPress }: { t: Transaction; onPress?: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t.title}, ${formatINR(t.amountPaise)}, ${categoryLabel(t.categoryId, t.subcategoryId)}, ${relativeDayLabel(t.date)}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <CategoryIcon categoryId={t.categoryId} />
      <View style={{ flex: 1, marginLeft: spacing.md, marginRight: spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {t.title}
          </AppText>
          <SourceBadge source={t.source} />
        </View>
        <AppText variant="small" tone="muted" numberOfLines={1}>
          {categoryLabel(t.categoryId, t.subcategoryId)} · {paymentMethodName(t.paymentMethod)}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText variant="bodyStrong" style={{ color: colors.text }}>
          {formatINR(t.amountPaise)}
        </AppText>
        <AppText variant="caption" tone="faint">
          {relativeDayLabel(t.date)}
        </AppText>
      </View>
    </Pressable>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
  onAction,
}: {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  body?: string;
  action?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}>
        <Feather name={icon} size={24} color={colors.primary} />
      </View>
      <AppText variant="h3" style={{ textAlign: 'center' }}>
        {title}
      </AppText>
      {body ? (
        <AppText variant="small" tone="muted" style={{ textAlign: 'center', marginTop: 4, maxWidth: 300 }}>
          {body}
        </AppText>
      ) : null}
      {action && onAction ? <Button title={action} onPress={onAction} compact kind="secondary" style={{ marginTop: spacing.md }} /> : null}
    </View>
  );
}

export function LoadingView({ label }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} size="large" />
      {label ? (
        <AppText tone="muted" style={{ marginTop: spacing.md }}>
          {label}
        </AppText>
      ) : null}
    </View>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.center}>
      <EmptyState icon="alert-triangle" title="Something went wrong" body={message} action={onRetry ? 'Try again' : undefined} onAction={onRetry} />
    </View>
  );
}

export function InfoBanner({
  tone,
  icon,
  text,
}: {
  tone: 'info' | 'warning' | 'danger' | 'positive';
  icon: keyof typeof Feather.glyphMap;
  text: string;
}) {
  const { colors } = useTheme();
  const bg = { info: colors.infoSoft, warning: colors.warningSoft, danger: colors.dangerSoft, positive: colors.positiveSoft }[tone];
  const fg = { info: colors.info, warning: colors.warning, danger: colors.danger, positive: colors.positive }[tone];
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Feather name={icon} size={16} color={fg} style={{ marginTop: 2, marginRight: spacing.sm }} />
      <AppText variant="small" style={{ flex: 1, color: fg }}>
        {text}
      </AppText>
    </View>
  );
}

export function Divider() {
  const { colors } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.sm }} />;
}

export function ListItem({
  icon,
  title,
  subtitle,
  onPress,
  right,
  danger,
}: {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  danger?: boolean;
}) {
  const { colors } = useTheme();
  const color = danger ? colors.danger : colors.text;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.listItem, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Feather name={icon} size={19} color={danger ? colors.danger : colors.primary} style={{ width: 28 }} />
      <View style={{ flex: 1 }}>
        <AppText style={{ color }}>{title}</AppText>
        {subtitle ? (
          <AppText variant="small" tone="muted">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right ?? (onPress ? <Feather name="chevron-right" size={18} color={colors.textFaint} /> : null)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xl, marginBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md },
  badge: { marginLeft: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  empty: { alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  banner: { flexDirection: 'row', borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  listItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
});
