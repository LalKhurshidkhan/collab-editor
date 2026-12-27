import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Reads the settings from .env if the file exists. A variable that is already set,
 * as in GitHub Actions, wins over the file.
 */
export function loadEnvFile(): void {
  const path = join(import.meta.dirname, '../../.env');
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
}
