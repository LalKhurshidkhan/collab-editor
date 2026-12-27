import { Awareness, applyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { canEdit } from '../roles.ts';
import {
  CloseCode,
  decodeMessage,
  encodeAwareness,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  type Message,
  type RoomInfo,
  TEXT_NAME,
} from './protocol.ts';

const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 10_000;
/** The server sends something every 20 seconds, so this much silence means a dead line. */
const SILENCE_LIMIT_MS = 50_000;

export interface RoomState {
  status: 'connecting' | 'online' | 'offline' | 'closed';
  /** Set when the status is "closed": trying again would not help. */
  closeReason: 'noAccess' | 'tooLarge' | null;
  /** Empty until the server has answered for the first time. */
  room: RoomInfo | null;
  /** True while this client has changes that the server does not have. */
  hasUnsentChanges: boolean;
}

/** The parts of a WebSocket we use. Both the browser's and the ws library's have them. */
export interface SocketLike {
  binaryType: string;
  onopen: ((event: never) => void) | null;
  onmessage: ((event: never) => void) | null;
  onclose: ((event: never) => void) | null;
  onerror: ((event: never) => void) | null;
  send(data: Uint8Array<ArrayBuffer>): void;
  close(): void;
}

export interface RoomClientOptions {
  createSocket: () => SocketLike;
  /**
   * Asked when a connection could not be opened. A browser does not tell a page
   * whether the server said no or the network is down, so we have to find out.
   */
  isAccessRefused: () => Promise<boolean>;
}

/**
 * One person's copy of a room's document, kept in step with the server.
 *
 * Typing always changes the local copy first, so it never waits for the network.
 * After a lost connection, client and server each say what they already have and
 * send each other only what is missing. Yjs merges it.
 */
export class RoomClient {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText(TEXT_NAME);
  readonly awareness = new Awareness(this.doc);

  readonly #options: RoomClientOptions;
  readonly #listeners = new Set<() => void>();
  readonly #silenceTimer: ReturnType<typeof setInterval>;
  #state: RoomState = {
    status: 'connecting',
    closeReason: null,
    room: null,
    hasUnsentChanges: false,
  };
  #socket: SocketLike | null = null;
  #isSocketOpen = false;
  /** False after `disconnect`, so that no planned retry connects again by itself. */
  #wantsConnection = false;
  /** True once the server has everything we typed before this connection. */
  #isServerUpToDate = false;
  #failedAttempts = 0;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #lastMessageAt = 0;

  constructor(options: RoomClientOptions) {
    this.#options = options;
    this.doc.on('update', this.#onDocumentUpdate);
    this.awareness.on('update', this.#onAwarenessUpdate);
    this.#silenceTimer = setInterval(() => this.#reconnectIfSilent(), 5000);
  }

  get state(): RoomState {
    return this.#state;
  }

  /** Whether this person may type, as far as the client knows. */
  get canEdit(): boolean {
    return this.#state.room !== null && canEdit(this.#state.room.role);
  }

  /** Calls the listener after every change of `state`. Returns a function that stops it. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  connect(): void {
    if (this.#socket || this.#state.status === 'closed') {
      return;
    }
    this.#wantsConnection = true;
    clearTimeout(this.#retryTimer);
    if (this.#state.status !== 'connecting') {
      this.#setState({ status: 'connecting' });
    }
    this.#lastMessageAt = Date.now();

    const socket = this.#options.createSocket();
    this.#socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      this.#isSocketOpen = true;
      socket.send(encodeSyncStep1(this.doc));
      // Others ignore a cursor message unless its counter went up. Setting the same
      // state again raises the counter, so our cursor is back straight away.
      this.awareness.setLocalState(this.awareness.getLocalState());
    };
    socket.onmessage = ({ data }: { data: ArrayBuffer }) => {
      this.#lastMessageAt = Date.now();
      this.#handleMessage(decodeMessage(new Uint8Array(data)));
    };
    socket.onclose = ({ code }: { code: number }) => {
      const wasOpened = this.#isSocketOpen;
      this.#dropSocket();
      this.#handleClose(code, wasOpened);
    };
    // A close event always follows an error event, and that is where we act.
    socket.onerror = () => {};
  }

  /** Goes offline until `connect` is called. Typing still works. */
  disconnect(): void {
    this.#wantsConnection = false;
    clearTimeout(this.#retryTimer);
    this.#dropSocket();
    if (this.#state.status !== 'closed') {
      this.#setState({ status: 'offline' });
    }
  }

  destroy(): void {
    this.awareness.destroy(); // Tells the others that our cursor is gone.
    this.#wantsConnection = false;
    clearInterval(this.#silenceTimer);
    clearTimeout(this.#retryTimer);
    this.#dropSocket();
    this.#listeners.clear();
    this.doc.destroy();
  }

  readonly #onDocumentUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this) {
      return; // This change came from the server.
    }
    if (this.#isServerUpToDate) {
      this.#socket?.send(encodeUpdate(update));
    } else if (!this.#state.hasUnsentChanges) {
      this.#setState({ hasUnsentChanges: true });
    }
  };

  readonly #onAwarenessUpdate = (_change: unknown, origin: unknown): void => {
    if (origin === 'local' && this.#isSocketOpen) {
      this.#socket?.send(encodeAwareness(this.awareness, [this.awareness.clientID]));
    }
  };

  #handleMessage(message: Message): void {
    switch (message.type) {
      case 'room':
        this.#setState({ room: message.room });
        if (!this.canEdit) {
          this.#isServerUpToDate = false; // Changes are not welcome any more.
        }
        break;
      case 'syncStep1':
        // The server only asks people who may edit. Answer with what it is missing.
        this.#socket?.send(encodeSyncStep2(this.doc, message.stateVector));
        this.#isServerUpToDate = true;
        this.#setState({ hasUnsentChanges: false });
        break;
      case 'syncStep2':
        Y.applyUpdate(this.doc, message.update, this);
        this.#failedAttempts = 0;
        this.#setState({ status: 'online' });
        break;
      case 'update':
        Y.applyUpdate(this.doc, message.update, this);
        break;
      case 'awareness':
        applyAwarenessUpdate(this.awareness, message.update, this);
        break;
    }
  }

  async #handleClose(code: number, wasOpened: boolean): Promise<void> {
    if (code === CloseCode.accessLost) {
      this.#setState({ status: 'closed', closeReason: 'noAccess' });
      return;
    }
    if (code === CloseCode.messageTooLarge || code === CloseCode.documentTooLarge) {
      this.#setState({ status: 'closed', closeReason: 'tooLarge', hasUnsentChanges: true });
      return;
    }

    this.#setState({ status: 'offline' });
    if (!wasOpened && (await this.#options.isAccessRefused())) {
      this.#setState({ status: 'closed', closeReason: 'noAccess' });
      return;
    }
    this.#scheduleRetry();
  }

  /**
   * Waits longer after each failure. The random part spreads clients out, so they do
   * not all come back in the same moment after the server restarts.
   */
  #scheduleRetry(): void {
    if (!this.#wantsConnection || this.#socket) {
      return;
    }
    const longest = Math.min(FIRST_RETRY_MS * 2 ** this.#failedAttempts, LONGEST_RETRY_MS);
    this.#failedAttempts += 1;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => this.connect(), longest * (0.5 + Math.random() / 2));
  }

  #reconnectIfSilent(): void {
    if (this.#socket && Date.now() - this.#lastMessageAt > SILENCE_LIMIT_MS) {
      this.#dropSocket();
      this.#setState({ status: 'offline' });
      this.connect();
    }
  }

  #dropSocket(): void {
    const socket = this.#socket;
    if (!socket) {
      return;
    }
    this.#socket = null;
    this.#isSocketOpen = false;
    this.#isServerUpToDate = false;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.close();
    this.#forgetOtherCursors();
  }

  #forgetOtherCursors(): void {
    const others = [...this.awareness.meta.keys()].filter((id) => id !== this.awareness.clientID);
    removeAwarenessStates(this.awareness, others, this);
    for (const id of others) {
      // Forget their counters too. Otherwise a cursor that did not move while we were
      // away would look like old news after we reconnect, and stay invisible.
      this.awareness.meta.delete(id);
    }
  }

  #setState(change: Partial<RoomState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
