import { canManagePeople, type Language, type RoomClient, type RoomInfo } from '@collab/shared';
import { type ReactNode, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api.ts';
import { CopyButton } from '../components/CopyButton.tsx';
import { Header } from '../components/Header.tsx';
import { LanguageSelect } from '../components/LanguageSelect.tsx';
import { RoomTitle } from '../components/RoomTitle.tsx';
import { ShareDialog } from '../components/ShareDialog.tsx';
import { CodeEditor } from '../editor/CodeEditor.tsx';
import { PeopleList } from '../editor/PeopleList.tsx';
import { useRoomClient, useRoomState } from '../editor/useRoomClient.ts';
import { HistoryPanel } from '../history/HistoryPanel.tsx';
import { VersionPreview } from '../history/VersionPreview.tsx';

export function RoomPage() {
  const { roomId = '' } = useParams();
  const { client, rejectedText } = useRoomClient(roomId);
  return client && <OpenRoom roomId={roomId} client={client} rejectedText={rejectedText} />;
}

interface OpenRoomProps {
  roomId: string;
  client: RoomClient;
  /** What a person typed offline while somebody made them a viewer. */
  rejectedText: string | null;
}

function OpenRoom({ roomId, client, rejectedText }: OpenRoomProps) {
  const { room, status, closeReason } = useRoomState(client);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);

  function closeHistory(): void {
    setIsHistoryOpen(false);
    setPreviewId(null);
  }

  if (closeReason === 'noAccess') {
    return (
      <>
        <Header />
        <main className="page">
          <h1>You cannot open this room</h1>
          <p>It does not exist, or you do not have access. Ask its owner for an invite link.</p>
          <p>
            <Link to="/">Go to your rooms</Link>
          </p>
        </main>
      </>
    );
  }
  if (!room) {
    return (
      <>
        <Header />
        <main className="page">
          <p className="muted">Opening the room…</p>
        </main>
      </>
    );
  }

  // The server saves and restores versions, so both need a connection.
  const canChangeHistory = client.canEdit && status === 'online';
  return (
    <div className="room">
      <RoomHeader roomId={roomId} client={client} room={room}>
        <button
          type="button"
          aria-expanded={isHistoryOpen}
          onClick={isHistoryOpen ? closeHistory : () => setIsHistoryOpen(true)}
        >
          History
        </button>
      </RoomHeader>
      <div role="status">
        <Notices client={client} rejectedText={rejectedText} />
      </div>
      <div className="room-body">
        <main>
          {/* The live editor stays connected behind a preview. It is only hidden. */}
          <div className="live-document" hidden={previewId !== null}>
            <CodeEditor client={client} language={room.language} isEditable={client.canEdit} />
          </div>
          {previewId && (
            <VersionPreview
              key={previewId}
              roomId={roomId}
              versionId={previewId}
              language={room.language}
              canRestore={canChangeHistory}
              onLeave={() => setPreviewId(null)}
            />
          )}
        </main>
        {isHistoryOpen && (
          <HistoryPanel
            roomId={roomId}
            latestVersionId={room.latestVersionId}
            canSave={canChangeHistory}
            selectedId={previewId}
            onSelect={setPreviewId}
            onClose={closeHistory}
          />
        )}
      </div>
    </div>
  );
}

interface RoomHeaderProps {
  roomId: string;
  client: RoomClient;
  room: RoomInfo;
  children: ReactNode;
}

function RoomHeader({ roomId, client, room, children }: RoomHeaderProps) {
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The new name or language comes back over the WebSocket, for everybody at once.
  async function update(changes: { title?: string; language?: Language }): Promise<void> {
    try {
      await api('PATCH', `/rooms/${roomId}`, changes);
      setError(null);
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }

  return (
    <Header>
      <RoomTitle
        title={room.title}
        isEditable={client.canEdit}
        onRename={(title) => update({ title })}
      />
      <LanguageSelect
        value={room.language}
        disabled={!client.canEdit}
        onChange={(event) => update({ language: event.target.value as Language })}
      />
      {error && <p role="alert">{error}</p>}
      <PeopleList client={client} myColor={room.color} />
      {!client.canEdit && <span className="muted">View only</span>}
      {children}
      {canManagePeople(room.role) && (
        <button type="button" className="primary" onClick={() => setIsSharing(true)}>
          Share
        </button>
      )}
      {isSharing && <ShareDialog roomId={roomId} onClose={() => setIsSharing(false)} />}
    </Header>
  );
}

/** Tells people about problems with the connection, and what happens to their text. */
function Notices({ client, rejectedText }: Omit<OpenRoomProps, 'roomId'>) {
  const { status, closeReason, hasUnsentChanges } = useRoomState(client);

  if (closeReason === 'tooLarge') {
    return (
      <p className="notice">
        Your last change is too large to send, so editing has stopped.
        <CopyButton text={client.text.toString()} label="Copy my text" />
      </p>
    );
  }
  if (status !== 'online') {
    return (
      <p className="notice">
        {hasUnsentChanges
          ? 'You are offline. Your changes are kept here and will be sent when you are back. Keep this tab open.'
          : 'You are offline. You can keep typing. Trying to reconnect…'}
      </p>
    );
  }
  if (rejectedText !== null) {
    return (
      <p className="notice">
        You became a viewer while you were offline, so your last changes were not added.
        <CopyButton text={rejectedText} label="Copy my text" />
      </p>
    );
  }
  return null;
}
