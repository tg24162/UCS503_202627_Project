import React, { useMemo, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Chip } from '../../components/Chips';
import { EmptyState, ErrorView, FadeIn, LoadingView, TransactionRow } from '../../components/Misc';
import { TextField } from '../../components/TextField';
import { CATEGORIES } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import type { RootScreenProps } from '../../navigation/types';
import { transactionRepository } from '../../repositories/transactionRepository';
import { useSignedIn } from '../../state/AppContext';
import { spacing } from '../../theme/theme';
import type { Transaction, TransactionSource } from '../../types/models';
import { relativeDayLabel } from '../../utils/dates';
import { formatINR } from '../../utils/money';

const SOURCES: { id: TransactionSource; name: string }[] = [
  { id: 'manual', name: 'Manual' },
  { id: 'ocr', name: 'Scanned' },
  { id: 'recurring', name: 'Recurring' },
  { id: 'sample', name: 'Sample' },
];

/** Complete history, newest first, grouped by day, with search and filters. */
export function TransactionHistoryScreen({ navigation, route }: RootScreenProps<'TransactionHistory'>) {
  const { db, user, theme } = useSignedIn();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(route.params?.categoryId ?? null);
  const [source, setSource] = useState<TransactionSource | null>(null);
  const { data, error, loading, reload } = useAsyncData(
    () => transactionRepository.list(db, user.id, { search, categoryId: category ?? undefined, source: source ?? undefined }),
    [db, user.id, search, category, source],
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

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>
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
        <FadeIn style={{ flex: 1 }}>
        <SectionList
          stickySectionHeadersEnabled
          sections={sections}
          keyExtractor={(t) => String(t.id)}
          refreshing={loading}
          onRefresh={reload}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl }}
          ListHeaderComponent={
            data.length ? (
              <AppText variant="small" tone="muted" numeric style={{ marginBottom: spacing.xs }}>
                {data.length} transaction{data.length === 1 ? '' : 's'} · {formatINR(total)}
              </AppText>
            ) : undefined
          }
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
              icon="search"
              title={search || category || source ? 'No matching transactions' : 'No transactions yet'}
              body={search || category || source ? 'Try a different search or filter.' : 'Expenses you add or scan will appear here.'}
              action={search || category || source ? undefined : 'Add expense'}
              onAction={() => navigation.navigate('AddExpense')}
            />
          }
        />
        </FadeIn>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { paddingHorizontal: spacing.lg, paddingBottom: 2 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: spacing.lg, paddingBottom: 6 },
});
