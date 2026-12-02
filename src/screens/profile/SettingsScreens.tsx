import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chips';
import { InfoBanner, LoadingView } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { CATEGORIES, type CategoryId } from '../../constants/categories';
import type { RootScreenProps } from '../../navigation/types';
import { budgetRepository, categoryPreferenceRepository } from '../../repositories/budgetRepository';
import { transactionRepository } from '../../repositories/transactionRepository';
import { AuthError, authService } from '../../services/authService';
import { cancelAllScheduled, checkBudgetAlerts } from '../../services/notificationService';
import { deleteImage } from '../../services/receiptImageStore';
import { useSignedIn } from '../../state/AppContext';
import { radius, spacing } from '../../theme/theme';
import { monthKeyOf, todayKey } from '../../utils/dates';
import { formatINR, paiseToInput, parseAmountToPaise } from '../../utils/money';

export function BudgetScreen({ navigation }: RootScreenProps<'Budget'>) {
  const { db, user, notifyDataChanged } = useSignedIn();
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    budgetRepository
      .getForMonth(db, user.id, monthKeyOf(todayKey()))
      .then((p) => setValue(p ? paiseToInput(p) : ''))
      .catch((e) => setError((e as Error).message));
  }, [db, user.id]);
  if (value === null) return <LoadingView />;
  const save = async () => {
    const paise = value.trim() ? parseAmountToPaise(value) : 0;
    if (paise === null) return setError('Enter a valid amount');
    setBusy(true);
    try {
      await budgetRepository.setBudget(db, user.id, monthKeyOf(todayKey()), paise);
      notifyDataChanged();
      const alerts = await checkBudgetAlerts(db, user.id);
      navigation.goBack();
      if (alerts.length) Alert.alert(alerts[0].title, alerts[0].body);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Save budget" icon="check" onPress={save} loading={busy} />}>
      <AppText tone="muted" style={{ marginBottom: spacing.lg }}>
        Your monthly spending limit. It applies to the current month and every month after, until you change it. Set 0 or leave empty to turn the budget off.
      </AppText>
      <TextField label="Monthly budget" prefix="₹" keyboardType="decimal-pad" value={value} onChangeText={setValue} error={error} autoFocus style={{ fontSize: 22, fontWeight: '700' }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {[15000, 25000, 40000, 60000, 100000].map((v) => (
          <Chip key={v} label={formatINR(v * 100)} selected={value === String(v)} onPress={() => setValue(String(v))} />
        ))}
      </View>
    </Screen>
  );
}

/** Categories the user wants to reduce, with optional monthly targets. */
export function CategoryPreferencesScreen({ navigation }: RootScreenProps<'CategoryPreferences'>) {
  const { db, user, notifyDataChanged, theme } = useSignedIn();
  const { colors } = theme;
  const [selected, setSelected] = useState<Record<string, string> | null>(null); // categoryId -> target text
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    categoryPreferenceRepository
      .list(db, user.id)
      .then((list) => setSelected(Object.fromEntries(list.map((p) => [p.categoryId, paiseToInput(p.monthlyTargetPaise)]))))
      .catch((e) => setError((e as Error).message));
  }, [db, user.id]);
  if (!selected) return <LoadingView />;

  const save = async () => {
    const prefs = [];
    for (const [categoryId, txt] of Object.entries(selected)) {
      const target = txt.trim() ? parseAmountToPaise(txt) : null;
      if (txt.trim() && target === null) return setError(`Enter a valid target for ${CATEGORIES.find((c) => c.id === categoryId)!.name}`);
      prefs.push({ categoryId: categoryId as CategoryId, monthlyTargetPaise: target });
    }
    setBusy(true);
    try {
      await categoryPreferenceRepository.replaceAll(db, user.id, prefs);
      notifyDataChanged();
      navigation.goBack();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title="Save spending goals" icon="check" onPress={save} loading={busy} />}>
      <AppText tone="muted" style={{ marginBottom: spacing.lg }}>
        Select categories you want to reduce or avoid. Add an optional monthly target to measure potential savings. Expenses are never blocked.
      </AppText>
      {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}
      {CATEGORIES.map((c) => {
        const on = c.id in selected;
        return (
          <View key={c.id} style={[styles.prefRow, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }]}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() =>
                setSelected((s) => {
                  const next = { ...s! };
                  if (on) delete next[c.id];
                  else next[c.id] = '';
                  return next;
                })
              }
              style={styles.prefHead}
            >
              <Feather name={c.icon as keyof typeof Feather.glyphMap} size={18} color={colors.category[c.id]} style={{ width: 28 }} />
              <AppText style={{ flex: 1 }}>{c.name}</AppText>
              <Feather name={on ? 'check-circle' : 'circle'} size={20} color={on ? colors.primary : colors.textFaint} />
            </Pressable>
            {on ? (
              <View style={{ marginTop: spacing.sm, marginBottom: -spacing.sm }}>
                <TextField
                  label="Monthly target (optional)"
                  prefix="₹"
                  keyboardType="decimal-pad"
                  value={selected[c.id]}
                  onChangeText={(v) => setSelected((s) => ({ ...s!, [c.id]: v }))}
                  placeholder="e.g. 3000"
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </Screen>
  );
}

export function ChangeUsernameScreen({ navigation }: RootScreenProps<'ChangeUsername'>) {
  const { db, user, refreshUser } = useSignedIn();
  const [name, setName] = useState(user.username);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await authService.changeUsername(db, user.id, name);
      await refreshUser();
      navigation.goBack();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Save username" icon="check" onPress={save} loading={busy} />}>
      <TextField label="Username" icon="user" value={name} onChangeText={setName} autoCapitalize="none" autoCorrect={false} error={error} hint="You will use this to log in." />
    </Screen>
  );
}

export function ChangePasswordScreen({ navigation }: RootScreenProps<'ChangePassword'>) {
  const { db, user } = useSignedIn();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      await authService.changePassword(db, user.id, f.current, f.next, f.confirm);
      navigation.goBack();
      Alert.alert('Password changed', 'Use your new password next time you log in.');
    } catch (e) {
      setErrors({ [e instanceof AuthError ? e.field ?? 'form' : 'form']: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Change password" icon="check" onPress={save} loading={busy} />}>
      {errors.form ? <InfoBanner tone="danger" icon="alert-circle" text={errors.form} /> : null}
      <TextField label="Current password" icon="lock" secureToggle autoCapitalize="none" value={f.current} onChangeText={(v) => setF({ ...f, current: v })} error={errors.current} />
      <TextField label="New password" icon="lock" secureToggle autoCapitalize="none" value={f.next} onChangeText={(v) => setF({ ...f, next: v })} error={errors.newPassword} hint="At least 8 characters with letters and numbers" />
      <TextField label="Confirm new password" icon="lock" secureToggle autoCapitalize="none" value={f.confirm} onChangeText={(v) => setF({ ...f, confirm: v })} error={errors.confirmPassword} />
    </Screen>
  );
}

export function DeleteAccountScreen() {
  const { db, user, signOut, theme } = useSignedIn();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = confirm.trim().toUpperCase() === 'DELETE' && password.length > 0;
  const remove = () =>
    Alert.alert('Delete permanently?', 'Your account, transactions, budgets and recurring payments will be erased from this device. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete everything',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          setError(null);
          try {
            const photos = await transactionRepository.receiptImageUris(db, user.id);
            await authService.deleteAccount(db, user.id, password);
            photos.forEach(deleteImage);
            await cancelAllScheduled();
            await signOut();
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        },
      },
    ]);
  return (
    <Screen footer={<Button title="Delete account & data" kind="danger" icon="trash-2" onPress={remove} disabled={!ready} loading={busy} />}>
      <View style={[styles.warn, { backgroundColor: theme.colors.dangerSoft }]}>
        <Feather name="alert-triangle" size={22} color={theme.colors.danger} />
        <AppText style={{ color: theme.colors.danger, marginLeft: spacing.md, flex: 1 }}>
          This permanently erases {user.username}'s account and all financial records stored on this device.
        </AppText>
      </View>
      {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}
      <TextField label="Your password" icon="lock" secureToggle autoCapitalize="none" value={password} onChangeText={setPassword} />
      <TextField label='Type "DELETE" to confirm' autoCapitalize="characters" value={confirm} onChangeText={setConfirm} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  prefRow: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  prefHead: { flexDirection: 'row', alignItems: 'center' },
  warn: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, padding: spacing.lg, marginBottom: spacing.lg },
});
