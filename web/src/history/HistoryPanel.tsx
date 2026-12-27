import type { Version } from '@collab/shared';
import { api } from '../api.ts';
import { useFetch } from '../useFetch.ts';
import { useSubmit } from '../useSubmit.ts';
import { describeVersion, formatDate } from './describeVersion.ts';

interface HistoryPanelProps {
  roomId: string;
  latestVersionId: string | null;
  canSave: boolean;
  /** The version that is being previewed. null means the live document. */
  selectedId: string | null;
  onSelect: (versionId: string | null) => void;
  onClose: () => void;
}

export function HistoryPanel(props: HistoryPanelProps) {
  const { roomId, latestVersionId, canSave, selectedId, onSelect, onClose } = props;
  const { data: versions, error } = useFetch<Version[]>(
    `/rooms/${roomId}/versions`,
    latestVersionId,
  );

  return (
    <aside className="history" aria-label="Version history">
      <header className="dialog-header">
        <h2>History</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      {canSave && <SaveVersionForm roomId={roomId} />}
      {error && <p role="alert">{error}</p>}
      {versions?.length === 0 && (
        <p className="muted">
          No versions yet. One is saved every 5 minutes while people edit, and when the last person
          leaves.
        </p>
      )}
      <ol>
        <li>
          <button type="button" aria-pressed={selectedId === null} onClick={() => onSelect(null)}>
            <strong>Now</strong>
            <span className="muted">The live document</span>
          </button>
        </li>
        {versions?.map((version) => (
          <li key={version.id}>
            <button
              type="button"
              aria-pressed={selectedId === version.id}
              onClick={() => onSelect(version.id)}
            >
              <strong>{describeVersion(version, versions)}</strong>
              <span className="muted">
                {formatDate(version)}
                {version.authorName && ` · ${version.authorName}`}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function SaveVersionForm({ roomId }: { roomId: string }) {
  const { onSubmit, error, isBusy } = useSubmit(async (form, element) => {
    await api('POST', `/rooms/${roomId}/versions`, Object.fromEntries(form));
    element.reset();
  });
  return (
    <form className="row" onSubmit={onSubmit}>
      <input
        name="name"
        className="grow"
        aria-label="Version name"
        placeholder="Name this version"
        maxLength={100}
        required
      />
      <button type="submit" disabled={isBusy}>
        Save
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
