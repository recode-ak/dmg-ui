import {
  type AnyUseCaseDef,
  type DomainError,
  type Identified,
  type Result,
  type SerializedResult,
  Trace,
} from 'dmg-core';
import { MemoryLogger } from 'dmg-core/testing';
import type { AnyNotificationDef } from '../src/manifest/notification-def.types';
import type { AnyUiSetDef } from '../src/manifest/ui-set-def.types';
import { RecipientList } from '../src/server/recipient-list';
import type { PlaceRecipient } from '../src/server/server.types';
import type { UcDispatch } from '../src/server/ucs-dispatch.types';

/** Вызов UC получателей глазами теста: Def и вход, собранный из payload по манифесту. */
export type RecipientQuery = {
  readonly uc: AnyUseCaseDef;
  readonly input: Readonly<Record<string, unknown>>;
};

/** Записанный вызов UC получателей: имя UC и вход. */
export type RecordedQuery = {
  readonly uc: string;
  readonly input: unknown;
};

/**
 * Сборка помощника: набор UI и ответ UC получателей (`from: 'query'` и
 * `'place'`) — `ok(выход)` или `err(ErrorDef.serialize(…))`; у `from:
 * 'payload'` ответ не нужен.
 */
export type NotificationRecipientsSpec = {
  readonly set: AnyUiSetDef;
  readonly answer?: (query: RecipientQuery) => SerializedResult;
};

const SOURCE = 'test:notification-recipients';

/**
 * Кому уйдёт уведомление по манифесту и payload — без сервера, исполнителя и
 * каналов (D-UI-166). Правила — те же, что у доставки: `uuid` из полей
 * payload или выхода UC получателей без повторов и пустых, места —
 * непустые пары `{ community, topic }`. Вызовы UC получателей — в `queries`;
 * предупреждения доставки (места сверх предела) — в `logger`. Уведомление
 * вне набора и query без `answer` — бросок. Payload со схемой события не
 * сверяется: его форму держит событие домена.
 * @see notification-recipients.test.ts
 */
export class NotificationRecipients {
  /** Вызовы UC получателей по порядку. */
  readonly queries: RecordedQuery[] = [];
  /** Лог доставки получателей. */
  readonly logger = new MemoryLogger();
  private readonly set: AnyUiSetDef;
  private readonly answer: NotificationRecipientsSpec['answer'];
  private readonly list: RecipientList<Identified>;
  private readonly trace = Trace.fromEvent({
    eventId: 'test-event',
    correlationId: 'test-correlation',
  });

  constructor(spec: NotificationRecipientsSpec) {
    this.set = spec.set;
    this.answer = spec.answer;
    const dispatch: UcDispatch<Identified> = {
      dispatch: async ({ uc, input }) => this.query(uc, input),
    };
    this.list = new RecipientList({
      set: spec.set,
      dispatch,
      logger: this.logger,
      source: SOURCE,
    });
  }

  /** `uuid` получателей человеку: `from: 'payload'` или `'query'`. */
  async of(
    def: AnyNotificationDef,
    payload: unknown,
  ): Promise<Result<readonly string[], DomainError>> {
    this.check(def);
    return this.list.of(def, payload, this.trace);
  }

  /** Места уведомления в место (`from: 'place'`). */
  async placesOf(
    def: AnyNotificationDef,
    payload: unknown,
  ): Promise<Result<readonly PlaceRecipient[], DomainError>> {
    this.check(def);
    return this.list.placesOf(def, payload, this.trace);
  }

  /** Вызов UC получателей: запись и ответ теста; вход — объект из payload (`RecipientList`). */
  private query(uc: AnyUseCaseDef, raw: unknown): SerializedResult {
    const input = raw as Readonly<Record<string, unknown>>;
    this.queries.push({ uc: uc.name, input });
    if (this.answer === undefined) {
      throw new Error('NotificationRecipients: answer не задан');
    }
    return this.answer({ uc, input });
  }

  /** Уведомление из набора; у query — заданный ответ. */
  private check(def: AnyNotificationDef): void {
    const known = this.set.modules.some((module) =>
      (module.notifications ?? []).includes(def),
    );
    if (!known) {
      throw new Error(
        `NotificationRecipients: уведомления ${def.name} нет в наборе`,
      );
    }
    const { recipients } = def;
    if (recipients.from !== 'payload' && this.answer === undefined) {
      const whom = recipients.from === 'place' ? 'места' : 'получателей';
      throw new Error(
        `NotificationRecipients: уведомление ${def.name} берёт ${whom} из query ${recipients.uc.name} — задайте answer`,
      );
    }
  }
}
