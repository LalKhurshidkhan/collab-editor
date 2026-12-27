import { LANGUAGES } from '@collab/shared';
import type { ComponentProps } from 'react';

export function LanguageSelect(props: ComponentProps<'select'>) {
  return (
    <select aria-label="Language" {...props}>
      {Object.entries(LANGUAGES).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}
