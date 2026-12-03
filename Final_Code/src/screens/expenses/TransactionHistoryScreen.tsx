import React, { useMemo, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Card } from '../../components/Card';
import { Chip, SegmentedControl } from '../../components/Chips';
import { EmptyState, ErrorView, FadeIn, LoadingView, TransactionRow } from '../../components/Misc';
import { MonthStepper, YearStepper } from '../../components/PeriodControls';
import { PressableScale } from '../../components/Pressables';
import { TextField } from '../../components/TextField';
import { CATEGORIES } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import type { RootScreenProps } from '../../navigation/types';
import { transactionRepository } from '../../repositories/transactionRepository';
import { useSignedIn } from '../../state/AppContext';
import { pressScale } from '../../theme/motion';
import { radius, spacing } from '../../theme/theme';
import type { Transaction, TransactionSource } from '../../types/models';
import { MONTH_NAMES_SHORT, relativeDayLabel, todayKey } from '../../utils/dates';
import { formatINR } from '../../utils/money';
import { currentMonthKey, isValidMonthKey, monthLongLabel, monthlyTotalsForYear, monthParts, monthRange, yearRange, type MonthKey } from '../../utils/periods';

const SOURCES: { id: TransactionSource; name: string }[] = [
  { id: 'manual', name: 'Manual' },
  { id: 'ocr', name: 'Scanned' },
  { id: 'recurring', name: 'Recurring' },
  { id: 'sample', name: 'Sample' },
];

type Mode = 'month' | 'year' | 'all';
const MODES: { id: Mode; name: string }[] = [
  { id: 'month', name: 'Monthly' },
  { id: 'year', name: 'Yearly' },
  { id: 'all', name: 'All' },
];

/**
 * Transaction history, newest first, grouped by day, with search and filters.
 *
 * Monthly mode shows one calendar month (local dates, 1st to last day) and Yearly mode
 * one calendar year with a month-by-month breakdown; "All" is the complete history.
 * Every total shown is computed from exactly the transactions listed below it (period
 * + category + source + search), never from the lifetime total. The period lives in
 * this screen's state, which stays mounted while a transaction's details are open, so
 * coming back returns to the same month or year.
 */
