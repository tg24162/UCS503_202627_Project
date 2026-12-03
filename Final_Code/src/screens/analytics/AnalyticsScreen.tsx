import { Feather } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Card } from '../../components/Card';
import { BarChart, DonutChart, Legend, LineChart } from '../../components/Charts';
import { Chip } from '../../components/Chips';
import { EmptyState, ErrorView, FadeIn, InfoBanner, LoadingView, ProgressBar, TransactionRow } from '../../components/Misc';
import { MonthStepper } from '../../components/PeriodControls';
import { PressableScale } from '../../components/Pressables';
import { Screen } from '../../components/Screen';
import { categoryName, type CategoryId } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import type { RootScreenProps } from '../../navigation/types';
import { financeService, TREND_PERIODS, type TrendPeriod } from '../../services/financeService';
import { baselineDescription, currentDescription, type CategorySavings, type SavingsAnalysis } from '../../services/spendingAnalysis';
import { useSignedIn } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { durations, easings, isReducedMotion, pressScale, spring, springs, timing } from '../../theme/motion';
import { elevation, radius, spacing } from '../../theme/theme';
import { formatDate, formatShortDate, MONTH_NAMES_SHORT, relativeDayLabel, todayKey, weekdayShort, type DateKey } from '../../utils/dates';
import { formatINR } from '../../utils/money';
import { changePercent, formatShare } from '../../utils/percent';
import { addMonthsToKey, calendarWeeks, currentMonthKey, heatIntensities, monthLongLabel, monthParts, WEEKDAY_LABELS_MON_FIRST, type MonthKey } from '../../utils/periods';

type TrendChoice = TrendPeriod | 'yearly';
const TREND_OPTIONS: { id: TrendChoice; name: string }[] = [
  { id: '7d', name: '7D' },
  { id: '30d', name: '30D' },
  { id: '90d', name: '90D' },
  { id: '6m', name: '6M' },
  { id: '12m', name: '12M' },
  { id: 'yearly', name: 'Yearly' },
];

type Overview = Awaited<ReturnType<typeof financeService.monthOverview>>;

/**
 * Analytics for one calendar month at a time. A single `month` state drives every
 * month-based section (total, budget, calendar, categories, goal categories, insights
 * and potential savings); it changes with the ‹ › buttons, the month picker, or a
 * horizontal swipe on the month content (swipe right = next month, swipe left =
 * previous month). Future months cannot be selected. "Spending trends" below are
 * rolling periods ending today and do not depend on the selected month.
 * Every figure is computed from the transactions table on load.
 */
