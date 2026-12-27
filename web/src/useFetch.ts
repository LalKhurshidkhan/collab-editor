import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api.ts';

/**
 * Loads data for a component. `reload` fetches it again after a change. It is also
 * fetched again whenever `version` is a new value.
 */
export function useFetch<Result>(path: string, version?: string | null) {
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await api<Result>('GET', path));
      setError(null);
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }, [path]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version is a reason to load again.
  useEffect(() => {
    reload();
  }, [reload, version]);

  return { data, error, reload };
}
