import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineProject } from 'vitest/config';

// Use DATABASE_URL from .env if there is one. A variable that is already set,
// as in GitHub Actions, wins over the file.
const envFile = join(import.meta.dirname, '../.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

export default defineProject({
  test: { name: 'server', include: ['test/**/*.test.ts'] },
});
