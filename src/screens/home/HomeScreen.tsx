import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '../../components/AppText';
import { Card } from '../../components/Card';
import { HeroSurface } from '../../components/HeroSurface';
import { EmptyState, ErrorView, FadeIn, InfoBanner, LoadingView, ProgressBar, SectionHeader, TransactionRow } from '../../components/Misc';
import { PressableScale } from '../../components/Pressables';
import { Screen } from '../../components/Screen';
import { categoryName } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import { t } from '../../i18n';
import { recurringRepository } from '../../repositories/recurringRepository';
import { financeService, type BudgetStatus, type DayChange } from '../../services/financeService';
import { useSignedIn } from '../../state/AppContext';
import { pressScale } from '../../theme/motion';
import { elevation, radius, spacing } from '../../theme/theme';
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
      <FadeIn style={styles.header}>
        <View style={{ flex: 1 }}>
          <AppText variant="small" tone="muted">
            {greeting()},
          </AppText>
          <AppText variant="h1" numberOfLines={1}>
            {user.username}
          </AppText>
        </View>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={t('analytics')}
          onPress={() => navigation.navigate('Analytics')}
          scaleTo={pressScale.icon}
          style={[styles.headerBtn, elevation(theme, 1), { backgroundColor: colors.surface, borderColor: theme.dark ? colors.border : 'transparent' }]}
        >
          <Feather name="pie-chart" size={20} color={colors.primary} />
        </PressableScale>
      </FadeIn>

      <FadeIn index={1}>
        <TodayCard todayPaise={dash.todayPaise} yesterdayPaise={dash.yesterdayPaise} change={dash.change} date={today} />
      </FadeIn>

      <FadeIn index={2} style={styles.actions}>
        <QuickAction icon="plus" label={t('addExpense')} onPress={() => navigation.navigate('AddExpense')} />
        <QuickAction icon="repeat" label={t('addRecurring')} onPress={() => navigation.navigate('RecurringForm')} />
        <QuickAction icon="camera" label="Scan Receipt" onPress={() => navigation.navigate('Main', { screen: 'Scan' })} />
      </FadeIn>

      {dueSoon.length ? (
        <FadeIn index={3}>
          <Card flat onPress={() => navigation.navigate('RecurringList')} style={{ marginBottom: spacing.md, backgroundColor: colors.warningSoft, borderColor: colors.warningSoft }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={[styles.alertIcon, { backgroundColor: colors.warning + '22' }]}>
                <Feather name="bell" size={17} color={colors.warning} />
              </View>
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
        </FadeIn>
      ) : null}

      <FadeIn index={4}>
        <BudgetCard status={dash.budget} onPress={() => navigation.navigate('Analytics')} onSetBudget={() => navigation.navigate('Budget')} />
      </FadeIn>

      {dash.thresholdWarnings.length ? (
        <View style={{ marginTop: spacing.md }}>
          {dash.thresholdWarnings.map((a) => (
            <InfoBanner
              key={a.categoryId}
              tone="danger"
              icon="target"
              text={`${categoryName(a.categoryId)}: ${formatINR(a.spentPaise)} spent this month, ${formatINR(a.spentPaise - a.thresholdPaise)} above your ${formatINR(a.thresholdPaise)} alert threshold.`}
            />
          ))}
        </View>
      ) : null}

      <SectionHeader title={t('recentTransactions')} action={dash.recent.length ? t('seeAll') : undefined} onAction={() => navigation.navigate('TransactionHistory')} />
      <FadeIn index={5}>
        <Card style={{ paddingVertical: spacing.xs }}>
          {dash.recent.length ? (
            dash.recent.map((tx, i) => (
              <View key={tx.id}>
                {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.divider, marginLeft: 52 }} /> : null}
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
      </FadeIn>
    </Screen>
  );
}

function TodayCard({ todayPaise, yesterdayPaise, change, date }: { todayPaise: number; yesterdayPaise: number; change: DayChange; date: string }) {
  const { colors } = useSignedIn().theme;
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
    <HeroSurface style={styles.today}>
      <View
        accessible
        accessibilityLabel={`${t('todaysSpending')}, ${formatINR(todayPaise)}. Yesterday ${formatINR(yesterdayPaise)}.`}
      >
        <View style={styles.todayTop}>
          <AppText variant="overline" style={{ color: colors.onHeroMuted }}>
            {t('todaysSpending').toUpperCase()}
          </AppText>
          <AppText variant="caption" style={{ color: colors.onHeroMuted }}>
            {formatDate(date)}
          </AppText>
        </View>
        <AppText variant="display" style={{ color: colors.onHero, marginTop: spacing.md, fontSize: 40, lineHeight: 46 }} adjustsFontSizeToFit numberOfLines={1}>
          {formatINR(todayPaise)}
        </AppText>
        {todayPaise === 0 ? (
          <AppText variant="small" style={{ color: colors.onHeroMuted, marginTop: 2 }}>
            A zero-spend day so far.
          </AppText>
        ) : null}
      </View>
      <View style={[styles.todayFoot, { borderTopColor: 'rgba(255,255,255,0.12)' }]}>
        {indicator}
        <AppText variant="small" numeric style={{ color: colors.onHeroMuted, marginLeft: spacing.sm }}>
          Yesterday {formatINR(yesterdayPaise)}
        </AppText>
      </View>
    </HeroSurface>
  );
}

