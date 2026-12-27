import { type IncomingMessage, STATUS_CODES } from 'node:http';
import type { Duplex } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { CloseCode, MAX_MESSAGE_BYTES } from '@collab/shared';
import type { FastifyBaseLogger } from 'fastify';
import { type WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { Database } from '../database.ts';
import { type Access, checkAccess } from './access.ts';
import { Connection } from './Connection.ts';
import { loadDocument, saveDocument } from './documentStore.ts';
import { LiveRoom } from './LiveRoom.ts';
import { RoomRegistry } from './RoomRegistry.ts';

const ROOM_PATH = /^\/ws\/rooms\/([^/?]+)$/;

interface RealtimeOptions {
  config: Config;
  database: Database;
  log: FastifyBaseLogger;
  heartbeatMs: number;
}

/** Accepts WebSocket connections and puts each one into its room. */
export class RealtimeServer {
  readonly #config: Config;
  readonly #database: Database;
  readonly #log: FastifyBaseLogger;
  readonly #rooms: RoomRegistry;
  readonly #sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  readonly #heartbeat: ReturnType<typeof setInterval>;

  constructor({ config, database, log, heartbeatMs }: RealtimeOptions) {
    this.#config = config;
    this.#database = database;
    this.#log = log;
    this.#rooms = new RoomRegistry(
      async (roomId) =>
        new LiveRoom({
          savedDocument: await loadDocument(database, roomId),
          saveDocument: (document) => saveDocument(database, roomId, document),
          onSaveError: (error) => log.error(error, `Could not save room ${roomId}, will retry`),
        }),
    );
    this.#heartbeat = setInterval(() => this.#checkEverybody(), heartbeatMs);
  }

  /**
   * Handles a browser's request to open a WebSocket. It is still a normal HTTP
   * request at this point, so somebody without access gets an HTTP error and never
   * has a WebSocket at all.
   */
  readonly handleUpgrade = async (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> => {
    socket.on('error', () => socket.destroy());
    try {
      const roomId = readRoomId(request);
      if (!roomId) {
        return refuse(socket, 404);
      }
      // Browsers do not apply their cross-origin rules to WebSockets. Without this
      // check, any website could connect with the visitor's cookie.
      if (!this.#config.allowedOrigins.has(request.headers.origin ?? '')) {
        return refuse(socket, 403);
      }
      const access = await checkAccess(this.#database, request.headers.cookie, roomId);
      if (access === 'notLoggedIn') {
        return refuse(socket, 401);
      }
      if (access === 'noRoom') {
        return refuse(socket, 404);
      }

      const room = await this.#rooms.acquire(roomId);
      let isUpgraded = false;
      this.#sockets.handleUpgrade(request, socket, head, (webSocket) => {
        isUpgraded = true;
        this.#start(webSocket, request, access, room);
      });
      if (!isUpgraded) {
        await this.#rooms.release(roomId); // The ws library refused the request.
      }
    } catch (error) {
      this.#log.error(error);
      refuse(socket, 500);
    }
  };

  /** Call this after changing a room or its members, so open connections follow at once. */
  async refreshRoom(roomId: string): Promise<void> {
    const room = await this.#rooms.find(roomId);
    if (room) {
      await Promise.all([...room.connections].map((each) => this.#checkAgain(room, each)));
    }
  }

  /** Saves everything and closes all connections. The clients will reconnect later. */
  async close(): Promise<void> {
    clearInterval(this.#heartbeat);
    const rooms = await this.#rooms.all();
    for (const room of rooms) {
      for (const connection of room.connections) {
        connection.close(CloseCode.goingAway);
      }
    }
    // Rooms also save when the last person leaves. Saving here as well means a browser
    // that is slow to hang up cannot hold up the changes.
    await Promise.all(rooms.map((room) => room.save()));

    // Give the browsers a moment to say goodbye, then hang up.
    for (let i = 0; i < 20 && this.#sockets.clients.size > 0; i += 1) {
      await sleep(50);
    }
    for (const socket of this.#sockets.clients) {
      socket.terminate();
    }
  }

  #start(socket: WebSocket, request: IncomingMessage, access: Access, room: LiveRoom): void {
    const connection = new Connection(socket, request, access);
    socket.on('error', (error) => this.#log.info(error, 'WebSocket error'));
    socket.on('message', (data: Buffer, isBinary) => {
      if (!connection.isOpen) {
        return; // We are already closing it.
      }
      try {
        if (!isBinary) {
          throw new Error('Text messages are not part of the protocol');
        }
        room.receive(connection, data);
      } catch (error) {
        this.#log.info(error, 'Closing a connection after a bad message');
        connection.close(CloseCode.badMessage);
      }
    });
    socket.on('close', () => {
      room.leave(connection);
      this.#rooms.release(access.room.id);
    });
    room.join(connection);

    // The document took a moment to load. Check once more, in case the owner changed
    // this person's access in the meantime.
    this.#checkAgain(room, connection);
  }

  /**
   * Checks the login and the role of an open connection again. This runs right after
   * a change, and for everybody on each heartbeat, which also catches logouts and
   * expired sessions.
   */
  async #checkAgain(room: LiveRoom, connection: Connection): Promise<void> {
    connection.latestCheck += 1;
    const thisCheck = connection.latestCheck;
    try {
      const access = await checkAccess(
        this.#database,
        connection.cookieHeader,
        connection.access.room.id,
      );
      if (thisCheck !== connection.latestCheck) {
        return; // A newer check has started, and its answer is the right one.
      }
      if (typeof access === 'string') {
        connection.close(CloseCode.accessLost);
      } else {
        room.updateAccess(connection, access);
      }
    } catch (error) {
      // The database is away. Let people keep typing, and check on the next heartbeat.
      this.#log.error(error);
    }
  }

  async #checkEverybody(): Promise<void> {
    for (const room of await this.#rooms.all()) {
      for (const connection of room.connections) {
        if (!connection.isAlive) {
          // No answer since the last heartbeat, for example because a laptop was closed.
          connection.socket.terminate();
          continue;
        }
        connection.isAlive = false;
        connection.socket.ping();
        this.#checkAgain(room, connection);
      }
    }
  }
}

function readRoomId(request: IncomingMessage): string | undefined {
  return z.uuid().safeParse(ROOM_PATH.exec(request.url ?? '')?.[1]).data;
}

function refuse(socket: Duplex, status: 401 | 403 | 404 | 500): void {
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
}
