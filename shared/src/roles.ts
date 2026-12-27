export type Role = 'owner' | 'editor' | 'viewer';

/** Roles that the owner can give to somebody else. */
export type InviteRole = Exclude<Role, 'owner'>;

/*
 * What each role may do. The server uses these to enforce the rules, and the web
 * app uses them to hide buttons that would not work.
 */

export function canEdit(role: Role): boolean {
  return role === 'owner' || role === 'editor';
}

export function canManagePeople(role: Role): boolean {
  return role === 'owner';
}
