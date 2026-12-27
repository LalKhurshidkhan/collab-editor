import { setTimeout as sleep } from 'node:timers/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { encodeAwareness, encodeUpdate, TEXT_NAME } from '@collab/shared';
import { WebSocket } from 'ws';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { clockMs } from './clock.ts';

/*
 * Simulates many people typing. It runs in its own thread, so that it does not slow
 * down the measuring.
 *
 * A typist sends exactly what a browser sends for each key: the change and the new
 * cursor position. It receives everything the others send but does not merge it. In
 * real life every person's own computer does that work, not one machine for all.
 */

export interface TypistJob {
  webSocketUrl: string;
  origin: string;
  people: { cookie: string; roomId: string }[];
  millisecondsPerKey: number;
}

export interface KeyPress {
  roomId: string;
  time: number;
}

export type TypistReport =
  | { type: 'ready' }
  /** Every character that was typed, by its Yjs id. */
  | { type: 'done'; keyPresses: Map<string, KeyPress> };

const job: TypistJob = workerData;
const keyPresses = new Map<string, KeyPress>();

function connect({ cookie, roomId }: TypistJob['people'][number]): Promise<() => void> {
  const doc = new Y.Doc();
  const text = doc.getText(TEXT_NAME);
  const awareness = new Awareness(doc);
  const socket = new WebSocket(`${job.webSocketUrl}/ws/rooms/${roomId}`, {
    headers: { cookie, origin: job.origin },
  });
  doc.on('update', (update: Uint8Array) => socket.send(encodeUpdate(update)));
  awareness.on('update', () => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(encodeAwareness(awareness, [awareness.clientID]));
    }
  });
  socket.on('message', () => {});

  let count = 0;
  const pressKey = () => {
    if (socket.readyState !== WebSocket.OPEN) {
      return;
    }
    keyPresses.set(`${doc.clientID}:${count}`, { roomId, time: clockMs() });
    text.insert(count, 'x');
    count += 1;
    const cursor = Y.createRelativePositionFromTypeIndex(text, count);
    awareness.setLocalStateField('cursor', { anchor: cursor, head: cursor });
  };
  return new Promise((resolve, reject) => {
    socket.on('open', () => resolve(pressKey));
    socket.on('error', reject);
  });
}

const typists: (() => void)[] = [];
for (let i = 0; i < job.people.length; i += 25) {
  typists.push(...(await Promise.all(job.people.slice(i, i + 25).map(connect))));
}
parentPort?.postMessage({ type: 'ready' } satisfies TypistReport);

const timers: NodeJS.Timeout[] = [];
parentPort?.on('message', async (message: 'start' | 'stop') => {
  if (message === 'start') {
    for (const pressKey of typists) {
      await sleep(job.millisecondsPerKey / typists.length); // So they do not type in step.
      timers.push(setInterval(pressKey, job.millisecondsPerKey));
    }
  } else {
    for (const timer of timers) {
      clearInterval(timer);
    }
    parentPort?.postMessage({ type: 'done', keyPresses } satisfies TypistReport);
  }
});
