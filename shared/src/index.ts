export * from './accounts.ts';

/** What GET /api/health returns. */
export interface HealthResponse {
  status: 'ok';
}

/** The body of every failed request. The message is safe to show to people. */
export interface ErrorResponse {
  error: string;
}
