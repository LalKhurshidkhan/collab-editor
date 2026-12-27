import type { IncomingMessage } from 'node:http';
import { canEdit } from '@collab/shared';
import { WebSocket } from 'ws';
import type { Access } from './access.ts';

/** Unsent data allowed per connection. More than this means it cannot keep up. */
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;

/** One open browser tab: its socket, and what the server knows about the person. */
export class Connection {
  readonly socket: WebSocket;
  /** Kept to check the login again while the connection is open. */
  readonly cookieHeader: string | undefined;
  access: Access;
  /** The Yjs client id of this tab's cursor, once it has sent one. */
  cursorId: number | undefined;
  /** Set to false with every ping, and back to true by the answer. */
  isAlive = true;
  /** Counts access checks, so that a slow old answer never replaces a newer one. */
  latestCheck = 0;

  constructor(socket: WebSocket, request: IncomingMessage, access: Access) {
    this.socket = socket;
    this.cookieHeader = request.headers.cookie;
    this.access = access;
    socket.on('pong', () => {
      this.isAlive = true;
    });
  }

  get canEdit(): boolean {
    return canEdit(this.access.room.role);
  }

  get isOpen(): boolean {
    return this.socket.readyState === WebSocket.OPEN;
  }

  send(message: Uint8Array): void {
    if (!this.isOpen) {
      return;
    }
    if (this.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      // Its messages would pile up in our memory. After reconnecting it gets
      // everything it missed in one step.
      this.socket.terminate();
      return;
    }
    this.socket.send(message);
  }

  close(code: number): void {
    this.socket.close(code);
  }
}
