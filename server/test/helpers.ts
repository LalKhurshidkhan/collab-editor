import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Client } from 'pg';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';
import { connectToDatabase, type Database, migrateDatabase } from '../src/database.ts';

export const TEST_ORIGIN = 'http://localhost:3000';

export interface TestServer {
  app: FastifyInstance;
  config: Config;
  database: Database;
  close(): Promise<void>;
}

/**
 * Starts the real app on a brand new, empty PostgreSQL database. Each test file
 * gets its own database, so files can run at the same time without clashing.
 */
export async function startTestServer(): Promise<TestServer> {
  const adminUrl = process.env.DATABASE_URL;
  if (!adminUrl) {
    throw new Error('DATABASE_URL is not set. See "Running the tests" in the README.');
  }

  const databaseName = `test_${randomBytes(8).toString('hex')}`;
  await runAsAdmin(adminUrl, `CREATE DATABASE ${databaseName}`);

  const testUrl = new URL(adminUrl);
  testUrl.pathname = `/${databaseName}`;
  const config = loadConfig({
    DATABASE_URL: testUrl.href,
    ALLOWED_ORIGINS: TEST_ORIGIN,
    COOKIE_SECURE: 'false',
  });

  await migrateDatabase(config.databaseUrl);
  const database = connectToDatabase(config.databaseUrl);
  const app = await buildApp({ config, database });

  return {
    app,
    config,
    database,
    async close() {
      await app.close();
      await database.end();
      await runAsAdmin(adminUrl, `DROP DATABASE ${databaseName} WITH (FORCE)`);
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
