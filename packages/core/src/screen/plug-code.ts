import type { AnyPlugDef } from '../manifest/plug-def.types';
import type {
  PlugAnswer,
  PlugAvailabilityFns,
  PlugChoicesFns,
  PlugCommands,
  PlugDefaultsFns,
  PlugGoes,
  PlugLoadContext,
} from './plug-code.types';

export type {
  ErasedCommand,
  ErasedGo,
  ErasedViewFn,
  GivenOf,
  PlugAnswer,
  PlugAvailabilityFns,
  PlugChoicesFns,
  PlugCommandContext,
  PlugCommands,
  PlugDataOf,
  PlugDefaultsFns,
  PlugGoContext,
  PlugGoes,
  PlugLoadContext,
  PlugLoaded,
  PlugNoticeLoadContext,
  PlugScreenLoadContext,
  PlugViewContext,
  TakeOf,
} from './plug-code.types';

/**
 * Код вклада: живёт у потребителя, сервис его не видит. `load` даёт данные
 * показа по тому, что дал сервис (`given`), через `reads` вклада — или
 * `undefined`, если дела нет; `commands` строят вход UC варианта-решения из
 * данных показа (без записи — вход UC равен входу варианта); `go` даёт адрес
 * варианта-перехода (у каждого перехода обязателен — сверяет юнит вклада).
 * Доступность, варианты значений и начальные значения полей — по показу
 * вклада; без записи — доступно, без вариантов и значений, как у экрана.
 * Заметок код не возвращает: они объявлены в варианте (`done`, `catches`),
 * их сверяет исполнитель действия. `S` — тип субъекта проекта.
 */
export abstract class PlugCode<P extends AnyPlugDef, S = unknown> {
  /** Вход UC вариантов-решений по именам `variants` Def вклада. */
  readonly commands: Partial<PlugCommands<P, S>> = {};

  /** Адреса вариантов-переходов по именам; у каждого перехода нужен. */
  readonly go: Partial<PlugGoes<P, S>> = {};

  /**
   * Доступность вариантов по показу: «доступно, скрыто, отключено с
   * причиной». Нет записи — доступно; «только чтение» отключает решение
   * текстом ядра, функция не зовётся.
   */
  readonly availability: Partial<PlugAvailabilityFns<P, S>> = {};

  /** Варианты значений полей входа варианта по показу; нет записи — нет. */
  readonly choices: Partial<PlugChoicesFns<P, S>> = {};

  /** Начальные значения полей входа варианта по показу; нет записи — нет. */
  readonly defaults: Partial<PlugDefaultsFns<P, S>> = {};

  /**
   * Данные показа; дела нет (пустой итог, ожидаемые «нет такого» и «не
   * этому») — `undefined`. Прочий отказ чтения — вернуть `err` (D-UI-247):
   * `plugs.show` бросит `PlugRefused`, и хозяин, который его не поймал,
   * ответит этим отказом. Бросок самого `load` — дефект кода вклада. Хозяин
   * места (`ctx.host`) сужает вход: на экране есть контекст личности, в
   * уведомлении — нет.
   */
  abstract load(ctx: PlugLoadContext<P, S>): Promise<PlugAnswer<P>>;
}
