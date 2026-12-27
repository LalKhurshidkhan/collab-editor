import type { ErrorResponse } from '@collab/shared';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

/** An error whose message is meant for the person using the app. */
export class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Turns every error thrown in a route into a JSON answer, in one place. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler<Error & { statusCode?: number }>((error, request, reply) => {
    const send = (status: number, message: string) =>
      reply.code(status).send({ error: message } satisfies ErrorResponse);

    if (error instanceof ZodError) {
      return send(400, error.issues[0]?.message ?? 'The request is not valid.');
    }
    if (error.statusCode && error.statusCode < 500) {
      return send(error.statusCode, error.message);
    }
    // Details of unexpected errors go to the log, never to the browser.
    request.log.error(error);
    return send(500, 'Something went wrong. Please try again.');
  });
}
