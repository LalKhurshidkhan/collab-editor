import { cpus } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { RoomClient, type SocketLike } from '@collab/shared';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { createSession } from '../server/src/auth/sessions.ts';
import { createUser } from '../server/src/auth/users.ts';
import { connectToDatabase, type Database, migrateDatabase } from '../server/src/database.ts';
import { createRoom } from '../server/src/rooms/rooms.ts';
import { createTestDatabase } from '../server/test/helpers.ts';
import { loadEnvFile } from '../server/test/loadEnvFile.ts';
import { clockMs } from './clock.ts';
import { ORIGIN, startServerProcess } from './serverProcess.ts';
import type { KeyPress, TypistJob, TypistReport } from './typists.ts';

/*
 * Measures how long it takes until a typed character has arrived in another person's
 * document, while more and more people type at once.
 *
 *   npm run loadtest                  both scenarios
 *   npm run loadtest -- one-room      everybody in the same document
 *   npm run loadtest -- many-rooms    groups of 5
 */
const SCENARIOS = {
  'one-room': { title: 'Everybody in one document', steps: [10, 50, 100, 150, 200] },
  'many-rooms': { title: 'Groups of 5 people', steps: [100, 500, 1000, 1500, 2000] },
};
type ScenarioName = keyof typeof SCENARIOS;

/** 5 keys per second is about 60 words per minute, without ever stopping to think. */
const MILLISECONDS_PER_KEY = 200;
const WARM_UP_MS = 2000;
const MEASURE_MS = 6000;
const TYPIST_THREADS = 2;
const GROUP_SIZE = 5;
const MAX_OBSERVED_ROOMS = 10;

interface Person {
  id: string;
  cookie: string;
}

interface Result {
  people: number;
  keysPerSecond: number;
  lost: number;
  delays: number[];
  serverCpuPercent: number;
}

/** Writes accounts directly into the database. The sign-up limit would stop us otherwise. */
async function createPeople(database: Database, count: number): Promise<Person[]> {
  const people: Person[] = [];
  for (let i = 0; i < count; i += 1) {
    const user = await createUser(database, {
      email: `person${i}@example.com`,
      displayName: `Person ${i}`,
      passwordHash: 'not used',
    });
    if (user) {
      people.push({
        id: user.id,
        cookie: `session=${await createSession(database, user.id)}`,
      });
    }
  }
  return people;
}

async function createRoomFor(database: Database, people: Person[]): Promise<string> {
  const [owner, ...others] = people as [Person, ...Person[]];
  const room = await createRoom(database, owner.id, { title: 'Load test', language: 'plain' });
  await database.query(
    `INSERT INTO room_members (room_id, user_id, role) SELECT $1, unnest($2::uuid[]), 'editor'`,
    [room.id, others.map((person) => person.id)],
  );
  return room.id;
}

/** A complete client that notes when each character arrives in its document. */
function observe(roomId: string, person: Person, arrivedAt: Map<string, number>): RoomClient {
  const client = new RoomClient({
    createSocket: () =>
      new WebSocket(`${ORIGIN.replace('http', 'ws')}/ws/rooms/${roomId}`, {
        headers: { cookie: person.cookie, origin: ORIGIN },
      }) as SocketLike,
    isAccessRefused: async () => false,
  });
  client.doc.on('update', (update: Uint8Array) => {
    const now = clockMs();
    for (const { id, length } of Y.decodeUpdate(update).structs) {
      for (let i = 0; i < length; i += 1) {
        arrivedAt.set(`${id.client}:${id.clock + i}`, now);
      }
    }
  });
  client.connect();
  return client;
}

/** Connects all typists, spread over a few threads, and lets them type until `stop`. */
async function startTyping(typists: TypistJob['people']) {
  const threads = Array.from({ length: TYPIST_THREADS }, (_, index) => {
    const job: TypistJob = {
      webSocketUrl: ORIGIN.replace('http', 'ws'),
      origin: ORIGIN,
      people: typists.filter((_person, i) => i % TYPIST_THREADS === index),
      millisecondsPerKey: MILLISECONDS_PER_KEY,
    };
    return new Worker(new URL('./typists.ts', import.meta.url), { workerData: job });
  });
  const nextReports = () =>
    Promise.all(
      threads.map(
        (thread) =>
          new Promise<TypistReport>((resolve, reject) => {
            thread.once('message', resolve);
            thread.once('error', reject);
          }),
      ),
    );
  const tellAll = (message: 'start' | 'stop') => {
    for (const thread of threads) {
      thread.postMessage(message);
    }
  };

  await nextReports(); // Everybody is connected.
  tellAll('start');
  return {
    async stop(): Promise<Map<string, KeyPress>> {
      const reports = nextReports();
      tellAll('stop');
      const keyPresses = (await reports).flatMap((report) =>
        report.type === 'done' ? [...report.keyPresses] : [],
      );
      return new Map(keyPresses);
    },
    disconnect: () => Promise.all(threads.map((thread) => thread.terminate())),
  };
}

