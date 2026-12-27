import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { type Language, MAX_DOCUMENT_LENGTH, type RoomClient } from '@collab/shared';
import { useEffect, useRef } from 'react';
import { yCollab, ySyncAnnotation, yUndoManagerKeymap } from 'y-codemirror.next';
import { UndoManager } from 'yjs';
import { languageSupport } from './languages.ts';
import { theme } from './theme.ts';

/** Compartments are slots whose content can be replaced while the editor is open. */
const languageSlot = new Compartment();
const readOnlySlot = new Compartment();

const editing: Extension = [
  lineNumbers(),
  foldGutter(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  highlightSelectionMatches(),
  drawSelection(),
  bracketMatching(),
  closeBrackets(),
  indentOnInput(),
  EditorView.lineWrapping,
  EditorView.contentAttributes.of({ 'aria-label': 'Document' }),
  keymap.of([
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...foldKeymap,
    // Undo from Yjs instead of CodeMirror's own. It only takes back your own changes,
    // never what somebody else typed in the meantime.
    ...yUndoManagerKeymap,
    indentWithTab,
  ]),
];

/**
 * Yjs counts every character, so both sides must agree on what a line break is.
 * We only use \n, and change the Windows style \r\n when text is pasted.
 */
const lineBreaks: Extension = [
  EditorState.lineSeparator.of('\n'),
  EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?/g, '\n')),
];

/** Stops our own typing at the size limit. Changes from others are never blocked. */
const sizeLimit = EditorState.changeFilter.of((transaction) => {
  const isFromOthers = transaction.annotation(ySyncAnnotation) !== undefined;
  const isShrinking = transaction.newDoc.length < transaction.startState.doc.length;
  return isFromOthers || isShrinking || transaction.newDoc.length <= MAX_DOCUMENT_LENGTH;
});

interface CodeEditorProps {
  client: RoomClient;
  language: Language;
  isEditable: boolean;
}

/**
 * Puts CodeMirror on the page. CodeMirror manages its own part of the page, so React
 * only creates it, tells it about changed settings, and removes it.
 */
export function CodeEditor({ client, language, isEditable }: CodeEditorProps) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);

  useEffect(() => {
    const undoManager = new UndoManager(client.text);
    const view = new EditorView({
      parent: container.current as HTMLDivElement,
      state: EditorState.create({
        doc: client.text.toString(),
        extensions: [
          languageSlot.of([]),
          readOnlySlot.of([]),
          editing,
          lineBreaks,
          sizeLimit,
          theme,
          yCollab(client.text, client.awareness, { undoManager }),
        ],
      }),
    });
    editor.current = view;
    return () => {
      view.destroy();
      undoManager.destroy();
    };
  }, [client]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new client means a new editor to set up.
  useEffect(() => {
    editor.current?.dispatch({
      effects: [
        languageSlot.reconfigure(languageSupport[language]),
        readOnlySlot.reconfigure(EditorState.readOnly.of(!isEditable)),
      ],
    });
  }, [client, language, isEditable]);

  return <div ref={container} className="code-editor" />;
}
