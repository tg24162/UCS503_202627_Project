import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type TextInputInstance } from 'react-native';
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

/** Log in with the account's email (unique) and password. */
export function LoginScreen({ navigation }: RootScreenProps<'Login'>) {
  const { db, signIn } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  const submit = async () => {
    setErrors({});
    setBusy(true);
    try {
      const user = await authService.logIn(db, { email, password });
      haptic.success();
      await signIn(user);
    } catch (e) {
      haptic.warning();
      if (e instanceof AuthError) setErrors(Object.keys(e.fields).length ? e.fields : { form: e.message });
      else setErrors({ form: 'Could not log in. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle="Log in to continue tracking your spending.">
      {errors.form ? <InfoBanner tone="danger" icon="alert-circle" text={errors.form} /> : null}
      <TextField
        label="Email address"
        icon="mail"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        error={errors.email}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <TextField
        ref={passwordRef}
        label="Password"
        icon="lock"
        value={password}
        onChangeText={setPassword}
        secureToggle
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        error={errors.password}
        onSubmitEditing={submit}
        returnKeyType="done"
      />
      <Pressable accessibilityRole="link" onPress={() => navigation.navigate('ForgotPassword')} style={({ pressed }) => [styles.forgot, { opacity: pressed ? 0.5 : 1 }]} hitSlop={10}>
        <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
          Forgot password?
        </AppText>
      </Pressable>
      <Button title="Log in" onPress={submit} loading={busy} />
      <View style={styles.footer}>
        <AppText tone="muted">New to PrudenceMoney? </AppText>
        <Pressable accessibilityRole="link" onPress={() => navigation.navigate('SignUp')} hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
          <AppText tone="primary" style={{ fontWeight: '600' }}>
            Create an account
          </AppText>
        </Pressable>
      </View>
      <AppText variant="caption" tone="faint" style={styles.note}>
        Your account is stored only on this device and verified locally. It is not a cloud account.
      </AppText>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  forgot: { alignSelf: 'flex-end', marginBottom: spacing.xl, marginTop: -spacing.xs },
  footer: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', marginTop: spacing.xl },
  note: { textAlign: 'center', marginTop: spacing.xxl },
});
