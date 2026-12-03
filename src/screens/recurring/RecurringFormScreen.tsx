import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button, IconButton } from '../../components/Button';
import { CategoryPicker } from '../../components/CategoryPicker';
import { ChipGroup } from '../../components/Chips';
import { DateField } from '../../components/DateField';
import { InfoBanner, LoadingView } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import {
  FREQUENCIES,
  RECURRING_DEFAULT_CATEGORY,
  RECURRING_KINDS,
  requiresSubcategory,
  type Frequency,
  type RecurringKind,
} from '../../constants/categories';
import type { RootScreenProps } from '../../navigation/types';
import { recurringRepository } from '../../repositories/recurringRepository';
import { requestNotificationPermission, syncRecurringReminders } from '../../services/notificationService';
import { firstDueOnOrAfter } from '../../services/recurrence';
import { recurringService } from '../../services/recurringService';
import { useSignedIn } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { spacing } from '../../theme/theme';
import { todayKey } from '../../utils/dates';
import { paiseToInput, parseAmountToPaise } from '../../utils/money';

export function RecurringFormScreen({ navigation, route }: RootScreenProps<'RecurringForm'>) {
  const editId = route.params?.id ?? null;
  const { db, user, notifyDataChanged } = useSignedIn();
  const [loading, setLoading] = useState(editId !== null);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<RecurringKind>('subscription');
  const [frequency, setFrequency] = useState<Frequency>('monthly');
  const [categoryId, setCategoryId] = useState<string>(RECURRING_DEFAULT_CATEGORY.subscription.categoryId);
  const [subcategoryId, setSubcategoryId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(todayKey());
  const [nextDueChosen, setNextDue] = useState(todayKey());
  const [nextDueTouched, setNextDueTouched] = useState(false);
  // Until the user picks a date it follows the start date and frequency.
  const nextDue = nextDueTouched ? nextDueChosen : firstDueOnOrAfter(startDate, frequency, todayKey());
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const remove = () =>
    Alert.alert('Delete recurring payment?', 'Reminders stop. Expenses already recorded for it are kept in your history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await recurringService.remove(db, user.id, editId!);
            await syncRecurringReminders(db, user.id);
            notifyDataChanged();
            navigation.goBack();
          } catch (e) {
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: editId ? 'Edit recurring payment' : 'Add recurring payment',
      headerRight: editId ? () => <IconButton icon="trash-2" label="Delete recurring payment" onPress={remove} /> : undefined,
    });
  });

  useEffect(() => {
    if (editId === null) return;
    recurringRepository
      .getById(db, user.id, editId)
      .then((r) => {
        if (!r) return navigation.goBack();
        setTitle(r.title);
        setAmount(paiseToInput(r.amountPaise));
        setKind(r.kind);
        setFrequency(r.frequency);
        setCategoryId(r.categoryId);
        setSubcategoryId(r.subcategoryId);
        setStartDate(r.startDate);
        setNextDue(r.nextDueDate);
        setNextDueTouched(true);
        setActive(r.active);
      })
      .catch((e) => Alert.alert('Error', (e as Error).message))
      .finally(() => setLoading(false));
  }, [db, editId, navigation, user.id]);

  const onKind = (k: RecurringKind) => {
    setKind(k);
    if (!editId) {
      setCategoryId(RECURRING_DEFAULT_CATEGORY[k].categoryId);
      setSubcategoryId(RECURRING_DEFAULT_CATEGORY[k].subcategoryId);
      if (!title.trim() || RECURRING_KINDS.some((x) => x.name === title)) setTitle(RECURRING_KINDS.find((x) => x.id === k)!.name);
    }
  };

  const save = async () => {
    const e: Record<string, string> = {};
    const paise = parseAmountToPaise(amount);
    if (!title.trim()) e.title = 'Enter a title or recipient';
    if (!paise) e.amount = 'Enter an amount greater than zero';
    if (requiresSubcategory(categoryId) && !subcategoryId) e.category = 'Choose a subcategory';
    if (nextDue < startDate) e.nextDue = 'Next due date cannot be before the start date';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await recurringService.save(db, user.id, editId, {
        title, amountPaise: paise!, kind, frequency, categoryId, subcategoryId, startDate, nextDueDate: nextDue, active,
      });
      await requestNotificationPermission();
      await syncRecurringReminders(db, user.id);
      notifyDataChanged();
      haptic.success();
      if (editId) navigation.goBack();
      else navigation.replace('RecurringList');
    } catch (err) {
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingView />;

  return (
    <Screen footer={<Button title={editId ? 'Save changes' : 'Add recurring payment'} icon="check" onPress={save} loading={busy} />}>
      <InfoBanner tone="info" icon="bell" text="You will get a reminder one day before the due date. Nothing is paid or recorded automatically – mark it as paid when it happens." />
      <AppText variant="overline" tone="muted" style={{ marginBottom: spacing.sm }}>
        TYPE
      </AppText>
      <ChipGroup options={RECURRING_KINDS} value={kind} onChange={onKind} />
      <View style={{ height: spacing.sm }} />
      <TextField label="Title / recipient" value={title} onChangeText={setTitle} placeholder="e.g. House rent, Car EMI, Netflix" error={errors.title} />
      <TextField label="Amount" prefix="₹" size="large" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} error={errors.amount} />
      <AppText variant="overline" tone="muted" style={{ marginBottom: spacing.sm }}>
        REPEATS
      </AppText>
      <ChipGroup options={FREQUENCIES} value={frequency} onChange={setFrequency} />
      <View style={{ height: spacing.sm }} />
      <DateField label="Start date" value={startDate} onChange={setStartDate} quickPicks={false} />
      <DateField
        label="Next due date"
        value={nextDue}
        onChange={(d) => {
          setNextDueTouched(true);
          setNextDue(d);
        }}
        minimumDate={startDate}
        quickPicks={false}
        error={errors.nextDue}
      />
      <AppText variant="overline" tone="muted" style={{ marginBottom: spacing.sm }}>
        EXPENSE CATEGORY WHEN PAID
      </AppText>
      <CategoryPicker
        categoryId={categoryId}
        subcategoryId={subcategoryId}
        error={errors.category}
        onChange={(c, s) => {
          setCategoryId(c);
          setSubcategoryId(s);
        }}
      />
      {editId ? (
        <View style={{ marginTop: spacing.md }}>
          <ChipGroup
            options={[{ id: 'on', name: 'Active' }, { id: 'off', name: 'Paused' }]}
            value={active ? 'on' : 'off'}
            onChange={(v) => setActive(v === 'on')}
          />
        </View>
      ) : null}
    </Screen>
  );
}
