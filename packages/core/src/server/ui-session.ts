import {
  type AnyEventDef,
  type Identified,
  type SerializedResult,
  Trace,
} from 'dmg-core';
import { EventSubscriber, type TracedHandler } from 'dmg-core/app';
import * as v from 'valibot';
import type { AddressJson } from '../address/address-codec.types';
import type { RefreshOn } from '../manifest/refresh-on';
import type {
  PlugWatch,
  RefreshPort,
  RefreshSignal,
  UcCall,
  UcCause,
  UcPort,
} from '../runtime/ports.types';
import { jsonRecord } from './json-record';
import type { UiSessionSpec } from './ui-session.types';

export type { UiSessionSpec } from './ui-session.types';

/** Сколько выданных сигналов сессия помнит для следа перечитывания. */
const ISSUED_LIMIT = 256;

/**
 * Сессия одной личности канала на сервере: порты исполнителя (`UcPort`,
 * `RefreshPort`) и подписки узлов канала. Вызывающий — из источника на
 * каждый вызов; след сервер собирает сам по причине вызова; чужое событие
 * отсекается по `subjectId` сессии. `warn` отказа вызова — раз на сессию на
 * вид, `error` сбоя — раз на сессию на операцию.
 */
export class UiSession<U extends Identified> implements UcPort, RefreshPort {
  private readonly subscriber: EventSubscriber;
  /** Настоящие следы событий по `eventId` выданных сессии сигналов. */
  private readonly issued = new Map<string, Trace>();
  private readonly issuedLimit: number;
  /** Ключи отказов и сбоев вызова, уже записанных в лог: их конечное число. */
  private readonly logged = new Set<string>();
  private closed = false;

  constructor(private readonly spec: UiSessionSpec<U>) {
    this.subscriber = new EventSubscriber(spec.context, spec.name);
    this.issuedLimit = spec.issuedLimit ?? ISSUED_LIMIT;
  }

  /**
   * Вызов UC от клиента: вход — недоверенный JSON (`UcCall` по замыслу),
   * форму и причину сверяет `ServerCalls`.
   */
  call(raw: unknown): Promise<SerializedResult> {
    const { source } = this.spec;
    return this.spec.calls.call(raw, {
      trace: (cause) => this.traceOf(cause),
      resolve: (trace) => source.resolve(trace),
      logs: (key) => {
        if (this.logged.has(key)) return false;
        this.logged.add(key);
        return true;
      },
    });
  }

  /** Чтение ли вызов (`ServerCalls.reads`): команду канал не задерживает. */
  reads({ module, uc }: UcCall): boolean {
    return this.spec.calls.reads(module, uc);
  }

  /**
   * Подписка экземпляра: по событию из `refresh` экрана. Сигнал — без
   * payload, след обезличен (`correlationId` — `eventId`), настоящий след
   * сессия помнит. Адрес не декодируется или ведёт на экран вне приложения
   * сервера (D-UI-284) — бросок без значений адреса; после `close()` —
   * пустая отписка без подписки.
   */
  watch(
    address: AddressJson,
    listener: (signal: RefreshSignal) => void,
  ): () => void {
    const decoded = this.spec.codec.decode(address);
    if (!decoded.ok) {
      throw new Error(
        `UiSession: адрес подписки не декодируется (${decoded.error.reason})`,
      );
    }
    const { screen, params } = decoded.value;
    if (!this.spec.reach.screens.has(screen)) {
      throw new Error('UiSession: подписка на экран вне приложения');
    }
    return this.subscribe(screen.refresh, jsonRecord(params), listener);
  }

  /**
   * Подписка вклада на чужом экране: по событию из `refresh` вклада, `params`
   * записи — поля `given`, разобранного схемой места. Вклад ищется в наборе
   * сессии; с приложением — только в местах его экранов (D-UI-284).
   * Незнакомый или чужой вклад и `given` не по схеме — бросок без значений
   * `given`. Стоит ли вклад на экране и покажет ли его код, сессия не знает.
   */
  watchPlug(
    { plug, given }: Pick<PlugWatch, 'plug' | 'given'>,
    listener: (signal: RefreshSignal) => void,
  ): () => void {
    const def = this.spec.ids.findPlug(plug);
    if (def === undefined) {
      throw new Error('UiSession: подписка на незнакомый вклад');
    }
    if (!this.spec.reach.hasPlug(def)) {
      throw new Error('UiSession: подписка на вклад вне приложения');
    }
    const parsed = v.safeParse(def.socket.given, given);
    if (!parsed.success) {
      throw new Error(`UiSession: given вклада ${plug} не по схеме места`);
    }
    return this.subscribe(def.refresh, jsonRecord(parsed.output), listener);
  }

  /**
   * Сигналы по записям `refresh`: одна подписка на событие, отбор — по
   * `values` и субъекту сессии; после `close()` — пустая отписка.
   */
  private subscribe(
    refresh: readonly RefreshOn[],
    values: Readonly<Record<string, unknown>>,
    listener: (signal: RefreshSignal) => void,
  ): () => void {
    if (this.closed) return () => {};
    const byEvent = new Map<AnyEventDef, RefreshOn[]>();
    for (const record of refresh) {
      byEvent.set(record.event, [...(byEvent.get(record.event) ?? []), record]);
    }
    const subjectId = this.spec.source.subjectId;
    const offs = [...byEvent].map(([event, records]) =>
      this.subscriber.on(event, async (envelope, trace) => {
        const payload = jsonRecord(envelope.payload);
        if (!records.some((r) => r.matches(payload, values, subjectId))) {
          return;
        }
        const { eventId } = envelope;
        this.remember(eventId, trace);
        listener({
          event: envelope.name,
          eventId,
          trace: { cause: { kind: 'event', eventId }, correlationId: eventId },
        });
      }),
    );
    return () => {
      for (const off of offs) off();
    };
  }

  /** Подписка узла канала; узел неизвестен или событие не объявлено — бросок. */
  on<D extends AnyEventDef>(
    node: string,
    def: D,
    handler: TracedHandler<D>,
  ): () => void {
    const declared = this.spec.listens.get(node);
    if (declared === undefined) {
      throw new Error(`UiSession: неизвестный узел канала ${node}`);
    }
    declared.assert(def, `узел канала ${node} не объявил событие ${def.name}`);
    return this.subscriber.on(def, handler);
  }

  /** Снимает все подписки сессии и забывает выданные сигналы. */
  close(): void {
    this.closed = true;
    this.subscriber.close();
    this.issued.clear();
  }

  /**
   * `requestId` — след запроса с каналом сессии, `correlationId` —
   * `requestId`. `eventId` — настоящий след выданного сигнала; не выдан или
   * забыт — свой след запроса сервера (`generated`): экземпляр не теряет
   * экран.
   */
  private traceOf(cause: UcCause): Trace {
    const { channel } = this.spec.source;
    const channelMeta = channel === undefined ? {} : { channel };
    if ('requestId' in cause) {
      return Trace.fromRequest({ requestId: cause.requestId, ...channelMeta });
    }
    // Без лога: вытеснение из памяти — обычный ход при всплеске событий.
    return (
      this.issued.get(cause.eventId) ?? Trace.fromRequest(channelMeta, () => {})
    );
  }

  /** Память ограничена: старейший выданный сигнал забывается первым. */
  private remember(eventId: string, trace: Trace): void {
    this.issued.delete(eventId);
    this.issued.set(eventId, trace);
    for (const oldest of this.issued.keys()) {
      if (this.issued.size <= this.issuedLimit) break;
      this.issued.delete(oldest);
    }
  }
}
