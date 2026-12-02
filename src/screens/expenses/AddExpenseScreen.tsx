import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button, IconButton } from '../../components/Button';
import { CategoryPicker } from '../../components/CategoryPicker';
import { ChipGroup } from '../../components/Chips';
import { DateField } from '../../components/DateField';
import { InfoBanner, LoadingView } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { PAYMENT_METHODS, categoryName, requiresSubcategory, type PaymentMethod } from '../../constants/categories';
import type { RootScreenProps } from '../../navigation/types';
import { categoryPreferenceRepository } from '../../repositories/budgetRepository';
import { mappingRepository } from '../../repositories/mappingRepository';
import { transactionRepository } from '../../repositories/transactionRepository';
import { categorizeTitle, mappingKey } from '../../services/categorization/categorizer';
import { checkBudgetAlerts } from '../../services/notificationService';
import { deleteImage } from '../../services/receiptImageStore';
import { useSignedIn } from '../../state/AppContext';
import { spacing } from '../../theme/theme';
import type { MerchantMapping, TransactionSource } from '../../types/models';
import { isValidDateKey, todayKey } from '../../utils/dates';
import { formatINR, paiseToInput, parseAmountToPaise } from '../../utils/money';

/** Add a manual expense, or edit any existing transaction (route param `id`). */
export function AddExpenseScreen({ navigation, route }: RootScreenProps<'AddExpense'>) {
  const editId = route.params?.id;
  const { db, user, notifyDataChanged } = useSignedIn();
  const [loading, setLoading] = useState(!!editId);
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subcategoryId, setSubcategoryId] = useState<string | null>(null);
  const [date, setDate] = useState(todayKey());
  const [method, setMethod] = useState<PaymentMethod>('upi');
  const [description, setDescription] = useState('');
  const [source, setSource] = useState<TransactionSource>('manual');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [suggested, setSuggested] = useState(false);
  const userPickedCategory = useRef(false);
  const mappings = useRef<MerchantMapping[]>([]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: editId ? 'Edit transaction' : 'Add expense',
      headerRight: editId ? () => <IconButton icon="trash-2" label="Delete transaction" onPress={confirmDelete} /> : undefined,
    });
  });

  useEffect(() => {
    mappingRepository.listAll(db, user.id).then((m) => (mappings.current = m)).catch((e) => console.warn(e));
    if (!editId) return;
    transactionRepository
      .getById(db, user.id, editId)
      .then((t) => {
        if (!t) {
          Alert.alert('Not found', 'This transaction no longer exists.');
          navigation.goBack();
          return;
        }
        setAmount(paiseToInput(t.amountPaise));
        setTitle(t.title);
        setCategoryId(t.categoryId);
        setSubcategoryId(t.subcategoryId);
        setDate(t.date);
        setMethod(t.paymentMethod);
        setDescription(t.description ?? '');
        setSource(t.source);
        userPickedCategory.current = true;
      })
      .catch((e) => Alert.alert('Error', (e as Error).message))
      .finally(() => setLoading(false));
  }, [db, editId, navigation, user.id]);

  // Suggest a category from the title (learned mappings first, then keyword rules).
  useEffect(() => {
    if (userPickedCategory.current || title.trim().length < 3) return;
    const s = categorizeTitle(title, mappings.current);
    if (s) {
      setCategoryId(s.categoryId);
      setSubcategoryId(s.subcategoryId);
      setSuggested(true);
    }
  }, [title]);

  const confirmDelete = () => {
    if (!editId) return;
    Alert.alert('Delete transaction?', 'This permanently removes the transaction and updates your totals.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            deleteImage(await transactionRepository.delete(db, user.id, editId));
            notifyDataChanged();
            navigation.goBack();
          } catch (e) {
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);
  };

  const save = async () => {
    const e: Record<string, string> = {};
    const paise = parseAmountToPaise(amount);
    if (!amount.trim()) e.amount = 'Enter the amount';
    else if (paise === null) e.amount = 'Enter a valid amount (up to 2 decimals)';
    else if (paise <= 0) e.amount = 'Amount must be greater than zero';
    if (!title.trim()) e.title = 'Enter a title or merchant name';
    if (!categoryId) e.category = 'Choose a category';
    else if (requiresSubcategory(categoryId) && !subcategoryId) e.category = `Choose a ${categoryName(categoryId)} subcategory`;
    if (!isValidDateKey(date)) e.date = 'Choose a valid date';
    else if (date > todayKey()) e.date = 'Expenses cannot be in the future';
    setErrors(e);
    if (Object.keys(e).length) return;

    setBusy(true);
    try {
      const input = {
        title,
        amountPaise: paise!,
        categoryId: categoryId!,
        subcategoryId,
        date,
        paymentMethod: method,
        description,
        source,
      };
      if (editId) await transactionRepository.update(db, user.id, editId, input);
      else await transactionRepository.create(db, user.id, input);
      // Learn the title → category choice for future suggestions and receipt scans.
      await mappingRepository.upsert(db, user.id, mappingKey(title), categoryId!, subcategoryId);
      notifyDataChanged();
      const alerts = await checkBudgetAlerts(db, user.id);
      const restricted = (await categoryPreferenceRepository.list(db, user.id)).some((p) => p.categoryId === categoryId);
      navigation.goBack();
      if (alerts.length) {
        Alert.alert(alerts[0].title, alerts[0].body);
      } else if (restricted && !editId) {
        Alert.alert(
          'Spending goal reminder',
          `You chose to reduce spending on ${categoryName(categoryId!)}. This ${formatINR(paise!)} expense has been saved; see Analytics for your progress.`,
        );
      }
    } catch (err) {
      Alert.alert('Could not save', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingView />;

  return (
    <Screen footer={<Button title={editId ? 'Save changes' : 'Save expense'} icon="check" onPress={save} loading={busy} />}>
      {source !== 'manual' && editId ? (
        <InfoBanner tone="info" icon="info" text={`This transaction was created from ${source === 'ocr' ? 'a scanned receipt' : source === 'recurring' ? 'a recurring payment' : 'sample data'}. Item details are kept.`} />
      ) : null}
      <TextField
        label="Amount"
        prefix="₹"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        placeholder="0"
        error={errors.amount}
        style={{ fontSize: 24, fontWeight: '700' }}
        autoFocus={!editId}
      />
      <TextField label="Title or merchant" icon="shopping-bag" value={title} onChangeText={setTitle} placeholder="e.g. Swiggy, DMart, Electricity bill" error={errors.title} />
      <AppText variant="caption" tone="muted" style={{ marginBottom: 6 }}>
        CATEGORY {suggested && !userPickedCategory.current ? '· SUGGESTED FROM TITLE' : ''}
      </AppText>
      <CategoryPicker
        categoryId={categoryId}
        subcategoryId={subcategoryId}
        error={errors.category}
        onChange={(c, s) => {
          userPickedCategory.current = true;
          setSuggested(false);
          setCategoryId(c);
          setSubcategoryId(s);
        }}
      />
      <View style={{ height: spacing.md }} />
      <DateField label="Date" value={date} onChange={setDate} maximumDate={todayKey()} error={errors.date} />
      <AppText variant="caption" tone="muted" style={{ marginBottom: 6 }}>
        PAYMENT METHOD
      </AppText>
      <ChipGroup options={PAYMENT_METHODS} value={method} onChange={setMethod} />
      <AppText variant="caption" tone="faint" style={{ marginBottom: spacing.md }}>
        For your records only – no payment is made from the app.
      </AppText>
      <TextField label="Description (optional)" value={description} onChangeText={setDescription} multiline placeholder="Notes" style={{ minHeight: 60, textAlignVertical: 'top' }} />
    </Screen>
  );
}
