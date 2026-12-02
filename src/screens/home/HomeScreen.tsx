import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Card } from '../../components/Card';
import { EmptyState, ErrorView, InfoBanner, LoadingView, ProgressBar, SectionHeader, TransactionRow } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { categoryName } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import { t } from '../../i18n';
import { recurringRepository } from '../../repositories/recurringRepository';
import { financeService, type BudgetStatus, type DayChange } from '../../services/financeService';
import { useSignedIn } from '../../state/AppContext';
import { radius, spacing } from '../../theme/theme';
import { addDays, formatDate, monthLabel, relativeDayLabel, todayKey } from '../../utils/dates';
import { formatINR } from '../../utils/money';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function HomeScreen() {
  const { db, user, theme } = useSignedIn();
  const { colors } = theme;
  const navigation = useNavigation();
  const { data, error, loading, reload } = useAsyncData(async () => {
    const today = todayKey();
    const [dash, recurring] = await Promise.all([
      financeService.dashboard(db, user.id, today),
      recurringRepository.list(db, user.id, { activeOnly: true }),
    ]);
    return { dash, today, dueSoon: recurring.filter((r) => r.nextDueDate <= addDays(today, 3)) };
  }, [db, user.id]);

  if (!data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        {error ? <ErrorView message={error} onRetry={reload} /> : <LoadingView />}
      </SafeAreaView>
    );
  }
  const { dash, today, dueSoon } = data;

  return (
    <Screen edges={['top']} refreshing={loading} onRefresh={reload}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <AppText variant="small" tone="muted">
            {greeting()},
          </AppText>
          <AppText variant="h1" numberOfLines={1}>
            {user.username}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('analytics')}
          onPress={() => navigation.navigate('Analytics')}
          style={[styles.headerBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Feather name="pie-chart" size={20} color={colors.primary} />
        </Pressable>
      </View>

      <TodayCard todayPaise={dash.todayPaise} yesterdayPaise={dash.yesterdayPaise} change={dash.change} date={today} />

      <View style={styles.actions}>
        <QuickAction icon="plus-circle" label={t('addExpense')} onPress={() => navigation.navigate('AddExpense')} />
        <QuickAction icon="repeat" label={t('addRecurring')} onPress={() => navigation.navigate('RecurringForm')} />
        <QuickAction icon="camera" label="Scan Receipt" onPress={() => navigation.navigate('Main', { screen: 'Scan' })} />
      </View>

      {dueSoon.length ? (
        <Card onPress={() => navigation.navigate('RecurringList')} style={{ marginBottom: spacing.md, backgroundColor: colors.warningSoft, borderColor: colors.warningSoft }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Feather name="bell" size={18} color={colors.warning} style={{ marginRight: spacing.md }} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong" style={{ color: colors.warning }}>
                {dueSoon.length === 1 ? `${dueSoon[0].title} is due ${relativeDayLabel(dueSoon[0].nextDueDate, today).toLowerCase()}` : `${dueSoon.length} payments due soon`}
              </AppText>
              <AppText variant="small" tone="muted">
                Tap to review and mark as paid
              </AppText>
            </View>
            <Feather name="chevron-right" size={18} color={colors.warning} />
          </View>
        </Card>
      ) : null}

      <BudgetCard status={dash.budget} onPress={() => navigation.navigate('Analytics')} onSetBudget={() => navigation.navigate('Budget')} />

      {dash.restrictedAlerts.length ? (
        <View style={{ marginTop: spacing.md }}>
          {dash.restrictedAlerts.slice(0, 2).map((a) => (
            <InfoBanner
              key={a.categoryId}
              tone={a.overTarget ? 'danger' : 'warning'}
              icon="target"
              text={
                a.targetPaise != null
                  ? `${categoryName(a.categoryId)}: ${formatINR(a.spentPaise)} spent this month against your ${formatINR(a.targetPaise)} target${a.overTarget ? ' – over target.' : '.'}`
                  : `You chose to cut back on ${categoryName(a.categoryId)}. ${formatINR(a.spentPaise)} spent there this month.`
              }
            />
          ))}
        </View>
      ) : null}

      <SectionHeader title={t('recentTransactions')} action={dash.recent.length ? t('seeAll') : undefined} onAction={() => navigation.navigate('TransactionHistory')} />
      <Card style={{ paddingVertical: spacing.xs }}>
        {dash.recent.length ? (
          dash.recent.map((tx, i) => (
            <View key={tx.id} style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border } : undefined}>
              <TransactionRow t={tx} onPress={() => navigation.navigate('TransactionDetail', { id: tx.id })} />
            </View>
          ))
        ) : (
          <EmptyState
            icon="inbox"
            title="No transactions yet"
            body="Add an expense or scan a receipt. You can also load sample data from Profile → Demo data."
            action="Add expense"
            onAction={() => navigation.navigate('AddExpense')}
          />
        )}
      </Card>
    </Screen>
  );
}

