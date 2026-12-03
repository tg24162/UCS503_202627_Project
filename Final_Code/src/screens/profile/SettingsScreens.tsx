import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chips';
import { CategoryIcon, InfoBanner, LoadingView } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { SelectRow } from '../../components/SelectRow';
import { TextField } from '../../components/TextField';
import { CATEGORIES, type CategoryId } from '../../constants/categories';
import { MAX_THRESHOLD_PAISE } from '../../constants/categoryThresholds';
import type { RootScreenProps } from '../../navigation/types';
import { budgetRepository, categoryPreferenceRepository } from '../../repositories/budgetRepository';
import { thresholdRepository, type CategoryThreshold } from '../../repositories/thresholdRepository';
import { transactionRepository } from '../../repositories/transactionRepository';
import { AuthError, authService } from '../../services/authService';
import { cancelAllScheduled, checkCategoryThresholdAlerts, checkSpendingAlerts } from '../../services/notificationService';
import { deleteImage } from '../../services/receiptImageStore';
import { useSignedIn } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { elevation, radius, spacing } from '../../theme/theme';
import { monthKeyOf, todayKey } from '../../utils/dates';
import { formatINR, paiseToInput, parseAmountToPaise, type Paise } from '../../utils/money';
import { DISPLAY_NAME_MAX } from '../../utils/validation';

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
      haptic.success();
      const alerts = await checkSpendingAlerts(db, user.id);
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
      <TextField label="Monthly budget" prefix="₹" size="large" keyboardType="decimal-pad" value={value} onChangeText={setValue} error={error} autoFocus placeholder="0" />
      <AppText variant="overline" tone="faint" style={{ marginBottom: spacing.sm }}>
        Quick picks
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {[15000, 25000, 40000, 60000, 100000].map((v) => (
          <Chip key={v} label={formatINR(v * 100)} selected={value === String(v)} onPress={() => setValue(String(v))} />
        ))}
      </View>
    </Screen>
  );
}

/**
 * Categories the user wants to reduce ("spending goals"). Each goal category warns once
 * a month when its spending passes the category's alert threshold.
 */
export function CategoryPreferencesScreen({ navigation }: RootScreenProps<'CategoryPreferences'>) {
  const { db, user, notifyDataChanged, dataVersion } = useSignedIn();
  const [selected, setSelected] = useState<Map<CategoryId, Paise | null> | null>(null); // goal -> legacy target (kept)
  const [thresholds, setThresholds] = useState<CategoryThreshold[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([categoryPreferenceRepository.list(db, user.id), thresholdRepository.list(db, user.id)])
      .then(([list, t]) => {
        setSelected((cur) => cur ?? new Map(list.map((p) => [p.categoryId, p.monthlyTargetPaise])));
        setThresholds(t);
      })
      .catch((e) => setError((e as Error).message));
  }, [db, user.id, dataVersion]);
  if (!selected) return <LoadingView />;

  const save = async () => {
    setBusy(true);
    try {
      await categoryPreferenceRepository.replaceAll(db, user.id, [...selected].map(([categoryId, monthlyTargetPaise]) => ({ categoryId, monthlyTargetPaise })));
      // Record crossings caused by this change without notifying; Home shows them.
      await checkCategoryThresholdAlerts(db, user.id, { silent: true });
      notifyDataChanged();
      haptic.success();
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
        Select categories you want to reduce. You get one warning per month when spending in a selected category goes above its alert threshold. Expenses are never blocked.
      </AppText>
      {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}
      {CATEGORIES.map((c) => {
        const on = selected.has(c.id);
        const t = thresholds.find((x) => x.categoryId === c.id);
        return (
          <SelectRow
            key={c.id}
            title={c.name}
            categoryId={c.id}
            subtitle={on && t ? `Warn above ${formatINR(t.thresholdPaise)} a month${t.isCustom ? ' (custom)' : ''}` : undefined}
            selected={on}
            onToggle={() =>
              setSelected((s) => {
                const next = new Map(s!);
                if (on) next.delete(c.id);
                else next.set(c.id, null);
                return next;
              })
            }
          />
        );
      })}
      <Button title="Edit alert thresholds" kind="secondary" icon="sliders" onPress={() => navigation.navigate('CategoryThresholds')} style={{ marginTop: spacing.md }} />
    </Screen>
  );
}

