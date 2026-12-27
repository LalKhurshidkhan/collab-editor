import { defineProject } from 'vitest/config';
import { loadEnvFile } from './test/loadEnvFile.ts';

loadEnvFile();

export default defineProject({
  test: { name: 'server', include: ['test/**/*.test.ts'] },
});
