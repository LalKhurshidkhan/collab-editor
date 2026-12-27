import { LANGUAGES, type Room } from '@collab/shared';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { Header } from '../components/Header.tsx';
import { LanguageSelect } from '../components/LanguageSelect.tsx';
import { useFetch } from '../useFetch.ts';
import { useSubmit } from '../useSubmit.ts';

export function HomePage() {
  const { data: rooms, error } = useFetch<Room[]>('/rooms');
  return (
    <>
      <Header />
      <main className="page">
        <h1>Your rooms</h1>
        <CreateRoomForm />
        {error && <p role="alert">{error}</p>}
        {rooms && <RoomList rooms={rooms} />}
      </main>
    </>
  );
}

function CreateRoomForm() {
  const navigate = useNavigate();
  const { onSubmit, error, isBusy } = useSubmit(async (form) => {
    const room = await api<Room>('POST', '/rooms', Object.fromEntries(form));
    await navigate(`/rooms/${room.id}`);
  });

  return (
    <form className="create-room" onSubmit={onSubmit}>
      <input
        name="title"
        aria-label="Room name"
        placeholder="Name of the new room"
        maxLength={100}
        required
      />
      <LanguageSelect name="language" />
      <button type="submit" className="primary" disabled={isBusy}>
        Create room
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function RoomList({ rooms }: { rooms: Room[] }) {
  if (rooms.length === 0) {
    return <p className="muted">No rooms yet. Create one above, or open an invite link.</p>;
  }
  return (
    <ul className="room-list">
      {rooms.map((room) => (
        <li key={room.id}>
          <Link to={`/rooms/${room.id}`}>
            <strong>{room.title}</strong>
            <span className="muted">{LANGUAGES[room.language]}</span>
            <span className="muted">{room.role}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
