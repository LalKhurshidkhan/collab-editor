import type { Text } from 'yjs';

/**
 * Turns the shared text into `newContent` and touches only the part that differs.
 * Deleting and inserting everything would throw everybody's cursor to the start.
 */
export function replaceText(text: Text, newContent: string): void {
  const oldContent = text.toString();
  const shorter = Math.min(oldContent.length, newContent.length);

  let start = 0;
  while (start < shorter && oldContent[start] === newContent[start]) {
    start += 1;
  }
  if (isInsideCharacter(oldContent, start) || isInsideCharacter(newContent, start)) {
    start -= 1;
  }

  let end = 0; // Counted from the end of both texts.
  while (end < shorter - start && oldContent.at(-1 - end) === newContent.at(-1 - end)) {
    end += 1;
  }
  if (
    isInsideCharacter(oldContent, oldContent.length - end) ||
    isInsideCharacter(newContent, newContent.length - end)
  ) {
    end -= 1;
  }

  text.doc?.transact(() => {
    text.delete(start, oldContent.length - end - start);
    text.insert(start, newContent.slice(start, newContent.length - end));
  });
}

/**
 * JavaScript strings are UTF-16, so an emoji takes two places. Cutting between them
 * would leave two broken halves, much like cutting a UTF-8 string between two bytes in C++.
 */
function isInsideCharacter(content: string, position: number): boolean {
  const code = content.charCodeAt(position);
  const before = content.charCodeAt(position - 1);
  return before >= 0xd800 && before <= 0xdbff && code >= 0xdc00 && code <= 0xdfff;
}
