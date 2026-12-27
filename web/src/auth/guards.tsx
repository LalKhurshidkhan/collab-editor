import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthContext.tsx';

/*
 * These guards only decide which page to show. They are not security: the browser
 * belongs to the visitor, who can change anything in it. The server checks every
 * request again.
 */

/** Sends visitors who are not logged in to the login page, and remembers where they were going. */
export function RequireLogin() {
  const { user } = useAuth();
  const location = useLocation();
  return user ? <Outlet /> : <Navigate to="/login" replace state={{ from: location }} />;
}

/** Sends people who are already logged in away from the login and sign-up pages. */
export function RequireLogout() {
  const { user } = useAuth();
  const { state } = useLocation();
  return user ? <Navigate to={state?.from ?? '/'} replace /> : <Outlet />;
}
