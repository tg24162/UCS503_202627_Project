import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import type { Db } from '../db/types';
import { setLanguage } from '../i18n';
import { preferencesRepository, userRepository } from '../repositories/userRepository';
import { cancelAllScheduled, syncRecurringReminders } from '../services/notificationService';
import { sessionStore } from '../services/sessionStore';
import { darkPalette, lightPalette, type Theme } from '../theme/theme';
import type { User, UserPreferences } from '../types/models';

interface AppContextValue {
  db: Db;
  user: User | null;
  prefs: UserPreferences | null;
  theme: Theme;
  /** Incremented after any write so screens re-query the database. */
  dataVersion: number;
  notifyDataChanged: () => void;
  signIn: (user: User) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updatePrefs: (patch: Partial<UserPreferences>) => Promise<void>;
}

const Ctx = createContext<AppContextValue | null>(null);

export function AppProvider({ db, initialUser, children }: { db: Db; initialUser: User | null; children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(initialUser);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const system = useColorScheme();

  useEffect(() => {
    let alive = true;
    if (!user) {
      // Sign-out: drop the previous user's preferences once.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPrefs(null);
      return;
    }
    preferencesRepository
      .get(db, user.id)
      .then((p) => {
        if (!alive) return;
        setPrefs(p);
        setLanguage(p.language);
      })
      .catch((e) => console.warn('Could not load preferences', e));
    return () => {
      alive = false;
    };
  }, [db, user]);

  const notifyDataChanged = useCallback(() => setDataVersion((v) => v + 1), []);

  const signIn = useCallback(
    async (u: User) => {
      await sessionStore.set(u.id);
      setUser(u);
      setDataVersion((v) => v + 1);
      syncRecurringReminders(db, u.id).catch((e) => console.warn('Reminder sync failed', e));
    },
    [db],
  );

  const signOut = useCallback(async () => {
    await sessionStore.clear();
    await cancelAllScheduled(); // reminders belong to the signed-in user
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!user) return;
    const u = await userRepository.getById(db, user.id);
    if (u) setUser(u);
  }, [db, user]);

  const updatePrefs = useCallback(
    async (patch: Partial<UserPreferences>) => {
      if (!user) return;
      await preferencesRepository.update(db, user.id, patch);
      const p = await preferencesRepository.get(db, user.id);
      setPrefs(p);
      setLanguage(p.language);
    },
    [db, user],
  );

  const pref = prefs?.theme ?? 'system';
  const dark = pref === 'dark' || (pref === 'system' && system === 'dark');
  const theme = useMemo<Theme>(() => ({ dark, colors: dark ? darkPalette : lightPalette }), [dark]);

  const value = useMemo(
    () => ({ db, user, prefs, theme, dataVersion, notifyDataChanged, signIn, signOut, refreshUser, updatePrefs }),
    [db, user, prefs, theme, dataVersion, notifyDataChanged, signIn, signOut, refreshUser, updatePrefs],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppProvider');
  return v;
}

/** For screens that are only reachable while signed in. */
export function useSignedIn(): AppContextValue & { user: User } {
  const v = useApp();
  if (!v.user) throw new Error('Not signed in');
  return v as AppContextValue & { user: User };
}

export function useTheme(): Theme {
  return useApp().theme;
}
