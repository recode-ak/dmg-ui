import type { Address } from '../address/address';
import type { ExitValue } from '../manifest/screen-exit.types';
import type { NoteValue } from '../manifest/screen-note.types';

export type { ExitValue } from '../manifest/screen-exit.types';
export type { NoteValue } from '../manifest/screen-note.types';

/**
 * Переход с заметкой экрана (D-UI-175): адрес, как у простого перехода, и
 * заметка, которую канал покажет перед видом.
 */
export type NotedTransition = {
  readonly to: Address;
  readonly note: NoteValue;
};

/**
 * Переход, который возвращает код действия: адрес экрана (из `to` или свой
 * экран — неявно), он же с заметкой своего экрана или значение выхода
 * своего экрана. Остальное отвергает исполнитель.
 */
export type Transition = Address | NotedTransition | ExitValue;
