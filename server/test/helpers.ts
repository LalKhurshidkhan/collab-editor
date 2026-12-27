import { randomBytes } from 'node:crypto';
import { type InviteRole, type Room, RoomClient, type SocketLike } from '@collab/shared';
import type { FastifyInstance } from 'fastify';
import { Client } from 'pg';
import { WebSocket } from 'ws';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';
import { connectToDatabase, type Database, migrateDatabase } from '../src/database.ts';

export const TEST_ORIGIN = 'http://localhost:3000';

export interface TestServer {
  app: FastifyInstance;
  config: Config;
  database: Database;
  /** Address of the running server, for example ws://127.0.0.1:40123. */
  webSocketUrl: string;
  /** Stops the server but keeps its database, as a restart or a deployment would. */
  stop(): Promise<void>;
  /** Stops the server and deletes its database. */
  close(): Promise<void>;
}

/**
 * Starts the real app on a brand new, empty PostgreSQL database. Each test file
 * gets its own database, so files can run at the same time without clashing.
 */
export async function startTestServer(options: ServerOptions = {}): Promise<TestServer> {
  const testDatabase = await createTestDatabase();
  const origin = options.port ? `http://localhost:${options.port}` : TEST_ORIGIN;
  const config = loadConfig({
    DATABASE_URL: testDatabase.url,
    ALLOWED_ORIGINS: origin,
    COOKIE_SECURE: 'false',
  });
  await migrateDatabase(config.databaseUrl);
  const server = await runServer(config, options);
  return {
    ...server,
    async close() {
      await server.stop();
      await testDatabase.drop();
    },
  };
}

export async function createTestDatabase() {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) {
    throw new Error('DATABASE_URL is not set. See "Running the tests" in the README.');
  }
  const name = `test_${randomBytes(8).toString('hex')}`;
  await runAsAdmin(adminUrl, `CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return {
    url: url.href,
    drop: () => runAsAdmin(adminUrl, `DROP DATABASE ${name} WITH (FORCE)`),
  };
}

interface ServerOptions {
  heartbeatMs?: number;
  signUpsPerHour?: number;
  port?: number;
}

/** Starts a server on an existing database. Port 0 lets the system pick a free port. */
export async function runServer(config: Config, options: ServerOptions) {
  const database = connectToDatabase(config.databaseUrl);
  const app = await buildApp({ config, database, ...options });
  const url = await app.listen({ host: '127.0.0.1', port: options.port ?? 0 });
  let isStopped = false;
  return {
    app,
    config,
    database,
    webSocketUrl: url.replace('http', 'ws'),
    async stop() {
      if (!isStopped) {
        isStopped = true;
        await app.close();
        await database.end();
      }
    },
  };
}

async function runAsAdmin(url: string, sql: string): Promise<void> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** A test person with their own cookie, who sends requests like a browser would. */
export class TestBrowser {
  readonly #app: FastifyInstance;
  cookie = '';

  constructor(server: TestServer) {
    this.#app = server.app;
  }

  async send(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: object) {
    const response = await this.#app.inject({
      method,
      url,
      headers: { origin: TEST_ORIGIN, cookie: this.cookie },
      ...(body && { payload: body }),
    });
    const session = response.cookies.find((cookie) => cookie.name === 'session');
    if (session) {
      this.cookie = session.value ? `session=${session.value}` : '';
    }
    return response;
  }
}

export const PASSWORD = 'correct horse battery';

/** Creates an account and returns the logged-in person. */
export async function signUp(server: TestServer, name: string): Promise<TestBrowser> {
  const browser = new TestBrowser(server);
  const response = await browser.send('POST', '/api/signup', {
    email: `${name.toLowerCase()}@example.com`,
    displayName: name,
    password: PASSWORD,
  });
  if (response.statusCode !== 201) {
    throw new Error(`Sign-up failed: ${response.body}`);
  }
  return browser;
}

export async function createRoom(owner: TestBrowser): Promise<Room> {
  const response = await owner.send('POST', '/api/rooms', { title: 'Test', language: 'plain' });
  return response.json();
}

export async function invite(
  owner: TestBrowser,
  roomId: string,
  role: InviteRole,
  guest: TestBrowser,
): Promise<void> {
  const { token } = (await owner.send('POST', `/api/rooms/${roomId}/invites`, { role })).json();
  await guest.send('POST', '/api/invites/accept', { token });
}

export function openSocket(
  server: Pick<TestServer, 'webSocketUrl'>,
  roomId: string,
  headers: { cookie?: string; origin?: string },
): WebSocket {
  return new WebSocket(`${server.webSocketUrl}/ws/rooms/${roomId}`, { headers });
}

/** Opens a room with the same client code that the web app uses. */
export function openRoom(
  server: Pick<TestServer, 'webSocketUrl'>,
  person: TestBrowser,
  roomId: string,
): RoomClient {
  const client = new RoomClient({
    createSocket: () =>
      openSocket(server, roomId, { cookie: person.cookie, origin: TEST_ORIGIN }) as SocketLike,
    isAccessRefused: async () => {
      const response = await person.send('GET', `/api/rooms/${roomId}`);
      return response.statusCode === 401 || response.statusCode === 404;
    },
  });
  client.connect();
  return client;
}
