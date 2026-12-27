import helmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.ts';
import { HttpError } from './errors.ts';

const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function registerSecurity(app: FastifyInstance, config: Config): Promise<void> {
  // Browsers attach cookies by themselves, so another website could try to send a
  // request as the logged-in user. The browser also adds the Origin header, and a
  // page cannot fake it, so we only accept changes from our own pages.
  app.addHook('onRequest', async (request) => {
    if (READ_ONLY_METHODS.has(request.method)) {
      return;
    }
    if (!config.allowedOrigins.has(request.headers.origin ?? '')) {
      throw new HttpError(403, 'This request did not come from the app.');
    }
  });

  await app.register(helmet, {
    // HTTPS-only headers would break http://localhost.
    strictTransportSecurity: config.cookieSecure,
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // CodeMirror positions text and cursors with inline styles.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  });
}
