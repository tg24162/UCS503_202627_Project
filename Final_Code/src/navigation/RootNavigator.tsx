import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme as NavTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo } from 'react';
import { t } from '../i18n';
import { AnalyticsScreen } from '../screens/analytics/AnalyticsScreen';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { RecoveryCodeScreen } from '../screens/auth/RecoveryCodeScreen';
import { SignUpScreen } from '../screens/auth/SignUpScreen';
import { AddExpenseScreen } from '../screens/expenses/AddExpenseScreen';
import { TransactionDetailScreen } from '../screens/expenses/TransactionDetailScreen';
import { TransactionHistoryScreen } from '../screens/expenses/TransactionHistoryScreen';
import { HomeScreen } from '../screens/home/HomeScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import {
  BudgetScreen,
  CategoryPreferencesScreen,
  CategoryThresholdsScreen,
  ChangeEmailScreen,
  ChangePasswordScreen,
  ChangeUsernameScreen,
  DeleteAccountScreen,
} from '../screens/profile/SettingsScreens';
import { RecurringFormScreen } from '../screens/recurring/RecurringFormScreen';
import { RecurringListScreen } from '../screens/recurring/RecurringListScreen';
import { ReceiptReviewScreen } from '../screens/scan/ReceiptReviewScreen';
import { ScanScreen } from '../screens/scan/ScanScreen';
import { useApp } from '../state/AppContext';
import { useReducedMotion } from '../theme/motion';
import { FONT_FAMILY } from '../theme/theme';
import { TabBar } from './TabBar';
import type { RootStackParamList, TabParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<TabParamList>();

function MainTabs() {
  const reduced = useReducedMotion();
  return (
    <Tabs.Navigator
      // Custom bar: sliding indicator, spring press feedback, hidden while typing.
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        // Tab content cross-fades with a slight shift in the direction of travel.
        animation: reduced ? 'none' : 'shift',
      }}
    >
      <Tabs.Screen name="Home" component={HomeScreen} options={{ title: t('tabHome') }} />
      <Tabs.Screen name="Scan" component={ScanScreen} options={{ title: t('tabScan') }} />
      <Tabs.Screen name="Profile" component={ProfileScreen} options={{ title: t('tabProfile') }} />
    </Tabs.Navigator>
  );
}

/**
 * Auth-aware navigation: the set of screens depends on session state, so signing in,
 * finishing onboarding or logging out swaps the stack and the back button can never
 * return to a screen from the other state.
 */
export function RootNavigator() {
  const { user, theme } = useApp();
  const { colors, dark } = theme;
  const reduced = useReducedMotion();
  // Pushes slide in from the right with the previous screen easing back (parallax);
  // forms rise from the bottom like a card. Reduced motion: simple cross-fades.
  const push = reduced ? 'fade' : 'ios_from_right';
  const form = reduced ? 'fade' : 'slide_from_bottom';
  const navTheme = useMemo<NavTheme>(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: colors.primary, background: colors.background, card: colors.surface, text: colors.text, border: colors.border, notification: colors.danger },
    };
  }, [colors, dark]);

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: FONT_FAMILY, fontWeight: '600', fontSize: 18 },
          contentStyle: { backgroundColor: colors.background },
          animation: push,
        }}
      >
        {!user ? (
          <Stack.Group screenOptions={{ headerShown: false, animation: reduced ? 'fade' : 'fade_from_bottom' }}>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="SignUp" component={SignUpScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={{ headerShown: true, title: '' }} />
            <Stack.Screen name="RecoveryCode" component={RecoveryCodeScreen} options={{ gestureEnabled: false }} />
          </Stack.Group>
        ) : !user.onboardingCompleted ? (
          <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ headerShown: false, animation: 'fade' }} />
        ) : (
          <>
            <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false, animation: 'fade' }} />
            <Stack.Screen name="AddExpense" component={AddExpenseScreen} options={{ title: 'Add expense', animation: form }} />
            <Stack.Screen name="TransactionHistory" component={TransactionHistoryScreen} options={{ title: t('transactionHistory') }} />
            <Stack.Screen name="TransactionDetail" component={TransactionDetailScreen} options={{ title: 'Transaction' }} />
            <Stack.Screen name="RecurringList" component={RecurringListScreen} options={{ title: t('recurringPayments') }} />
            <Stack.Screen name="RecurringForm" component={RecurringFormScreen} options={{ title: 'Recurring payment', animation: form }} />
            <Stack.Screen name="Analytics" component={AnalyticsScreen} options={{ title: t('analytics') }} />
            <Stack.Screen name="ReceiptReview" component={ReceiptReviewScreen} options={{ title: 'Review receipt' }} />
            <Stack.Screen name="Budget" component={BudgetScreen} options={{ title: 'Monthly budget' }} />
            <Stack.Screen name="CategoryPreferences" component={CategoryPreferencesScreen} options={{ title: 'Spending goals' }} />
            <Stack.Screen name="CategoryThresholds" component={CategoryThresholdsScreen} options={{ title: 'Category alert thresholds' }} />
            <Stack.Screen name="ChangeUsername" component={ChangeUsernameScreen} options={{ title: 'Display name' }} />
            <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={{ title: 'Change password' }} />
            <Stack.Screen name="ChangeEmail" component={ChangeEmailScreen} options={{ title: 'Change email' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
