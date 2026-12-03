import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { categoryLabel, getCategory, paymentMethodName } from '../constants/categories';
import { useTheme } from '../state/AppContext';
import { durations, easings, isReducedMotion, pressScale, spring, springs, timing } from '../theme/motion';
import { radius, sizes, spacing } from '../theme/theme';
import type { Transaction } from '../types/models';
import { relativeDayLabel } from '../utils/dates';
import { formatINR } from '../utils/money';
import { AppText } from './AppText';
import { Button } from './Button';
import { PressableScale } from './Pressables';

/**
 * Progress bar whose fill glides to its value with a spring. The fill is a full-width bar
 * translated left (native driver), so its rounded end never distorts.
 */
export function ProgressBar({ percent, color, height = 8 }: { percent: number; color: string; height?: number }) {
  const { colors } = useTheme();
  const w = Math.max(0, Math.min(100, percent));
  const [width, setWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!width) return;
    spring(x, -width * (1 - w / 100), springs.gentle).start();
  }, [w, width, x]);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(w) }}
      onLayout={(e) => {
        const nw = e.nativeEvent.layout.width;
        if (!width) x.setValue(-nw); // start empty, then fill
        setWidth(nw);
      }}
      style={{ height, borderRadius: height / 2, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}
    >
      {width ? (
        <Animated.View style={{ width, height: '100%', backgroundColor: color, borderRadius: height / 2, transform: [{ translateX: x }] }} />
      ) : null}
    </View>
  );
}

/**
 * Entrance for content that arrives after loading: fades in and rises 10 px with a soft
 * spring. `index` staggers siblings (capped, so long lists never wait). Skipped entirely
 * under reduced motion.
 */
export function FadeIn({ children, index = 0, style }: { children: React.ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(isReducedMotion() ? 1 : 0));
  useEffect(() => {
    const anim = Animated.sequence([Animated.delay(Math.min(index, 6) * 45), spring(v, 1, springs.gentle)]);
    anim.start();
    return () => anim.stop();
  }, [v, index]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.section}>
      <AppText variant="h3" accessibilityRole="header">
        {title}
      </AppText>
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
          <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
            {action}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function CategoryIcon({ categoryId, size = sizes.icon }: { categoryId: string; size?: number }) {
  const { colors, dark } = useTheme();
  const color = colors.category[categoryId] ?? colors.textMuted;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.32,
        backgroundColor: color + (dark ? '29' : '1A'),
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
    sample: { label: 'Sample', bg: colors.accentSoft, fg: colors.accent },
  } as const;
  const m = map[source];
  return (
    <View style={[styles.badge, { backgroundColor: m.bg }]}>
      <AppText style={{ color: m.fg, fontSize: 9.5, lineHeight: 12, fontWeight: '700', letterSpacing: 0.5 }}>{m.label.toUpperCase()}</AppText>
    </View>
  );
}

/** One transaction: category tile, title + meta on the left, amount + day aligned right. */
export function TransactionRow({ t, onPress }: { t: Transaction; onPress?: () => void }) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${t.title}, ${formatINR(t.amountPaise)}, ${categoryLabel(t.categoryId, t.subcategoryId)}, ${relativeDayLabel(t.date)}`}
      onPress={onPress}
      scaleTo={pressScale.row}
      dimTo={0.7}
      style={styles.row}
    >
      <CategoryIcon categoryId={t.categoryId} />
      <View style={{ flex: 1, marginLeft: spacing.md, marginRight: spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {t.title}
          </AppText>
          <SourceBadge source={t.source} />
        </View>
        <AppText variant="small" tone="muted" numberOfLines={1} style={{ marginTop: 1 }}>
          {categoryLabel(t.categoryId, t.subcategoryId)} · {paymentMethodName(t.paymentMethod)}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText variant="money">{formatINR(t.amountPaise)}</AppText>
        <AppText variant="caption" tone="faint" style={{ marginTop: 1 }}>
          {relativeDayLabel(t.date)}
        </AppText>
      </View>
    </PressableScale>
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
    <FadeIn style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}>
        <Feather name={icon} size={24} color={colors.primary} />
      </View>
      <AppText variant="h3" style={{ textAlign: 'center' }}>
        {title}
      </AppText>
      {body ? (
        <AppText variant="small" tone="muted" style={{ textAlign: 'center', marginTop: 6, maxWidth: 300 }}>
          {body}
        </AppText>
      ) : null}
      {action && onAction ? <Button title={action} onPress={onAction} compact kind="secondary" style={{ marginTop: spacing.lg }} /> : null}
    </FadeIn>
  );
}

/** Single, calm loading state; the label fades in only if loading takes a moment. */
export function LoadingView({ label }: { label?: string }) {
  const { colors } = useTheme();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.sequence([Animated.delay(150), timing(v, 1, durations.slow, easings.decelerate)]);
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <Animated.View style={[styles.center, { opacity: v }]} accessibilityLiveRegion="polite" accessibilityLabel={label ?? 'Loading'}>
      <ActivityIndicator color={colors.primary} size="large" />
      {label ? (
        <AppText tone="muted" style={{ marginTop: spacing.md, textAlign: 'center' }}>
          {label}
        </AppText>
      ) : null}
    </Animated.View>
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
    <FadeIn style={[styles.banner, { backgroundColor: bg }]}>
      <Feather name={icon} size={16} color={fg} style={{ marginTop: 1, marginRight: spacing.sm }} />
      <AppText variant="small" style={{ flex: 1, color: fg, fontWeight: '500' }} accessibilityLiveRegion={tone === 'danger' ? 'assertive' : 'polite'}>
        {text}
      </AppText>
    </FadeIn>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { colors } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.divider, marginVertical: inset ? 0 : spacing.xs, marginLeft: inset }} />;
}

/**
 * Settings row: tinted icon tile, title, optional description, and a chevron or a
 * custom right element (switch, value). Dims and compresses slightly on press.
 */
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
  const tint = danger ? colors.danger : colors.primary;
  const content = (
    <>
      <View style={[styles.listIcon, { backgroundColor: danger ? colors.dangerSoft : colors.primarySoft }]}>
        <Feather name={icon} size={17} color={tint} />
      </View>
      <View style={{ flex: 1, marginRight: spacing.sm }}>
        <AppText variant="body" style={{ color: danger ? colors.danger : colors.text, fontWeight: '500' }}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="small" tone="muted" style={{ marginTop: 1 }}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right ?? (onPress ? <Feather name="chevron-right" size={18} color={colors.textFaint} /> : null)}
    </>
  );
  if (!onPress) return <View style={styles.listItem}>{content}</View>;
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={title} accessibilityHint={subtitle} onPress={onPress} scaleTo={pressScale.row} dimTo={0.65} style={styles.listItem}>
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xxl, marginBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: sizes.row, paddingVertical: spacing.sm },
  badge: { marginLeft: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.xs },
  empty: { alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  banner: { flexDirection: 'row', borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  listItem: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: spacing.sm },
  listIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
});
