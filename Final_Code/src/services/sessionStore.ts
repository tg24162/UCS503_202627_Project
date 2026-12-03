import * as SecureStore from 'expo-secure-store';

/**
 * The active session (signed-in user id) is kept in Android Keystore-backed
 * SecureStore rather than in SQLite or AsyncStorage. Logging out removes only this
 * entry; the user's financial records stay in the database.
 */
const KEY = 'prudencemoney.session.v1';

export const sessionStore = {
  async get(): Promise<number | null> {
    try {
      const raw = await SecureStore.getItemAsync(KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { userId?: unknown };
      return typeof parsed.userId === 'number' ? parsed.userId : null;
    } catch (e) {
      console.warn('Could not read session', e);
      return null;
    }
  },
  async set(userId: number): Promise<void> {
    await SecureStore.setItemAsync(KEY, JSON.stringify({ userId, signedInAt: new Date().toISOString() }));
  },
  async clear(): Promise<void> {
    await SecureStore.deleteItemAsync(KEY);
  },
};
