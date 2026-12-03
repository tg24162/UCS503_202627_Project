import { Feather } from '@expo/vector-icons';
import React, { useLayoutEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button, IconButton } from '../../components/Button';
import { Card } from '../../components/Card';
import { ChipGroup } from '../../components/Chips';
import { DateField } from '../../components/DateField';
import { HeroSurface } from '../../components/HeroSurface';
import { EmptyState, ErrorView, FadeIn, LoadingView } from '../../components/Misc';
import { PressableScale } from '../../components/Pressables';
import { Screen } from '../../components/Screen';
import { Sheet } from '../../components/Sheet';
import { TextField } from '../../components/TextField';
import { FREQUENCIES, PAYMENT_METHODS, RECURRING_KINDS, categoryLabel, type PaymentMethod } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import type { RootScreenProps } from '../../navigation/types';
import { recurringRepository } from '../../repositories/recurringRepository';
import { checkSpendingAlerts, syncRecurringReminders } from '../../services/notificationService';
import { recurringService } from '../../services/recurringService';
import { useSignedIn } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { pressScale } from '../../theme/motion';
import { spacing } from '../../theme/theme';
import type { RecurringPayment } from '../../types/models';
import { daysBetween, formatDate, relativeDayLabel, todayKey } from '../../utils/dates';
import { reminderLabel } from '../../services/recurrence';
import { formatINR, paiseToInput, parseAmountToPaise } from '../../utils/money';

export function RecurringListScreen({ navigation }: RootScreenProps<'RecurringList'>) {
  const { db, user, notifyDataChanged, theme } = useSignedIn();
  const { colors } = theme;
  const { data, error, loading, reload } = useAsyncData(() => recurringRepository.list(db, user.id), [db, user.id]);
  const [paying, setPaying] = useState<RecurringPayment | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: () => <IconButton icon="plus" label="Add recurring payment" color={colors.primary} onPress={() => navigation.navigate('RecurringForm')} /> });
  }, [navigation, colors.primary]);

  if (error) return <ErrorView message={error} onRetry={reload} />;
  if (!data) return <LoadingView />;
  const today = todayKey();
  const active = data.filter((r) => r.active);
  const monthlyTotal = active.reduce((s, r) => {
    const factor = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 }[r.frequency];
    return s + Math.round(r.amountPaise * factor);
  }, 0);

  const toggle = async (r: RecurringPayment) => {
    try {
      await recurringRepository.setActive(db, user.id, r.id, !r.active);
      await syncRecurringReminders(db, user.id);
      notifyDataChanged();
    } catch (e) {
      Alert.alert('Error', (e as Error).message);
    }
  };

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      {data.length ? (
        <FadeIn>
          <HeroSurface style={{ marginBottom: spacing.lg, padding: spacing.xl }}>
            <AppText variant="overline" style={{ color: colors.onHeroMuted }}>
              ESTIMATED MONTHLY COMMITMENTS
            </AppText>
            <AppText variant="figure" style={{ color: colors.onHero, marginTop: spacing.sm }}>
              {formatINR(monthlyTotal)}
            </AppText>
            <AppText variant="small" style={{ color: colors.onHeroMuted, marginTop: 2 }}>
              {active.length} active · reminder lead time is set per payment
            </AppText>
          </HeroSurface>
        </FadeIn>
      ) : null}
      {data.map((r, index) => {
        const days = daysBetween(today, r.nextDueDate);
        const due = r.active && days <= 0;
        const soon = r.active && days > 0 && days <= 3;
        const kind = RECURRING_KINDS.find((k) => k.id === r.kind)!;
        return (
          <FadeIn key={r.id} index={index + 1}>
          <Card style={{ marginBottom: spacing.md, opacity: r.active ? 1 : 0.65 }}>
            <PressableScale accessibilityRole="button" accessibilityLabel={`Edit ${r.title}, ${formatINR(r.amountPaise)}`} onPress={() => navigation.navigate('RecurringForm', { id: r.id })} scaleTo={pressScale.row} dimTo={0.7} style={styles.top}>
              <View style={[styles.kindIcon, { backgroundColor: colors.primarySoft }]}>
                <Feather name={kind.icon as keyof typeof Feather.glyphMap} size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1, marginHorizontal: spacing.md }}>
                <AppText variant="bodyStrong">{r.title}</AppText>
                <AppText variant="small" tone="muted">
                  {kind.name} · {FREQUENCIES.find((f) => f.id === r.frequency)!.name} · {categoryLabel(r.categoryId, r.subcategoryId)}
                </AppText>
              </View>
              <AppText variant="money">{formatINR(r.amountPaise)}</AppText>
            </PressableScale>
            <View style={[styles.bottom, { borderTopColor: colors.divider }]}>
              <View style={{ flex: 1 }}>
                <AppText variant="small" style={{ color: !r.active ? colors.textMuted : due ? colors.danger : soon ? colors.warning : colors.textMuted, fontWeight: '600' }}>
                  {!r.active ? 'Paused' : due ? (days === 0 ? 'Due today' : `Overdue since ${formatDate(r.nextDueDate)}`) : `Due ${relativeDayLabel(r.nextDueDate, today)}`}
                </AppText>
                <AppText variant="caption" tone="faint">
                  {r.active ? `Reminder ${reminderLabel(r.reminderDaysBefore).toLowerCase()}` : 'No reminders while paused'}
                  {r.lastPaidDate ? ` · Last paid ${formatDate(r.lastPaidDate)}` : ''}
                </AppText>
              </View>
              <Button title={r.active ? 'Pause' : 'Resume'} kind="ghost" compact onPress={() => toggle(r)} style={{ marginRight: spacing.sm }} />
              {r.active ? <Button title="Mark paid" compact icon="check" onPress={() => setPaying(r)} /> : null}
            </View>
          </Card>
          </FadeIn>
        );
      })}
      {!data.length ? (
        <EmptyState
          icon="repeat"
          title="No recurring payments"
          body="Add rent, EMIs or subscriptions to get reminders before they are due. Nothing is deducted automatically."
          action="Add recurring payment"
          onAction={() => navigation.navigate('RecurringForm')}
        />
      ) : null}
      {paying ? (
        <ConfirmPaymentModal
          payment={paying}
          onClose={() => setPaying(null)}
          onSkip={async () => {
            await recurringService.skipOccurrence(db, user.id, paying.id);
            await syncRecurringReminders(db, user.id);
            notifyDataChanged();
            setPaying(null);
          }}
          onConfirm={async (paidDate, method, amountPaise) => {
            await recurringService.confirmPayment(db, user.id, paying.id, { paidDate, paymentMethod: method, amountPaise });
            await syncRecurringReminders(db, user.id);
            notifyDataChanged();
            haptic.success();
            const alerts = await checkSpendingAlerts(db, user.id);
            setPaying(null);
            if (alerts.length) Alert.alert(alerts[0].title, alerts[0].body);
          }}
        />
      ) : null}
    </Screen>
  );
}

