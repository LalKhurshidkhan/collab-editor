import type { Version } from '@collab/shared';

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDate(version: Version): string {
  return dateFormat.format(new Date(version.createdAt));
}

/** A short title for the history list, for example "Restored: First draft". */
export function describeVersion(version: Version, all: Version[]): string {
  switch (version.kind) {
    case 'named':
      return version.name ?? '';
    case 'auto':
      return 'Saved automatically';
    case 'restore': {
      const source = all.find((other) => other.id === version.restoredFrom);
      return `Restored: ${source?.name ?? (source ? formatDate(source) : 'an older version')}`;
    }
  }
}
