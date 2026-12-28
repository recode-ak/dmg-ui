import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  ErrorDef,
  ok,
  type SerializedResult,
  SystemCaller,
  type TraceJson,
} from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { MemoryUiObserver } from '../../testing/memory-ui-observer';
import { UiScene } from '../../testing/ui-arch';
import {
  envelopeOf,
  StubDelivery,
  StubRecipientCallers,
  StubTransport,
} from '../../testing/ui-server.fixture';
import type {
  AnyNotificationDef,
  NotificationSpec,
} from '../manifest/notification-def';
import { AppCodeLoaders } from '../runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../runtime/code-loaders';
import {
  NotificationCode,
  type NotificationLoadContext,
} from '../runtime/notification-code';
import { ModuleApiDispatch } from './module-api-dispatch';
import type { DeliveryOutcome } from './server.types';
import { UiNotifier } from './ui-notifier';

// Уведомление в место (D-UI-143): `recipients.from: 'place'`. Места — строки
// `{ community, topic }` из выхода query, вызванного системой; данные
// `reads` читаются от системы, а не от человека (резолвер получателей не
// вызывается); доставка — порт `places`, не `delivery`; ссылок нет. Нет
// `places` при уведомлении в место — бросок сборки. Отказ query — `refused`,
// сбой порта мест — `error` без обрыва остальных мест; в лог и записи
// наблюдателя адрес места не идёт (ERR-07).

const NODE = 'miniUi/todo/placeNote';
const PERSON_NODE = 'miniUi/todo/personNote';
const OWNER = testUuid(1);
const ASSIGNEE = testUuid(7);
const TASK = testUuid(3);
const COMMUNITY = 'secret-community';
const TOPIC = 'secret-topic';
const eventTrace: TraceJson = {
  cause: { kind: 'event', eventId: 'e-1' },
  correlationId: 'r-assign',
};
const assigned = (eventId = 'e-1') =>
  envelopeOf(
    TaskEvents.assigned,
    { taskId: TASK, ownerId: OWNER, assigneeId: ASSIGNEE },
    eventId,
    'r-assign',
  );

/** Уведомление в место: `getTask` отдаёт места, `getTaskAssignee` читает код. */
const placeNote = (over: Partial<NotificationSpec> = {}) =>
  UiScene.notification('placeNote', {
    recipients: {
      from: 'place',
      uc: GetTaskUcDef,
      input: { taskId: 'taskId' },
      place: { community: 'community', topic: 'topic' },
    },
    reads: [GetTaskAssigneeUcDef],
    data: v.object({ title: v.string() }),
    ...over,
  });

/** Уведомление человеку в том же приложении: ходит в `delivery`, не в `places`. */
const personNote = () =>
  UiScene.notification('personNote', {
    data: v.object({ title: v.string() }),
  });

/** Контексты `load` кодов уведомлений по порядку вызова. */
const seen: { readonly code: string; readonly place: unknown }[] = [];

class PlaceCode extends NotificationCode<AnyNotificationDef> {
  override async load({
    payload,
    read,
    place,
  }: NotificationLoadContext<AnyNotificationDef>) {
    seen.push({ code: 'place', place });
    const { taskId } = payload as { taskId: string };
    const found = await read(GetTaskAssigneeUcDef, { taskId });
    if (!found.ok) return found;
    return ok({ title: 'Хлеб' });
  }
}

class PersonCode extends NotificationCode<AnyNotificationDef> {
  override async load({ place }: NotificationLoadContext<AnyNotificationDef>) {
    seen.push({ code: 'person', place });
    return ok({ title: 'Хлеб' });
  }
}

/** Порт мест: запоминает доставку; `outcome` — исход порта, без него — `undefined`, как порт без исхода. */
class PlaceDeliveryStub {
  readonly delivered: unknown[] = [];

  constructor(private readonly outcome?: DeliveryOutcome) {}

  async deliver(notification: unknown): Promise<DeliveryOutcome | undefined> {
    this.delivered.push(notification);
    return this.outcome;
  }
}

/** Порт мест, у которого первая доставка бросает (дефект канала). */
class FirstFailing extends PlaceDeliveryStub {
  private calls = 0;

  override async deliver(
    notification: unknown,
  ): Promise<DeliveryOutcome | undefined> {
    this.calls += 1;
    if (this.calls === 1) throw new Error('канал недоступен');
    return super.deliver(notification);
  }
}

const PLACES = [{ community: COMMUNITY, topic: TOPIC }];

/** Место человека по uuid: зона — из uuid, чтобы видеть, чьё место пришло. */
class PeopleStub {
  readonly asked: string[] = [];

  async place(uuid: string) {
    this.asked.push(uuid);
    return { locale: 'ru-RU', timeZone: `Zone/${uuid.slice(-4)}` };
  }
}

