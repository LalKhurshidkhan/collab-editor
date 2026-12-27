import type { HealthResponse } from '@collab/shared';
import { useEffect, useState } from 'react';

export function App() {
  const [status, setStatus] = useState('checking…');

  useEffect(() => {
    fetch('/api/health')
      .then((response) => response.json() as Promise<HealthResponse>)
      .then((health) => setStatus(health.status))
      .catch(() => setStatus('unreachable'));
  }, []);

  return (
    <main>
      <h1>Collab Editor</h1>
      <p>Server: {status}</p>
    </main>
  );
}
