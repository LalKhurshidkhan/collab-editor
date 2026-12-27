import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth, useUser } from '../auth/AuthContext.tsx';
import { Logo } from './Logo.tsx';

export function Header({ children }: { children?: ReactNode }) {
  const { logOut } = useAuth();
  const user = useUser();
  return (
    <header className="header">
      <Link to="/" className="home-link">
        <Logo />
      </Link>
      {children}
      <div className="header-end">
        <span className="muted">{user.displayName}</span>
        <button type="button" onClick={logOut}>
          Log out
        </button>
      </div>
    </header>
  );
}
