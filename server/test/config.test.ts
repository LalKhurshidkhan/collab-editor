import { expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';

const valid = {
  DATABASE_URL: 'postgres://localhost/collab',
  ALLOWED_ORIGINS: 'http://localhost:3000, http://localhost:5173',
};

test('reads several allowed origins', () => {
  const config = loadConfig(valid);
  expect([...config.allowedOrigins]).toEqual(['http://localhost:3000', 'http://localhost:5173']);
});

test('uses secure cookies unless they are turned off', () => {
  expect(loadConfig(valid).cookieSecure).toBe(true);
  expect(loadConfig({ ...valid, COOKIE_SECURE: 'false' }).cookieSecure).toBe(false);
});

test('refuses to start when a setting is missing, and names it', () => {
  expect(() => loadConfig({ ALLOWED_ORIGINS: valid.ALLOWED_ORIGINS })).toThrow(/DATABASE_URL/);
});
