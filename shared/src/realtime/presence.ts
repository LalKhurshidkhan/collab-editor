/** Who a cursor belongs to. The server fills this in, so it can be trusted. */
export interface Person {
  id: string;
  name: string;
  /** CSS colours, in the format the y-codemirror.next cursor plugin expects. */
  color: string;
  colorLight: string;
}

/** What each open editor shares with the others, besides the text itself. */
export interface PresenceState {
  user?: Person;
  cursor?: unknown;
}

export const PERSON_COLOR_COUNT = 8;

/**
 * Colours are CSS variables, defined in the web app's styles.css. That way the
 * same person can have a darker shade on a light page and a lighter one on a dark page.
 */
export function personColor(index: number): string {
  return `var(--person-${index + 1})`;
}