/** Lets these people type for a few seconds and measures what arrives, and when. */
async function measure(
  scenario: ScenarioName,
  people: Person[],
  database: Database,
  server: Awaited<ReturnType<typeof startServerProcess>>,
): Promise<Result> {
  const groupSize = scenario === 'one-room' ? people.length : GROUP_SIZE;
  const typists: TypistJob['people'] = [];
  const observers: RoomClient[] = [];
  const arrivedAt = new Map<string, number>();
  const observedRooms = new Set<string>();
  for (let i = 0; i < people.length; i += groupSize) {
    const group = people.slice(i, i + groupSize);
    const roomId = await createRoomFor(database, group);
    typists.push(...group.map(({ cookie }) => ({ cookie, roomId })));
    if (observers.length < MAX_OBSERVED_ROOMS) {
      observedRooms.add(roomId);
      observers.push(observe(roomId, group[0] as Person, arrivedAt));
    }
  }

  const typing = await startTyping(typists);
  await sleep(WARM_UP_MS);
  const measureFrom = clockMs();
  const cpuBefore = server.cpuSeconds();
  await sleep(MEASURE_MS);
  const measureUntil = clockMs();
  const cpuUsed = server.cpuSeconds() - cpuBefore;

  const keyPresses = await typing.stop();

  // Everything typed in an observed room has to arrive. Wait until nothing new comes in.
  const expected = [...keyPresses].filter(([, { roomId }]) => observedRooms.has(roomId));
  let previous = -1;
  while (arrivedAt.size < expected.length && arrivedAt.size !== previous) {
    previous = arrivedAt.size;
    await sleep(2000);
  }

  const isMeasured = ({ time }: KeyPress) => time >= measureFrom && time <= measureUntil;
  const delays: number[] = [];
  for (const [id, keyPress] of expected) {
    const arrival = arrivedAt.get(id);
    if (arrival !== undefined && isMeasured(keyPress)) {
      delays.push(arrival - keyPress.time);
    }
  }
  for (const observer of observers) {
    observer.destroy();
  }
  await typing.disconnect();
  const measuredSeconds = (measureUntil - measureFrom) / 1000;
  return {
    people: people.length,
    keysPerSecond: [...keyPresses.values()].filter(isMeasured).length / measuredSeconds,
    lost: expected.filter(([id]) => !arrivedAt.has(id)).length,
    delays: delays.sort((a, b) => a - b),
    serverCpuPercent: (cpuUsed / measuredSeconds) * 100,
  };
}

function percentile(sorted: number[], percent: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * percent) / 100))] ?? NaN;
}

async function runScenario(name: ScenarioName): Promise<void> {
  const { title, steps } = SCENARIOS[name];
  const testDatabase = await createTestDatabase();
  await migrateDatabase(testDatabase.url);
  const database = connectToDatabase(testDatabase.url);
  const server = await startServerProcess(testDatabase.url);
  try {
    const people = await createPeople(database, Math.max(...steps));
    console.log(`\n${title}, everybody typing ${1000 / MILLISECONDS_PER_KEY} keys per second:\n`);
    console.log(
      '| People typing | Keys/s | Typical delay | 95% within | 99% within | Lost | Server CPU |',
    );
    console.log('| ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const step of steps) {
      const result = await measure(name, people.slice(0, step), database, server);
      const [typical, p95, p99] = [50, 95, 99].map((p) => percentile(result.delays, p));
      console.log(
        `| ${result.people} | ${result.keysPerSecond.toFixed(0)} | ${typical?.toFixed(1)} ms ` +
          `| ${p95?.toFixed(1)} ms | ${p99?.toFixed(1)} ms | ${result.lost} ` +
          `| ${result.serverCpuPercent.toFixed(0)}% |`,
      );
    }
  } finally {
    await server.stop();
    await database.end();
    await testDatabase.drop();
  }
}

loadEnvFile();
const [cpu] = cpus();
console.log(`Machine: ${cpus().length} × ${cpu?.model.trim()}, Node ${process.version}`);
const requested = process.argv[2];
if (requested && !(requested in SCENARIOS)) {
  throw new Error(`Unknown scenario. Choose one of: ${Object.keys(SCENARIOS).join(', ')}`);
}
for (const name of Object.keys(SCENARIOS) as ScenarioName[]) {
  if (!requested || requested === name) {
    await runScenario(name);
  }
}
