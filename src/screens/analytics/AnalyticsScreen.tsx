import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { PressableScale } from '../../components/Pressables';
import { AppText } from '../../components/AppText';
import { Card } from '../../components/Card';
import { BarChart, DonutChart, Legend, LineChart } from '../../components/Charts';
import { Chip, SegmentedControl } from '../../components/Chips';
import { EmptyState, ErrorView, FadeIn, InfoBanner, LoadingView, ProgressBar } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { categoryName, type CategoryId } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import type { RootScreenProps } from '../../navigation/types';
import { financeService } from '../../services/financeService';
import type { GoalCategoryAnalysis } from '../../services/spendingAnalysis';
import { useSignedIn } from '../../state/AppContext';
import { pressScale } from '../../theme/motion';
import { elevation, radius, spacing } from '../../theme/theme';
import {
  addMonthsClamped,
  daysInMonth,
  endOfMonth,
  formatDate,
  formatShortDate,
  monthKeyOf,
  monthLabel,
  relativeDayLabel,
  startOfMonth,
  todayKey,
  weekdayShort,
} from '../../utils/dates';
import { formatINR } from '../../utils/money';
import { changePercent, formatShare } from '../../utils/percent';

type Period = 'this' | 'last';
type Range = '7' | '30' | '90';

