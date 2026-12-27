import { startTestServer } from '../server/test/helpers.ts';
import { loadEnvFile } from '../server/test/loadEnvFile.ts';

// Playwright starts this program before the browser tests and stops it afterwards.
// It runs the real server on a new, empty database, which is deleted at the end.
loadEnvFile();
const server = await startTestServer({ port: Number(process.env.PORT), signUpsPerHour: 1000 });

process.once('SIGTERM', () => server.close());
