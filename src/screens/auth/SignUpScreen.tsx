import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { InfoBanner } from '../../components/Misc';
import { TextField } from '../../components/TextField';
import type { RootScreenProps } from '../../navigation/types';
import { AuthError, authService } from '../../services/authService';
import { useApp } from '../../state/AppContext';
import { spacing } from '../../theme/theme';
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
      navigation.replace('RecoveryCode', { code: recoveryCode, user });
    } catch (e) {
      if (e instanceof AuthError) setErrors(Object.keys(e.fields).length ? e.fields : { form: e.message });
      else setErrors({ form: 'Could not create the account. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Create your account" subtitle="It takes less than a minute.">
      {errors.form ? <InfoBanner tone="danger" icon="alert-circle" text={errors.form} /> : null}
      <TextField label="Username" icon="user" value={form.username} onChangeText={set('username')} autoCapitalize="none" autoCorrect={false} error={errors.username} hint="3–24 letters, numbers, dots or underscores" />
      <TextField label="Email address" icon="mail" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" error={errors.email} />
      <TextField label="Password" icon="lock" value={form.password} onChangeText={set('password')} secureToggle autoCapitalize="none" error={errors.password} hint="At least 8 characters with letters and numbers" />
      <TextField label="Confirm password" icon="lock" value={form.confirmPassword} onChangeText={set('confirmPassword')} secureToggle autoCapitalize="none" error={errors.confirmPassword} onSubmitEditing={submit} />
      <Button title="Sign Up" onPress={submit} loading={busy} style={{ marginTop: spacing.sm }} />
      <View style={styles.footer}>
        <AppText tone="muted">Already have an account? </AppText>
        <Pressable accessibilityRole="link" onPress={() => navigation.goBack()} hitSlop={8}>
          <AppText tone="primary" style={{ fontWeight: '700' }}>
            Log In
          </AppText>
        </Pressable>
      </View>
      {/* <AppText variant="caption" tone="faint" style={{ textAlign: 'center', marginTop: spacing.xl }}>
        Passwords are stored only as salted PBKDF2 hashes on this device.
      </AppText> */}
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xl },
});
