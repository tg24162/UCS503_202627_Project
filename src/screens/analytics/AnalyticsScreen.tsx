import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Card } from '../../components/Card';
import { BarChart, DonutChart, Legend } from '../../components/Charts';
import { SegmentedControl } from '../../components/Chips';
import { EmptyState, ErrorView, InfoBanner, LoadingView, ProgressBar } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { categoryName } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import type { RootScreenProps } from '../../navigation/types';
import { financeService } from '../../services/financeService';
import { useSignedIn } from '../../state/AppContext';
import { spacing } from '../../theme/theme';
import { addMonthsClamped, endOfMonth, formatShortDate, monthKeyOf, monthLabel, relativeDayLabel, startOfMonth, todayKey, weekdayShort } from '../../utils/dates';
import { formatINR } from '../../utils/money';

type Period = 'this' | 'last';
type Trend = 'week' | 'month';

/** Every figure on this screen is computed from the transactions table on load. */
export function AnalyticsScreen({ navigation }: RootScreenProps<'Analytics'>) {
  const { db, user, theme } = useSignedIn();
  const { colors } = theme;
  const [period, setPeriod] = useState<Period>('this');
  const [trend, setTrend] = useState<Trend>('week');

  const { data, error, loading, reload } = useAsyncData(async () => {
    const today = todayKey();
    const anchor = period === 'this' ? today : endOfMonth(addMonthsClamped(startOfMonth(today), -1, 1));
    const [budget, cats, week, weeks, months, insights, savings] = await Promise.all([
      financeService.budgetStatus(db, user.id, anchor),
      financeService.categoryBreakdown(db, user.id, startOfMonth(anchor), endOfMonth(anchor)),
      financeService.weekDaily(db, user.id, today),
      financeService.weeklyTrend(db, user.id, today, 8),
      financeService.monthlyTrend(db, user.id, today, 6),
      financeService.insights(db, user.id, today),
      financeService.savingsOpportunities(db, user.id, today),
    ]);
    return { today, anchor, budget, cats, week, weeks, months, insights, savings };
  }, [db, user.id, period]);

  if (error) return <ErrorView message={error} onRetry={reload} />;
  if (!data) return <LoadingView />;
  const { today, anchor, budget, cats, week, weeks, months, insights, savings } = data;
  const total = cats.reduce((s, c) => s + c.amountPaise, 0);
  const slices = cats.map((c) => ({ key: c.categoryId, label: categoryName(c.categoryId), value: c.amountPaise, color: colors.category[c.categoryId] }));
  const stateColor = { unset: colors.textMuted, normal: colors.positive, warning: colors.warning, over: colors.danger }[budget.state];

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <SegmentedControl
        options={[
          { id: 'this', name: monthLabel(monthKeyOf(today), true) },
          { id: 'last', name: monthLabel(monthKeyOf(addMonthsClamped(startOfMonth(today), -1, 1)), true) },
        ]}
        value={period}
        onChange={setPeriod}
      />

      <Card style={{ marginTop: spacing.lg }}>
        <AppText variant="caption" tone="muted">
          BUDGET · {monthLabel(monthKeyOf(anchor), true).toUpperCase()}
        </AppText>
        {budget.state === 'unset' ? (
          <>
            <AppText variant="h2" style={{ marginTop: 4 }}>
              {formatINR(budget.spentPaise)} spent
            </AppText>
            <AppText tone="primary" style={{ fontWeight: '600', marginTop: spacing.sm }} onPress={() => navigation.navigate('Budget')}>
              Set your monthly budget
            </AppText>
          </>
        ) : (
          <>
            <View style={styles.row}>
              <AppText variant="h2">{formatINR(budget.spentPaise)}</AppText>
              <AppText tone="muted">of {formatINR(budget.budgetPaise)}</AppText>
            </View>
            <View style={{ marginVertical: spacing.sm }}>
              <ProgressBar percent={budget.percentUsed ?? 0} color={stateColor} />
            </View>
            <View style={styles.row}>
              <AppText variant="small" style={{ color: stateColor, fontWeight: '700' }}>
                {budget.percentUsed}% used
              </AppText>
              <AppText variant="small" tone={budget.remainingPaise < 0 ? 'danger' : 'muted'}>
                {budget.remainingPaise >= 0 ? `${formatINR(budget.remainingPaise)} remaining` : `${formatINR(-budget.remainingPaise)} over budget`}
              </AppText>
            </View>
          </>
        )}
      </Card>

      <Card style={{ marginTop: spacing.lg }}>
        <AppText variant="h3" style={{ marginBottom: spacing.lg }}>
          Spending by category
        </AppText>
        {total > 0 ? (
          <>
            <DonutChart slices={slices} centerLabel="Total" centerValue={formatINR(total)} />
            <Legend slices={slices} total={total} onPress={(key) => navigation.navigate('TransactionHistory', { categoryId: key })} />
          </>
        ) : (
          <EmptyState icon="pie-chart" title="No spending this month" body="Category breakdown appears once you add expenses." />
        )}
      </Card>

      <Card style={{ marginTop: spacing.lg }}>
        <View style={[styles.row, { marginBottom: spacing.md }]}>
          <AppText variant="h3">Spending trend</AppText>
        </View>
        <SegmentedControl
          options={[
            { id: 'week', name: 'Weekly' },
            { id: 'month', name: 'Monthly' },
          ]}
          value={trend}
          onChange={setTrend}
        />
        <View style={{ height: spacing.md }} />
        {trend === 'week' ? (
          <>
            <AppText variant="small" tone="muted">
              This week (Mon–Sun) · {formatINR(week.reduce((s, d) => s + d.amountPaise, 0))}
            </AppText>
            <BarChart data={week.map((d) => ({ key: d.date, label: weekdayShort(d.date), value: d.amountPaise, highlight: d.date === today, muted: d.isFuture }))} />
            <AppText variant="small" tone="muted" style={{ marginTop: spacing.lg }}>
              Last 8 weeks
            </AppText>
            <BarChart height={150} data={weeks.map((w, i) => ({ key: w.weekStart, label: formatShortDate(w.weekStart).split(' ')[0], value: w.amountPaise, highlight: i === weeks.length - 1 }))} />
            <AppText variant="caption" tone="faint">
              Labels show the date each week starts (Monday).
            </AppText>
          </>
        ) : (
          <>
            <AppText variant="small" tone="muted">
              Last 6 months
            </AppText>
            <BarChart data={months.map((m, i) => ({ key: m.month, label: monthLabel(m.month), value: m.amountPaise, highlight: i === months.length - 1 }))} />
          </>
        )}
      </Card>

      <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.md }}>
        Insights
      </AppText>
      <Card>
        <Insight
          icon="award"
          title="Highest spending category"
          value={insights.topCategory ? `${categoryName(insights.topCategory.categoryId)} · ${formatINR(insights.topCategory.amountPaise)} (${insights.topCategory.percent}%)` : 'No spending this month yet'}
        />
        <Insight icon="calendar" title="Highest spending day this month" value={insights.topDay ? `${relativeDayLabel(insights.topDay.date, today)} · ${formatINR(insights.topDay.amountPaise)}` : 'No spending this month yet'} />
        <Insight
          icon={insights.week.percent !== null && insights.week.percent > 0 ? 'trending-up' : 'trending-down'}
          title="Last 7 days vs previous 7 days"
          value={
            insights.week.percent === null
              ? `${formatINR(insights.week.last7Paise)} (no spending in the previous week to compare)`
              : `${formatINR(insights.week.last7Paise)} · ${Math.abs(insights.week.percent)}% ${insights.week.percent >= 0 ? 'higher' : 'lower'}`
          }
        />
        <Insight
          icon="bar-chart-2"
          title="Month to date vs same period last month"
          value={
            insights.month.percent === null
              ? `${formatINR(insights.month.mtdPaise)} (nothing spent in the same period last month)`
              : `${formatINR(insights.month.mtdPaise)} vs ${formatINR(insights.month.prevMtdPaise)} · ${Math.abs(insights.month.percent)}% ${insights.month.percent >= 0 ? 'higher' : 'lower'}`
          }
        />
        <Insight
          icon="arrow-up-right"
          title="Categories with increased spending"
          value={insights.increased.length ? insights.increased.map((c) => `${categoryName(c.categoryId)} (+${formatINR(c.nowPaise - c.prevPaise)})`).join(', ') : 'None compared with the same period last month'}
          last
        />
      </Card>

      <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.xs }}>
        Potential savings
      </AppText>
      <AppText variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
        Estimates for the categories you chose to reduce. These are potential amounts, not money actually saved.
      </AppText>
      {savings.length ? (
        savings.map((s) => (
          <Card key={s.categoryId} style={{ marginBottom: spacing.md }}>
            <View style={styles.row}>
              <AppText variant="bodyStrong">{categoryName(s.categoryId)}</AppText>
              <AppText variant="bodyStrong" tone={s.potentialPaise > 0 ? 'warning' : 'positive'}>
                {s.potentialPaise > 0 ? `up to ${formatINR(s.potentialPaise)}` : 'On track'}
              </AppText>
            </View>
            <AppText variant="small" tone="muted" style={{ marginTop: 4 }}>
              {s.basis === 'target'
                ? `${formatINR(s.spentPaise)} spent this month against your ${formatINR(s.referencePaise)} target.${s.potentialPaise > 0 ? ` Staying within target would have kept ${formatINR(s.potentialPaise)} in your budget.` : ''}`
                : s.basis === 'last_month'
                  ? `${formatINR(s.spentPaise)} this month vs ${formatINR(s.referencePaise)} last month. Matching last month would free ${formatINR(s.potentialPaise)}.`
                  : s.spentPaise > 0
                    ? `${formatINR(s.spentPaise)} this month. A 10% cut would free about ${formatINR(s.potentialPaise)}. Set a target for a precise figure.`
                    : 'No spending in this category this month.'}
            </AppText>
            {s.basis === 'target' && s.referencePaise > 0 ? (
              <View style={{ marginTop: spacing.sm }}>
                <ProgressBar percent={(s.spentPaise * 100) / s.referencePaise} color={s.spentPaise > s.referencePaise ? colors.danger : colors.positive} height={6} />
              </View>
            ) : null}
          </Card>
        ))
      ) : (
        <InfoBanner tone="info" icon="target" text="Choose categories to reduce (Profile → Spending goals) to see potential savings here." />
      )}
      <AppText variant="caption" tone="primary" style={{ marginTop: spacing.sm, fontWeight: '600' }} onPress={() => navigation.navigate('CategoryPreferences')}>
        Manage spending goals and targets
      </AppText>
    </Screen>
  );
}

function Insight({ icon, title, value, last }: { icon: keyof typeof Feather.glyphMap; title: string; value: string; last?: boolean }) {
  const { colors } = useSignedIn().theme;
  return (
    <View style={[styles.insight, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}>
      <Feather name={icon} size={18} color={colors.primary} style={{ marginRight: spacing.md, marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <AppText variant="small" tone="muted">
          {title}
        </AppText>
        <AppText variant="bodyStrong">{value}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  insight: { flexDirection: 'row', paddingVertical: spacing.md },
});
