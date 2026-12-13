import type { AnyScreenDef } from './screen-def.types';

/**
 * Значение заметки экрана: объявивший экран, имя заметки и данные по её
 * схеме. Идёт в переход `{ to, note }`; объявившего сверяет исполнитель
 * действия (D-UI-175).
 */
export type NoteValue = {
  readonly screen: AnyScreenDef;
  readonly note: string;
  readonly data?: unknown;
};
