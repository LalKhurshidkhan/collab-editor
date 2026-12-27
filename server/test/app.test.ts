import { afterAll, beforeAll, expect, test } from 'vitest';
import { migrateDatabase } from '../src/database.ts';
import { startTestServer, type TestServer } from './helpers.ts';

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

test('the health check reaches the database', async () => {
  const response = await server.app.inject('/api/health');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});

test('an unknown API path is a 404 with a JSON body', async () => {
  const response = await server.app.inject('/api/nothing-here');
  expect(response.statusCode).toBe(404);
  expect(response.json()).toEqual({ error: 'Not found' });
});

test('running the migrations a second time changes nothing', async () => {
  const count = () => server.database.query('SELECT count(*)::int AS n FROM migrations');
  const before = await count();
  await migrateDatabase(server.config.databaseUrl);
  const after = await count();
  expect(before.rows[0].n).toBeGreaterThan(0);
  expect(after.rows[0].n).toBe(before.rows[0].n);
});