type Setup = {
  readonly placeCode?: NotificationCode<AnyNotificationDef>;
  readonly withPerson?: boolean;
  readonly rows?: SerializedResult;
  readonly answers?: Readonly<Record<string, SerializedResult>>;
  readonly transport?: StubTransport;
  readonly places?: PlaceDeliveryStub | 'none';
  readonly callers?: StubRecipientCallers;
};

const sceneOf = (withPerson: boolean) => {
  const place = placeNote();
  const person = personNote();
  return {
    place,
    person,
    scene: new UiScene({
      screens: [],
      notifications: withPerson ? [place, person] : [place],
    }),
  };
};

const build = (over: Setup = {}) => {
  const { place, person, scene } = sceneOf(over.withPerson ?? false);
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const transport = (over.transport ?? new StubTransport())
    .answer('getTask', over.rows ?? ok(PLACES))
    .answer('getTaskAssignee', ok({}));
  for (const [uc, result] of Object.entries(over.answers ?? {})) {
    transport.answer(uc, result);
  }
  const delivery = new StubDelivery();
  const places =
    over.places === 'none'
      ? undefined
      : (over.places ?? new PlaceDeliveryStub());
  const observer = new MemoryUiObserver();
  const callers = over.callers ?? new StubRecipientCallers();
  const people = new PeopleStub();
  const loaders = [
    CodeLoader.notification(
      place,
      async () => over.placeCode ?? new PlaceCode(),
    ),
    ...(over.withPerson
      ? [CodeLoader.notification(person, async () => new PersonCode())]
      : []),
  ];
  const notifier = new UiNotifier({
    app: scene.app,
    codes: AppCodeLoaders.of(scene.app, [
      CodeLoaders.of(scene.module, loaders),
    ]),
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, transport, logger),
    ]),
    callers,
    delivery,
    people,
    ...(places === undefined ? {} : { places }),
    observer,
    context: { bus, logger },
  });
  return {
    notifier,
    bus,
    logger,
    transport,
    delivery,
    places,
    observer,
    callers,
    people,
  };
};

/** Уведомитель запущен, событие `assigned` опубликовано и доставлено. */
const notify = async (over: Setup = {}, eventId = 'e-1') => {
  const built = build(over);
  built.notifier.start();
  built.bus.publish(assigned(eventId));
  await built.bus.delivered();
  return built;
};

const meta = (logger: MemoryLogger) =>
  logger.records.map(({ level, meta }) => ({ level, meta }));

describe('UiNotifier — место получателя в контексте кода (R-69)', () => {
  test('уведомление человеку — место получателя из порта people; уведомление в место — без места', async () => {
    seen.length = 0;
    const { people } = await notify({ withPerson: true });

    // Место спрошено ровно у получателя из payload (`assigneeId`).
    expect(people.asked).toEqual([ASSIGNEE]);
    expect(seen.find((s) => s.code === 'person')?.place).toEqual({
      locale: 'ru-RU',
      timeZone: `Zone/${ASSIGNEE.slice(-4)}`,
    });
    expect(seen.find((s) => s.code === 'place')?.place).toBeUndefined();
  });
});

describe('UiNotifier — уведомление в место: доставка', () => {
  test('место из выхода query — в порт мест: уведомление, сообщество, тема, данные, причина-событие и след; ссылок нет', async () => {
    const { places, delivery } = await notify();

    expect(places?.delivered).toEqual([
      {
        notification: NODE,
        community: COMMUNITY,
        topic: TOPIC,
        data: { title: 'Хлеб' },
        cause: { event: TaskEvents.assigned.name, eventId: 'e-1' },
        trace: eventTrace,
      },
    ]);
    expect(delivery.delivered).toEqual([]);
  });

  test('данные читаются от системы: вызывающий-получатель не разрешается, read — SystemCaller со следом события', async () => {
    const { transport, callers } = await notify();

    expect(callers.resolved).toEqual([]);
    const read = transport.sent.find((s) => s.command.uc === 'getTaskAssignee');
    expect(read?.command.input).toEqual({ taskId: TASK });
    expect(read?.caller).toBeInstanceOf(SystemCaller);
    expect(read?.caller).toMatchObject({ from: { kind: 'app' } });
    expect(read?.trace.toJSON()).toEqual(eventTrace);
    const query = transport.sent.find((s) => s.command.uc === 'getTask');
    expect(query?.command.input).toEqual({ taskId: TASK });
    expect(query?.caller).toBeInstanceOf(SystemCaller);
  });

  test('два места — две доставки с теми же данными', async () => {
    const { places } = await notify({
      rows: ok([
        { community: COMMUNITY, topic: 'topic-1' },
        { community: COMMUNITY, topic: 'topic-2' },
      ]),
    });

    expect(places?.delivered).toMatchObject([
      { topic: 'topic-1', data: { title: 'Хлеб' } },
      { topic: 'topic-2', data: { title: 'Хлеб' } },
    ]);
  });

  test('пустой выход query (поток без темы) — ничего не доставлено, ни refused, ни defect, ни записей лога', async () => {
    const { places, observer, logger } = await notify({ rows: ok([]) });

    expect(places?.delivered).toEqual([]);
    expect(observer.records).toEqual([]);
    expect(logger.records).toEqual([]);
  });

  test('в приложении и люди, и места: человеку — delivery, месту — places, по одному разу', async () => {
    const { places, delivery } = await notify({ withPerson: true });

    expect(places?.delivered).toMatchObject([{ notification: NODE }]);
    expect(delivery.delivered).toMatchObject([
      { notification: PERSON_NODE, recipient: ASSIGNEE },
    ]);
  });
});

