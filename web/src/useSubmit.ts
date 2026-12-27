import { type SyntheticEvent, useState } from 'react';
import { errorMessage } from './api.ts';

/** Runs an action when a form is sent, and tracks "busy" and "failed" for it. */
export function useSubmit(action: (form: FormData, element: HTMLFormElement) => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function onSubmit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault(); // The browser would otherwise reload the page.
    setError(null);
    setIsBusy(true);
    try {
      await action(new FormData(event.currentTarget), event.currentTarget);
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setIsBusy(false);
    }
  }

  return { onSubmit, error, isBusy };
}