function TodayCard({ todayPaise, yesterdayPaise, change, date }: { todayPaise: number; yesterdayPaise: number; change: DayChange; date: string }) {
  const { colors } = useSignedIn().theme;
  const fg = '#FFFFFF';
  let indicator: React.ReactNode;
  if (change.kind === 'none') {
    indicator = <Pill icon="minus" text="No spending today or yesterday" />;
  } else if (change.kind === 'no_baseline') {
    indicator = <Pill icon="info" text="Nothing spent yesterday to compare" />;
  } else if (change.kind === 'same') {
    indicator = <Pill icon="minus" text="Same as yesterday" />;
  } else {
    const up = change.kind === 'increase';
    indicator = (
      <Pill
        icon={up ? 'trending-up' : 'trending-down'}
        text={`${change.percent}% ${up ? 'more' : 'less'} than yesterday`}
        tint={up ? '#F6C7BD' : '#BFE6CF'}
      />
    );
  }
  return (
    <View style={[styles.today, { backgroundColor: colors.primary }]}>
      <View style={styles.todayTop}>
        <AppText variant="caption" style={{ color: '#CFE3D8', letterSpacing: 1 }}>
          {t('todaysSpending').toUpperCase()}
        </AppText>
        <AppText variant="caption" style={{ color: '#CFE3D8' }}>
          {formatDate(date)}
        </AppText>
      </View>
      <AppText style={{ color: fg, fontSize: 38, fontWeight: '700', marginTop: spacing.sm, letterSpacing: -0.5 }}>
        {formatINR(todayPaise)}
      </AppText>
      {todayPaise === 0 ? (
        <AppText variant="small" style={{ color: '#CFE3D8', marginTop: 2 }}>
          A zero-spend day so far.
        </AppText>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.md, flexWrap: 'wrap' }}>
        {indicator}
        <AppText variant="small" style={{ color: '#CFE3D8', marginLeft: spacing.sm }}>
          Yesterday {formatINR(yesterdayPaise)}
        </AppText>
      </View>
    </View>
  );
}

function Pill({ icon, text, tint = '#E3EEE8' }: { icon: keyof typeof Feather.glyphMap; text: string; tint?: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: 'rgba(255,255,255,0.14)' }]}>
      <Feather name={icon} size={14} color={tint} style={{ marginRight: 6 }} />
      <AppText variant="small" style={{ color: tint, fontWeight: '600' }}>
        {text}
      </AppText>
    </View>
  );
}

function QuickAction({ icon, label, onPress }: { icon: keyof typeof Feather.glyphMap; label: string; onPress: () => void }) {
  const { colors } = useSignedIn().theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={[styles.actionIcon, { backgroundColor: colors.primarySoft }]}>
        <Feather name={icon} size={22} color={colors.primary} />
      </View>
      <AppText variant="small" style={{ textAlign: 'center', fontWeight: '600', marginTop: spacing.sm }} numberOfLines={2}>
        {label}
      </AppText>
    </Pressable>
  );
}

function BudgetCard({ status, onPress, onSetBudget }: { status: BudgetStatus; onPress: () => void; onSetBudget: () => void }) {
  const { colors } = useSignedIn().theme;
  const stateColor = { unset: colors.textMuted, normal: colors.positive, warning: colors.warning, over: colors.danger }[status.state];
  return (
    <Card onPress={onPress} accessibilityLabel="Monthly expenditure and budget. Opens analytics.">
      <View style={styles.budgetTop}>
        <AppText variant="caption" tone="muted">
          {monthLabel(status.month, true).toUpperCase()} · {t('thisMonth').toUpperCase()}
        </AppText>
        <Feather name="chevron-right" size={18} color={colors.textFaint} />
      </View>
      <AppText variant="h1" style={{ marginTop: 4 }}>
        {formatINR(status.spentPaise)}
      </AppText>
      {status.state === 'unset' ? (
        <Pressable accessibilityRole="button" onPress={onSetBudget} style={[styles.setBudget, { borderColor: colors.primary }]}>
          <Feather name="sliders" size={16} color={colors.primary} style={{ marginRight: 8 }} />
          <AppText tone="primary" style={{ fontWeight: '600' }}>
            Set your monthly budget
          </AppText>
        </Pressable>
      ) : (
        <>
          <AppText variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
            of {formatINR(status.budgetPaise)} budget
          </AppText>
          <ProgressBar percent={status.percentUsed ?? 0} color={stateColor} />
          <View style={styles.budgetRow}>
            <AppText variant="small" style={{ color: stateColor, fontWeight: '700' }}>
              {status.percentUsed}% used
            </AppText>
            <AppText variant="small" tone={status.remainingPaise < 0 ? 'danger' : 'muted'} style={{ fontWeight: '600' }}>
              {status.remainingPaise >= 0 ? `${formatINR(status.remainingPaise)} left` : `${formatINR(-status.remainingPaise)} over budget`}
            </AppText>
          </View>
          {status.state !== 'normal' ? (
            <View style={{ marginTop: spacing.md, marginBottom: -spacing.md }}>
              <InfoBanner
                tone={status.state === 'over' ? 'danger' : 'warning'}
                icon="alert-triangle"
                text={status.state === 'over' ? 'You have exceeded this month’s budget.' : 'You have used 90% or more of this month’s budget.'}
              />
            </View>
          ) : null}
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg, marginTop: spacing.sm },
  headerBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  today: { borderRadius: radius.lg, padding: spacing.xl },
  todayTop: { flexDirection: 'row', justifyContent: 'space-between' },
  pill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  actions: { flexDirection: 'row', gap: spacing.md, marginVertical: spacing.lg },
  action: { flex: 1, aspectRatio: 1, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', padding: spacing.sm },
  actionIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  budgetTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  budgetRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  setBudget: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 10, marginTop: spacing.md },
});
