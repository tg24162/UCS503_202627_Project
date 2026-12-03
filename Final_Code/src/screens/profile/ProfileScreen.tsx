import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { SegmentedControl } from '../../components/Chips';
import { HeroSurface } from '../../components/HeroSurface';
import { Divider, FadeIn, ListItem } from '../../components/Misc';
import { Screen } from '../../components/Screen';
import { categoryName } from '../../constants/categories';
import { useAsyncData } from '../../hooks/useAsyncData';
import { LANGUAGES } from '../../i18n';
import { budgetRepository, categoryPreferenceRepository } from '../../repositories/budgetRepository';
import { recurringRepository } from '../../repositories/recurringRepository';
import { demoDataService } from '../../services/demoDataService';
import {
  notificationPermissionGranted,
  requestNotificationPermission,
  sendTestNotification,
  syncRecurringReminders,
} from '../../services/notificationService';
import { useSignedIn } from '../../state/AppContext';
import { spacing } from '../../theme/theme';
import type { ThemePreference } from '../../types/models';
import { formatTimestamp, monthKeyOf, todayKey } from '../../utils/dates';
import { formatINR } from '../../utils/money';
import { BrandMark } from '../auth/AuthLayout';
import { CompositeScreenProps } from '@react-navigation/native';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { RootStackParamList, TabParamList } from '../../navigation/types';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

type Props = CompositeScreenProps<BottomTabScreenProps<TabParamList, 'Profile'>, NativeStackScreenProps<RootStackParamList>>;

