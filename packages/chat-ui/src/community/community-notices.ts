import type {
  DeliveredPlaceNotification,
  DeliveryOutcome,
  PlaceDelivery,
} from 'dmg-ui/server';
import { SeenIds } from '../conversation/seen-ids';
import { Sha256 } from '../conversation/sha256';
import type { Message } from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import { MessageFit } from '../messenger/message-fit';
import type { CommunityPort } from '../messenger/messenger.types';
import { MAX_PLACE_NOTICES } from './community.const';
import type { CommunityNoticesSpec } from './community-notices.types';
import { CommunityNoticesLog } from './community-notices-log';

/**
 * Доставка уведомления в место (D-UI-143) с исходом по D-UI-211: текст — из представления
 * уведомления, сообщение без вариантов и без ссылок, подгонка — `MessageFit`
 * по возможностям мессенджера, запись — `writeTopic` группы по
 * `handles(community)`. Отсев повтора — SHA-256 от
 * `[уведомление, eventId, community, topic]` в памяти (предел — как у
 * уведомлений беседы); ключ принимается после доставки, поэтому повтор после
 * недоставки пройдёт, а перезапуск отсев не переживает. Не бросает (ERR-01):
 * бросок представления, перевода ключа или порта — запись `error`, ключ не
 * принят. Исход: запись в тему — `delivered`, отсев — `repeat`, любой
 * пропуск, отказ или бросок — `undelivered`. Лог без адреса места, текста и
 * данных (ERR-07).
 *
 * @see community-notices.test.ts
 */
export class CommunityNotices implements PlaceDelivery {
  private readonly views: CommunityNoticesSpec['views'];
  private readonly messenger: CommunityNoticesSpec['messenger'];
  private readonly handles: CommunityNoticesSpec['handles'];
  private readonly log: CommunityNoticesLog;
  private readonly fit: MessageFit;
  private readonly seen = new SeenIds([], MAX_PLACE_NOTICES);
  /** Дефект сборки уже записан: одна запись на экземпляр, а не на доставку. */
  private reported = false;

  constructor(spec: CommunityNoticesSpec) {
    this.views = spec.views;
    this.messenger = spec.messenger;
    this.handles = spec.handles;
    this.log = new CommunityNoticesLog(
      spec.logger,
      spec.messenger.capabilities.name,
    );
    this.fit = new MessageFit(spec.messenger.capabilities);
  }

  /** Доставка месту: `notification` — `id` уведомления, данные — проверенные сервером. */
  async deliver(
    notification: DeliveredPlaceNotification,
  ): Promise<DeliveryOutcome> {
    const { notification: node, community, topic } = notification;
    const port = this.port(node);
    if (port === undefined) return 'undelivered';
    const key = await Sha256.hex(
      JSON.stringify([node, notification.cause.eventId, community, topic]),
    );
    if (this.seen.has(key)) return 'repeat';
    const message = this.message(notification);
    if (message === undefined) return 'undelivered';
    let group: string | undefined;
    try {
      group = await this.handles(community);
    } catch (error) {
      this.log.failed(node, 'handles', error);
      return 'undelivered';
    }
    if (group === undefined || group === '') {
      this.log.noHandle(node);
      return 'undelivered';
    }
    try {
      const delivered = await port.writeTopic(group, topic, message);
      if (!delivered.ok) {
        this.log.undelivered(node, delivered.error.reason);
        return 'undelivered';
      }
    } catch (error) {
      this.log.failed(node, 'write', error);
      return 'undelivered';
    }
    // Ключ — после доставки: повтор после недоставки доходит.
    this.seen.accept(key);
    return 'delivered';
  }

  /**
   * Порт сообщества, если мессенджер темы объявляет: иначе `undefined` и одна
   * запись `error` на экземпляр — дефект сборки виден сразу, а записи не
   * повторяются на каждую доставку. Как у `CommunityTopics`: нужны и
   * `capabilities.community.topic`, и порт `community`.
   */
  private port(node: string): CommunityPort | undefined {
    const port = this.messenger.community;
    const topic = this.messenger.capabilities.community.topic;
    if (port !== undefined && topic !== undefined) return port;
    if (!this.reported) {
      this.reported = true;
      this.log.unsupported(node, topic === undefined ? 'capability' : 'port');
    }
    return undefined;
  }

  /**
   * Сообщение в тему: текст представления, без вариантов, по лимиту
   * мессенджера. Бросок представления — запись `error` и `undefined`.
   */
  private message(
    notification: DeliveredPlaceNotification,
  ): Message | undefined {
    const { notification: node, data } = notification;
    let text: string;
    try {
      text = this.views.notification(node).text(data);
    } catch (error) {
      this.log.failed(node, 'presentation', error);
      return undefined;
    }
    const fitted = this.fit.message({
      kind: 'text',
      text: TextBuilder.of(text),
      options: [],
    });
    for (const cut of fitted.cuts) this.log.trimmed(node, cut.limit);
    return fitted.value;
  }
}
