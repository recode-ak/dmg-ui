import type { TextStyle } from './marked-text.types';

/** Стили в каноническом порядке: в нём стили лежат во фрагменте. */
export const TEXT_STYLES = [
  'bold',
  'italic',
  'strike',
  'code',
  'codeBlock',
  'quote',
] as const satisfies readonly TextStyle[];