describe('UiNotifier — уведомление в место: сборка', () => {
  test('уведомление в место есть, а порта мест нет — бросок сборки с именем уведомления', () => {
    expect(() => build({ places: 'none' })).toThrow(/UiNotifier.*placeNote/);
  });

  test('уведомлений в место нет — порт мест не нужен', () => {
    const person = personNote();
    const scene = new UiScene({ screens: [], notifications: [person] });

    expect(
      () =>
        new UiNotifier({
          app: scene.app,
          codes: AppCodeLoaders.of(scene.app, [
            CodeLoaders.of(scene.module, [
              CodeLoader.notification(person, async () => new PersonCode()),
            ]),
          ]),
          dispatch: new ModuleApiDispatch([
            new ModuleApi(
              TodoModuleDef,
              new StubTransport(),
              new MemoryLogger(),
            ),
          ]),
          people: new PeopleStub(),
          callers: new StubRecipientCallers(),
          delivery: new StubDelivery(),
          observer: new MemoryUiObserver(),
          context: { bus: new AwaitingBus(), logger: new MemoryLogger() },
        }),
    ).not.toThrow();
  });
});

describe('UiNotifier — уведомление в место: отказы и сбои', () => {
  test('отказ query мест — запись refused и warn с кодом, мест нет; значения места в записях нет', async () => {
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'canManage',
      denyMessage: 'нет человека',
    });
    const { places, logger, observer } = await notify({
      rows: { ok: false, error: ErrorDef.serialize(denied) },
    });

    expect(places?.delivered).toEqual([]);
    expect(meta(logger)).toEqual([
      {
        level: 'warn',
        meta: { notification: NODE, eventId: 'e-1', code: 'ACCESS_DENIED' },
      },
    ]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'refused',
        node: NODE,
        code: 'ACCESS_DENIED',
      }),
    );
    expect(JSON.stringify(logger.records)).not.toContain('нет человека');
  });

  test('сбой бэкенда query мест — refused SERVER_INTERNAL и error без текста броска, не defect', async () => {
    const transport = new StubTransport();
    let attempts = 0;
    transport.send = async () => {
      attempts += 1;
      throw new Error(`сеть ${COMMUNITY}`);
    };
    const { places, logger, observer } = await notify({ transport });

    expect(attempts).toBe(1);
    expect(places?.delivered).toEqual([]);
    expect(observer.kinds()).toEqual(['refused']);
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'refused', code: 'SERVER_INTERNAL' }),
    );
    expect(meta(logger)).toEqual([
      {
        level: 'error',
        meta: {
          notification: NODE,
          event: TaskEvents.assigned.name,
          eventId: 'e-1',
          error: 'UC получателей: бросок Error',
        },
      },
    ]);
    expect(JSON.stringify(logger.records)).not.toContain(COMMUNITY);
  });

  test('отказ чтения данных (read от системы) — запись refused, мест нет', async () => {
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'canManage',
      denyMessage: 'нет',
    });
    const { places, observer, transport } = await notify({
      answers: {
        getTaskAssignee: { ok: false, error: ErrorDef.serialize(denied) },
      },
    });

    expect(transport.names()).toEqual(['getTask', 'getTaskAssignee']);
    expect(places?.delivered).toEqual([]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'refused',
        node: NODE,
        code: 'ACCESS_DENIED',
      }),
    );
  });

  test('бросок кода уведомления — defect без текста броска и error в логе, мест нет', async () => {
    class Throwing extends NotificationCode<AnyNotificationDef> {
      override async load(): Promise<never> {
        throw new Error(`секрет ${TOPIC}`);
      }
    }
    const { places, logger, observer } = await notify({
      placeCode: new Throwing(),
    });

    expect(places?.delivered).toEqual([]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'defect', node: NODE }),
    );
    expect(JSON.stringify(observer.records)).not.toContain('секрет');
    expect(JSON.stringify(logger.records)).not.toContain('секрет');
    expect(meta(logger)).toEqual([
      {
        level: 'error',
        meta: {
          notification: NODE,
          event: TaskEvents.assigned.name,
          eventId: 'e-1',
          error: 'уведомление placeNote: бросок Error',
        },
      },
    ]);
  });

  test('сбой порта мест на первом месте — error с текстом броска канала, остальные места доставлены', async () => {
    const places = new FirstFailing();
    const { logger } = await notify({
      places,
      rows: ok([
        { community: COMMUNITY, topic: 'topic-1' },
        { community: COMMUNITY, topic: 'topic-2' },
      ]),
    });

    expect(places.delivered).toMatchObject([{ topic: 'topic-2' }]);
    expect(meta(logger)).toEqual([
      {
        level: 'error',
        meta: {
          notification: NODE,
          event: TaskEvents.assigned.name,
          eventId: 'e-1',
          error: 'канал недоступен',
        },
      },
    ]);
    expect(JSON.stringify(logger.records)).not.toContain(COMMUNITY);
    expect(JSON.stringify(logger.records)).not.toContain('topic-1');
  });

  test('сбой порта мест на первом месте — у первого undelivered, у второго notified', async () => {
    const { observer } = await notify({
      places: new FirstFailing(),
      rows: ok([
        { community: COMMUNITY, topic: 'topic-1' },
        { community: COMMUNITY, topic: 'topic-2' },
      ]),
    });

    expect(observer.kinds()).toEqual(['undelivered', 'notified']);
    expect(observer.records[0]).toEqual({
      kind: 'undelivered',
      node: NODE,
      trace: eventTrace,
      to: 'place',
      eventId: 'e-1',
      repeat: false,
    });
  });
});

