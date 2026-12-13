import type { Address } from '../address/address';
import type { PlugNoteValue } from '../manifest/plug-def.types';
import type { ExitValue } from '../manifest/screen-exit.types';
import type { NoteValue } from '../manifest/screen-note.types';

export type { PlugNoteValue } from '../manifest/plug-def.types';
export type { ExitValue } from '../manifest/screen-exit.types';
export type { NoteValue } from '../manifest/screen-note.types';

/**
 * Переход с заметкой экрана (D-UI-175): адрес, как у простого перехода, и
 * заметка, которую канал покажет перед видом. Источник заметки — свой экран
 * или вклад действия-варианта (`PlugNoteValue`).
 */
export type NotedTransition = {
  readonly to: Address;
  readonly note: NoteValue | PlugNoteValue;
};

/**
 * Переход, который возвращает код действия: адрес экрана (из `to` или свой
 * экран — неявно), он же с заметкой своего экрана или значение выхода
 * своего экрана. Остальное отвергает исполнитель.
 */
export type Transition = Address | NotedTransition | ExitValue;
