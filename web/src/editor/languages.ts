import { cpp } from '@codemirror/lang-cpp';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import type { Extension } from '@codemirror/state';
import type { Language } from '@collab/shared';

export const languageSupport: Record<Language, Extension> = {
  plain: [],
  javascript: javascript({ jsx: true, typescript: true }),
  python: python(),
  cpp: cpp(),
};
