import React, { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { InfoBanner } from '../../components/Misc';
import type { RootScreenProps } from '../../navigation/types';
import { useApp } from '../../state/AppContext';
import { radius, spacing } from '../../theme/theme';
import { AuthLayout } from './AuthLayout';

/** Shows a one-time recovery code after sign-up or password reset. */
export function RecoveryCodeScreen({ route, navigation }: RootScreenProps<'RecoveryCode'>) {
  const { code, user } = route.params;
  const { signIn, theme } = useApp();
  const [busy, setBusy] = useState(false);

  const share = () => {
    Share.share({ message: `PrudenceMoney recovery code: ${code}` }).catch((e) => console.warn('Share failed', e));
  };

  const done = async () => {
    if (!user) {
      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
      return;
    }
    setBusy(true);
    try {
      await signIn(user); // new users continue to onboarding
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={user ? 'Account created' : 'Password updated'}
      subtitle="Save this recovery code. It is the only way to reset your password on this device."
    >
      <View style={[styles.codeBox, { borderColor: theme.colors.primary + '55', backgroundColor: theme.colors.primarySoft }]} accessible accessibilityLabel={`Recovery code ${code.split('').join(' ')}`}>
        <AppText variant="overline" tone="muted" style={{ marginBottom: spacing.sm }}>
          RECOVERY CODE
        </AppText>
        <AppText selectable style={[styles.code, { color: theme.colors.primary }]}>
          {code}
        </AppText>
      </View>
      <InfoBanner tone="warning" icon="alert-triangle" text="It will not be shown again. Previous recovery codes no longer work." />
      <Button title="Share / copy code" kind="secondary" icon="share-2" onPress={share} style={{ marginBottom: spacing.md }} />
      <Button title={user ? "I've saved it, continue" : 'Back to log in'} onPress={done} loading={busy} />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  codeBox: { borderWidth: 1.5, borderStyle: 'dashed', borderRadius: radius.lg, paddingVertical: spacing.xl, alignItems: 'center', marginBottom: spacing.lg },
  code: { fontSize: 26, fontWeight: '700', letterSpacing: 3, fontFamily: 'monospace' },
});
