import type { LogInInput, SignUpInput, User } from '@collab/shared';
import { createContext, type ReactNode, use, useEffect, useState } from 'react';
import { ApiError, api } from '../api.ts';

interface Auth {
  /** null means logged out. */
  user: User | null;
  logIn(input: LogInInput): Promise<void>;
  signUp(input: SignUpInput): Promise<void>;
  logOut(): Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

/** Lets any component inside it ask who is logged in, without passing it down by hand. */
export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined means "not known yet": the first request has not come back.
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    api<User>('GET', '/me')
      .then(setUser)
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) {
          setUser(null);
        } else {
          setIsOffline(true);
        }
      });
  }, []);

  if (isOffline) {
    return <p className="notice">The server could not be reached. Reload the page to try again.</p>;
  }
  if (user === undefined) {
    return null;
  }

  const auth: Auth = {
    user,
    logIn: async (input) => setUser(await api<User>('POST', '/login', input)),
    signUp: async (input) => setUser(await api<User>('POST', '/signup', input)),
    logOut: async () => {
      await api('POST', '/logout');
      setUser(null);
    },
  };
  return <AuthContext value={auth}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = use(AuthContext);
  if (!auth) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return auth;
}

/** The logged-in user, for pages that only logged-in people can open. */
export function useUser(): User {
  const { user } = useAuth();
  if (!user) {
    throw new Error('useUser must be used inside RequireLogin');
  }
  return user;
}
