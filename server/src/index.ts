import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { connectToDatabase, migrateDatabase } from './database.ts';

const config = loadConfig(process.env);
await migrateDatabase(config.databaseUrl);

const database = connectToDatabase(config.databaseUrl);
const app = await buildApp({ config, database, logger: true });
await app.listen({ host: config.host, port: config.port });

// Docker sends SIGTERM to stop a container, and Ctrl+C sends SIGINT.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    await database.end();
  });
}
