import type { AnyNotificationDef, UiIds, UiObserver } from 'dmg-ui';
import * as v from 'valibot';
import type { PageLink } from '../view/page-form.types';
import { ViewCell } from '../view/view-cell';
import type { ViewSource } from '../view/view-source.types';
import type {
  NotificationMessage,
  PageOutlink,
} from '../wire/page-messages.types';
import {
  INBOX_LIMIT,
  PAGE_DEFECTS,
  SEEN_LIMIT,
  SEEN_TTL_MS,
} from './page-client.const';
import type { PageInboxEntry, PageInboxSpec } from './page-client.types';
import { PageSeenKeys } from './page-seen-keys';
import type { PageTraces } from './page-traces';

/**
 * Входящие вкладки — источник вида: уведомления сервера с данными и ссылками,
 * до `INBOX_LIMIT` записей, старейшая вытесняется. Повтор по `notification` +
 * `eventId` отсеивается с пределом и сроком (D-UI-24, D-UI-75). Данные
 * проверяет схема Def уведомления, текст строит представление; подпись
 * кнопки-ссылки — из Def (D-UI-168). Области не трогает: ссылку на экран
 * открывает `PageClient.openLink` — в `side`.
 */
export class PageInbox {
  private readonly ids: UiIds;
  private readonly observer: UiObserver;
  private readonly traces: PageTraces;
  private readonly seen: PageSeenKeys;
  private readonly cell: ViewCell<readonly PageInboxEntry[]>;

  constructor(spec: PageInboxSpec) {
    this.ids = spec.ids;
    this.observer = spec.observer;
    this.traces = spec.traces;
    this.seen = new PageSeenKeys({
      limit: SEEN_LIMIT,
      ttl: SEEN_TTL_MS,
      clock: spec.clock,
    });
    this.cell = new ViewCell<readonly PageInboxEntry[]>([], spec.onFault);
  }

  get source(): ViewSource<readonly PageInboxEntry[]> {
    return this.cell;
  }

  /**
   * Уведомление с сервера — внешние данные: неизвестный `id` или данные не по
   * схеме — не показано, не бросает (ERR-01), запись `defect` с фиксированным
   * текстом. Ключ не по схеме не ставится: верное с тем же ключом покажется.
   * Во входящие идут данные как пришли, а не выход схемы.
   */
  receive(message: NotificationMessage): void {
    const key = JSON.stringify([message.notification, message.eventId]);
    if (this.seen.has(key)) return;
    const def = this.ids.findNotification(message.notification);
    if (def === undefined) {
      this.defect(message.notification, PAGE_DEFECTS.unknown);
      return;
    }
    if (!v.safeParse(def.data, message.data).success) {
      this.defect(message.notification, PAGE_DEFECTS.badData);
      return;
    }
    this.seen.add(key);
    const outlinks = this.outlinks(def, message.outlinks ?? []);
    const entry: PageInboxEntry = {
      notification: message.notification,
      data: message.data,
      links: message.links,
      ...(outlinks.length === 0 ? {} : { outlinks }),
    };
    this.cell.set([...this.cell.get(), entry].slice(-INBOX_LIMIT));
  }

  /** «Скрыть»: записи больше нет, повтор с тем же ключом её не вернёт. */
  forget(entry: PageInboxEntry): void {
    const all = this.cell.get();
    const left = all.filter((each) => each !== entry);
    if (left.length < all.length) this.cell.set(left);
  }

  /** Сменился человек: прежнее не его, и отсев тоже. */
  clear(): void {
    this.seen.clear();
    if (this.cell.get().length > 0) this.cell.set([]);
  }

  /**
   * Кнопки-ссылки с подписью из Def по имени (D-UI-168). Имя не ссылка Def
   * (нет такого действия или оно с UC) — внешние данные: ссылка не показана,
   * без броска.
   */
  private outlinks(
    def: AnyNotificationDef,
    outlinks: readonly PageOutlink[],
  ): PageLink[] {
    return outlinks.flatMap(({ name, link }): PageLink[] => {
      const action = Object.hasOwn(def.actions, name)
        ? def.actions[name]
        : undefined;
      return action === undefined || !('link' in action)
        ? []
        : [{ name, label: action.label, link }];
    });
  }

  /** След — свой на входящий сигнал вкладки, как у прочих сигналов. */
  private defect(node: string, text: string): void {
    this.observer.record({
      kind: 'defect',
      node,
      trace: this.traces.next(),
      text,
    });
  }
}
