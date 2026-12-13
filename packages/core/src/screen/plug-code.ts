import type { AnyPlugDef } from '../manifest/plug-def.types';
import type {
  PlugCommands,
  PlugLoadContext,
  PlugLoaded,
} from './plug-code.types';

export type {
  ErasedCommand,
  GivenOf,
  PlugCommandContext,
  PlugCommands,
  PlugDataOf,
  PlugLoadContext,
  PlugLoaded,
  TakeOf,
} from './plug-code.types';

/**
 * Код вклада: живёт у потребителя, сервис его не видит. `load` даёт данные
 * показа по тому, что дал сервис (`given`), через `reads` вклада — или
 * `undefined`, если дела нет; `commands` строят вход UC варианта из данных
 * показа (без записи — вход UC равен входу варианта). Переходов и заметок
 * код не возвращает: заметки объявлены в варианте (`done`, `catches`), их
 * сверяет исполнитель действия. `S` — тип субъекта проекта.
 */
export abstract class PlugCode<P extends AnyPlugDef, S = unknown> {
  /** Вход UC вариантов по именам `variants` Def вклада. */
  readonly commands: Partial<PlugCommands<P, S>> = {};

  /**
   * Данные показа; дела нет (ожидаемый отказ чтения «нет такого» или пустой
   * итог) — `undefined`. Прочий отказ чтения — бросок: это дефект, загрузка
   * экрана сервиса откажет целиком, а не покажет его без вклада молча.
   */
  abstract load(ctx: PlugLoadContext<P, S>): Promise<PlugLoaded<P> | undefined>;
}
