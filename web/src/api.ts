import type { ErrorResponse } from '@collab/shared';

/** A request the server refused. The message is written for people. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** Sends a request to our server. The browser adds the login cookie by itself. */
export async function api<Result>(method: Method, path: string, body?: object): Promise<Result> {
  const response = await fetch(`/api${path}`, {
    method,
    ...(body && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) {
    // A proxy in front of the server may answer with something that is not JSON.
    const problem: Partial<ErrorResponse> = await response.json().catch(() => ({}));
    throw new ApiError(response.status, problem.error ?? 'The server could not be reached.');
  }
  return response.status === 204 ? (undefined as Result) : response.json();
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : 'The server could not be reached. Check your connection.';
}