export function TransactionHistoryScreen({ navigation, route }: RootScreenProps<'TransactionHistory'>) {
  const { db, user, theme } = useSignedIn();
  const thisMonth = currentMonthKey(todayKey());
  const initialMonth = route.params?.month && isValidMonthKey(route.params.month) ? route.params.month : thisMonth;
  const [mode, setMode] = useState<Mode>('month');
  const [month, setMonth] = useState<MonthKey>(initialMonth > thisMonth ? thisMonth : initialMonth);
  const [year, setYear] = useState(monthParts(initialMonth).year);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(route.params?.categoryId ?? null);
  const [source, setSource] = useState<TransactionSource | null>(null);

  const range = mode === 'month' ? monthRange(month) : mode === 'year' ? yearRange(year) : null;
  const { data, error, loading, reload } = useAsyncData(
    () =>
      transactionRepository.list(db, user.id, {
        search,
        categoryId: category ?? undefined,
        source: source ?? undefined,
        from: range?.from,
        to: range?.to,
      }),
    [db, user.id, search, category, source, range?.from, range?.to],
  );

  const sections = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const t of data ?? []) {
      const list = map.get(t.date) ?? [];
      list.push(t);
      map.set(t.date, list);
    }
    return [...map.entries()].map(([date, items]) => ({ date, total: items.reduce((s, t) => s + t.amountPaise, 0), data: items }));
  }, [data]);

  const total = (data ?? []).reduce((s, t) => s + t.amountPaise, 0);
  const breakdown = useMemo(() => (mode === 'year' ? monthlyTotalsForYear(year, data ?? []) : []), [mode, year, data]);
  const filtered = !!(search || category || source);
  const periodLabel = mode === 'month' ? monthLongLabel(month) : mode === 'year' ? String(year) : 'All time';

  const openMonth = (m: MonthKey) => {
    setMonth(m);
    setMode('month');
  };

  const summary = (
    <Card style={{ marginTop: spacing.md, marginBottom: spacing.xs }}>
      {mode === 'month' ? (
        <MonthStepper month={month} onChange={setMonth} max={thisMonth} />
      ) : mode === 'year' ? (
        <YearStepper year={year} onChange={setYear} max={monthParts(thisMonth).year} />
      ) : null}
      <View style={{ alignItems: 'center', marginTop: mode === 'all' ? 0 : spacing.md }}>
        <AppText variant="overline" tone="muted">
          {mode === 'all' ? 'TOTAL, ALL TIME' : `SPENT IN ${periodLabel.toUpperCase()}`}
          {filtered ? ' · FILTERED' : ''}
        </AppText>
        <AppText variant="display" numeric accessibilityLabel={`Total ${formatINR(total)}`} style={{ marginTop: 4 }}>
          {formatINR(total)}
        </AppText>
        <AppText variant="small" tone="muted" numeric>
          {data?.length ?? 0} transaction{data?.length === 1 ? '' : 's'}
        </AppText>
      </View>
      {mode === 'year' ? <YearBreakdown rows={breakdown} max={thisMonth} onOpen={openMonth} /> : null}
    </Card>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>
        <View style={{ marginBottom: spacing.md }}>
          <SegmentedControl options={MODES} value={mode} onChange={setMode} />
        </View>
        <TextField icon="search" placeholder="Search by title or note" value={search} onChangeText={setSearch} autoCorrect={false} returnKeyType="search" />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <Chip label="All categories" selected={!category} onPress={() => setCategory(null)} />
          {CATEGORIES.map((c) => (
            <Chip key={c.id} label={c.name} selected={category === c.id} color={theme.colors.category[c.id]} onPress={() => setCategory(category === c.id ? null : c.id)} />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <Chip label="All sources" selected={!source} onPress={() => setSource(null)} />
          {SOURCES.map((s) => (
            <Chip key={s.id} label={s.name} selected={source === s.id} onPress={() => setSource(source === s.id ? null : s.id)} />
          ))}
        </ScrollView>
      </View>
      {error ? (
        <ErrorView message={error} onRetry={reload} />
      ) : !data ? (
        <LoadingView />
      ) : (
        <FadeIn key={mode} style={{ flex: 1 }}>
        <SectionList
          stickySectionHeadersEnabled
          sections={sections}
          keyExtractor={(t) => String(t.id)}
          refreshing={loading}
          onRefresh={reload}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl }}
          ListHeaderComponent={summary}
          renderSectionHeader={({ section }) => (
            <View style={[styles.dayHeader, { backgroundColor: theme.colors.background }]}>
              <AppText variant="overline" tone="muted" accessibilityRole="header">
                {relativeDayLabel(section.date).toUpperCase()}
              </AppText>
              <AppText variant="caption" tone="muted" numeric>
                {formatINR(section.total)}
              </AppText>
            </View>
          )}
          renderItem={({ item }) => <TransactionRow t={item} onPress={() => navigation.navigate('TransactionDetail', { id: item.id })} />}
          ItemSeparatorComponent={() => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.divider, marginLeft: 52 }} />}
          ListEmptyComponent={
            <EmptyState
              icon={filtered ? 'search' : 'calendar'}
              title={filtered ? 'No matching transactions' : mode === 'all' ? 'No transactions yet' : `Nothing spent in ${periodLabel}`}
              body={filtered ? 'Try a different search or filter.' : mode === 'all' ? 'Expenses you add or scan will appear here.' : 'Transactions dated in this period will appear here.'}
              action={filtered ? undefined : 'Add expense'}
              onAction={() => navigation.navigate('AddExpense')}
            />
          }
        />
        </FadeIn>
      )}
    </View>
  );
}

/** Twelve compact month rows with proportional bars; tapping one opens it in Monthly mode. */
function YearBreakdown({ rows, max, onOpen }: { rows: { month: MonthKey; amountPaise: number; count: number }[]; max: MonthKey; onOpen: (m: MonthKey) => void }) {
  const { colors } = useSignedIn().theme;
  const top = Math.max(1, ...rows.map((r) => r.amountPaise));
  return (
    <View style={{ marginTop: spacing.lg }}>
      <AppText variant="overline" tone="muted" style={{ marginBottom: spacing.xs }}>
        BY MONTH
      </AppText>
      {rows.map((r) => {
        const future = r.month > max;
        const m = monthParts(r.month).month;
        return (
          <PressableScale
            key={r.month}
            accessibilityRole="button"
            accessibilityLabel={`${monthLongLabel(r.month)}: ${formatINR(r.amountPaise)}, ${r.count} transactions`}
            accessibilityHint="Opens this month"
            disabled={future}
            onPress={() => onOpen(r.month)}
            scaleTo={pressScale.row}
            style={[styles.monthRow, { opacity: future ? 0.4 : 1 }]}
          >
            <AppText variant="small" style={{ width: 36 }}>
              {MONTH_NAMES_SHORT[m - 1]}
            </AppText>
            <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
              {r.amountPaise > 0 ? <View style={{ width: `${Math.max(2, (r.amountPaise / top) * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: colors.primary }} /> : null}
            </View>
            <AppText variant="small" numeric tone={r.amountPaise ? 'default' : 'faint'} style={{ width: 92, textAlign: 'right' }}>
              {formatINR(r.amountPaise)}
            </AppText>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  monthRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36, borderRadius: radius.sm },
  track: { flex: 1, height: 8, borderRadius: 4, marginHorizontal: spacing.sm, overflow: 'hidden' },
  filters: { paddingHorizontal: spacing.lg, paddingBottom: 2 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: spacing.lg, paddingBottom: 6 },
});
