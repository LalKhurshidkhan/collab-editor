import { z } from 'zod';

export const createVersionSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Give the version a name.')
    .max(100, 'Use a name of 100 characters or fewer.'),
});

export interface Version {
  id: string;
  /** Saved by the server, saved by a person with a name, or made by a restore. */
  kind: 'auto' | 'named' | 'restore';
  name: string | null;
  authorName: string | null;
  /** For a restore: the id of the version whose text came back. */
  restoredFrom: string | null;
  createdAt: string;
}

export interface VersionWithContent extends Version {
  content: string;
}
