import { z } from 'zod';
import { LANGUAGES, type Language } from './languages.ts';
import type { InviteRole, Role } from './roles.ts';

const title = z
  .string()
  .trim()
  .min(1, 'Give the room a name.')
  .max(100, 'Use a name of 100 characters or fewer.');
const language = z.enum(Object.keys(LANGUAGES) as Language[], 'Choose a language from the list.');
const inviteRole = z.enum(['editor', 'viewer'], 'Choose editor or viewer.');

export const createRoomSchema = z.object({ title, language });
export const updateRoomSchema = z.object({ title, language }).partial();
export const changeRoleSchema = z.object({ role: inviteRole });
export const createInviteSchema = z.object({ role: inviteRole });
export const acceptInviteSchema = z.object({ token: z.string().max(100) });

/** A room, as seen by one member. */
export interface Room {
  id: string;
  title: string;
  language: Language;
  role: Role;
  /** Changes when somebody saves a version, so an open history list knows to reload. */
  latestVersionId: string | null;
}

export interface Member {
  userId: string;
  displayName: string;
  email: string;
  role: Role;
}

export interface Invite {
  id: string;
  role: InviteRole;
  expiresAt: string;
}

/** The secret token is only sent once, when the link is created. */
export interface CreatedInvite extends Invite {
  token: string;
}