/**
 * Monthly alert threshold per category. A warning is raised only for spending-goal
 * categories, once per month, when that month's spending goes ABOVE the threshold.
 */
export function CategoryThresholdsScreen({ navigation }: RootScreenProps<'CategoryThresholds'>) {
  const { db, user, notifyDataChanged, theme } = useSignedIn();
  const { colors } = theme;
  const [list, setList] = useState<CategoryThreshold[] | null>(null);
  const [goals, setGoals] = useState<Set<CategoryId>>(new Set());
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = React.useCallback(async () => {
    const [t, prefs] = await Promise.all([thresholdRepository.list(db, user.id), categoryPreferenceRepository.list(db, user.id)]);
    setList(t);
    setGoals(new Set(prefs.map((p) => p.categoryId)));
    setTexts(Object.fromEntries(t.map((x) => [x.categoryId, paiseToInput(x.thresholdPaise)])));
    setErrors({});
  }, [db, user.id]);
  useEffect(() => {
    // Loads from SQLite; state is only set after the query resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch((e) => setError((e as Error).message));
  }, [load]);
  if (!list) return <LoadingView />;

  const save = async () => {
    const next: Record<string, string> = {};
    const values = new Map<CategoryId, Paise>();
    for (const t of list) {
      const v = parseAmountToPaise(texts[t.categoryId] ?? '');
      if (v === null || v <= 0) next[t.categoryId] = 'Enter an amount greater than ₹0';
      else if (v > MAX_THRESHOLD_PAISE) next[t.categoryId] = 'That amount is too large';
      else values.set(t.categoryId, v);
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await db.transaction(async () => {
        for (const t of list) {
          const v = values.get(t.categoryId)!;
          if (v !== t.thresholdPaise) await thresholdRepository.set(db, user.id, t.categoryId, v);
        }
      });
      await checkCategoryThresholdAlerts(db, user.id, { silent: true });
      notifyDataChanged();
      haptic.success();
      navigation.goBack();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restoreAll = () =>
    Alert.alert('Restore default thresholds?', 'Every category goes back to its default monthly alert amount.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore',
        onPress: async () => {
          try {
            await thresholdRepository.restoreDefaults(db, user.id);
            await checkCategoryThresholdAlerts(db, user.id, { silent: true });
            notifyDataChanged();
            await load();
          } catch (e) {
            setError((e as Error).message);
          }
        },
      },
    ]);

  return (
    <Screen footer={<Button title="Save thresholds" icon="check" onPress={save} loading={busy} />}>
      <AppText tone="muted" style={{ marginBottom: spacing.md }}>
        These are monthly alert amounts, not budgets. When spending in one of your spending-goal categories goes above its amount in a calendar month, you get one warning for that month. Other categories never warn.
      </AppText>
      {error ? <InfoBanner tone="danger" icon="alert-circle" text={error} /> : null}
      {list.map((t) => {
        const c = CATEGORIES.find((x) => x.id === t.categoryId)!;
        const typed = parseAmountToPaise(texts[t.categoryId] ?? '');
        const custom = typed !== null ? typed !== t.defaultPaise : t.isCustom;
        const goal = goals.has(t.categoryId);
        return (
          <View key={t.categoryId} style={[styles.prefRow, elevation(theme, 1), { borderColor: theme.dark ? colors.border : 'transparent', backgroundColor: colors.surface }]}>
            <View style={[styles.prefHead, { marginBottom: spacing.md }]}>
              <CategoryIcon categoryId={c.id} size={34} />
              <AppText variant="bodyStrong" style={{ flex: 1, marginLeft: spacing.md }}>
                {c.name}
              </AppText>
              <View style={[styles.badge, { backgroundColor: custom ? colors.infoSoft : colors.surfaceAlt }]}>
                <AppText style={{ fontSize: 10, fontWeight: '700', color: custom ? colors.info : colors.textMuted }}>{custom ? 'CUSTOM' : 'DEFAULT'}</AppText>
              </View>
            </View>
            <TextField
              label="Warn above (per month)"
              prefix="₹"
              keyboardType="decimal-pad"
              value={texts[t.categoryId] ?? ''}
              onChangeText={(v) => setTexts((s) => ({ ...s, [t.categoryId]: v }))}
              error={errors[t.categoryId]}
              hint={`Default ${formatINR(t.defaultPaise)}${goal ? ' · spending goal' : ' · not a spending goal, no warnings'}`}
            />
            {custom ? (
              <Pressable accessibilityRole="button" onPress={() => setTexts((s) => ({ ...s, [t.categoryId]: paiseToInput(t.defaultPaise) }))} style={{ alignSelf: 'flex-start', marginTop: -spacing.sm, paddingVertical: 4 }}>
                <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
                  Use default ({formatINR(t.defaultPaise)})
                </AppText>
              </Pressable>
            ) : null}
          </View>
        );
      })}
      <Button title="Restore all defaults" kind="ghost" icon="rotate-ccw" onPress={restoreAll} style={{ marginTop: spacing.sm }} />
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
      haptic.success();
      await refreshUser();
      navigation.goBack();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Save name" icon="check" onPress={save} loading={busy} />}>
      <TextField
        label="Your name"
        icon="user"
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        autoComplete="name"
        maxLength={DISPLAY_NAME_MAX * 2}
        error={error}
        hint="Shown in the app. Spaces are fine and it doesn’t need to be unique. You log in with your email."
        returnKeyType="done"
        onSubmitEditing={save}
      />
      <AppText variant="small" tone="muted">
        Login email: {user.email}
      </AppText>
    </Screen>
  );
}

