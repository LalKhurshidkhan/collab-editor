import { expect, test } from 'vitest';
import * as Y from 'yjs';
import { replaceText } from '../src/versions/replaceText.ts';

test.each([
  ['one two three', 'one 2 three'],
  ['', 'new'],
  ['old', ''],
  ['same', 'same'],
  ['aaa', 'aaaaa'],
  ['abcabc', 'abc'],
  ['smile 😀 end', 'smile 😁 end'],
  ['😀', '🀀'], // These two differ in the first half and in the second.
  ['a😀😀b', 'a😀b'],
])('turns "%s" into "%s"', (before, after) => {
  const text = new Y.Doc().getText();
  text.insert(0, before);
  replaceText(text, after);
  expect(text.toString()).toBe(after);
});

test('leaves the unchanged part alone, so cursors there do not move', () => {
  const doc = new Y.Doc();
  const text = doc.getText();
  text.insert(0, 'first line\nsecond line\nthird line');
  const cursor = Y.createRelativePositionFromTypeIndex(text, 'first line\nsecond line\nth'.length);
  replaceText(text, 'line one\nsecond line\nthird line');
  const position = Y.createAbsolutePositionFromRelativePosition(cursor, doc);
  expect(position?.index).toBe('line one\nsecond line\nth'.length);
});
