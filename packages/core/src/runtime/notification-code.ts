import type { DomainError, Result } from 'dmg-core';
import type { Address } from '../address/address';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { NotificationNoteValue } from '../manifest/notification-note.types';
import type {
  NotificationDataOf,
  NotificationDone,
  NotificationLoadContext,
  NotificationPayloadOf,
} from './notification-code.types';

export type {
  NotificationDataOf,
  NotificationDone,
  NotificationLoadContext,
  NotificationPayloadOf,
  NotificationPlaceOf,
} from './notification-code.types';

/**
 * Код уведомления: данные по payload события через `reads` уведомления и
 * показы вкладов его мест (`plugs`), ссылки на экраны из `links()`.
 * Исполняет сервер — на каждого получателя от его имени; данные не должны
 * копировать payload.
 */
export abstract class NotificationCode<D extends AnyNotificationDef> {
  /**
   * Данные уведомления; отказ чтения — `err`, доставки не будет.
   * `ok(undefined)` — «не нужно»: писать не о чем (D-UI-235) — доставки нет,
   * предупреждения нет, у наблюдателя запись `skipped`. `null` «не нужно» не
   * значит: это данные, и по схеме они проверяются как обычные.
   */
  abstract load(
    ctx: NotificationLoadContext<D>,
  ): Promise<Result<NotificationDataOf<D> | undefined, DomainError>>;

  /** Адреса экранов для перехода из уведомления; без метода — нет. */
  links?(
    data: NotificationDataOf<D>,
    payload: NotificationPayloadOf<D>,
  ): readonly Address[];

  /**
   * Заметка действия уведомления по входу и выходу его UC: значение заметки
   * из `notes` этого уведомления (`Def.notes.<имя>.with(data)`) — канал
   * показывает её текст после ответа `reply`; `undefined` или метода нет —
   * только `reply` действия. Исполняет канал после успеха UC от имени нажавшего;
   * бросок и чужая заметка — дефект, человек видит `reply`.
   */
  done?(done: NotificationDone<D>): NotificationNoteValue | undefined;
}
