import { canEdit, canManagePeople, type Language, type Room } from '@collab/shared';
import { type SyntheticEvent, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api.ts';
import { Header } from '../components/Header.tsx';
import { LanguageSelect } from '../components/LanguageSelect.tsx';
import { ShareDialog } from '../components/ShareDialog.tsx';
import { useFetch } from '../useFetch.ts';

export function RoomPage() {
  const { roomId } = useParams();
  const { data: room, error, reload } = useFetch<Room>(`/rooms/${roomId}`);

  if (error) {
    return (
      <>
        <Header />
        <main className="page">
          <p role="alert">{error}</p>
          <p>
            <Link to="/">Go to your rooms</Link>
          </p>
        </main>
      </>
    );
  }
  return room && <RoomView room={room} onChange={reload} />;
}

function RoomView({ room, onChange }: { room: Room; onChange: () => Promise<void> }) {
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function update(changes: { title?: string; language?: Language }): Promise<void> {
    try {
      await api('PATCH', `/rooms/${room.id}`, changes);
      setError(null);
    } catch (problem) {
      setError(errorMessage(problem));
    }
    await onChange();
  }

  return (
    <>
      <Header>
        <RoomTitle
          key={room.title}
          title={room.title}
          isEditable={canEdit(room.role)}
          onRename={(title) => update({ title })}
        />
        <LanguageSelect
          value={room.language}
          disabled={!canEdit(room.role)}
          onChange={(event) => update({ language: event.target.value as Language })}
        />
        {canManagePeople(room.role) && (
          <button type="button" className="primary" onClick={() => setIsSharing(true)}>
            Share
          </button>
        )}
      </Header>
      {error && <p role="alert">{error}</p>}
      {isSharing && <ShareDialog roomId={room.id} onClose={() => setIsSharing(false)} />}
      <main className="page">
        <p className="muted">
          You are {room.role === 'viewer' ? 'a viewer' : `an ${room.role}`} of this room. The editor
          arrives in the next stage.
        </p>
      </main>
    </>
  );
}

interface RoomTitleProps {
  title: string;
  isEditable: boolean;
  onRename: (title: string) => void;
}

/** The room name. Editors can click it and type; it saves on Enter or when they leave it. */
function RoomTitle({ title, isEditable, onRename }: RoomTitleProps) {
  if (!isEditable) {
    return <h1 className="room-title">{title}</h1>;
  }

  function save(event: SyntheticEvent<HTMLInputElement>): void {
    const newTitle = event.currentTarget.value.trim();
    if (newTitle && newTitle !== title) {
      onRename(newTitle);
    } else {
      event.currentTarget.value = title;
    }
  }

  return (
    <input
      className="room-title"
      aria-label="Room name"
      defaultValue={title}
      maxLength={100}
      onBlur={save}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
    />
  );
}