/** Every figure on this screen is computed from the transactions table on load. */
export function AnalyticsScreen({ navigation }: RootScreenProps<'Analytics'>) {
  const { db, user, theme } = useSignedIn();
  const { colors } = theme;
  const [period, setPeriod] = useState<Period>('this');
  const [range, setRange] = useState<Range>('30');
  const [compare, setCompare] = useState(true);
  const [slice, setSlice] = useState<string | null>(null);
  const [openInsight, setOpenInsight] = useState<string | null>(null);

  const { data, error, loading, reload } = useAsyncData(async () => {
    const today = todayKey();
    const anchor = period === 'this' ? today : endOfMonth(addMonthsClamped(startOfMonth(today), -1, 1));
    const [budget, currentBudget, cats, months, insights, goals] = await Promise.all([
      financeService.budgetStatus(db, user.id, anchor),
      financeService.budgetStatus(db, user.id, today),
      financeService.categoryBreakdown(db, user.id, startOfMonth(anchor), endOfMonth(anchor)),
      financeService.monthlyTrend(db, user.id, today, 6),
      financeService.insights(db, user.id, today),
      financeService.goalAnalysis(db, user.id, today),
    ]);
    return { today, anchor, budget, currentBudget, cats, months, insights, goals };
  }, [db, user.id, period]);

  const trendQuery = useAsyncData(() => financeService.dailyTrend(db, user.id, todayKey(), Number(range)), [db, user.id, range]);

  if (error) return <ErrorView message={error} onRetry={reload} />;
  if (!data) return <LoadingView />;
  const { today, anchor, budget, currentBudget, cats, months, insights, goals } = data;
  const total = cats.reduce((s, c) => s + c.amountPaise, 0);
  const slices = cats.map((c) => ({ key: c.categoryId, label: categoryName(c.categoryId), value: c.amountPaise, color: colors.category[c.categoryId] }));
  const activeSlice = slices.find((s) => s.key === slice) ? slice : null;
  const stateColor = { unset: colors.textMuted, normal: colors.positive, warning: colors.warning, over: colors.danger }[budget.state];
  const y = parseInt(today.slice(0, 4), 10);
  const m = parseInt(today.slice(5, 7), 10);
  const dailyBudget = currentBudget.budgetPaise > 0 ? Math.round(currentBudget.budgetPaise / daysInMonth(y, m)) : null;
  const toggle = (k: string) => setOpenInsight((o) => (o === k ? null : k));

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <SegmentedControl
        options={[
          { id: 'this', name: monthLabel(monthKeyOf(today), true) },
          { id: 'last', name: monthLabel(monthKeyOf(addMonthsClamped(startOfMonth(today), -1, 1)), true) },
        ]}
        value={period}
        onChange={(p) => {
          setPeriod(p);
          setSlice(null);
        }}
      />

      <FadeIn>
      <Card style={{ marginTop: spacing.lg }}>
        <AppText variant="overline" tone="muted">
          BUDGET · {monthLabel(monthKeyOf(anchor), true).toUpperCase()}
        </AppText>
        {budget.state === 'unset' ? (
          <>
            <AppText variant="figure" style={{ marginTop: 6 }}>
              {formatINR(budget.spentPaise)} spent
            </AppText>
            <AppText tone="primary" style={{ fontWeight: '600', marginTop: spacing.sm }} onPress={() => navigation.navigate('Budget')}>
              Set your monthly budget
            </AppText>
          </>
        ) : (
          <>
            <View style={styles.row}>
              <AppText variant="figure">{formatINR(budget.spentPaise)}</AppText>
              <AppText tone="muted" numeric>of {formatINR(budget.budgetPaise)}</AppText>
            </View>
            <View style={{ marginVertical: spacing.sm }}>
              <ProgressBar percent={budget.percentUsed ?? 0} color={stateColor} />
            </View>
            <View style={styles.row}>
              <AppText variant="small" style={{ color: stateColor, fontWeight: '700' }}>
                {formatShare(budget.spentPaise, budget.budgetPaise)} used
              </AppText>
              <AppText variant="small" tone={budget.remainingPaise < 0 ? 'danger' : 'muted'}>
                {budget.remainingPaise >= 0 ? `${formatINR(budget.remainingPaise)} remaining` : `${formatINR(-budget.remainingPaise)} over budget`}
              </AppText>
            </View>
          </>
        )}
      </Card>
      </FadeIn>

      <FadeIn index={1}>
      <Card style={{ marginTop: spacing.lg }}>
        <AppText variant="h3" style={{ marginBottom: spacing.lg }}>
          Spending by category
        </AppText>
        {total > 0 ? (
          <>
            <DonutChart slices={slices} centerLabel="Total" centerValue={formatINR(total)} selected={activeSlice} onSelect={setSlice} />
            <Legend slices={slices} total={total} selected={activeSlice} onPress={(key) => setSlice((s) => (s === key ? null : key))} />
            {activeSlice ? (
              <Pressable accessibilityRole="button" onPress={() => navigation.navigate('TransactionHistory', { categoryId: activeSlice })} style={styles.link}>
                <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
                  View {categoryName(activeSlice)} transactions
                </AppText>
                <Feather name="chevron-right" size={14} color={colors.primary} />
              </Pressable>
            ) : null}
          </>
        ) : (
          <EmptyState icon="pie-chart" title="No spending this month" body="Category breakdown appears once you add expenses." />
        )}
      </Card>
      </FadeIn>

      <FadeIn index={2}>
      <DailySpendingCard
        query={trendQuery}
        range={range}
        setRange={setRange}
        compare={compare}
        setCompare={setCompare}
        dailyBudget={range === '90' ? null : dailyBudget}
        today={today}
      />
      </FadeIn>

      <FadeIn index={3}>
      <Card style={{ marginTop: spacing.lg }}>
        <AppText variant="h3">Monthly totals</AppText>
        <AppText variant="small" tone="muted" style={{ marginBottom: spacing.sm }}>
          Last 6 months
        </AppText>
        <BarChart data={months.map((mo, i) => ({ key: mo.month, label: monthLabel(mo.month), value: mo.amountPaise, highlight: i === months.length - 1 }))} />
      </Card>
      </FadeIn>

      <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.md }}>
        Insights
      </AppText>
      <View style={styles.grid}>
        <InsightCard
          icon="award"
          label="Top category"
          value={insights.topCategory ? categoryName(insights.topCategory.categoryId) : '—'}
          sub={insights.topCategory ? `${formatINR(insights.topCategory.amountPaise)} · ${formatShare(insights.topCategory.amountPaise, insights.month.mtdPaise)}` : 'No spending yet'}
          onPress={insights.topCategory ? () => navigation.navigate('TransactionHistory', { categoryId: insights.topCategory!.categoryId }) : undefined}
          accent={insights.topCategory ? colors.category[insights.topCategory.categoryId] : undefined}
        />
        <InsightCard
          icon="calendar"
          label="Top day this month"
          value={insights.topDay ? relativeDayLabel(insights.topDay.date, today) : '—'}
          sub={insights.topDay ? formatINR(insights.topDay.amountPaise) : 'No spending yet'}
        />
        <InsightCard
          icon={insights.week.percent !== null && insights.week.percent > 0 ? 'trending-up' : 'trending-down'}
          label="Last 7 days"
          value={formatINR(insights.week.last7Paise)}
          sub={insights.week.percent === null ? 'No spending in the 7 days before' : `${pct(insights.week.percent)} vs previous 7 days`}
          tone={insights.week.percent === null ? undefined : insights.week.percent > 0 ? 'up' : insights.week.percent < 0 ? 'down' : undefined}
          open={openInsight === 'week'}
          onPress={() => toggle('week')}
          detail={`Previous 7 days: ${formatINR(insights.week.prev7Paise)}`}
        />
        <InsightCard
          icon="bar-chart-2"
          label="Month to date"
          value={formatINR(insights.month.mtdPaise)}
          sub={insights.month.percent === null ? 'Nothing spent in the same days last month' : `${pct(insights.month.percent)} vs same days last month`}
          tone={insights.month.percent === null ? undefined : insights.month.percent > 0 ? 'up' : insights.month.percent < 0 ? 'down' : undefined}
          open={openInsight === 'month'}
          onPress={() => toggle('month')}
          detail={`Same days last month: ${formatINR(insights.month.prevMtdPaise)}`}
        />
        <InsightCard
          icon="pie-chart"
          label="Budget"
          value={currentBudget.state === 'unset' ? 'Not set' : `${formatShare(currentBudget.spentPaise, currentBudget.budgetPaise)} used`}
          sub={
            currentBudget.state === 'unset'
              ? 'Tap to set a monthly budget'
              : currentBudget.remainingPaise >= 0
                ? `${formatINR(currentBudget.remainingPaise)} left`
                : `${formatINR(-currentBudget.remainingPaise)} over`
          }
          tone={currentBudget.state === 'over' ? 'up' : currentBudget.state === 'warning' ? 'warn' : undefined}
          onPress={() => navigation.navigate('Budget')}
        />
        <InsightCard
          icon="arrow-up-right"
          label="Categories up"
          value={insights.increased.length ? String(insights.increased.length) : 'None'}
          sub={insights.increased.length ? insights.increased.map((c) => categoryName(c.categoryId)).join(', ') : 'vs same days last month'}
          open={openInsight === 'increased'}
          onPress={insights.increased.length ? () => toggle('increased') : undefined}
          detail={insights.increased.map((c) => `${categoryName(c.categoryId)} +${formatINR(c.nowPaise - c.prevPaise)}`).join('\n')}
        />
      </View>

      {goals.thresholds.length ? (
        <Card style={{ marginTop: spacing.sm }}>
          <View style={styles.row}>
            <AppText variant="bodyStrong">Goal categories this month</AppText>
            <AppText variant="small" tone="primary" style={{ fontWeight: '600' }} onPress={() => navigation.navigate('CategoryThresholds')}>
              Thresholds
            </AppText>
          </View>
          {goals.thresholds.map((t) => (
            <View key={t.categoryId} style={{ marginTop: spacing.md }}>
              <View style={styles.row}>
                <AppText variant="small">{categoryName(t.categoryId)}</AppText>
                <AppText variant="small" tone={t.exceeded ? 'danger' : 'muted'}>
                  {formatINR(t.spentPaise)} / {formatINR(t.thresholdPaise)}
                </AppText>
              </View>
              <View style={{ marginTop: 4 }}>
                <ProgressBar percent={(t.spentPaise * 100) / t.thresholdPaise} color={t.exceeded ? colors.danger : t.spentPaise * 10 >= t.thresholdPaise * 9 ? colors.warning : colors.positive} height={6} />
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      <SavingsSection goals={goals} onManage={() => navigation.navigate('CategoryPreferences')} />
    </Screen>
  );
}

const pct = (p: number) => (p > 0 ? `+${p}%` : p < 0 ? `−${Math.abs(p)}%` : 'Same');

function DailySpendingCard({
  query,
  range,
  setRange,
  compare,
  setCompare,
  dailyBudget,
  today,
}: {
  query: { data: Awaited<ReturnType<typeof financeService.dailyTrend>> | null; loading: boolean };
  range: Range;
  setRange: (r: Range) => void;
  compare: boolean;
  setCompare: (v: boolean) => void;
  dailyBudget: number | null;
  today: string;
}) {
  const { colors } = useSignedIn().theme;
  const t = query.data;
  const days = Number(range);
  const fresh = t && t.series.length === days;
  const avg = t && t.trackedDays > 0 ? Math.round(t.total / t.trackedDays) : 0;
  const change = t && t.previousTotal !== null ? changePercent(t.total, t.previousTotal) : null;
  return (
    <Card style={{ marginTop: spacing.lg }}>
      <AppText variant="h3" style={{ marginBottom: spacing.md }}>
        Daily spending
      </AppText>
      <SegmentedControl
        options={[
          { id: '7', name: '7 days' },
          { id: '30', name: '30 days' },
          { id: '90', name: '90 days' },
        ]}
        value={range}
        onChange={setRange}
      />
      {!fresh ? (
        <View style={{ height: 260, justifyContent: 'center' }}>
          <LoadingView />
        </View>
      ) : t!.total === 0 && !t!.previousTotal ? (
        <EmptyState icon="activity" title={`No spending in the last ${days} days`} body="The line appears once you record expenses." />
      ) : t!.trackedDays < 2 ? (
        <InfoBanner tone="info" icon="info" text="Your tracking started today. Record expenses on at least two days to see a trend." />
      ) : (
        <>
          <View style={[styles.stats, { borderColor: colors.border }]}>
            <Stat label="Total" value={formatINR(t!.total)} />
            <Stat label="Average / day" value={formatINR(avg)} />
            <Stat
              label={`vs previous ${days}d`}
              value={t!.previousTotal === null ? 'n/a' : change === null ? 'No baseline' : pct(change)}
              color={change === null ? undefined : change > 0 ? colors.danger : change < 0 ? colors.positive : undefined}
            />
          </View>
          <LineChart
            points={t!.series.map((d) => ({
              key: d.date,
              label: days <= 7 ? weekdayShort(d.date) : formatShortDate(d.date),
              title: d.date === today ? `Today, ${formatShortDate(d.date)}` : `${weekdayShort(d.date)}, ${formatShortDate(d.date)}`,
              value: d.amountPaise,
            }))}
            previous={compare && t!.previousSeries ? t!.previousSeries.map((d) => d.amountPaise) : null}
            reference={dailyBudget}
            firstIndex={t!.firstIndex}
          />
          <View style={styles.legendRow}>
            <View style={[styles.swatch, { backgroundColor: colors.primary }]} />
            <AppText variant="caption" tone="muted" style={{ marginRight: spacing.md }}>
              Last {days} days
            </AppText>
            {dailyBudget ? (
              <>
                <View style={[styles.dash, { borderColor: colors.warning }]} />
                <AppText variant="caption" tone="muted" style={{ marginRight: spacing.md }}>
                  Daily budget {formatINR(dailyBudget)}
                </AppText>
              </>
            ) : null}
          </View>
          <View style={styles.legendRow}>
            {t!.previousSeries ? (
              <Chip label={compare ? 'Previous period: on' : 'Previous period: off'} selected={compare} onPress={() => setCompare(!compare)} />
            ) : (
              <AppText variant="caption" tone="faint">
                Previous {days} days not tracked yet
              </AppText>
            )}
          </View>
          {t!.firstIndex > 0 && t!.trackingStart ? (
            <AppText variant="caption" tone="faint">
              Tracking started {formatDate(t!.trackingStart)}; earlier days are not shown. Days without expenses count as ₹0.
            </AppText>
          ) : (
            <AppText variant="caption" tone="faint">
              Days without expenses count as ₹0.
            </AppText>
          )}
        </>
      )}
    </Card>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
      <AppText variant="money" style={color ? { color } : undefined} numberOfLines={1}>
        {value}
      </AppText>
    </View>
  );
}

function InsightCard({
  icon,
  label,
  value,
  sub,
  onPress,
  open,
  detail,
  tone,
  accent,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
  sub: string;
  onPress?: () => void;
  open?: boolean;
  detail?: string;
  tone?: 'up' | 'down' | 'warn';
  accent?: string;
}) {
  const theme = useSignedIn().theme;
  const { colors } = theme;
  const toneColor = tone === 'up' ? colors.danger : tone === 'down' ? colors.positive : tone === 'warn' ? colors.warning : colors.textMuted;
  return (
    <PressableScale
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress && detail ? { expanded: !!open } : undefined}
      disabled={!onPress}
      onPress={onPress}
      scaleTo={pressScale.card}
      style={[styles.insight, elevation(theme, 1), { backgroundColor: colors.surface, borderColor: open ? colors.primary : theme.dark ? colors.border : 'transparent', borderWidth: open ? 1.5 : 1 }]}
    >
      <View style={[styles.insightIcon, { backgroundColor: (accent ?? colors.primary) + '22' }]}>
        <Feather name={icon} size={15} color={accent ?? colors.primary} />
      </View>
      <AppText variant="caption" tone="muted" style={{ marginTop: spacing.sm }}>
        {label}
      </AppText>
      <AppText variant="money" numberOfLines={1} style={{ fontSize: 16 }}>
        {value}
      </AppText>
      <AppText variant="caption" style={{ color: toneColor }} numberOfLines={open ? undefined : 2}>
        {sub}
      </AppText>
      {open && detail ? (
        <AppText variant="caption" tone="muted" style={{ marginTop: 4 }}>
          {detail}
        </AppText>
      ) : null}
    </PressableScale>
  );
}

function SavingsSection({ goals, onManage }: { goals: Awaited<ReturnType<typeof financeService.goalAnalysis>>; onManage: () => void }) {
  const { colors } = useSignedIn().theme;
  const windowText = goals.window ? `Last ${goals.window} days vs the ${goals.window} days before` : null;
  return (
    <>
      <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.xs }}>
        Potential savings
      </AppText>
      <AppText variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
        {windowText ? `${windowText}, for the categories you chose to reduce. ` : 'For the categories you chose to reduce. '}
        An estimate of what returning to your previous level would avoid – not money already saved.
      </AppText>
      {!goals.categories.length ? (
        <InfoBanner tone="info" icon="target" text="Choose categories to reduce (Profile → Spending goals) to see potential savings here." />
      ) : !goals.window ? (
        <Card>
          <EmptyState
            icon="clock"
            title="Not enough history yet"
            body={`Comparisons need at least 14 days of tracking (${goals.trackedDays} so far${goals.categories[0].daysUntilComparison ? `, ${goals.categories[0].daysUntilComparison} more to go` : ''}). Spending so far: ${goals.categories.map((c) => `${categoryName(c.categoryId)} ${formatINR(c.currentPaise)}`).join(', ')}.`}
          />
        </Card>
      ) : (
        <>
          <Card flat style={{ marginBottom: spacing.md, borderColor: 'transparent', backgroundColor: goals.totalEstimatedReductionPaise > 0 ? colors.warningSoft : colors.positiveSoft }}>
            <AppText variant="overline" style={{ color: goals.totalEstimatedReductionPaise > 0 ? colors.warning : colors.positive }}>
              ESTIMATED REDUCTION · {goals.window} DAYS
            </AppText>
            <AppText variant="figure" style={{ marginTop: 4, color: goals.totalEstimatedReductionPaise > 0 ? colors.warning : colors.positive }}>
              {formatINR(goals.totalEstimatedReductionPaise)}
            </AppText>
            <AppText variant="small" tone="muted">
              {goals.totalEstimatedReductionPaise > 0
                ? 'The increase over the previous period, summed across your goal categories (each rupee counted once).'
                : 'No goal category increased compared with the previous period. Nice work.'}
            </AppText>
          </Card>
          {goals.categories.map((c) => (
            <SavingsCard key={c.categoryId} c={c} />
          ))}
        </>
      )}
      <AppText variant="caption" tone="primary" style={{ marginTop: spacing.sm, fontWeight: '600' }} onPress={onManage}>
        Manage spending goals
      </AppText>
    </>
  );
}