export function AnalyticsScreen({ navigation }: RootScreenProps<'Analytics'>) {
  const { db, user, theme } = useSignedIn();
  const { colors } = theme;
  const today = todayKey();
  const thisMonth = currentMonthKey(today);
  const [month, setMonthState] = useState<MonthKey>(thisMonth);
  const [slice, setSlice] = useState<string | null>(null);
  const [day, setDay] = useState<DateKey | null>(null);
  const [openInsight, setOpenInsight] = useState<string | null>(null);
  const [trend, setTrend] = useState<TrendChoice>('30d');
  const [compare, setCompare] = useState(true);
  const enterFrom = useRef<1 | -1>(1);

  const { data, error, loading, reload } = useAsyncData(async () => {
    const t = todayKey();
    const [overview, savings] = await Promise.all([financeService.monthOverview(db, user.id, month, t), financeService.savingsAnalysis(db, user.id, t, month)]);
    return { overview, savings };
  }, [db, user.id, month]);

  const trendQuery = useAsyncData(
    async () => (trend === 'yearly' ? { kind: 'yearly' as const, data: await financeService.yearlyComparison(db, user.id, todayKey()) } : { kind: 'trend' as const, data: await financeService.spendingTrend(db, user.id, todayKey(), trend) }),
    [db, user.id, trend],
  );

  const minMonth = data?.overview.trackingStart ? data.overview.trackingStart.slice(0, 7) : thisMonth;

  /** The one place the selected month changes. `from` = side the new content enters from. */
  const setMonth = (m: MonthKey, from: 1 | -1) => {
    const clamped = m > thisMonth ? thisMonth : m < minMonth ? minMonth : m;
    if (clamped === month) return;
    enterFrom.current = from;
    setSlice(null);
    setDay(null);
    setOpenInsight(null);
    setMonthState(clamped);
  };

  // Slide the whole month dataset in once the new month's data has arrived.
  const { width } = useWindowDimensions();
  const [slideX] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  const shownMonth = data?.overview.month;
  const firstShown = useRef(true);
  useEffect(() => {
    if (!shownMonth) return;
    if (firstShown.current) {
      firstShown.current = false;
      return;
    }
    if (isReducedMotion()) return;
    slideX.setValue(enterFrom.current * width * 0.35);
    fade.setValue(0);
    Animated.parallel([spring(slideX, 0, springs.gentle), timing(fade, 1, durations.base, easings.decelerate)]).start();
  }, [shownMonth]); // eslint-disable-line react-hooks/exhaustive-deps -- animate when the displayed month changes

  // Horizontal swipe on the month content. Vertical scrolling keeps priority: the gesture
  // is claimed only for clearly horizontal drags.
  const monthRef = useRef({ month, setMonth });
  useEffect(() => {
    monthRef.current = { month, setMonth };
  });
  // The ref is read only inside the gesture callbacks, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 24 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dx) < 60 && Math.abs(g.vx) < 0.5) return;
        const { month: m, setMonth: go } = monthRef.current;
        haptic.select();
        // Swipe right → next month (enters from the left, following the finger); swipe left → previous month.
        if (g.dx > 0) go(addMonthsToKey(m, 1), -1);
        else go(addMonthsToKey(m, -1), 1);
      },
    }),
  );

  if (error) return <ErrorView message={error} onRetry={reload} />;
  if (!data) return <LoadingView />;
  const { overview, savings } = data;
  const stale = overview.month !== month;

  return (
    <Screen refreshing={loading && !stale} onRefresh={reload}>
      <Card style={{ paddingVertical: spacing.sm }}>
        <MonthStepper month={month} max={thisMonth} min={minMonth} onChange={(m) => setMonth(m, m > month ? 1 : -1)} />
      </Card>
      <AppText variant="caption" tone="faint" style={{ textAlign: 'center', marginTop: 6 }}>
        Swipe right for the next month, left for the previous one
      </AppText>

      <Animated.View {...pan.panHandlers} style={{ opacity: stale ? 0.5 : fade, transform: [{ translateX: slideX }] }}>
        <MonthContent
          o={overview}
          savings={savings}
          today={today}
          slice={slice}
          setSlice={setSlice}
          day={day}
          setDay={setDay}
          openInsight={openInsight}
          setOpenInsight={setOpenInsight}
          navigation={navigation}
        />
      </Animated.View>

      <FadeIn>
        <TrendsCard
          choice={trend}
          setChoice={setTrend}
          query={trendQuery}
          compare={compare}
          setCompare={setCompare}
          today={today}
          dailyBudget={overview.isCurrent && overview.budget.budgetPaise ? Math.round(overview.budget.budgetPaise / parseInt(overview.to.slice(8), 10)) : null}
          onOpenMonth={(m) => setMonth(m, m > month ? 1 : -1)}
        />
      </FadeIn>
      <View style={{ height: spacing.xl }} />
      <AppText variant="caption" tone="primary" style={{ fontWeight: '600', color: colors.primary }} onPress={() => navigation.navigate('CategoryPreferences')}>
        Manage spending goals
      </AppText>
    </Screen>
  );
}

const pct = (p: number) => (p > 0 ? `+${p}%` : p < 0 ? `−${Math.abs(p)}%` : 'Same');

