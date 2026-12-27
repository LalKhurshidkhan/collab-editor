import { type Person, type PresenceState, personColor, type User } from '@collab/shared';
import * as decoding from 'lib0/decoding';
import { modifyAwarenessUpdate } from 'y-protocols/awareness';
import { z } from 'zod';

/*
 * A client says where its cursor is. It does not get to say whose cursor it is: the
 * server replaces the name and colour, so nobody can pretend to be somebody else.
 */

const yjsId = z.object({ client: z.number().int(), clock: z.number().int() });

/** A Yjs relative position: "next to this character", so it survives other edits. */
const relativePosition = z.object({
  type: yjsId.nullish(),
  tname: z.string().max(100).nullish(),
  item: yjsId.nullish(),
  assoc: z.number().int().nullish(),
});

const clientState = z
  .object({ cursor: z.object({ anchor: relativePosition, head: relativePosition }).nullish() })
  .nullable();

/** Reads which cursor an awareness message is about. A tab may only have one. */
export function readCursorId(update: Uint8Array): number {
  const decoder = decoding.createDecoder(update);
  const count = decoding.readVarUint(decoder);
  if (count !== 1) {
    throw new Error('A client can only send its own cursor');
  }
  return decoding.readVarUint(decoder);
}

/** Checks the position and puts the real person on it. */
export function signCursor(update: Uint8Array, person: Person): Uint8Array {
  return modifyAwarenessUpdate(update, (state: unknown): PresenceState | null => {
    const checked = clientState.parse(state);
    return checked && { user: person, cursor: checked.cursor ?? null };
  });
}

export function toPerson(user: User, colorIndex: number): Person {
  const color = personColor(colorIndex);
  return {
    id: user.id,
    name: user.displayName,
    color,
    colorLight: `color-mix(in srgb, ${color} 25%, transparent)`,
  };
}