function Pill({ icon, text, tint = '#E3EEE8' }: { icon: keyof typeof Feather.glyphMap; text: string; tint?: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: 'rgba(255,255,255,0.13)' }]}>
      <Feather name={icon} size={13} color={tint} style={{ marginRight: 6 }} />
      <AppText variant="small" style={{ color: tint, fontWeight: '600' }}>
        {text}
      </AppText>
    </View>
  );
}

function QuickAction({ icon, label, onPress }: { icon: keyof typeof Feather.glyphMap; label: string; onPress: () => void }) {
  const theme = useSignedIn().theme;
  const { colors } = theme;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      scaleTo={pressScale.card}
      style={[styles.action, elevation(theme, 1), { backgroundColor: colors.surface, borderColor: theme.dark ? colors.border : 'transparent' }]}
    >
      <View style={[styles.actionIcon, { backgroundColor: colors.primarySoft }]}>
        <Feather name={icon} size={21} color={colors.primary} />
      </View>
      <AppText variant="caption" style={{ textAlign: 'center', fontWeight: '600', marginTop: spacing.sm, color: colors.text }} numberOfLines={2}>
        {label}
      </AppText>
    </PressableScale>
  );
}

function BudgetCard({ status, onPress, onSetBudget }: { status: BudgetStatus; onPress: () => void; onSetBudget: () => void }) {
  const { colors } = useSignedIn().theme;
  const stateColor = { unset: colors.textMuted, normal: colors.positive, warning: colors.warning, over: colors.danger }[status.state];
  return (
    <Card onPress={onPress} accessibilityLabel="Monthly expenditure and budget. Opens analytics.">
      <View style={styles.budgetTop}>
        <AppText variant="overline" tone="muted">
          {monthLabel(status.month, true).toUpperCase()} · {t('thisMonth').toUpperCase()}
        </AppText>
        <Feather name="chevron-right" size={18} color={colors.textFaint} />
      </View>
      <AppText variant="figure" style={{ marginTop: 6 }}>
        {formatINR(status.spentPaise)}
      </AppText>
      {status.state === 'unset' ? (
        <PressableScale accessibilityRole="button" onPress={onSetBudget} style={[styles.setBudget, { backgroundColor: colors.primarySoft }]}>
          <Feather name="sliders" size={15} color={colors.primary} style={{ marginRight: 8 }} />
          <AppText tone="primary" style={{ fontWeight: '600' }}>
            Set your monthly budget
          </AppText>
        </PressableScale>
      ) : (
        <>
          <AppText variant="small" tone="muted" numeric style={{ marginBottom: spacing.md }}>
            of {formatINR(status.budgetPaise)} budget
          </AppText>
          <ProgressBar percent={status.percentUsed ?? 0} color={stateColor} />
          <View style={styles.budgetRow}>
            <AppText variant="small" numeric style={{ color: stateColor, fontWeight: '700' }}>
              {status.percentUsed}% used
            </AppText>
            <AppText variant="small" numeric tone={status.remainingPaise < 0 ? 'danger' : 'muted'} style={{ fontWeight: '600' }}>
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
  today: { padding: spacing.xl },
  todayTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  todayFoot: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, rowGap: spacing.sm },
  pill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  actions: { flexDirection: 'row', gap: spacing.md, marginVertical: spacing.lg },
  action: { flex: 1, minHeight: 96, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', padding: spacing.sm },
  actionIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  alertIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  budgetTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  budgetRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  setBudget: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 10, marginTop: spacing.md },
});
