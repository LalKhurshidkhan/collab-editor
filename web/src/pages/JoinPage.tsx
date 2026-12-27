import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api, errorMessage } from '../api.ts';
import { Header } from '../components/Header.tsx';

/**
 * Opens an invite link such as /join#TOKEN. Browsers never send the part after #
 * to a server, so the secret token does not end up in server logs.
 */
export function JoinPage() {
  const navigate = useNavigate();
  const token = useLocation().hash.slice(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ roomId: string }>('POST', '/invites/accept', { token })
      .then(({ roomId }) => navigate(`/rooms/${roomId}`, { replace: true }))
      .catch((problem) => setError(errorMessage(problem)));
  }, [token, navigate]);

  return (
    <>
      <Header />
      <main className="page">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <p>
              <Link to="/">Go to your rooms</Link>
            </p>
          </>
        ) : (
          <p className="muted">Joining the room…</p>
        )}
      </main>
    </>
  );
}
