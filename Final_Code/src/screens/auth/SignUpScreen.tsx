import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { InfoBanner } from '../../components/Misc';
import { TextField } from '../../components/TextField';
import type { RootScreenProps } from '../../navigation/types';
import { AuthError, authService } from '../../services/authService';
import { useApp } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { spacing } from '../../theme/theme';
import { DISPLAY_NAME_MAX } from '../../utils/validation';
import { AuthLayout } from './AuthLayout';

export function SignUpScreen({ navigation }: RootScreenProps<'SignUp'>) {
  const { db } = useApp();
  const [form, setForm] = useState({ username: '', email: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setErrors({});
    setBusy(true);
    try {
      const { user, recoveryCode } = await authService.signUp(db, form);
      haptic.success();
      navigation.replace('RecoveryCode', { code: recoveryCode, user });
    } catch (e) {
      haptic.warning();
      if (e instanceof AuthError) setErrors(Object.keys(e.fields).length ? e.fields : { form: e.message });
      else setErrors({ form: 'Could not create the account. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Create your account" subtitle="It takes less than a minute. Everything stays on this phone.">
      {errors.form ? <InfoBanner tone="danger" icon="alert-circle" text={errors.form} /> : null}
      <TextField
        label="Your name"
        icon="user"
        value={form.username}
        onChangeText={set('username')}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        maxLength={DISPLAY_NAME_MAX * 2}
        error={errors.username}
        hint="How the app greets you, e.g. Kevin Thomas Mathew"
      />
      <TextField
        label="Email address"
        icon="mail"
        value={form.email}
        onChangeText={set('email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        error={errors.email}
        hint="You log in with this address"
      />
      <TextField label="Password" icon="lock" value={form.password} onChangeText={set('password')} secureToggle autoCapitalize="none" autoComplete="new-password" error={errors.password} hint="At least 8 characters with letters and numbers" />
      <TextField label="Confirm password" icon="lock" value={form.confirmPassword} onChangeText={set('confirmPassword')} secureToggle autoCapitalize="none" autoComplete="new-password" error={errors.confirmPassword} onSubmitEditing={submit} />
      <Button title="Create account" onPress={submit} loading={busy} style={{ marginTop: spacing.sm }} />
      <View style={styles.footer}>
        <AppText tone="muted">Already have an account? </AppText>
        <Pressable accessibilityRole="link" onPress={() => navigation.goBack()} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
          <AppText tone="primary" style={{ fontWeight: '600' }}>
            Log in
          </AppText>
        </Pressable>
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', marginTop: spacing.xl },
});
