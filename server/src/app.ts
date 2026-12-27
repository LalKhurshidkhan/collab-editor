import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { HealthResponse } from '@collab/shared';
import { fastifyCookie } from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { registerAuthRoutes } from './auth/routes.ts';
import type { Config } from './config.ts';
import type { Database } from './database.ts';
import { registerErrorHandler } from './http/errors.ts';
import { registerSecurity } from './http/security.ts';
import { registerRoomRoutes } from './rooms/routes.ts';

const WEB_FILES = join(import.meta.dirname, '../../web/dist');

export interface AppDependencies {
  config: Config;
  database: Database;
  logger?: FastifyServerOptions['logger'];
}

/**
 * Builds the server without starting it. The database and settings are passed in,
 * so a test can build its own copy with its own database.
 */
export async function buildApp(dependencies: AppDependencies): Promise<FastifyInstance> {
  const { config, database, logger = false } = dependencies;
  const app = Fastify({
    logger,
    bodyLimit: 16 * 1024,
    trustProxy: config.trustedProxy || false,
  });

  registerErrorHandler(app);
  await registerSecurity(app, config);
  await app.register(fastifyCookie);

  app.get('/api/health', async (): Promise<HealthResponse> => {
    await database.query('SELECT 1');
    return { status: 'ok' };
  });

  registerAuthRoutes(app, dependencies);
  registerRoomRoutes(app, dependencies);

  await serveWebApp(app);
  return app;
}

/** Serves the built React app. During development Vite does this instead. */
async function serveWebApp(app: FastifyInstance): Promise<void> {
  const hasBuild = existsSync(WEB_FILES);
  if (hasBuild) {
    await app.register(fastifyStatic, { root: WEB_FILES });
  }

  app.setNotFoundHandler((request, reply) => {
    // React handles paths such as /rooms/123 in the browser, so any page address
    // gets index.html. Unknown API paths are a real 404.
    const isPage = request.method === 'GET' && !request.url.startsWith('/api/');
    if (hasBuild && isPage) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'Not found' });
  });
}
