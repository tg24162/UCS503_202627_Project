import React, { useState } from 'react';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { InfoBanner } from '../../components/Misc';
import { TextField } from '../../components/TextField';
import type { RootScreenProps } from '../../navigation/types';
import { AuthError, authService } from '../../services/authService';
import { useApp } from '../../state/AppContext';
import { haptic } from '../../theme/haptics';
import { spacing } from '../../theme/theme';
import { AuthLayout } from './AuthLayout';

/**
 * Local password recovery. No email is sent: this prototype has no email service, so
 * the user proves ownership with the recovery code shown once at sign-up.
 */
export function ForgotPasswordScreen({ navigation }: RootScreenProps<'ForgotPassword'>) {
  const { db } = useApp();
  const [form, setForm] = useState({ email: '', recoveryCode: '', newPassword: '', confirmPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setErrors({});
    setBusy(true);
    try {
      const { newRecoveryCode } = await authService.resetPassword(db, form);
      haptic.success();
      navigation.replace('RecoveryCode', { code: newRecoveryCode });
    } catch (e) {
      haptic.warning();
      if (e instanceof AuthError) setErrors({ [e.field ?? 'form']: e.message });
      else setErrors({ form: 'Could not reset the password. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Reset password" subtitle="Use the recovery code you saved when you created your account.">
      <InfoBanner
        tone="info"
        icon="info"
        text="Prototype recovery: accounts are stored on this device only, so no reset email is sent. Your recovery code replaces the email link."
      />
      {errors.form ? <InfoBanner tone="danger" icon="alert-circle" text={errors.form} /> : null}
      <TextField label="Email address" icon="mail" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" error={errors.email} />
      <TextField label="Recovery code" icon="key" value={form.recoveryCode} onChangeText={set('recoveryCode')} autoCapitalize="characters" autoCorrect={false} placeholder="XXXX-XXXX-XXXX" error={errors.recoveryCode} />
      <TextField label="New password" icon="lock" value={form.newPassword} onChangeText={set('newPassword')} secureToggle autoCapitalize="none" error={errors.newPassword} />
      <TextField label="Confirm new password" icon="lock" value={form.confirmPassword} onChangeText={set('confirmPassword')} secureToggle autoCapitalize="none" error={errors.confirmPassword} />
      <Button title="Reset password" onPress={submit} loading={busy} style={{ marginTop: spacing.sm }} />
      <AppText variant="small" tone="muted" style={{ textAlign: 'center', marginTop: spacing.lg }}>
        Lost your recovery code? Local accounts cannot be recovered without it.
      </AppText>
    </AuthLayout>
  );
}