function MonthContent({
  o,
  savings,
  today,
  slice,
  setSlice,
  day,
  setDay,
  openInsight,
  setOpenInsight,
  navigation,
}: {
  o: Overview;
  savings: SavingsAnalysis;
  today: DateKey;
  slice: string | null;
  setSlice: (s: string | null | ((p: string | null) => string | null)) => void;
  day: DateKey | null;
  setDay: (d: DateKey | null) => void;
  openInsight: string | null;
  setOpenInsight: (f: (o: string | null) => string | null) => void;
  navigation: RootScreenProps<'Analytics'>['navigation'];
}) {
  const { colors } = useSignedIn().theme;
  const monthName = monthLongLabel(o.month);
  const total = o.categories.reduce((s, c) => s + c.amountPaise, 0);
  const slices = o.categories.map((c) => ({ key: c.categoryId, label: categoryName(c.categoryId), value: c.amountPaise, color: colors.category[c.categoryId] }));
  const activeSlice = slices.find((s) => s.key === slice) ? slice : null;
  const ins = o.insights;
  const toggle = (k: string) => setOpenInsight((cur) => (cur === k ? null : k));
  return (
    <>
      <View style={{ alignItems: 'center', marginTop: spacing.lg }}>
        <AppText variant="overline" tone="muted">
          SPENT IN {monthName.toUpperCase()}
        </AppText>
        <AppText variant="display" numeric style={{ marginTop: 4 }}>
          {formatINR(o.spentPaise)}
        </AppText>
        <AppText variant="small" tone="muted" numeric>
          {o.count} transaction{o.count === 1 ? '' : 's'}
          {ins.previous
            ? ` · ${ins.previous.percent === null ? 'nothing spent' : pct(ins.previous.percent)} vs ${ins.previous.sameDays ? 'same days of ' : ''}${monthLongLabel(addMonthsToKey(o.month, -1), false)}`
            : ''}
        </AppText>
      </View>

      <BudgetCard o={o} onSetBudget={() => navigation.navigate('Budget')} />

      <CalendarCard o={o} today={today} day={day} setDay={setDay} onOpen={(id) => navigation.navigate('TransactionDetail', { id })} />

      <Card style={{ marginTop: spacing.lg }}>
        <AppText variant="h3" style={{ marginBottom: spacing.lg }}>
          Spending by category
        </AppText>
        {total > 0 ? (
          <>
            <DonutChart slices={slices} centerLabel={monthName} centerValue={formatINR(total)} selected={activeSlice} onSelect={setSlice} />
            <Legend slices={slices} total={total} selected={activeSlice} onPress={(key) => setSlice((s) => (s === key ? null : key))} />
            {activeSlice ? (
              <Pressable accessibilityRole="button" onPress={() => navigation.navigate('TransactionHistory', { categoryId: activeSlice, month: o.month })} style={styles.link}>
                <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
                  View {categoryName(activeSlice)} in {monthName}
                </AppText>
                <Feather name="chevron-right" size={14} color={colors.primary} />
              </Pressable>
            ) : null}
          </>
        ) : (
          <EmptyState icon="pie-chart" title={`No spending in ${monthName}`} body="The category breakdown appears once this month has expenses." />
        )}
      </Card>

      {o.thresholds.length ? (
        <Card style={{ marginTop: spacing.lg }}>
          <View style={styles.row}>
            <AppText variant="bodyStrong">Goal categories · {monthLongLabel(o.month, false)}</AppText>
            <AppText variant="small" tone="primary" style={{ fontWeight: '600' }} onPress={() => navigation.navigate('CategoryThresholds')}>
              Thresholds
            </AppText>
          </View>
          {o.thresholds.map((t) => (
            <View key={t.categoryId} style={{ marginTop: spacing.md }}>
              <View style={styles.row}>
                <AppText variant="small">{categoryName(t.categoryId)}</AppText>
                <AppText variant="small" tone={t.exceeded ? 'danger' : 'muted'} numeric>
                  {formatINR(t.spentPaise)} / {formatINR(t.thresholdPaise)}
                </AppText>
              </View>
              <View style={{ marginTop: 4 }}>
                <ProgressBar percent={(t.spentPaise * 100) / t.thresholdPaise} color={t.exceeded ? colors.danger : t.spentPaise * 10 >= t.thresholdPaise * 9 ? colors.warning : colors.positive} height={6} />
              </View>
            </View>
          ))}
          <AppText variant="caption" tone="faint" style={{ marginTop: spacing.sm }}>
            Measured against your current thresholds.
          </AppText>
        </Card>
      ) : null}

      <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.md }}>
        {monthLongLabel(o.month, false)} insights
      </AppText>
      <View style={styles.grid}>
        <InsightCard
          icon="award"
          label="Top category"
          value={ins.topCategory ? categoryName(ins.topCategory.categoryId) : '—'}
          sub={ins.topCategory ? `${formatINR(ins.topCategory.amountPaise)} · ${formatShare(ins.topCategory.amountPaise, o.spentPaise)}` : 'No spending'}
          onPress={ins.topCategory ? () => navigation.navigate('TransactionHistory', { categoryId: ins.topCategory!.categoryId, month: o.month }) : undefined}
          accent={ins.topCategory ? colors.category[ins.topCategory.categoryId] : undefined}
        />
        <InsightCard
          icon="calendar"
          label="Top day"
          value={ins.topDay ? relativeDayLabel(ins.topDay.date, today) : '—'}
          sub={ins.topDay ? formatINR(ins.topDay.amountPaise) : 'No spending'}
          onPress={ins.topDay ? () => setDay(ins.topDay!.date) : undefined}
        />
        <InsightCard
          icon="activity"
          label="Average per day"
          value={ins.averageDailyPaise === null ? '—' : formatINR(ins.averageDailyPaise)}
          sub={o.isCurrent ? 'Over the days so far' : 'Over the tracked days'}
        />
        <InsightCard
          icon={ins.previous && ins.previous.percent !== null && ins.previous.percent > 0 ? 'trending-up' : 'trending-down'}
          label={`vs ${monthLongLabel(addMonthsToKey(o.month, -1), false)}`}
          value={!ins.previous ? 'n/a' : ins.previous.percent === null ? 'No baseline' : pct(ins.previous.percent)}
          sub={!ins.previous ? 'Previous month not tracked' : `${ins.previous.sameDays ? 'Same days: ' : ''}${formatINR(ins.previous.totalPaise)}`}
          tone={!ins.previous || ins.previous.percent === null ? undefined : ins.previous.percent > 0 ? 'up' : ins.previous.percent < 0 ? 'down' : undefined}
        />
        <InsightCard
          icon="arrow-up-right"
          label="Categories up"
          value={!ins.previous ? 'n/a' : ins.increased.length ? String(ins.increased.length) : 'None'}
          sub={!ins.previous ? 'Previous month not tracked' : ins.increased.length ? ins.increased.map((c) => categoryName(c.categoryId)).join(', ') : 'vs previous month'}
          open={openInsight === 'increased'}
          onPress={ins.increased.length ? () => toggle('increased') : undefined}
          detail={ins.increased.map((c) => `${categoryName(c.categoryId)} +${formatINR(c.nowPaise - c.prevPaise)}`).join('\n')}
        />
        <InsightCard
          icon="pie-chart"
          label="Budget"
          value={o.budget.budgetPaise ? `${formatShare(o.spentPaise, o.budget.budgetPaise)} used` : 'Not set'}
          sub={o.budget.budgetPaise ? (o.budget.remainingPaise! >= 0 ? `${formatINR(o.budget.remainingPaise!)} left` : `${formatINR(-o.budget.remainingPaise!)} over`) : o.budget.source === 'none' ? 'None recorded' : 'Tap to set one'}
          tone={o.budget.state === 'over' ? 'up' : o.budget.state === 'warning' ? 'warn' : undefined}
          onPress={o.isCurrent ? () => navigation.navigate('Budget') : undefined}
        />
      </View>

      <SavingsSection savings={savings} onManage={() => navigation.navigate('CategoryPreferences')} />
    </>
  );
}