/**
 * Change the login email. Re-authenticates with the current password; the account
 * (id, data, password, recovery code) is unchanged. Local accounts cannot send a
 * verification email, which the screen states plainly.
 */
export function ChangeEmailScreen({ navigation }: RootScreenProps<'ChangeEmail'>) {
  const { db, user, refreshUser } = useSignedIn();
  const [f, setF] = useState({ newEmail: '', confirmEmail: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: '' }));
  };
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const email = await authService.changeEmail(db, user.id, f.password, f.newEmail, f.confirmEmail);
      setF({ newEmail: '', confirmEmail: '', password: '' });
      await refreshUser();
      haptic.success();
      navigation.goBack();
      Alert.alert('Email changed', `Log in with ${email} from now on.`);
    } catch (e) {
      if (e instanceof AuthError && Object.keys(e.fields).length) setErrors(e.fields);
      else setErrors({ form: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen footer={<Button title="Change email" icon="check" onPress={save} loading={busy} />}>
      {errors.form ? <InfoBanner tone="danger" icon="alert-circle" text={errors.form} /> : null}
      <TextField label="Current email" icon="mail" value={user.email} editable={false} />
      <TextField
        label="New email"
        icon="at-sign"
        value={f.newEmail}
        onChangeText={set('newEmail')}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        error={errors.newEmail}
      />
      <TextField
        label="Confirm new email"
        icon="at-sign"
        value={f.confirmEmail}
        onChangeText={set('confirmEmail')}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        error={errors.confirmEmail}
      />
      <TextField label="Current password" icon="lock" secureToggle autoCapitalize="none" value={f.password} onChangeText={set('password')} error={errors.password} hint="Needed to confirm it’s you" />
      <InfoBanner
        tone="info"
        icon="info"
        text="Your account is stored only on this phone, so PrudenceMoney can’t send a confirmation email to the new address. Make sure it’s typed correctly – it becomes your login immediately. Your data, password and recovery code don’t change."
      />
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
          This permanently erases {user.username}’s account and all financial records stored on this device.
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
  badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  warn: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, padding: spacing.lg, marginBottom: spacing.lg },
});
