import { Link, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthContext.tsx';
import { Field } from '../components/Field.tsx';
import { Logo } from '../components/Logo.tsx';
import { useSubmit } from '../useSubmit.ts';

export function SignUpPage() {
  const { signUp } = useAuth();
  const { state } = useLocation();
  const { onSubmit, error, isBusy } = useSubmit((form) =>
    signUp({
      displayName: String(form.get('displayName')),
      email: String(form.get('email')),
      password: String(form.get('password')),
    }),
  );

  return (
    <main className="auth-page">
      <Logo />
      <h1>Create your account</h1>
      <form onSubmit={onSubmit}>
        <Field
          label="Name"
          name="displayName"
          autoComplete="name"
          maxLength={40}
          hint="Other people see this next to your cursor."
          required
        />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={128}
          hint="At least 10 characters."
          required
        />
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={isBusy}>
          Sign up
        </button>
      </form>
      <p>
        Already have an account?{' '}
        <Link to="/login" state={state}>
          Log in
        </Link>
      </p>
    </main>
  );
}
