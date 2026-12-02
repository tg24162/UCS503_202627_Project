import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button, IconButton } from '../../components/Button';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chips';
import { DateField } from '../../components/DateField';
import { InfoBanner } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { CATEGORIES, RECURRING_KINDS, type CategoryId, type RecurringKind } from '../../constants/categories';
import { onboardingService, type OnboardingRecurring } from '../../services/onboardingService';
import { requestNotificationPermission, syncRecurringReminders } from '../../services/notificationService';
import { useSignedIn } from '../../state/AppContext';
import { radius, spacing } from '../../theme/theme';
import { addDays, formatDate, todayKey } from '../../utils/dates';
import { formatINR, parseAmountToPaise } from '../../utils/money';

const STEPS = ['Budget', 'Commitments', 'Spending goals', 'Done'];

interface RecurringDraft {
  key: number;
  kind: RecurringKind;
  title: string;
  amount: string;
  nextDueDate: string;
}

export function OnboardingScreen() {
  const { db, user, refreshUser, theme } = useSignedIn();
  const { colors } = theme;
  const [step, setStep] = useState(0);
  const [budget, setBudget] = useState('');
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [hasRecurring, setHasRecurring] = useState<boolean | null>(null);
  const [recurring, setRecurring] = useState<RecurringDraft[]>([]);
  const [recError, setRecError] = useState<string | null>(null);
  const [restricted, setRestricted] = useState<CategoryId[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const budgetPaise = budget.trim() ? parseAmountToPaise(budget) : 0;

  const next = () => {
    if (step === 0) {
      if (budgetPaise === null) return setBudgetError('Enter a valid amount, e.g. 25000');
      setBudgetError(null);
    }
    if (step === 1) {
      for (const r of recurring) {
        if (!r.title.trim()) return setRecError('Give each recurring payment a name');
        const amt = parseAmountToPaise(r.amount);
        if (!amt) return setRecError(`Enter an amount for ${r.title || 'each payment'}`);
      }
      setRecError(null);
    }
    setStep((s) => s + 1);
  };

  const addRecurring = (kind: RecurringKind) =>
    setRecurring((list) => [
      ...list,
      { key: Date.now(), kind, title: RECURRING_KINDS.find((k) => k.id === kind)!.name, amount: '', nextDueDate: addDays(todayKey(), 7) },
    ]);

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const recs: OnboardingRecurring[] = recurring.map((r) => ({
        title: r.title.trim(),
        kind: r.kind,
        amountPaise: parseAmountToPaise(r.amount) ?? 0,
        nextDueDate: r.nextDueDate,
      }));
      await onboardingService.complete(db, user.id, {
        budgetPaise: budgetPaise ?? 0,
        hasRecurring: !!hasRecurring,
        recurring: recs,
        restricted,
        today: todayKey(),
      });
      if (recs.length) {
        await requestNotificationPermission();
        await syncRecurringReminders(db, user.id);
      }
      await refreshUser(); // onboardingCompleted → navigator switches to the dashboard
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen
      edges={['top', 'bottom']}
      footer={
        <View style={styles.footerRow}>
          {step > 0 && step < 3 ? <Button title="Back" kind="ghost" onPress={() => setStep((s) => s - 1)} style={{ flex: 1, marginRight: spacing.md }} /> : null}
          {step < 3 ? (
            <Button title={step === 2 ? 'Review' : 'Continue'} onPress={next} style={{ flex: 2 }} />
          ) : (
            <Button title="Go to my dashboard" icon="arrow-right" onPress={finish} loading={busy} style={{ flex: 1 }} />
          )}
        </View>
      }
    >
      <View style={styles.progress}>
        {STEPS.map((s, i) => (
          <View key={s} style={[styles.dot, { backgroundColor: i <= step ? colors.primary : colors.border, flex: 1 }]} />
        ))}
      </View>
      <AppText variant="overline" tone="primary">
        STEP {step + 1} OF {STEPS.length} · {STEPS[step].toUpperCase()}
      </AppText>

      {step === 0 ? (
        <View>
          <AppText variant="h1" style={styles.q}>
            What is your approximate monthly spending budget?
          </AppText>
          <AppText tone="muted" style={{ marginBottom: spacing.lg }}>
            We use this to track your progress and warn you at 90% and 100%. You can change it any time.
          </AppText>
          <TextField
            label="Monthly budget (INR)"
            prefix="₹"
            value={budget}
            onChangeText={setBudget}
            keyboardType="decimal-pad"
            placeholder="25000"
            error={budgetError}
            hint={budget.trim() ? undefined : 'Leave empty to skip – no budget will be configured.'}
          />
          <View style={styles.chips}>
            {[15000, 25000, 40000, 60000].map((v) => (
              <Chip key={v} label={formatINR(v * 100)} selected={budget === String(v)} onPress={() => setBudget(String(v))} />
            ))}
          </View>
        </View>
      ) : null}

      {step === 1 ? (
        <View>
          <AppText variant="h1" style={styles.q}>
            Do you have recurring payments?
          </AppText>
          <AppText tone="muted" style={{ marginBottom: spacing.lg }}>
            Rent, EMIs or subscriptions. Optional – you can add these later.
          </AppText>
          <View style={styles.chips}>
            <Chip label="Yes, I do" selected={hasRecurring === true} onPress={() => setHasRecurring(true)} />
            <Chip label="Not right now" selected={hasRecurring === false} onPress={() => { setHasRecurring(false); setRecurring([]); }} />
          </View>
          {hasRecurring ? (
            <>
              {recurring.map((r, idx) => (
                <Card key={r.key} style={{ marginBottom: spacing.md }}>
                  <View style={styles.recHead}>
                    <AppText variant="caption" tone="muted">
                      {RECURRING_KINDS.find((k) => k.id === r.kind)!.name.toUpperCase()} · MONTHLY
                    </AppText>
                    <IconButton icon="x" label="Remove" onPress={() => setRecurring((l) => l.filter((x) => x.key !== r.key))} />
                  </View>
                  <TextField label="Name" value={r.title} onChangeText={(v) => setRecurring((l) => l.map((x, i) => (i === idx ? { ...x, title: v } : x)))} />
                  <TextField label="Amount" prefix="₹" keyboardType="decimal-pad" value={r.amount} onChangeText={(v) => setRecurring((l) => l.map((x, i) => (i === idx ? { ...x, amount: v } : x)))} />
                  <DateField label="Next due date" value={r.nextDueDate} quickPicks={false} minimumDate={todayKey()} onChange={(d) => setRecurring((l) => l.map((x, i) => (i === idx ? { ...x, nextDueDate: d } : x)))} />
                </Card>
              ))}
              {recError ? <InfoBanner tone="danger" icon="alert-circle" text={recError} /> : null}
              <AppText variant="caption" tone="muted" style={{ marginBottom: spacing.sm }}>
                ADD A PAYMENT
              </AppText>
              <View style={styles.chips}>
                {RECURRING_KINDS.map((k) => (
                  <Chip key={k.id} label={`+ ${k.name}`} selected={false} onPress={() => addRecurring(k.id)} />
                ))}
              </View>
            </>
          ) : null}
        </View>
      ) : null}

      {step === 2 ? (
        <View>
          <AppText variant="h1" style={styles.q}>
            Are there any categories where you would like to reduce or avoid spending?
          </AppText>
          <AppText tone="muted" style={{ marginBottom: spacing.lg }}>
            Select any that apply. We will highlight spending in these categories – expenses are never blocked.
          </AppText>
          {CATEGORIES.map((c) => {
            const on = restricted.includes(c.id);
            return (
              <Pressable
                key={c.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => setRestricted((r) => (on ? r.filter((x) => x !== c.id) : [...r, c.id]))}
                style={[styles.option, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }]}
              >
                <Feather name={c.icon as keyof typeof Feather.glyphMap} size={18} color={colors.category[c.id]} style={{ width: 28 }} />
                <AppText style={{ flex: 1 }}>{c.name}</AppText>
                <Feather name={on ? 'check-circle' : 'circle'} size={20} color={on ? colors.primary : colors.textFaint} />
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {step === 3 ? (
        <View>
          <View style={[styles.doneIcon, { backgroundColor: colors.primarySoft }]}>
            <Feather name="check" size={30} color={colors.primary} />
          </View>
          <AppText variant="h1" style={[styles.q, { textAlign: 'center' }]}>
            You're all set, {user.username}
          </AppText>
          <Card style={{ marginTop: spacing.lg }}>
            <Summary label="Monthly budget" value={budgetPaise ? formatINR(budgetPaise) : 'Not set'} />
            <Summary
              label="Recurring payments"
              value={recurring.length ? recurring.map((r) => `${r.title} (${formatDate(r.nextDueDate)})`).join(', ') : 'None added'}
            />
            <Summary
              label="Reduce spending on"
              value={restricted.length ? restricted.map((r) => CATEGORIES.find((c) => c.id === r)!.name).join(', ') : 'No categories'}
            />
          </Card>
          {error ? <View style={{ marginTop: spacing.md }}><InfoBanner tone="danger" icon="alert-circle" text={error} /></View> : null}
        </View>
      ) : null}
    </Screen>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ paddingVertical: spacing.sm }}>
      <AppText variant="caption" tone="muted">
        {label.toUpperCase()}
      </AppText>
      <AppText variant="bodyStrong">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6, marginBottom: spacing.lg, marginTop: spacing.sm },
  dot: { height: 4, borderRadius: 2 },
  q: { marginTop: spacing.sm, marginBottom: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  recHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  option: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  doneIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: spacing.xl },
  footerRow: { flexDirection: 'row' },
});
