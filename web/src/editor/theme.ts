import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/* The colours are CSS variables from styles.css, so light and dark need no extra code. */

const look = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--surface)', color: 'var(--text)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', fontSize: '0.9375rem', lineHeight: '1.6' },
  // Space at the top, so that a name above the first line is not cut off.
  '.cm-content': { padding: '1.5rem 0', caretColor: 'var(--text)' },
  '.cm-line': { padding: '0 1rem' },
  '.cm-gutters': {
    backgroundColor: 'var(--surface)',
    color: 'var(--text-muted)',
    borderRight: '1px solid var(--line)',
  },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--active-line)' },
  '.cm-cursor': { borderLeftColor: 'var(--text)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { backgroundColor: 'var(--selection)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--selection)' },
  '.cm-panels': { backgroundColor: 'var(--surface-raised)', color: 'var(--text)' },
  '.cm-tooltip': { backgroundColor: 'var(--surface-raised)', border: '1px solid var(--line)' },

  // Other people's cursors, drawn by y-codemirror.next. It hides names until the
  // mouse is over them. We always show them.
  '.cm-ySelectionInfo': {
    opacity: '1',
    top: '-1.25em',
    padding: '0 0.35em',
    borderRadius: '3px 3px 3px 0',
    fontFamily: 'system-ui, sans-serif',
    fontSize: '0.75rem',
    fontWeight: '600',
    lineHeight: '1.4',
    color: 'var(--on-person)',
  },
  // Point at a name to read the code under it.
  '.cm-ySelectionCaret:hover > .cm-ySelectionInfo': { opacity: '0' },
  '.cm-ySelectionCaretDot': { display: 'none' },
});

const highlighting = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: 'var(--code-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--code-number)' },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: 'var(--code-function)',
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace, tags.processingInstruction, tags.meta],
    color: 'var(--code-type)',
  },
  { tag: tags.comment, color: 'var(--text-muted)', fontStyle: 'italic' },
]);

export const theme = [look, syntaxHighlighting(highlighting)];
