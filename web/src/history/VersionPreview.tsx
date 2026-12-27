import type { Language, VersionWithContent } from '@collab/shared';
import { useState } from 'react';
import { api, errorMessage } from '../api.ts';
import { ReadOnlyEditor } from '../editor/ReadOnlyEditor.tsx';
import { useFetch } from '../useFetch.ts';
import { formatDate } from './describeVersion.ts';

interface VersionPreviewProps {
  roomId: string;
  versionId: string;
  language: Language;
  canRestore: boolean;
  onLeave: () => void;
}

/** Shows an old version in place of the live document. */
export function VersionPreview(props: VersionPreviewProps) {
  const { roomId, versionId, language, canRestore, onLeave } = props;
  const path = `/rooms/${roomId}/versions/${versionId}`;
  const { data: version, error } = useFetch<VersionWithContent>(path);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function restore(): Promise<void> {
    setIsBusy(true);
    try {
      await api('POST', `${path}/restore`);
      onLeave();
    } catch (problem) {
      setRestoreError(errorMessage(problem));
      setIsBusy(false);
    }
  }

  if (error) {
    return <p role="alert">{error}</p>;
  }
  if (!version) {
    return null;
  }
  return (
    <div className="preview">
      <div className="notice">
        <span>
          Preview of {version.name ? `“${version.name}”` : 'the version'} from {formatDate(version)}
        </span>
        {canRestore && (
          <button type="button" className="primary" onClick={restore} disabled={isBusy}>
            Restore this version
          </button>
        )}
        <button type="button" onClick={onLeave}>
          Back to the live document
        </button>
        {restoreError && <p role="alert">{restoreError}</p>}
      </div>
      <ReadOnlyEditor content={version.content} language={language} />
    </div>
  );
}
