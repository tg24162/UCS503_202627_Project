import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';

/**
 * Loads data from the database when the screen is focused and again whenever the
 * shared `dataVersion` changes (after any create/edit/delete), so every screen stays
 * in sync with the same SQLite records without manual refresh.
 */
export function useAsyncData<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const { dataVersion } = useApp();
  const focused = useIsFocused();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const d = await loader();
      if (id === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      console.warn('Load failed', e);
      if (id === seq.current) setError((e as Error).message || 'Something went wrong');
    } finally {
      if (id === seq.current) setLoading(false);
    }
    // Callers pass their own dependency list (like useCallback itself).
    // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
  }, deps);

  useEffect(() => {
    if (focused) void reload();
  }, [focused, dataVersion, reload]);

  return { data, error, loading, reload };
}
