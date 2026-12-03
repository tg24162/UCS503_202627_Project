import React from 'react';
import { Alert, Image, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { CategoryIcon, ErrorView, FadeIn, LoadingView, SourceBadge } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { categoryLabel, paymentMethodName } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import type { RootScreenProps } from '../../navigation/types';
import { transactionRepository } from '../../repositories/transactionRepository';
import { deleteImage } from '../../services/receiptImageStore';
import { useSignedIn } from '../../state/AppContext';
import { radius, spacing } from '../../theme/theme';
import { formatDate, formatTimestamp } from '../../utils/dates';
import { formatINR } from '../../utils/money';

export function TransactionDetailScreen({ route, navigation }: RootScreenProps<'TransactionDetail'>) {
  const { db, user, notifyDataChanged, theme } = useSignedIn();
  const { data, error, reload } = useAsyncData(
    async () => ({ t: await transactionRepository.getById(db, user.id, route.params.id) }),
    [db, user.id, route.params.id],
  );

  if (error) return <ErrorView message={error} onRetry={reload} />;
  if (!data) return <LoadingView />;
  const t = data.t;
  if (!t) return <ErrorView message="This transaction no longer exists." />;

  const remove = () =>
    Alert.alert('Delete transaction?', 'This permanently removes the transaction and updates your totals.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            deleteImage(await transactionRepository.delete(db, user.id, t.id));
            notifyDataChanged();
            navigation.goBack();
          } catch (e) {
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  const sourceText = { manual: 'Entered manually', ocr: 'Scanned receipt (OCR)', recurring: 'Confirmed recurring payment', sample: 'Sample demo data' }[t.source];

  return (
    <Screen
      footer={
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <Button title="Delete" kind="danger" icon="trash-2" onPress={remove} style={{ flex: 1 }} />
          <Button title="Edit" icon="edit-2" onPress={() => navigation.navigate('AddExpense', { id: t.id })} style={{ flex: 2 }} />
        </View>
      }
    >
      <FadeIn style={{ alignItems: 'center', marginBottom: spacing.xl, marginTop: spacing.sm }}>
        <CategoryIcon categoryId={t.categoryId} size={56} />
        <AppText variant="h2" style={{ marginTop: spacing.md, textAlign: 'center' }}>
          {t.title}
        </AppText>
        <AppText variant="display" style={{ marginTop: 4 }}>
          {formatINR(t.amountPaise)}
        </AppText>
        <SourceBadge source={t.source} />
      </FadeIn>
      <FadeIn index={1}>
      <Card>
        <Row label="Category" value={categoryLabel(t.categoryId, t.subcategoryId)} />
        <Row label="Date" value={`${formatDate(t.date)}${t.time ? ` · ${t.time}` : ''}`} />
        <Row label="Payment method" value={paymentMethodName(t.paymentMethod)} />
        <Row label="Source" value={sourceText} />
        {t.description ? <Row label="Description" value={t.description} /> : null}
        <Row label="Recorded" value={formatTimestamp(t.createdAt)} last />
      </Card>
      </FadeIn>
      {t.items.length ? (
        <>
          <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.md }}>
            Items ({t.items.length})
          </AppText>
          <Card style={{ paddingVertical: spacing.sm }}>
            {t.items.map((it, i) => (
              <View key={it.id ?? i} style={[styles.item, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.divider }]}>
                <View style={{ flex: 1, marginRight: spacing.md }}>
                  <AppText>{it.name}</AppText>
                  <AppText variant="small" tone="muted">
                    {categoryLabel(it.categoryId, it.subcategoryId)}
                    {it.quantity ? ` · Qty ${it.quantity}` : ''}
                    {it.userCorrected ? ' · corrected' : ''}
                  </AppText>
                </View>
                <AppText variant="money">{formatINR(it.amountPaise)}</AppText>
              </View>
            ))}
          </Card>
          {t.subtotalPaise || t.taxPaise || t.discountPaise || t.chargesPaise ? (
            <Card style={{ marginTop: spacing.md }}>
              {t.subtotalPaise ? <Row label="Subtotal" value={formatINR(t.subtotalPaise)} /> : null}
              {t.taxPaise ? <Row label="Taxes" value={formatINR(t.taxPaise)} /> : null}
              {t.chargesPaise ? <Row label="Charges (service / delivery / packing)" value={formatINR(t.chargesPaise)} /> : null}
              {t.discountPaise ? <Row label="Discount" value={`- ${formatINR(t.discountPaise)}`} /> : null}
              <Row label="Total paid" value={formatINR(t.amountPaise)} last />
            </Card>
          ) : null}
        </>
      ) : null}
      {t.receiptImageUri ? (
        <>
          <AppText variant="h3" style={{ marginTop: spacing.xl, marginBottom: spacing.md }}>
            Receipt photo
          </AppText>
          <Image
            source={{ uri: t.receiptImageUri }}
            style={[styles.photo, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
            resizeMode="contain"
            accessibilityLabel="Saved receipt photo"
          />
        </>
      ) : null}
    </Screen>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const { colors } = useSignedIn().theme;
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider }]}>
      <AppText tone="muted">{label}</AppText>
      <AppText style={{ flex: 1, textAlign: 'right', marginLeft: spacing.lg }}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', paddingVertical: spacing.md },
  item: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md },
  photo: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
});
