import { getRandomBytes } from 'expo-crypto';
import * as SplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getDatabase } from './src/db/database';
import type { Db } from './src/db/types';
import { RootNavigator } from './src/navigation/RootNavigator';
import { userRepository } from './src/repositories/userRepository';
import { initNotifications, syncRecurringReminders } from './src/services/notificationService';
import { setNativePbkdf2, setRandomSource } from './src/services/passwordHasher';
import { nativePbkdf2Sha256 } from './modules/receipt-ocr';
import { sessionStore } from './src/services/sessionStore';
import { SplashAnimation } from './src/screens/SplashAnimation';
import { AppProvider } from './src/state/AppContext';
import type { User } from './src/types/models';
import { lightPalette } from './src/theme/theme';

setRandomSource(getRandomBytes);
setNativePbkdf2(nativePbkdf2Sha256);
// Keep the native splash (same brand colour) until the animated splash has mounted.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

interface Boot {
  db: Db;
  user: User | null;
}

/**
 * Start-up: the animated splash plays while the database opens, migrations run and
 * the previous session is restored, in parallel. The app is shown only when both the
 * animation and initialisation have finished.
 */
export default function App() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => undefined);
    (async () => {
      const db = await getDatabase();
      await initNotifications().catch((e) => console.warn('Notifications unavailable', e));
      const userId = await sessionStore.get();
      const user = userId ? await userRepository.getById(db, userId) : null;
      if (userId && !user) await sessionStore.clear(); // account was deleted
      if (user) syncRecurringReminders(db, user.id).catch((e) => console.warn('Reminder sync failed', e));
      setBoot({ db, user });
    })().catch((e) => {
      console.error('Start-up failed', e);
      setBootError((e as Error).message ?? String(e));
    });
  }, []);

  const onSplashFinish = useCallback(() => setSplashDone(true), []);

  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        {boot ? (
          <AppProvider db={boot.db} initialUser={boot.user}>
            <RootNavigator />
          </AppProvider>
        ) : null}
        {bootError && splashDone ? (
          <View style={[StyleSheet.absoluteFill, styles.error]}>
            <Text style={{ color: '#fff', textAlign: 'center', fontSize: 19, fontWeight: '600' }}>
              PrudenceMoney could not start
            </Text>
            <Text style={{ color: '#CFE3D8', textAlign: 'center', marginTop: 8 }}>{bootError}</Text>
          </View>
        ) : null}
        {!splashDone || (!boot && !bootError) ? <SplashAnimation onFinish={onSplashFinish} /> : null}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: lightPalette.primary },
  error: { backgroundColor: lightPalette.primary, alignItems: 'center', justifyContent: 'center', padding: 32 },
});
