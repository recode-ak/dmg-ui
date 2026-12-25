import { TEXT_STYLES } from './marked-text.const';
import type { MarkedFragment, TextStyle } from './marked-text.types';

/** Фрагмент со стилями в порядке `TEXT_STYLES` без повторов. */
export const fragmentOf = (
  text: string,
  styles: readonly TextStyle[],
  link?: string,
): MarkedFragment => {
  const ordered = TEXT_STYLES.filter((style) => styles.includes(style));
  return link === undefined
    ? { text, styles: ordered }
    : { text, styles: ordered, link };
};

/** Пустые убраны, соседи с одним форматом склеены; стили — по `fragmentOf`. */
export const mergeFragments = (
  fragments: readonly MarkedFragment[],
): MarkedFragment[] => {
  const out: MarkedFragment[] = [];
  for (const fragment of fragments) {
    if (fragment.text === '') continue;
    const next = fragmentOf(fragment.text, fragment.styles, fragment.link);
    const last = out.at(-1);
    if (
      last !== undefined &&
      last.link === next.link &&
      last.styles.join() === next.styles.join()
    ) {
      out[out.length - 1] = { ...last, text: last.text + next.text };
    } else out.push(next);
  }
  return out;
};
