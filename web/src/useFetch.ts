import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api.ts';

/** Loads data for a component. `reload` fetches it again after a change. */
export function useFetch<Result>(path: string) {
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

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, reload };
}
