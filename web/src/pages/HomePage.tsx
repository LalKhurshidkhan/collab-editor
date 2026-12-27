import { Header } from '../components/Header.tsx';

export function HomePage() {
  return (
    <>
      <Header />
      <main className="page">
        <h1>Your rooms</h1>
        <p className="muted">Rooms arrive in the next stage.</p>
      </main>
    </>
  );
}
