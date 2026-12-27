import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { type Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import {
  messageYjsSyncStep1,
  messageYjsSyncStep2,
  messageYjsUpdate,
  writeSyncStep1,
  writeSyncStep2,
  writeUpdate,
} from 'y-protocols/sync';
import type { Doc } from 'yjs';
import type { Language } from '../languages.ts';
import type { Role } from '../roles.ts';

/*
 * The messages that travel over the WebSocket. Each one is binary and starts with
 * a number that says what it is:
 *
 *   0 sync       Changes to the document, in the format of y-protocols/sync:
 *                  step 1  "This is what I have. What am I missing?"
 *                  step 2  "This is what you were missing."
 *                  update  "Somebody just made this change."
 *   1 awareness  Cursors and names, in the format of y-protocols/awareness.
 *   2 room       Our own message: the room's settings and your role, as JSON.
 */
const SYNC = 0;
const AWARENESS = 1;
const ROOM = 2;

/** The room as the server describes it to one person. */
export interface RoomInfo {
  title: string;
  language: Language;
  role: Role;
  latestVersionId: string | null;
  /** The colour this person has for everybody in the room. */
  color: string;
}

/**
 * A decoded message. TypeScript calls this a discriminated union. It plays the role
 * of std::variant in C++: checking `type` tells the compiler which fields exist.
 */
export type Message =
  | { type: 'syncStep1'; stateVector: Uint8Array }
  | { type: 'syncStep2'; update: Uint8Array }
  | { type: 'update'; update: Uint8Array }
  | { type: 'awareness'; update: Uint8Array }
  | { type: 'room'; room: RoomInfo };

/** Reasons the server gives for closing a connection. Codes 4000 to 4999 are free for apps. */
export const CloseCode = {
  /** The message could not be understood. */
  badMessage: 4400,
  /** A viewer sent a change. */
  editNotAllowed: 4403,
  /** The person was removed from the room or has logged out. */
  accessLost: 4404,
  /** The change would make the document larger than the server allows. */
  documentTooLarge: 4413,
  /** Standard code, used by the ws library when a message is over the size limit. */
  messageTooLarge: 1009,
  /** Standard code for a server that is shutting down. */
  goingAway: 1001,
} as const;

export const MAX_MESSAGE_BYTES = 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
/** The editor stops here, well before the server's limits are reached. */
export const MAX_DOCUMENT_LENGTH = 300_000;

/** The name of the shared text inside the Yjs document. */
export const TEXT_NAME = 'content';

export function encodeSyncStep1(doc: Doc): Uint8Array<ArrayBuffer> {
  return encode(SYNC, (encoder) => writeSyncStep1(encoder, doc));
}

export function encodeSyncStep2(doc: Doc, stateVector: Uint8Array): Uint8Array<ArrayBuffer> {
  return encode(SYNC, (encoder) => writeSyncStep2(encoder, doc, stateVector));
}

export function encodeUpdate(update: Uint8Array): Uint8Array<ArrayBuffer> {
  return encode(SYNC, (encoder) => writeUpdate(encoder, update));
}

export function encodeAwareness(
  awareness: Awareness,
  clientIds: number[],
): Uint8Array<ArrayBuffer> {
  return encode(AWARENESS, (encoder) =>
    encoding.writeVarUint8Array(encoder, encodeAwarenessUpdate(awareness, clientIds)),
  );
}

export function encodeRoomInfo(room: RoomInfo): Uint8Array<ArrayBuffer> {
  return encode(ROOM, (encoder) => encoding.writeVarString(encoder, JSON.stringify(room)));
}

function encode(
  type: number,
  writeBody: (encoder: encoding.Encoder) => void,
): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, type);
  writeBody(encoder);
  return encoding.toUint8Array(encoder);
}

/** Reads one message. Throws when the bytes are not a valid message. */
export function decodeMessage(data: Uint8Array): Message {
  const decoder = decoding.createDecoder(data);
  const type = decoding.readVarUint(decoder);
  switch (type) {
    case SYNC:
      return decodeSyncMessage(decoder);
    case AWARENESS:
      return { type: 'awareness', update: decoding.readVarUint8Array(decoder) };
    case ROOM:
      return { type: 'room', room: JSON.parse(decoding.readVarString(decoder)) };
    default:
      throw new Error(`Unknown message type ${type}`);
  }
}

function decodeSyncMessage(decoder: decoding.Decoder): Message {
  const step = decoding.readVarUint(decoder);
  const body = decoding.readVarUint8Array(decoder);
  switch (step) {
    case messageYjsSyncStep1:
      return { type: 'syncStep1', stateVector: body };
    case messageYjsSyncStep2:
      return { type: 'syncStep2', update: body };
    case messageYjsUpdate:
      return { type: 'update', update: body };
    default:
      throw new Error(`Unknown sync step ${step}`);
  }
}
