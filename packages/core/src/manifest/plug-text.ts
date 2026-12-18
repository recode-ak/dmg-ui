import { DataPath } from './data-path';
import { DefText } from './def-text';
import type {
  PlugTextBranch,
  PlugTextLine,
  PlugTextTemplate,
} from './plug-text.types';

export type {
  PlugTextBranch,
  PlugTextBy,
  PlugTextLine,
  PlugTextTemplate,
  PlugTextWhen,
} from './plug-text.types';

/**
 * Строка текста вклада: шаблон или ветка (R-63). Выбор — по данным вклада,
 * подстановки — `DefText`.
 * @see plug-text.test.ts
 */
export const PlugText = {
  /** Строка по данным: выбранный шаблон с подстановками; шаблона нет — `undefined`. */
  fill(line: PlugTextLine, data: unknown): string | undefined {
    const template = PlugText.pick(line, data);
    return template === undefined ? undefined : DefText.fill(template, data);
  },

  /** Шаблон строки по данным: строка — она; ветка — выбранный; нет — `undefined`. */
  pick(line: PlugTextLine, data: unknown): string | undefined {
    if (typeof line === 'string') return line;
    if ('when' in line) {
      return PlugText.present(DataPath.value(data, line.when))
        ? line.text
        : line.else;
    }
    const key = PlugText.key(DataPath.value(data, line.by));
    return key !== undefined && Object.hasOwn(line.cases, key)
      ? line.cases[key]
      : line.else;
  },

  /** Все шаблоны строки по порядку: у ветки — `text`, случаи, затем `else`. */
  templates(line: PlugTextLine): readonly string[] {
    if (typeof line === 'string') return [line];
    const own = 'when' in line ? [line.text] : Object.values(line.cases);
    return line.else === undefined ? own : [...own, line.else];
  },

  /** Текст — список строк (`many`): `Array.isArray` не сужает `readonly`. */
  isList(template: PlugTextTemplate): template is readonly PlugTextLine[] {
    return Array.isArray(template);
  },

  /** Путь выбора ветки; у строки — `undefined`. */
  path(line: PlugTextLine): string | undefined {
    if (typeof line === 'string') return undefined;
    return 'when' in line ? line.when : line.by;
  },

  /** Ветка ли это по форме: `when` и `text` или `by` и `cases` строками, без лишних ключей. */
  isBranch(line: unknown): line is PlugTextBranch {
    if (typeof line !== 'object' || line === null) return false;
    const branch = line as Readonly<Record<string, unknown>>;
    // Ключи строгие: опечатка (`esle`) — не ветка, а бросок конструктора.
    const keys = Object.keys(branch);
    const allowed =
      typeof branch.when === 'string'
        ? ['when', 'text', 'else']
        : ['by', 'cases', 'else'];
    if (!keys.every((key) => allowed.includes(key))) return false;
    const otherwise =
      branch.else === undefined || typeof branch.else === 'string';
    if (typeof branch.when === 'string') {
      return typeof branch.text === 'string' && otherwise;
    }
    const cases = branch.cases;
    return (
      typeof branch.by === 'string' &&
      typeof cases === 'object' &&
      cases !== null &&
      Object.values(cases).every((text) => typeof text === 'string') &&
      otherwise
    );
  },

  /** Значение есть: не `undefined`, `null`, пустая строка или `false`. */
  present(value: unknown): boolean {
    return (
      value !== undefined && value !== null && value !== '' && value !== false
    );
  },

  /** Ключ случая: строка — она, число и логическое — строкой; иначе нет. */
  key(value: unknown): string | undefined {
    if (typeof value === 'string') return value;
    return typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : undefined;
  },
} as const;
