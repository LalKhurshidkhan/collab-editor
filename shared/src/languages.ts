export const LANGUAGES = {
  plain: 'Plain text',
  javascript: 'JavaScript',
  python: 'Python',
  cpp: 'C++',
} as const;

export type Language = keyof typeof LANGUAGES;
