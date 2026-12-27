import { bracketMatching, foldGutter, foldKeymap } from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { theme } from './theme.ts';

/** What the live editor and the version preview have in common. */
export const viewing: Extension = [
  lineNumbers(),
  foldGutter(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  highlightSelectionMatches(),
  drawSelection(),
  bracketMatching(),
  EditorView.lineWrapping,
  // Yjs counts every character, so everybody must agree on what a line break is.
  EditorState.lineSeparator.of('\n'),
  keymap.of([...searchKeymap, ...foldKeymap]),
  theme,
];