export function ProfileScreen({ navigation }: Props) {
  const { db, user, prefs, updatePrefs, signOut, notifyDataChanged, theme } = useSignedIn();
  const { colors } = theme;
  const [busy, setBusy] = useState(false);
  const { data, reload } = useAsyncData(async () => {
    const [budget, restricted, recurring, sampleCount, permission] = await Promise.all([
      budgetRepository.getForMonth(db, user.id, monthKeyOf(todayKey())),
      categoryPreferenceRepository.list(db, user.id),
      recurringRepository.list(db, user.id, { activeOnly: true }),
      demoDataService.isLoaded(db, user.id),
      notificationPermissionGranted(),
    ]);
    return { budget, restricted, recurring, sampleLoaded: sampleCount, permission };
  }, [db, user.id]);

  const toggleNotify = async (key: 'notifyBudget' | 'notifyRecurring', value: boolean) => {
    try {
      if (value) {
        const ok = await requestNotificationPermission();
        if (!ok) {
          Alert.alert('Notifications are blocked', 'Allow notifications for PrudenceMoney in Android Settings to receive alerts.');
        }
      }
      await updatePrefs({ [key]: value });
      if (key === 'notifyRecurring') await syncRecurringReminders(db, user.id);
      reload();
    } catch (e) {
      Alert.alert('Error', (e as Error).message);
    }
  };

  const sample = async () => {
    setBusy(true);
    try {
      if (data?.sampleLoaded) {
        const n = await demoDataService.reset(db, user.id);
        Alert.alert('Sample data removed', `${n} sample transactions were deleted. Your own records were not touched.`);
      } else {
        const n = await demoDataService.load(db, user.id, todayKey());
        Alert.alert('Sample data loaded', `${n} sample transactions (marked "Sample") were added across the last six weeks.`);
      }
      notifyDataChanged();
    } catch (e) {
      Alert.alert('Error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const logout = () =>
    Alert.alert('Log out?', 'Your data stays on this device and will be here when you log back in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', onPress: () => signOut().catch((e) => Alert.alert('Error', (e as Error).message)) },
    ]);

  return (
    <Screen edges={['top']}>
      <FadeIn>
        <AppText variant="h1" accessibilityRole="header" style={{ marginTop: spacing.sm, marginBottom: spacing.lg }}>
          Profile & settings
        </AppText>
      </FadeIn>

      <FadeIn index={1}>
        <Card style={styles.profile} onPress={() => navigation.navigate('ChangeUsername')} accessibilityLabel={`${user.username}, ${user.email}. Edit display name.`}>
          <HeroSurface style={styles.avatar}>
            <AppText style={{ color: colors.onHero, fontSize: 22, fontWeight: '700' }}>{initialOf(user.username)}</AppText>
          </HeroSurface>
          <View style={{ flex: 1, marginLeft: spacing.md }}>
            <AppText variant="h2" numberOfLines={2}>
              {user.username}
            </AppText>
            <AppText tone="muted" numberOfLines={1}>
              {user.email}
            </AppText>
            <AppText variant="caption" tone="faint" style={{ marginTop: 2 }}>
              Member since {formatTimestamp(user.createdAt)} · local account
            </AppText>
          </View>
          <Feather name="edit-2" size={16} color={colors.textFaint} />
        </Card>
      </FadeIn>

      <Section title="Account">
        <ListItem icon="user" title="Display name" subtitle={user.username} onPress={() => navigation.navigate('ChangeUsername')} />
        <Divider inset={46} />
        <ListItem icon="mail" title="Email" subtitle={user.email} onPress={() => navigation.navigate('ChangeEmail')} />
        <Divider inset={46} />
        <ListItem icon="lock" title="Change password" onPress={() => navigation.navigate('ChangePassword')} />
      </Section>

      <Section title="Financial settings">
        <ListItem icon="sliders" title="Monthly budget" subtitle={data ? (data.budget ? formatINR(data.budget) : 'Not set') : ' '} onPress={() => navigation.navigate('Budget')} />
        <Divider inset={46} />
        <ListItem icon="repeat" title="Recurring payments" subtitle={data ? `${data.recurring.length} active` : ' '} onPress={() => navigation.navigate('RecurringList')} />
        <Divider inset={46} />
        <ListItem
          icon="target"
          title="Spending goals"
          subtitle={data ? (data.restricted.length ? `Reduce: ${data.restricted.map((r) => categoryName(r.categoryId)).join(', ')}` : 'No categories selected') : ' '}
          onPress={() => navigation.navigate('CategoryPreferences')}
        />
        <Divider inset={46} />
        <ListItem icon="bell" title="Category alert thresholds" subtitle="Monthly warning amount per category" onPress={() => navigation.navigate('CategoryThresholds')} />
        <Divider inset={46} />
        <ListItem icon="list" title="Transaction history" onPress={() => navigation.navigate('TransactionHistory')} />
        <Divider inset={46} />
        <ListItem icon="pie-chart" title="Analytics" onPress={() => navigation.navigate('Analytics')} />
      </Section>

      <Section title="Appearance">
        <AppText variant="small" tone="muted" style={{ marginBottom: spacing.sm, marginTop: spacing.sm }}>
          Theme
        </AppText>
        <SegmentedControl<ThemePreference>
          options={[
            { id: 'light', name: 'Light' },
            { id: 'dark', name: 'Dark' },
            { id: 'system', name: 'System' },
          ]}
          value={prefs?.theme ?? 'system'}
          onChange={(v) => updatePrefs({ theme: v }).catch((e) => Alert.alert('Error', (e as Error).message))}
        />
        <AppText variant="small" tone="muted" style={{ marginBottom: spacing.sm, marginTop: spacing.lg }}>
          Language
        </AppText>
        <SegmentedControl
          options={LANGUAGES.map((l) => ({ id: l.code, name: l.name }))}
          value={prefs?.language ?? 'en'}
          onChange={(v) => updatePrefs({ language: v }).catch((e) => Alert.alert('Error', (e as Error).message))}
        />
        <AppText variant="caption" tone="faint" style={{ marginTop: spacing.sm, marginBottom: spacing.sm }}>
          English is currently the only language. The app is structured so more can be added.
        </AppText>
      </Section>

      <Section title="Notifications">
        <ListItem
          icon="bell"
          title="Budget alerts"
          subtitle="At 90% and when the budget is exceeded"
          right={<Switch value={prefs?.notifyBudget ?? true} onValueChange={(v) => toggleNotify('notifyBudget', v)} trackColor={{ true: colors.primary, false: colors.surfaceAlt }} thumbColor={theme.dark ? colors.text : colors.onPrimary} />}
        />
        <Divider inset={46} />
        <ListItem
          icon="clock"
          title="Payment reminders"
          subtitle="Before recurring payments are due (lead time set per payment)"
          right={<Switch value={prefs?.notifyRecurring ?? true} onValueChange={(v) => toggleNotify('notifyRecurring', v)} trackColor={{ true: colors.primary, false: colors.surfaceAlt }} thumbColor={theme.dark ? colors.text : colors.onPrimary} />}
        />
        <Divider inset={46} />
        <ListItem
          icon="send"
          title="Send a test notification"
          subtitle={data ? (data.permission ? 'Notification permission granted' : 'Permission not granted yet') : ' '}
          onPress={async () => {
            const ok = await requestNotificationPermission();
            if (!ok) return Alert.alert('Notifications are blocked', 'Allow notifications for PrudenceMoney in Android Settings.');
            await sendTestNotification().catch((e) => Alert.alert('Error', (e as Error).message));
            reload();
          }}
        />
      </Section>

      <Section title="Demo data">
        <AppText variant="small" tone="muted" style={{ marginVertical: spacing.sm }}>
          {data?.sampleLoaded
            ? 'Sample transactions are loaded and labelled "Sample". Removing them keeps your own records.'
            : 'Load 18 realistic sample transactions (labelled "Sample") to explore the dashboard and charts.'}
        </AppText>
        <Button title={data?.sampleLoaded ? 'Remove sample data' : 'Load sample data'} kind="secondary" icon="database" onPress={sample} loading={busy} compact />
        <View style={{ height: spacing.sm }} />
      </Section>

      <Section title="About">
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm }}>
          <BrandMark size={36} />
          <View style={{ marginLeft: spacing.md, flex: 1 }}>
            <AppText variant="bodyStrong">PrudenceMoney 1.0.0</AppText>
            <AppText variant="small" tone="muted">
              All data is stored on this device. Accounts are verified locally, not by a server.
            </AppText>
          </View>
        </View>
      </Section>

      <Button title="Log out" kind="ghost" icon="log-out" onPress={logout} style={{ marginTop: spacing.lg }} />
      <Button title="Delete account & data" kind="danger" icon="trash-2" onPress={() => navigation.navigate('DeleteAccount')} style={{ marginTop: spacing.md }} />
    </Screen>
  );
}

/** First visible character of a name, safe for emoji and non-Latin scripts. */
function initialOf(name: string): string {
  const first = Array.from(name.trim())[0] ?? '?';
  return first.toLocaleUpperCase();
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: spacing.xl }}>
      <AppText variant="overline" tone="muted" accessibilityRole="header" style={{ marginBottom: spacing.sm, marginLeft: spacing.xs }}>
        {title.toUpperCase()}
      </AppText>
      <Card style={{ paddingVertical: spacing.xs }}>{children}</Card>
    </View>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
