import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 3300;
export const ORIGIN = `http://localhost:${PORT}`;

/** Runs the server as its own process, like in production, so its CPU use can be measured. */
export async function startServerProcess(databaseUrl: string) {
  const child = spawn(process.execPath, ['../server/src/index.ts'], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: String(PORT),
      ALLOWED_ORIGINS: ORIGIN,
      COOKIE_SECURE: 'false',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 100; i += 1) {
    const isReady = await fetch(`${ORIGIN}/api/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (isReady) {
      return {
        cpuSeconds: () => readCpuSeconds(child.pid),
        stop: () =>
          new Promise<void>((resolve) => {
            child.once('exit', () => resolve());
            child.kill('SIGTERM');
          }),
      };
    }
    await sleep(100);
  }
  child.kill();
  throw new Error('The server did not start');
}

/** CPU time used so far. Linux reports it in hundredths of a second in /proc. */
function readCpuSeconds(pid: number | undefined): number {
  try {
    const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]?.split(' ') ?? [];
    return (Number(fields[11]) + Number(fields[12])) / 100;
  } catch {
    return Number.NaN; // Not Linux.
  }
}
