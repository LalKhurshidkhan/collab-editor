import { RoomClient, type RoomState } from '@collab/shared';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ApiError, api } from '../api.ts';

/** Opens a room while the component is on the page, and closes it afterwards. */
export function useRoomClient(roomId: string) {
  const [client, setClient] = useState<RoomClient | null>(null);
  const [copyNumber, setCopyNumber] = useState(1);
  const [rejectedText, setRejectedText] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new copyNumber asks for a new client.
  useEffect(() => {
    const newClient = createRoomClient(roomId);
    setClient(newClient);
    newClient.connect();

    let couldEdit = false;
    newClient.subscribe(() => {
      if (couldEdit && !newClient.canEdit) {
        // This person is now a viewer. Their copy may hold changes that the server
        // will not take, so start again from the server's document.
        if (newClient.state.hasUnsentChanges) {
          setRejectedText(newClient.text.toString());
        }
        setCopyNumber((number) => number + 1);
      }
      couldEdit = newClient.canEdit;
    });

    // Without these, a browser can take a minute to notice a lost connection.
    const goOnline = () => newClient.connect();
    const goOffline = () => newClient.disconnect();
    const warnAboutUnsentChanges = (event: BeforeUnloadEvent) => {
      if (newClient.state.hasUnsentChanges) {
        event.preventDefault(); // The browser asks "Leave this page?"
      }
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('beforeunload', warnAboutUnsentChanges);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('beforeunload', warnAboutUnsentChanges);
      newClient.destroy();
    };
  }, [roomId, copyNumber]);

  return { client, rejectedText };
}

/** Re-renders the component whenever the client's state changes. */
export function useRoomState(client: RoomClient): RoomState {
  const subscribe = useCallback((listener: () => void) => client.subscribe(listener), [client]);
  return useSyncExternalStore(subscribe, () => client.state);
}

function createRoomClient(roomId: string): RoomClient {
  const url = new URL(`/ws/rooms/${roomId}`, window.location.href);
  url.protocol = url.protocol.replace('http', 'ws');
  return new RoomClient({
    createSocket: () => new WebSocket(url),
    isAccessRefused: async () => {
      try {
        await api('GET', `/rooms/${roomId}`);
        return false;
      } catch (error) {
        return error instanceof ApiError && (error.status === 401 || error.status === 404);
      }
    },
  });
}
