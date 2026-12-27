import { z } from 'zod';

/**
 * Settings come from environment variables and are checked once, at start-up.
 * A missing or wrong value stops the server immediately with a clear message,
 * instead of failing later in the middle of a request.
 */
const environmentSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  ALLOWED_ORIGINS: z
    .string()
    .transform((list) => list.split(',').map((origin) => origin.trim()))
    .pipe(z.array(z.url({ protocol: /^https?$/ })).min(1)),
  // Secure unless somebody turns it off on purpose.
  COOKIE_SECURE: z.stringbool().default(true),
  // IP address or range of a reverse proxy, such as nginx, in front of the server.
  // X-Forwarded-For is only believed when it comes from there. Without this,
  // anyone could fake their address and get around the login limit.
  TRUSTED_PROXY: z.string().default(''),
});

export interface Config {
  databaseUrl: string;
  host: string;
  port: number;
  allowedOrigins: ReadonlySet<string>;
  cookieSecure: boolean;
  trustedProxy: string;
}

export function loadConfig(environment: NodeJS.ProcessEnv): Config {
  const result = environmentSchema.safeParse(environment);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  const values = result.data;
  return {
    databaseUrl: values.DATABASE_URL,
    host: values.HOST,
    port: values.PORT,
    allowedOrigins: new Set(values.ALLOWED_ORIGINS),
    cookieSecure: values.COOKIE_SECURE,
    trustedProxy: values.TRUSTED_PROXY,
  };
}
