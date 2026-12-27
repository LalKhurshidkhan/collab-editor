import { logInSchema, signUpSchema, type User } from '@collab/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AppDependencies } from '../app.ts';
import { HttpError } from '../http/errors.ts';
import { AttemptLimiter } from './attemptLimiter.ts';
import { hashPassword, verifyPassword } from './passwords.ts';
import { requireUser } from './requireUser.ts';
import { createSession, deleteSession, SESSION_COOKIE, SESSION_SECONDS } from './sessions.ts';
import { createUser, findUserByEmail } from './users.ts';

const MINUTE = 60 * 1000;

export function registerAuthRoutes(
  app: FastifyInstance,
  { config, database, signUpsPerHour = 20 }: AppDependencies,
): void {
  // Two limits on failed logins: a strict one for guessing one person's password,
  // and a wider one for trying a common password on many accounts.
  const loginsPerAccount = new AttemptLimiter({ limit: 5, windowMs: 15 * MINUTE });
  const loginsPerAddress = new AttemptLimiter({ limit: 30, windowMs: 15 * MINUTE });
  const signUpsPerAddress = new AttemptLimiter({ limit: signUpsPerHour, windowMs: 60 * MINUTE });

  const cookieOptions = {
    httpOnly: true, // JavaScript in the page cannot read the cookie.
    secure: config.cookieSecure, // Sent over HTTPS only.
    sameSite: 'lax', // Not sent with requests that another website makes.
    path: '/',
  } as const;

  async function startSession(reply: FastifyReply, user: User): Promise<void> {
    const token = await createSession(database, user.id);
    reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_SECONDS });
  }

  app.post('/api/signup', async (request, reply): Promise<User> => {
    const { email, displayName, password } = signUpSchema.parse(request.body);
    if (!signUpsPerAddress.take(request.ip)) {
      throw new HttpError(429, 'Too many new accounts from your network. Try again in an hour.');
    }
    const passwordHash = await hashPassword(password);
    const user = await createUser(database, { email, displayName, passwordHash });
    if (!user) {
      throw new HttpError(409, 'An account with this email address already exists.');
    }
    await startSession(reply, user);
    return reply.code(201).send(user);
  });

  app.post('/api/login', async (request, reply): Promise<User> => {
    const { email, password } = logInSchema.parse(request.body);
    const accountKey = `${request.ip} ${email}`;
    if (!loginsPerAddress.take(request.ip) || !loginsPerAccount.take(accountKey)) {
      throw new HttpError(429, 'Too many failed logins. Try again in 15 minutes.');
    }

    const account = await findUserByEmail(database, email);
    const passwordIsCorrect = await verifyPassword(account?.passwordHash, password);
    if (!account || !passwordIsCorrect) {
      // The same message for both cases, so it does not reveal who has an account.
      throw new HttpError(401, 'The email address or password is wrong.');
    }

    loginsPerAddress.giveBack(request.ip);
    loginsPerAccount.giveBack(accountKey);
    const user: User = { id: account.id, email, displayName: account.displayName };
    await startSession(reply, user);
    return user;
  });

  app.post('/api/logout', async (request, reply) => {
    await deleteSession(database, request.headers.cookie);
    return reply.clearCookie(SESSION_COOKIE, cookieOptions).code(204).send();
  });

  app.get('/api/me', (request): Promise<User> => requireUser(database, request));
}
