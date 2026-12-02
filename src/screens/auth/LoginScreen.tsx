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

export function LoginScreen({ navigation }: RootScreenProps<'Login'>) {
  const { db, signIn } = useApp();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErrors({});
    setBusy(true);
    try {
      const user = await authService.logIn(db, { username, email, password });
      await signIn(user);
    } catch (e) {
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
        label="Username"
        icon="user"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        error={errors.username}
        returnKeyType="next"
      />
      <TextField
        label="Email address"
        icon="mail"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        error={errors.email}
      />
      <TextField
        label="Password"
        icon="lock"
        value={password}
        onChangeText={setPassword}
        secureToggle
        autoCapitalize="none"
        autoComplete="password"
        error={errors.password}
        onSubmitEditing={submit}
        returnKeyType="done"
      />
      <Pressable accessibilityRole="link" onPress={() => navigation.navigate('ForgotPassword')} style={styles.forgot} hitSlop={8}>
        <AppText variant="small" tone="primary" style={{ fontWeight: '600' }}>
          Forgot password?
        </AppText>
      </Pressable>
      <Button title="Log In" onPress={submit} loading={busy} />
      <View style={styles.footer}>
        <AppText tone="muted">New to PrudenceMoney? </AppText>
        <Pressable accessibilityRole="link" onPress={() => navigation.navigate('SignUp')} hitSlop={8}>
          <AppText tone="primary" style={{ fontWeight: '700' }}>
            Sign Up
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
  forgot: { alignSelf: 'flex-end', marginBottom: spacing.lg, marginTop: -4 },
  footer: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.xl },
  note: { textAlign: 'center', marginTop: spacing.xxl },
});
