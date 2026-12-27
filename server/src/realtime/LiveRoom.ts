import {
  CloseCode,
  decodeMessage,
  encodeAwareness,
  encodeRoomInfo,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  MAX_DOCUMENT_BYTES,
  PERSON_COLOR_COUNT,
  personColor,
  TEXT_NAME,
} from '@collab/shared';
import { Awareness, applyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { replaceText } from '../versions/replaceText.ts';
import type { Access } from './access.ts';
import type { Connection } from './Connection.ts';
import { DocumentSaver } from './DocumentSaver.ts';
import { readCursorId, signCursor, toPerson } from './presence.ts';

interface LiveRoomOptions {
  savedDocument: Uint8Array | null;
  /** Stores the binary document, and is also given its plain text. */
  save: (document: Uint8Array, text: string) => Promise<void>;
  onSaveError: (error: unknown) => void;
}

/**
 * A room that at least one person has open. It holds the document in memory,
 * passes changes between the connections, and enforces each person's role.
 *
 * Node runs all of this on one thread. Code between two `await`s cannot be
 * interrupted, so unlike in multithreaded C++ there is no mutex here. Every method
 * below that touches the document or the connections runs from start to end.
 */
export class LiveRoom {
  readonly connections = new Set<Connection>();
  readonly #doc = new Y.Doc();
  readonly #awareness = new Awareness(this.#doc);
  readonly #saver: DocumentSaver;
  /** Which connection each cursor belongs to. */
  readonly #cursorOwners = new Map<number, Connection>();
  /** Colour number per person, so two tabs of one person look the same. */
  readonly #colors = new Map<string, number>();
  #documentBytes: number;

  constructor({ savedDocument, save, onSaveError }: LiveRoomOptions) {
    this.#awareness.setLocalState(null); // The server itself has no cursor.
    if (savedDocument) {
      Y.applyUpdate(this.#doc, savedDocument);
    }
    this.#documentBytes = savedDocument?.byteLength ?? 0;
    this.#saver = new DocumentSaver({
      write: () => {
        const document = Y.encodeStateAsUpdate(this.#doc);
        this.#documentBytes = document.byteLength;
        return save(document, this.text);
      },
      onError: onSaveError,
    });

    // Yjs calls these after every change. `origin` is the connection it came from,
    // which already has the change.
    this.#doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.#documentBytes += update.byteLength;
      this.#saver.markChanged();
      this.#broadcast(encodeUpdate(update), origin);
    });
    this.#awareness.on('update', ({ added, updated, removed }: AwarenessChange, origin: unknown) =>
      this.#broadcast(encodeAwareness(this.#awareness, [...added, ...updated, ...removed]), origin),
    );
  }

  get text(): string {
    return this.#doc.getText(TEXT_NAME).toString();
  }

  /** Changes the text on behalf of the server. Everybody receives it like any other edit. */
  replaceText(newContent: string): void {
    replaceText(this.#doc.getText(TEXT_NAME), newContent);
  }

  join(connection: Connection): void {
    this.connections.add(connection);
    this.#pickColor(connection.access.user.id);
    this.#sendRoomInfo(connection);
    if (connection.canEdit) {
      this.#askForMissingEdits(connection);
    }
    const cursors = [...this.#awareness.getStates().keys()];
    if (cursors.length > 0) {
      connection.send(encodeAwareness(this.#awareness, cursors));
    }
  }

  leave(connection: Connection): void {
    this.connections.delete(connection);
    const { cursorId, access } = connection;
    if (cursorId !== undefined && this.#cursorOwners.get(cursorId) === connection) {
      removeAwarenessStates(this.#awareness, [cursorId], null);
      this.#awareness.meta.delete(cursorId); // Or it would stay in memory for every visit.
      this.#cursorOwners.delete(cursorId);
    }
    if (![...this.connections].some((other) => other.access.user.id === access.user.id)) {
      this.#colors.delete(access.user.id);
    }
  }

  /** Handles one message from a client. Nothing in it is trusted, and bad data throws. */
  receive(connection: Connection, data: Uint8Array): void {
    const message = decodeMessage(data);
    switch (message.type) {
      case 'syncStep1':
        connection.send(encodeSyncStep2(this.#doc, message.stateVector));
        break;
      case 'syncStep2':
      case 'update':
        this.#receiveEdit(connection, message.update);
        break;
      case 'awareness':
        this.#receiveCursor(connection, message.update);
        break;
      default:
        throw new Error(`Clients may not send "${message.type}" messages`);
    }
  }

  /** Applies a fresh access check to an open connection. */
  updateAccess(connection: Connection, access: Access): void {
    const couldEdit = connection.canEdit;
    connection.access = access;
    this.#sendRoomInfo(connection);
    if (!couldEdit && connection.canEdit) {
      this.#askForMissingEdits(connection);
    }
  }

  saveUntilStored(): Promise<void> {
    return this.#saver.saveUntilStored();
  }

  destroy(): void {
    this.#doc.destroy(); // This also stops the awareness timer.
  }

  /** The one place where changes enter the document, so the one place to check the role. */
  #receiveEdit(connection: Connection, update: Uint8Array): void {
    if (!connection.canEdit) {
      connection.close(CloseCode.editNotAllowed);
      return;
    }
    if (this.#documentBytes + update.byteLength > MAX_DOCUMENT_BYTES) {
      connection.close(CloseCode.documentTooLarge);
      return;
    }
    Y.decodeUpdate(update); // Throws on broken data, before it can touch the document.
    Y.applyUpdate(this.#doc, update, connection);
  }

  #receiveCursor(connection: Connection, update: Uint8Array): void {
    const cursorId = readCursorId(update);
    const { user } = connection.access;

    // After a lost connection, the same tab can come back before we notice that its
    // old connection is dead. The same person may take over, but nobody else.
    const owner = this.#cursorOwners.get(cursorId);
    const isTakenByOther = owner !== undefined && owner.access.user.id !== user.id;
    const isSecondCursor = connection.cursorId !== undefined && connection.cursorId !== cursorId;
    if (isTakenByOther || isSecondCursor) {
      throw new Error('This cursor belongs to somebody else');
    }

    const signed = signCursor(update, toPerson(user, this.#pickColor(user.id)));
    connection.cursorId = cursorId;
    this.#cursorOwners.set(cursorId, connection);
    applyAwarenessUpdate(this.#awareness, signed, connection);
  }

  #askForMissingEdits(connection: Connection): void {
    connection.send(encodeSyncStep1(this.#doc));
  }

  #sendRoomInfo(connection: Connection): void {
    const { user, room } = connection.access;
    connection.send(
      encodeRoomInfo({
        title: room.title,
        language: room.language,
        latestVersionId: room.latestVersionId,
        role: room.role,
        color: personColor(this.#pickColor(user.id)),
      }),
    );
  }

  /** Gives each person the colour that the fewest others in the room have. */
  #pickColor(userId: string): number {
    const existing = this.#colors.get(userId);
    if (existing !== undefined) {
      return existing;
    }
    const uses = new Array<number>(PERSON_COLOR_COUNT).fill(0);
    for (const color of this.#colors.values()) {
      uses[color] = (uses[color] ?? 0) + 1;
    }
    const color = uses.indexOf(Math.min(...uses));
    this.#colors.set(userId, color);
    return color;
  }

  #broadcast(message: Uint8Array, except: unknown): void {
    for (const connection of this.connections) {
      if (connection !== except) {
        connection.send(message);
      }
    }
  }
}

interface AwarenessChange {
  added: number[];
  updated: number[];
  removed: number[];
}
