import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { HealthResponse } from '@collab/shared';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Config } from './config.ts';
import type { Database } from './database.ts';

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
export async function buildApp({
  database,
  logger = false,
}: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ logger });

  app.get('/api/health', async (): Promise<HealthResponse> => {
    await database.query('SELECT 1');
    return { status: 'ok' };
  });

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
