import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { PASSWORD, signUp, startTestServer, TestBrowser, type TestServer } from './helpers.ts';

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

describe('signing up', () => {
  test('creates the account and logs the person in', async () => {
    const browser = new TestBrowser(server);
    const response = await browser.send('POST', '/api/signup', {
      email: '  New.Person@Example.com ',
      displayName: 'New Person',
      password: PASSWORD,
    });
    expect(response.statusCode).toBe(201);

    const me = await browser.send('GET', '/api/me');
    expect(me.json()).toEqual({
      id: expect.any(String),
      email: 'new.person@example.com',
      displayName: 'New Person',
    });
  });

  test('stores an argon2id hash and never the password', async () => {
    await signUp(server, 'Hashed');
    const { rows } = await server.database.query(
      "SELECT password_hash FROM users WHERE email = 'hashed@example.com'",
    );
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0].password_hash).not.toContain(PASSWORD);
  });

  test('refuses an email address that is already used, in any letter case', async () => {
    await signUp(server, 'Taken');
    const response = await new TestBrowser(server).send('POST', '/api/signup', {
      email: 'TAKEN@example.com',
      displayName: 'Someone else',
      password: PASSWORD,
    });
    expect(response.statusCode).toBe(409);
  });

  test.each([
    ['a bad email address', { email: 'nope' }, /valid email/],
    ['a short password', { password: 'short' }, /at least 10/],
    ['an empty name', { displayName: '   ' }, /name/],
  ])('refuses %s and says why', async (_what, change, message) => {
    const response = await new TestBrowser(server).send('POST', '/api/signup', {
      email: 'valid@example.com',
      displayName: 'Valid',
      password: PASSWORD,
      ...change,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(message);
  });
});

describe('sessions', () => {
  test('the cookie is HttpOnly and SameSite, and the database holds only its hash', async () => {
    await signUp(server, 'Cookie');
    const response = await new TestBrowser(server).send('POST', '/api/login', {
      email: 'cookie@example.com',
      password: PASSWORD,
    });
    const cookie = response.cookies[0];
    expect(cookie).toMatchObject({ name: 'session', httpOnly: true, sameSite: 'Lax', path: '/' });

    const { rows } = await server.database.query('SELECT token_hash FROM sessions');
    const stored = rows.map((row) => row.token_hash.toString('utf8')).join();
    expect(stored).not.toContain(cookie?.value);
  });

  test('logging out ends the session on the server, not only in the browser', async () => {
    const browser = await signUp(server, 'Leaver');
    const stolenCookie = browser.cookie;
    expect((await browser.send('POST', '/api/logout')).statusCode).toBe(204);

    const thief = new TestBrowser(server);
    thief.cookie = stolenCookie;
    expect((await thief.send('GET', '/api/me')).statusCode).toBe(401);
  });

  test('an expired session is refused', async () => {
    const browser = await signUp(server, 'Expired');
    await server.database.query(
      `UPDATE sessions SET expires_at = now() - interval '1 second'
       WHERE user_id = (SELECT id FROM users WHERE email = 'expired@example.com')`,
    );
    expect((await browser.send('GET', '/api/me')).statusCode).toBe(401);
  });

  test('a made-up cookie is refused', async () => {
    const browser = new TestBrowser(server);
    browser.cookie = 'session=made-up';
    expect((await browser.send('GET', '/api/me')).statusCode).toBe(401);
  });
});

test('one network address can only create 20 accounts per hour', async () => {
  const other = await startTestServer();
  try {
    const signUps = Array.from({ length: 23 }, (_, i) =>
      new TestBrowser(other).send('POST', '/api/signup', {
        email: `robot${i}@example.com`,
        displayName: 'Robot',
        password: PASSWORD,
      }),
    );
    const codes = (await Promise.all(signUps)).map((response) => response.statusCode);
    expect(codes.filter((code) => code === 201)).toHaveLength(20);
    expect(codes.filter((code) => code === 429)).toHaveLength(3);
  } finally {
    await other.close();
  }
});

describe('logging in', () => {
  const logIn = (email: string, password: string) =>
    new TestBrowser(server).send('POST', '/api/login', { email, password });

  test('gives the same answer for a wrong password and an unknown account', async () => {
    await signUp(server, 'Known');
    const wrongPassword = await logIn('known@example.com', 'wrong password');
    const unknownAccount = await logIn('unknown@example.com', 'wrong password');
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownAccount.statusCode).toBe(401);
    expect(unknownAccount.json()).toEqual(wrongPassword.json());
  });

  test('blocks an account after 5 wrong passwords, even when sent all at once', async () => {
    await signUp(server, 'Target');
    const guesses = Array.from({ length: 12 }, (_, i) => logIn('target@example.com', `guess ${i}`));
    const codes = (await Promise.all(guesses)).map((response) => response.statusCode);
    expect(codes.filter((code) => code === 401)).toHaveLength(5);
    expect(codes.filter((code) => code === 429)).toHaveLength(7);

    // The right password does not help until the block is over.
    expect((await logIn('target@example.com', PASSWORD)).statusCode).toBe(429);
  });

  test('correct logins do not use up attempts', async () => {
    await signUp(server, 'Regular');
    for (let i = 0; i < 7; i += 1) {
      expect((await logIn('regular@example.com', PASSWORD)).statusCode).toBe(200);
    }
  });
});

describe('requests from other websites', () => {
  test.each([['https://evil.example'], [undefined]])('Origin %s is refused', async (origin) => {
    const response = await server.app.inject({
      method: 'POST',
      url: '/api/logout',
      headers: origin ? { origin } : {},
    });
    expect(response.statusCode).toBe(403);
  });
});