describe('UiNotifier — уведомление в место: исход доставки (D-UI-211)', () => {
  test('порт мест: не дошло (нет темы, отказ) — записи notified нет, запись undelivered: вид адресата, eventId, след, repeat: false, без адреса', async () => {
    const { observer } = await notify({
      places: new PlaceDeliveryStub('undelivered'),
    });

    expect(observer.records).toEqual([
      {
        kind: 'undelivered',
        node: NODE,
        trace: eventTrace,
        to: 'place',
        eventId: 'e-1',
        repeat: false,
      },
    ]);
    const json = JSON.stringify(observer.records);
    expect(json).not.toContain(COMMUNITY);
    expect(json).not.toContain(TOPIC);
  });

  test('порт мест: повтор по событию — запись undelivered с repeat: true, не notified', async () => {
    const { observer } = await notify({
      places: new PlaceDeliveryStub('repeat'),
    });

    expect(observer.records).toEqual([
      expect.objectContaining({
        kind: 'undelivered',
        to: 'place',
        repeat: true,
      }),
    ]);
  });

  test.each([
    ['дошло', 'delivered' as const],
    ['порт без исхода (void)', undefined],
  ])('порт мест: %s — запись notified, undelivered нет', async (_, outcome) => {
    const { observer } = await notify({
      places: new PlaceDeliveryStub(outcome),
    });

    expect(observer.records).toEqual([
      {
        kind: 'notified',
        node: NODE,
        trace: eventTrace,
        to: 'place',
        eventId: 'e-1',
      },
    ]);
  });
});

describe('UiNotifier — уведомление в место: «не нужно»', () => {
  test('ok(undefined) при двух местах — доставок нет, одна запись skipped без адреса места, лог пуст', async () => {
    class Silent extends NotificationCode<AnyNotificationDef> {
      override async load() {
        return ok(undefined);
      }
    }

    const { places, observer, logger } = await notify({
      placeCode: new Silent(),
      rows: ok([...PLACES, { community: COMMUNITY, topic: 'other-topic' }]),
    });

    expect(places?.delivered).toEqual([]);
    expect(observer.records).toEqual([
      {
        kind: 'skipped',
        node: NODE,
        trace: eventTrace,
        to: 'place',
        eventId: 'e-1',
      },
    ]);
    expect(logger.records).toEqual([]);
  });
});

describe('UiNotifier — уведомление в место: записи наблюдателя без адреса', () => {
  test('успешная доставка — адреса места, данных и payload в записях наблюдателя и лога нет', async () => {
    const { observer, logger, places } = await notify();

    expect(places?.delivered).toHaveLength(1);
    const json = JSON.stringify([observer.records, logger.records]);
    expect(json).not.toContain(COMMUNITY);
    expect(json).not.toContain(TOPIC);
    expect(json).not.toContain('Хлеб');
    expect(json).not.toContain(TASK);
  });
});