function BudgetCard({ o, onSetBudget }: { o: Overview; onSetBudget: () => void }) {
  const { colors } = useSignedIn().theme;
  const b = o.budget;
  const stateColor = { unset: colors.textMuted, normal: colors.positive, warning: colors.warning, over: colors.danger }[b.state];
  return (
    <Card style={{ marginTop: spacing.lg }}>
      <View style={styles.row}>
        <AppText variant="overline" tone="muted">
          BUDGET · {monthLongLabel(o.month).toUpperCase()}
        </AppText>
        {b.source === 'snapshot' ? (
          <AppText variant="caption" tone="faint">
            as recorded then
          </AppText>
        ) : null}
      </View>
      {b.budgetPaise ? (
        <>
          <View style={[styles.row, { marginTop: 6 }]}>
            <AppText variant="figure" numeric>
              {formatINR(o.spentPaise)}
            </AppText>
            <AppText tone="muted" numeric>
              of {formatINR(b.budgetPaise)}
            </AppText>
          </View>
          <View style={{ marginVertical: spacing.sm }}>
            <ProgressBar percent={b.percentUsed ?? 0} color={stateColor} />
          </View>
          <View style={styles.row}>
            <AppText variant="small" style={{ color: stateColor, fontWeight: '700' }}>
              {formatShare(o.spentPaise, b.budgetPaise)} used
            </AppText>
            <AppText variant="small" tone={b.remainingPaise! < 0 ? 'danger' : 'muted'} numeric>
              {b.remainingPaise! >= 0 ? `${formatINR(b.remainingPaise!)} ${o.isCurrent ? 'remaining' : 'unspent'}` : `${formatINR(-b.remainingPaise!)} over budget`}
            </AppText>
          </View>
        </>
      ) : b.source === 'none' ? (
        <>
          <AppText variant="figure" numeric style={{ marginTop: 6 }}>
            {formatINR(o.spentPaise)} spent
          </AppText>
          <AppText variant="small" tone="muted" style={{ marginTop: spacing.xs }}>
            No budget was recorded for this month, so utilisation isn&apos;t shown.
            {b.configuredPaise ? ` Your current budget (${formatINR(b.configuredPaise)}) is not applied to past months.` : ''}
          </AppText>
        </>
      ) : (
        <>
          <AppText variant="figure" numeric style={{ marginTop: 6 }}>
            {formatINR(o.spentPaise)} spent
          </AppText>
          <AppText tone="primary" style={{ fontWeight: '600', marginTop: spacing.sm }} onPress={onSetBudget}>
            Set your monthly budget
          </AppText>
        </>
      )}
    </Card>
  );
}

/**
 * Month calendar heatmap. Each day's circle grows and deepens with its spend; the scale
 * is normalised to the month's 90th-percentile day with a square-root curve, so a single
 * very large day doesn't wash out the rest (see heatIntensities). Tap a day for its
 * total, transactions and category split.
 */
