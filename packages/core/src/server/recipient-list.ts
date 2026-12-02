import {
  type AnyModuleDef,
  type DomainError,
  type Identified,
  ok,
  type Result,
  SystemCaller,
  type Trace,
} from 'dmg-core';
import { DefIndex } from 'dmg-core/graph';
import { UiIds } from '../address/ui-ids';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import { jsonRecord } from './json-record';
import type { RecipientListSpec } from './recipient-list.types';
import type { PlaceRecipient } from './server.types';

export type { RecipientListSpec } from './recipient-list.types';

/**
 * Строк выхода query мест на одно событие; сверх — отброшены с `warn`
 * без значений (D-UI-143).
 */
const MAX_PLACES = 16;

/** Разделитель пары места в ключе отсева повторов: значения — не адреса. */
const PLACE_KEY = '\u0000';

/**
 * Получатели уведомления по событию: `uuid` из полей payload или из полей
 * выхода query UC (объект или элементы массива) и места — строки
 * `{ community, topic }` того же выхода (D-UI-143). UC вызывает система от
 * имени приложения UI; UC вне приложения — бросок в конструкторе.
 */
export class RecipientList<U extends Identified> {
  private readonly spec: RecipientListSpec<U>;
  private readonly ids: UiIds;
  private readonly modules = new Map<AnyNotificationDef, AnyModuleDef>();

  constructor(spec: RecipientListSpec<U>) {
    this.spec = spec;
    this.ids = new UiIds(spec.set);
    const index = DefIndex.from(spec.set.app.modules);
    for (const module of spec.set.modules) {
      for (const def of module.notifications ?? []) {
        if (def.recipients.from === 'payload') continue;
        const owner = index.moduleOf(def.recipients.uc);
        if (owner === undefined) {
          throw new Error(
            `RecipientList: UC получателей ${def.recipients.uc.name} уведомления ${def.name} вне приложения`,
          );
        }
        this.modules.set(def, owner);
      }
    }
  }

  /** `uuid` получателей без повторов; отказ UC получателей — `err`. */
  async of(
    def: AnyNotificationDef,
    payload: unknown,
    trace: Trace,
  ): Promise<Result<readonly string[], DomainError>> {
    const { recipients } = def;
    if (recipients.from === 'payload') {
      return ok(RecipientList.uuids([jsonRecord(payload)], recipients.fields));
    }
    if (recipients.from === 'place') {
      throw new Error(
        `RecipientList: уведомление ${def.name} в место, а не человеку`,
      );
    }
    const rows = await this.rows(def, recipients.input, payload, trace);
    if (!rows.ok) return rows;
    return ok(RecipientList.uuids(rows.value, recipients.fields));
  }

  /**
   * Места уведомления без повторов (D-UI-143): строки с непустыми строками
   * `community` и `topic`; строка без пары пропускается, сверх `MAX_PLACES` —
   * одна запись `warn` с узлом уведомления и без значений места. Отказ
   * query — `err`.
   */
  async placesOf(
    def: AnyNotificationDef,
    payload: unknown,
    trace: Trace,
  ): Promise<Result<readonly PlaceRecipient[], DomainError>> {
    const { recipients } = def;
    if (recipients.from !== 'place') {
      throw new Error(`RecipientList: уведомление ${def.name} не в место`);
    }
    const rows = await this.rows(def, recipients.input, payload, trace);
    if (!rows.ok) return rows;
    const { community, topic } = recipients.place;
    const found: PlaceRecipient[] = [];
    const seen = new Set<string>();
    let excess = false;
    for (const row of rows.value) {
      const place = RecipientList.place(row, community, topic);
      if (place === undefined) continue;
      const key = `${place.community}${PLACE_KEY}${place.topic}`;
      if (seen.has(key)) continue;
      if (found.length >= MAX_PLACES) {
        excess = true;
        continue;
      }
      seen.add(key);
      found.push(place);
    }
    if (excess) {
      this.spec.logger.warn(
        this.spec.source,
        'мест уведомления сверх предела',
        {
          notification: this.ids.notification(def),
        },
      );
    }
    return ok(found);
  }

  /** Поиск модуля-хозяина UC получателей; уведомление вне набора — бросок. */
  private moduleOf(def: AnyNotificationDef): AnyModuleDef {
    const module = this.modules.get(def);
    if (module === undefined) {
      throw new Error(`RecipientList: уведомление ${def.name} вне набора`);
    }
    return module;
  }

  /** Выход query UC получателей: строки объекта выхода или его массива. */
  private async rows(
    def: AnyNotificationDef,
    input: Readonly<Record<string, string>>,
    payload: unknown,
    trace: Trace,
  ): Promise<
    Result<readonly Readonly<Record<string, unknown>>[], DomainError>
  > {
    if (def.recipients.from === 'payload') {
      throw new Error(
        `RecipientList: уведомление ${def.name} без UC получателей`,
      );
    }
    const module = this.moduleOf(def);
    const fields = jsonRecord(payload);
    const caller = new SystemCaller<U>({
      kind: 'app',
      module: this.spec.set.name,
      name: this.ids.notification(def),
    });
    const wire = await this.spec.dispatch.dispatch({
      module,
      uc: def.recipients.uc,
      input: Object.fromEntries(
        Object.entries(input).map(([key, field]) => [key, fields[field]]),
      ),
      caller,
      trace,
    });
    const output = def.recipients.uc.restoreResult(wire);
    if (!output.ok) return output;
    const rows = Array.isArray(output.value) ? output.value : [output.value];
    return ok(rows.map(jsonRecord));
  }

  /** Место строки выхода; поля не непустые строки — `undefined`. */
  private static place(
    row: Readonly<Record<string, unknown>>,
    community: string,
    topic: string,
  ): PlaceRecipient | undefined {
    const communityKey = row[community];
    const topicKey = row[topic];
    if (typeof communityKey !== 'string' || communityKey === '') {
      return undefined;
    }
    if (typeof topicKey !== 'string' || topicKey === '') return undefined;
    return { community: communityKey, topic: topicKey };
  }

  private static uuids(
    rows: readonly Readonly<Record<string, unknown>>[],
    fields: readonly string[],
  ): string[] {
    const found = new Set<string>();
    for (const row of rows) {
      for (const field of fields) {
        const value = row[field];
        if (typeof value === 'string' && value !== '') found.add(value);
      }
    }
    return [...found];
  }
}
