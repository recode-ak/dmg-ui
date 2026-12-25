/**
 * Стиль фрагмента — пересечение мессенджеров. `code` сочетается только с `quote`;
 * `codeBlock` — ни с чем и без ссылки; `codeBlock` и `quote` занимают целые строки.
 */
export type TextStyle =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'codeBlock'
  | 'quote';

/** Фрагмент строки с оформлением: видимый текст, стили и ссылка. */
export type MarkedFragment = {
  readonly text: string;
  /** Без повторов, в порядке `TEXT_STYLES`; пусто — без стилей. */
  readonly styles: readonly TextStyle[];
  /** Адрес ссылки; `text` — её подпись. */
  readonly link?: string;
};