function CalendarCard({ o, today, day, setDay, onOpen }: { o: Overview; today: DateKey; day: DateKey | null; setDay: (d: DateKey | null) => void; onOpen: (id: number) => void }) {
  const { colors } = useSignedIn().theme;
  const weeks = useMemo(() => calendarWeeks(o.month), [o.month]);
  const dates = weeks.flat().filter((d): d is DateKey => !!d);
  const intensities = heatIntensities(dates.map((d) => o.daily.get(d) ?? 0));
  const intensityOf = new Map(dates.map((d, i) => [d, intensities[i]]));
  const [w, setW] = useState(0);
  const cell = w / 7;
  const maxD = Math.max(0, Math.min(cell - 6, 40));
  const minD = 12;
  const dayTxns = day ? o.transactions.filter((t) => t.date === day) : [];
  const dayTotal = dayTxns.reduce((s, t) => s + t.amountPaise, 0);
  const split = new Map<string, number>();
  for (const t of dayTxns) split.set(t.categoryId, (split.get(t.categoryId) ?? 0) + t.amountPaise);
  return (
    <Card style={{ marginTop: spacing.lg }}>
      <AppText variant="h3">Spending calendar</AppText>
      <AppText variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
        Larger, deeper circles mean more spent. Tap a day for details.
      </AppText>
      <View style={styles.weekRow}>
        {WEEKDAY_LABELS_MON_FIRST.map((l, i) => (
          <AppText key={i} variant="caption" tone="muted" style={styles.weekday}>
            {l}
          </AppText>
        ))}
      </View>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 &&
          weeks.map((wk, wi) => (
            <View key={wi} style={styles.weekRow}>
              {wk.map((d, di) => {
                if (!d) return <View key={di} style={{ width: cell, height: cell }} />;
                const amount = o.daily.get(d) ?? 0;
                const k = intensityOf.get(d) ?? 0;
                const future = d > today;
                const selected = d === day;
                const size = amount > 0 ? minD + (maxD - minD) * k : 0;
                return (
                  <PressableScale
                    key={d}
                    accessibilityRole="button"
                    accessibilityLabel={`${formatDate(d)}: ${future ? 'future' : formatINR(amount)}`}
                    accessibilityState={{ selected, disabled: future }}
                    disabled={future}
                    onPress={() => {
                      haptic.select();
                      setDay(selected ? null : d);
                    }}
                    scaleTo={pressScale.icon}
                    style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}
                  >
                    {size > 0 ? (
                      <View
                        style={{
                          position: 'absolute',
                          width: size,
                          height: size,
                          borderRadius: size / 2,
                          backgroundColor: colors.primary,
                          opacity: 0.22 + 0.6 * k,
                        }}
                      />
                    ) : null}
                    {selected || d === today ? (
                      <View
                        style={{
                          position: 'absolute',
                          width: maxD + 2,
                          height: maxD + 2,
                          borderRadius: (maxD + 2) / 2,
                          borderWidth: selected ? 2 : 1,
                          borderColor: selected ? colors.primary : colors.textMuted,
                        }}
                      />
                    ) : null}
                    <AppText variant="caption" numeric style={{ color: future ? colors.textFaint : k > 0.55 ? colors.onPrimary : colors.text, fontWeight: selected || d === today ? '700' : '500' }}>
                      {parseInt(d.slice(8), 10)}
                    </AppText>
                  </PressableScale>
                );
              })}
            </View>
          ))}
      </View>
      {day ? (
        <FadeIn key={day}>
          <View style={[styles.dayPanel, { borderTopColor: colors.divider }]}>
            <View style={styles.row}>
              <AppText variant="bodyStrong">
                {weekdayShort(day)}, {formatShortDate(day)}
              </AppText>
              <AppText variant="bodyStrong" numeric>
                {formatINR(dayTotal)}
              </AppText>
            </View>
            {dayTxns.length ? (
              <>
                {split.size > 1 ? (
                  <AppText variant="caption" tone="muted" style={{ marginTop: 2 }}>
                    {[...split.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => `${categoryName(c)} ${formatINR(v)}`).join(' · ')}
                  </AppText>
                ) : null}
                {dayTxns.map((t) => (
                  <TransactionRow key={t.id} t={t} onPress={() => onOpen(t.id)} />
                ))}
              </>
            ) : (
              <AppText variant="small" tone="muted" style={{ marginTop: spacing.xs }}>
                No expenses on this day.
              </AppText>
            )}
          </View>
        </FadeIn>
      ) : null}
    </Card>
  );
}