function SavingsCard({ c }: { c: GoalCategoryAnalysis }) {
  const { colors } = useSignedIn().theme;
  const max = Math.max(1, c.currentPaise, c.previousPaise ?? 0);
  const statusText = {
    increased: `Up ${formatINR(c.changePaise ?? 0)}${c.changePercent !== null ? ` (${pct(c.changePercent)})` : ''}`,
    decreased: `Down ${formatINR(Math.abs(c.changePaise ?? 0))}${c.changePercent !== null ? ` (${pct(c.changePercent)})` : ''}`,
    unchanged: 'Unchanged',
    no_spending: 'No spending in either period',
    insufficient: 'Not enough history',
  }[c.status];
  const statusColor = c.status === 'increased' ? colors.danger : c.status === 'decreased' ? colors.positive : colors.textMuted;
  return (
    <Card style={{ marginBottom: spacing.md }}>
      <View style={styles.row}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[styles.swatch, { backgroundColor: colors.category[c.categoryId as CategoryId] }]} />
          <AppText variant="bodyStrong">{categoryName(c.categoryId)}</AppText>
        </View>
        <AppText variant="small" style={{ color: statusColor, fontWeight: '700' }}>
          {statusText}
        </AppText>
      </View>
      <Bar label={`Last ${c.window}d`} value={c.currentPaise} max={max} color={colors.category[c.categoryId as CategoryId]} />
      <Bar label={`Previous ${c.window}d`} value={c.previousPaise ?? 0} max={max} color={colors.textFaint} />
      <View style={[styles.row, { marginTop: spacing.sm }]}>
        <AppText variant="caption" tone="muted">
          Average {formatINR(c.averageDailyPaise)}/day
        </AppText>
        {c.estimatedReductionPaise > 0 ? (
          <AppText variant="caption" style={{ color: colors.warning, fontWeight: '700' }}>
            Could save {formatINR(c.estimatedReductionPaise)}
          </AppText>
        ) : null}
      </View>
      {c.peakDay ? (
        <AppText variant="caption" tone="muted" style={{ marginTop: 2 }}>
          Unusually high day: {formatShortDate(c.peakDay.date)} · {formatINR(c.peakDay.amountPaise)}
        </AppText>
      ) : null}
    </Card>
  );
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const { colors } = useSignedIn().theme;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm }}>
      <AppText variant="caption" tone="muted" style={{ width: 84 }}>
        {label}
      </AppText>
      <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}>
        <View style={{ width: `${Math.max(value > 0 ? 2 : 0, (value * 100) / max)}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
      </View>
      <AppText variant="caption" numeric style={{ width: 84, textAlign: 'right', fontWeight: '600' }}>
        {formatINR(value)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: spacing.sm, paddingVertical: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  insight: { width: '48.5%', borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  insightIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.sm, marginVertical: spacing.md },
  legendRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: spacing.xs },
  swatch: { width: 10, height: 10, borderRadius: 5, marginRight: 6 },
  dash: { width: 16, height: 0, borderTopWidth: 2, borderStyle: 'dashed', marginRight: 6 },
});
