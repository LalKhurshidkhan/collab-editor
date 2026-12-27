import { Link, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthContext.tsx';
import { Field } from '../components/Field.tsx';
import { Logo } from '../components/Logo.tsx';
import { useSubmit } from '../useSubmit.ts';

export function LogInPage() {
  const { logIn } = useAuth();
  const { state } = useLocation();
  const { onSubmit, error, isBusy } = useSubmit((form) =>
    logIn({ email: String(form.get('email')), password: String(form.get('password')) }),
  );

  return (
    <main className="auth-page">
      <Logo />
      <h1>Log in</h1>
      <form onSubmit={onSubmit}>
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={isBusy}>
          Log in
        </button>
      </form>
      <p>
        No account yet?{' '}
        <Link to="/signup" state={state}>
          Sign up
        </Link>
      </p>
    </main>
  );
}