function TrendsCard({
  choice,
  setChoice,
  query,
  compare,
  setCompare,
  today,
  dailyBudget,
  onOpenMonth,
}: {
  choice: TrendChoice;
  setChoice: (c: TrendChoice) => void;
  query: {
    data:
      | { kind: 'trend'; data: Awaited<ReturnType<typeof financeService.spendingTrend>> }
      | { kind: 'yearly'; data: Awaited<ReturnType<typeof financeService.yearlyComparison>> }
      | null;
  };
  compare: boolean;
  setCompare: (v: boolean) => void;
  today: DateKey;
  dailyBudget: number | null;
  onOpenMonth: (m: MonthKey) => void;
}) {
  const q = query.data;
  const fresh = q && (choice === 'yearly' ? q.kind === 'yearly' : q.kind === 'trend' && q.data.period === choice);
  return (
    <Card style={{ marginTop: spacing.xl }}>
      <AppText variant="h3">Spending trends</AppText>
      <AppText variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
        Periods ending today
      </AppText>
      <View style={styles.trendChips}>
        {TREND_OPTIONS.map((o) => (
          <Chip key={o.id} label={o.name} selected={choice === o.id} onPress={() => setChoice(o.id)} />
        ))}
      </View>
      {!fresh ? (
        <View style={{ height: 260, justifyContent: 'center' }}>
          <LoadingView />
        </View>
      ) : q!.kind === 'yearly' ? (
        <YearlyComparison data={q!.data} onOpenMonth={onOpenMonth} />
      ) : (
        <TrendBody t={q!.data} compare={compare} setCompare={setCompare} today={today} dailyBudget={dailyBudget} />
      )}
    </Card>
  );
}

function bucketTitle(b: { key: string; from: DateKey; to: DateKey }, by: 'day' | 'week' | 'month', today: DateKey): string {
  if (by === 'day') return b.from === today ? `Today, ${formatShortDate(b.from)}` : `${weekdayShort(b.from)}, ${formatShortDate(b.from)}`;
  if (by === 'week') return b.from === b.to ? formatShortDate(b.from) : `${formatShortDate(b.from)} – ${formatShortDate(b.to)}`;
  return `${monthLongLabel(b.key)}${b.to === today ? ' (so far)' : ''}`;
}

function TrendBody({ t, compare, setCompare, today, dailyBudget }: { t: Awaited<ReturnType<typeof financeService.spendingTrend>>; compare: boolean; setCompare: (v: boolean) => void; today: DateKey; dailyBudget: number | null }) {
  const { colors } = useSignedIn().theme;
  const label = TREND_PERIODS[t.period].label;
  const unit = t.by === 'day' ? 'day' : t.by === 'week' ? 'week' : 'month';
  const avgDaily = t.trackedDays > 0 ? Math.round(t.total / t.trackedDays) : 0;
  const change = t.previousTotal !== null ? changePercent(t.total, t.previousTotal) : null;
  if (t.total === 0 && !t.previousTotal) {
    return <EmptyState icon="activity" title={`No spending in the last ${label}`} body="The trend appears once you record expenses." />;
  }
  if (t.trackedDays < 2) {
    return <InfoBanner tone="info" icon="info" text="Your tracking started today. Record expenses on at least two days to see a trend." />;
  }
  const points = t.buckets.map((b) => ({
    key: b.key,
    label: t.by === 'month' ? MONTH_NAMES_SHORT[monthParts(b.key).month - 1] : t.by === 'week' ? formatShortDate(b.from) : t.period === '7d' ? weekdayShort(b.from) : formatShortDate(b.from),
    title: bucketTitle(b, t.by, today),
    value: b.amountPaise,
  }));
  return (
    <>
      <View style={[styles.stats, { borderColor: colors.border }]}>
        <Stat label="Total" value={formatINR(t.total)} />
        <Stat label="Average / day" value={formatINR(avgDaily)} />
        <Stat
          label={`vs previous ${label}`}
          value={t.previousTotal === null ? 'n/a' : change === null ? 'No baseline' : pct(change)}
          color={change === null ? undefined : change > 0 ? colors.danger : change < 0 ? colors.positive : undefined}
        />
      </View>
      {t.by === 'month' ? (
        <BarChart data={t.buckets.map((b, i) => ({ key: b.key, label: points[i].label, title: points[i].title, value: b.amountPaise, highlight: i === t.buckets.length - 1, muted: i < t.firstIndex }))} />
      ) : (
        <LineChart
          points={points}
          previous={compare && t.previousBuckets ? t.previousBuckets.map((d) => d.amountPaise) : null}
          reference={t.by === 'day' ? dailyBudget : null}
          firstIndex={t.firstIndex}
          labelEvery={t.by === 'week' ? (points.length > 14 ? 6 : 4) : undefined}
          hint={`Tap or drag across the chart to see a ${unit}`}
        />
      )}
      <View style={styles.legendRow}>
        <View style={[styles.swatch, { backgroundColor: colors.primary }]} />
        <AppText variant="caption" tone="muted" style={{ marginRight: spacing.md }}>
          {t.by === 'day' ? 'Per day' : t.by === 'week' ? 'Per week (Mon–Sun)' : 'Per calendar month'}
        </AppText>
        {t.by === 'day' && dailyBudget ? (
          <>
            <View style={[styles.dash, { borderColor: colors.warning }]} />
            <AppText variant="caption" tone="muted" style={{ marginRight: spacing.md }}>
              Daily budget {formatINR(dailyBudget)}
            </AppText>
          </>
        ) : null}
      </View>
      {t.by === 'day' ? (
        <View style={styles.legendRow}>
          {t.previousBuckets ? (
            <Chip label={compare ? 'Previous period: on' : 'Previous period: off'} selected={compare} onPress={() => setCompare(!compare)} />
          ) : (
            <AppText variant="caption" tone="faint">
              Previous {label} not tracked yet
            </AppText>
          )}
        </View>
      ) : null}
      <AppText variant="caption" tone="faint">
        {t.firstIndex > 0 && t.trackingStart ? `Tracking started ${formatDate(t.trackingStart)}; earlier ${unit}s are not shown. ` : ''}
        {t.by === 'week' ? 'The first and last weeks may be partial. ' : t.by === 'month' ? 'The current month is shown so far. ' : ''}
        Days without expenses count as ₹0.
      </AppText>
    </>
  );
}