/** Records an actual payment: creates an expense and advances the next due date. */
function ConfirmPaymentModal({
  payment,
  onClose,
  onConfirm,
  onSkip,
}: {
  payment: RecurringPayment;
  onClose: () => void;
  onSkip: () => Promise<void>;
  onConfirm: (date: string, method: PaymentMethod, amountPaise: number) => Promise<void>;
}) {
  const [date, setDate] = useState(todayKey());
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [amount, setAmount] = useState(paiseToInput(payment.amountPaise));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const paise = parseAmountToPaise(amount);
    if (!paise) return setError('Enter a valid amount');
    setBusy(true);
    try {
      await onConfirm(date, method, paise);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose}>
          <AppText variant="h2">Mark {payment.title} as paid</AppText>
          <AppText variant="small" tone="muted" style={{ marginBottom: spacing.lg }}>
            Records an expense and moves the next due date forward. Use this only once the payment has actually been made.
          </AppText>
          <TextField label="Amount paid" prefix="₹" size="large" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} error={error} />
          <DateField label="Paid on" value={date} onChange={setDate} maximumDate={todayKey()} />
          <ChipGroup options={PAYMENT_METHODS} value={method} onChange={setMethod} />
          <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md }}>
            <Button title="Cancel" kind="ghost" onPress={onClose} style={{ flex: 1 }} />
            <Button title="Confirm payment" onPress={submit} loading={busy} style={{ flex: 2 }} />
          </View>
          <Button
            title="Skip this occurrence (no expense)"
            kind="ghost"
            compact
            disabled={busy}
            style={{ marginTop: spacing.sm }}
            onPress={() =>
              Alert.alert('Skip this occurrence?', `Moves the due date forward without recording an expense. Next due after ${formatDate(payment.nextDueDate)}.`, [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Skip',
                  onPress: async () => {
                    setBusy(true);
                    try {
                      await onSkip();
                    } catch (e) {
                      setError((e as Error).message);
                      setBusy(false);
                    }
                  },
                },
              ])
            }
          />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center' },
  kindIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bottom: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.md, paddingTop: spacing.md },
});
