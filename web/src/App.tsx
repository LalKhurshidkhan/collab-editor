import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthContext.tsx';
import { RequireLogin, RequireLogout } from './auth/guards.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { JoinPage } from './pages/JoinPage.tsx';
import { LogInPage } from './pages/LogInPage.tsx';
import { SignUpPage } from './pages/SignUpPage.tsx';

// The editor is most of our JavaScript. The browser only downloads it for a room.
const RoomPage = lazy(() =>
  import('./pages/RoomPage.tsx').then((module) => ({ default: module.RoomPage })),
);

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<RequireLogout />}>
            <Route path="/login" element={<LogInPage />} />
            <Route path="/signup" element={<SignUpPage />} />
          </Route>
          <Route element={<RequireLogin />}>
            <Route path="/" element={<HomePage />} />
            <Route
              path="/rooms/:roomId"
              element={
                <Suspense>
                  <RoomPage />
                </Suspense>
              }
            />
            <Route path="/join" element={<JoinPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