function YearlyComparison({ data, onOpenMonth }: { data: Awaited<ReturnType<typeof financeService.yearlyComparison>>; onOpenMonth: (m: MonthKey) => void }) {
  const { colors } = useSignedIn().theme;
  const [year, setYear] = useState<number | null>(null);
  if (!data.years.length) return <EmptyState icon="bar-chart" title="No spending recorded yet" body="Yearly totals appear once you record expenses." />;
  const years = data.years;
  const sel = years.find((y) => y.year === year) ?? years[years.length - 1];
  const maxYear = Math.max(1, ...years.map((y) => y.totalPaise));
  return (
    <>
      {years.map((y) => (
        <PressableScale
          key={y.year}
          accessibilityRole="button"
          accessibilityState={{ selected: y.year === sel.year }}
          accessibilityLabel={`${y.year}: ${formatINR(y.totalPaise)}`}
          onPress={() => setYear(y.year)}
          scaleTo={pressScale.row}
          style={[styles.yearRow, y.year === sel.year && { backgroundColor: colors.surfaceAlt }]}
        >
          <AppText variant="bodyStrong" style={{ width: 52 }}>
            {y.year}
          </AppText>
          <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
            <View style={{ width: `${Math.max(y.totalPaise ? 2 : 0, (y.totalPaise * 100) / maxYear)}%`, height: '100%', borderRadius: 4, backgroundColor: colors.primary }} />
          </View>
          <View style={{ width: 110, alignItems: 'flex-end' }}>
            <AppText variant="small" numeric style={{ fontWeight: '600' }}>
              {formatINR(y.totalPaise)}
            </AppText>
            <AppText variant="caption" numeric style={{ color: y.changePercent === null ? colors.textFaint : y.changePercent > 0 ? colors.danger : y.changePercent < 0 ? colors.positive : colors.textMuted }}>
              {y.previousPaise === null ? 'no earlier year' : y.changePercent === null ? 'no baseline' : `${pct(y.changePercent)} vs ${y.year - 1}`}
            </AppText>
          </View>
        </PressableScale>
      ))}
      <AppText variant="overline" tone="muted" style={{ marginTop: spacing.lg }}>
        {sel.year} BY MONTH
      </AppText>
      <BarChart
        data={sel.months.map((m) => ({
          key: m.month,
          label: MONTH_NAMES_SHORT[monthParts(m.month).month - 1].slice(0, 1),
          title: monthLongLabel(m.month),
          value: m.amountPaise,
          muted: m.future || m.month < data.trackingStart!.slice(0, 7),
        }))}
        height={150}
      />
      <View style={styles.monthLinks}>
        {sel.months
          .filter((m) => !m.future && m.amountPaise > 0)
          .map((m) => (
            <Chip key={m.month} label={MONTH_NAMES_SHORT[monthParts(m.month).month - 1]} selected={false} onPress={() => onOpenMonth(m.month)} />
          ))}
      </View>
      <AppText variant="caption" tone="faint">
        {sel.inProgress ? (sel.previousPaise !== null ? `${sel.year} so far, compared with the same dates of ${sel.year - 1}. ` : `${sel.year} so far. `) : ''}
        A change is shown only when the earlier year is fully tracked (tracking started {formatDate(data.trackingStart!)}). Tap a month to open it above.
      </AppText>
    </>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <AppText variant="caption" tone="muted" numberOfLines={1}>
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

function SavingsSection({ savings, onManage }: { savings: SavingsAnalysis; onManage: () => void }) {
  const { colors } = useSignedIn().theme;
  return (
    <>
      <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.xs }}>
        Potential savings
      </AppText>
      {savings.status === 'no_goals' ? (
        <Card>
          <EmptyState icon="target" title="No goal categories yet" body="Choose the categories you want to spend less on, and this section will compare them with your previous spending." action="Choose categories" onAction={onManage} />
        </Card>
      ) : savings.status === 'insufficient' ? (
        <Card>
          <EmptyState
            icon="clock"
            title="Not enough history yet"
            body={
              savings.reason === 'no_history'
                ? 'Record some expenses first. Comparisons need at least 14 days of history.'
                : savings.daysNeeded > 0
                  ? `Comparisons need at least 14 tracked days. ${savings.daysNeeded} more day${savings.daysNeeded === 1 ? '' : 's'} to go.`
                  : 'This month or the 3 months before it were not tracked long enough to compare fairly.'
            }
          />
        </Card>
      ) : (
        <>
          <AppText variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
            {currentDescription(savings.periods)} ({formatShortDate(savings.periods.current.from)} – {formatShortDate(savings.periods.current.to)}) compared with {baselineDescription(savings.periods)}. Estimates, not money set aside.
          </AppText>
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
            <Card flat style={[styles.savingsTotal, { backgroundColor: colors.positiveSoft }]}>
              <AppText variant="caption" style={{ color: colors.positive, fontWeight: '700' }}>
                ESTIMATED SAVED
              </AppText>
              <AppText variant="figure" numeric style={{ color: colors.positive, fontSize: 20 }}>
                {formatINR(savings.totalSavedPaise)}
              </AppText>
            </Card>
            <Card flat style={[styles.savingsTotal, { backgroundColor: colors.warningSoft }]}>
              <AppText variant="caption" style={{ color: colors.warning, fontWeight: '700' }}>
                COULD HAVE SAVED
              </AppText>
              <AppText variant="figure" numeric style={{ color: colors.warning, fontSize: 20 }}>
                {formatINR(savings.totalOverspentPaise)}
              </AppText>
            </Card>
          </View>
          {savings.categories.map((c) => (
            <SavingsCard key={c.categoryId} c={c} baseline={baselineDescription(savings.periods)} />
          ))}
          <AppText variant="caption" tone="faint">
            Differences smaller than ₹100 or 5% of the previous pattern are treated as unchanged. Unspent budget is not counted as savings.
          </AppText>
        </>
      )}
    </>
  );
}

