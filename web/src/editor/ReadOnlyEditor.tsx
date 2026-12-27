import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { Language } from '@collab/shared';
import { useEffect, useRef } from 'react';
import { languageSupport } from './languages.ts';
import { viewing } from './viewing.ts';

/** Shows text with syntax highlighting. It is not connected to a room. */
export function ReadOnlyEditor({ content, language }: { content: string; language: Language }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const view = new EditorView({
      parent: container.current as HTMLDivElement,
      state: EditorState.create({
        doc: content,
        extensions: [
          viewing,
          languageSupport[language],
          EditorState.readOnly.of(true),
          EditorView.contentAttributes.of({ 'aria-label': 'Version preview' }),
        ],
      }),
    });
    return () => view.destroy();
  }, [content, language]);

  return <div ref={container} className="code-editor" />;
}