function SavingsCard({ c, baseline }: { c: CategorySavings; baseline: string }) {
  const { colors } = useSignedIn().theme;
  const name = categoryName(c.categoryId);
  const color = colors.category[c.categoryId as CategoryId];
  const max = Math.max(1, c.currentPaise, c.baselinePaise);
  const diff = Math.abs(c.differencePaise);
  const message = {
    saved: `You saved about ${formatINR(diff)} on ${name} compared with ${baseline}.`,
    overspent: `You could have saved approximately ${formatINR(diff)} on ${name} by keeping to ${baseline}.`,
    unchanged: `${name} spending is about the same as ${baseline}.`,
    no_spending: `No ${name} spending in either period.`,
  }[c.status];
  const indicator = { saved: { icon: 'arrow-down', color: colors.positive }, overspent: { icon: 'arrow-up', color: colors.warning }, unchanged: { icon: 'minus', color: colors.textMuted }, no_spending: { icon: 'minus', color: colors.textMuted } }[c.status] as {
    icon: keyof typeof Feather.glyphMap;
    color: string;
  };
  return (
    <Card style={{ marginBottom: spacing.md }}>
      <View style={styles.row}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[styles.swatch, { backgroundColor: color }]} />
          <AppText variant="bodyStrong">{name}</AppText>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Feather name={indicator.icon} size={14} color={indicator.color} />
          <AppText variant="small" numeric style={{ color: indicator.color, fontWeight: '700', marginLeft: 2 }}>
            {c.status === 'saved' || c.status === 'overspent' ? formatINR(diff) : 'Unchanged'}
          </AppText>
        </View>
      </View>
      <Bar label="Current" value={c.currentPaise} max={max} color={color} />
      <Bar label="Previous pattern" value={c.baselinePaise} max={max} color={colors.textFaint} />
      <AppText variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
        {message}
      </AppText>
      {c.dominantDay ? (
        <AppText variant="caption" tone="faint" style={{ marginTop: 2 }}>
          Mostly one {c.dominantDay.period === 'current' ? 'recent' : 'earlier'} purchase: {formatShortDate(c.dominantDay.date)} · {formatINR(c.dominantDay.amountPaise)}
        </AppText>
      ) : null}
    </Card>
  );
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const { colors } = useSignedIn().theme;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm }}>
      <AppText variant="caption" tone="muted" style={{ width: 100 }}>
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
  weekRow: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', marginBottom: 4 },
  dayPanel: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  trendChips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.xs },
  yearRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderRadius: radius.sm, paddingHorizontal: 6 },
  track: { flex: 1, height: 8, borderRadius: 4, marginHorizontal: spacing.sm, overflow: 'hidden' },
  monthLinks: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
  savingsTotal: { flex: 1, padding: spacing.md, borderColor: 'transparent' },
});
