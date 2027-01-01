import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  ErrorDef,
  err,
  ok,
  type SerializedResult,
  SystemCaller,
  type TraceJson,
} from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  GetTaskUcDef,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import {
  ASSIGNED_ID,
  exampleCodes,
  OWNER,
  TASK_A,
  TaskAssignedNotificationCode,
  type TaskAssignedNotificationDef,
  TaskCardScreenDef,
} from 'dmg-ui/example';
import { MemoryUiObserver } from '../../testing/memory-ui-observer';
import {
  ExampleMenuStubUiAppDef,
  ExampleStubUiAppDef,
} from '../../testing/ui-app.fixture';
import { UiScene } from '../../testing/ui-arch';
import { TASKS } from '../../testing/ui-runtime.fixture';
import {
  envelopeOf,
  STUB_PEOPLE,
  StubDelivery,
  StubRecipientCallers,
  StubTransport,
} from '../../testing/ui-server.fixture';
import type { AnyNotificationDef } from '../manifest/notification-def';
import type { AnyUiAppDef } from '../manifest/ui-app-def';
import { AppCodeLoaders } from '../runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../runtime/code-loaders';
import {
  NotificationCode,
  type NotificationLoadContext,
} from '../runtime/notification-code';
import { ModuleApiDispatch } from './module-api-dispatch';
import type {
  DeliveryOutcome,
  NotificationDelivery,
  PersonPlaces,
} from './server.types';
import { UiNotifier } from './ui-notifier';

// Уведомления приложения UI: получатели, чтение от
// имени получателя по следу события, ссылки только из `links()`, записи
// наблюдателя без payload.

const ASSIGNEE = testUuid(7);
/** Выход `listAssignedTasks` получателя: задачи владельца `OWNER`. */
const ASSIGNED_TASKS = TASKS.map((task) => ({ ...task, ownerId: OWNER }));
const N_ID = 'exampleUi/todo/taskAssigned';
const OWNER_N_ID = 'miniUi/todo/taskOwner';
const eventTrace: TraceJson = {
  cause: { kind: 'event', eventId: 'e-1' },
  correlationId: 'r-assign',
};
const assigned = envelopeOf(
  TaskEvents.assigned,
  { taskId: TASK_A, ownerId: OWNER, assigneeId: ASSIGNEE },
  'e-1',
  'r-assign',
);

/** Получатель — владелец задачи из выхода `getTask`. */
const ownerNotification = UiScene.notification('taskOwner', {
  recipients: {
    from: 'query',
    uc: GetTaskUcDef,
    input: { taskId: 'taskId' },
    fields: ['ownerId'],
  },
});

const ownerScene = new UiScene({
  screens: [],
  notifications: [ownerNotification],
});

class OwnerCode extends NotificationCode<AnyNotificationDef> {
  override async load() {
    return ok({});
  }
}

const ownerCodes = () =>
  AppCodeLoaders.of(ownerScene.app, [
    CodeLoaders.of(ownerScene.module, [
      CodeLoader.notification(ownerNotification, async () => new OwnerCode()),
    ]),
  ]);

/** Уведомление с действием `complete`: вход UC — по `input` из payload события. */
const actionNotification = (input: Readonly<Record<string, string>>) =>
  UiScene.notification('remind', {
    actions: {
      complete: {
        label: 'Выполнить',
        description: 'Выполняет задачу из уведомления.',
        uc: CompleteTaskUcDef,
        input,
        reply: 'Готово.',
      },
    },
  });

const REMIND_ID = 'miniUi/todo/remind';

/** Сцена с одним уведомлением-действием и кодом, не читающим payload. */
const actionApp = (input: Readonly<Record<string, string>>) => {
  const notification = actionNotification(input);
  const scene = new UiScene({ screens: [], notifications: [notification] });
  const codes = AppCodeLoaders.of(scene.app, [
    CodeLoaders.of(scene.module, [
      CodeLoader.notification(notification, async () => new OwnerCode()),
    ]),
  ]);
  return { app: scene.app, codes };
};

type Setup = {
  readonly app?: AnyUiAppDef;
  /** Порт мест людей вместо `STUB_PEOPLE`. */
  readonly people?: PersonPlaces;
  readonly codes?: AppCodeLoaders;
  readonly callers?: StubRecipientCallers;
  readonly delivery?: StubDelivery;
  /** Исход канала поверх `delivery` (D-UI-211); нет — порт без исхода. */
  readonly outcome?: DeliveryOutcome;
  /** Ответы транспорта сверх `listAssignedTasks`. */
  readonly answers?: Readonly<Record<string, SerializedResult>>;
  readonly transport?: StubTransport;
  /** Событие вместо `assigned`. */
  readonly envelope?: ReturnType<typeof envelopeOf>;
  /** Событие другого приложения: приходит через `EventBus.deliver` (D-177 ядра). */
  readonly foreign?: boolean;
};

/** Порт доставки с исходом канала поверх записывающей заглушки. */
const withOutcome = (
  delivery: StubDelivery,
  outcome: DeliveryOutcome | undefined,
): NotificationDelivery =>
  outcome === undefined
    ? delivery
    : {
        deliver: async (notification) => {
          await delivery.deliver(notification);
          return outcome;
        },
      };

/** Уведомитель на заглушках; событие `assigned` уже опубликовано и доставлено. */
const notify = async (over: Setup = {}) => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const transport = (over.transport ?? new StubTransport()).answer(
    'listAssignedTasks',
    ok(ASSIGNED_TASKS),
  );
  for (const [uc, result] of Object.entries(over.answers ?? {})) {
    transport.answer(uc, result);
  }
  const delivery = over.delivery ?? new StubDelivery();
  const observer = new MemoryUiObserver();
  new UiNotifier({
    app: over.app ?? ExampleStubUiAppDef,
    codes: over.codes ?? exampleCodes({}, ExampleStubUiAppDef),
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, transport, logger),
    ]),
    people: over.people ?? STUB_PEOPLE,
    callers: over.callers ?? new StubRecipientCallers(),
    delivery: withOutcome(delivery, over.outcome),
    observer,
    context: { bus, logger },
  }).start();
  const envelope = over.envelope ?? assigned;
  if (over.foreign) await bus.deliver(envelope);
  else bus.publish(envelope);
  await bus.delivered();
  return { bus, logger, transport, delivery, observer };
};

describe('UiNotifier — получатели из payload', () => {
  test('доставка получателю: данные, ссылки, действия, адрес ссылки, причина-событие и след', async () => {
    const { delivery } = await notify();
    const link = expect.stringContaining(`example.org/tasks/${TASK_A}`);

    expect(delivery.delivered).toEqual([
      {
        notification: N_ID,
        recipient: ASSIGNEE,
        // Адрес задачи — поле данных примера (D-UI-168); его же несёт outlinks.
        data: expect.objectContaining({ title: 'Хлеб' }),
        links: [{ screen: ASSIGNED_ID, params: {} }],
        actions: [
          {
            name: 'complete',
            input: { taskId: TASK_A },
            reply: 'Задача «Хлеб» выполнена.',
          },
        ],
        outlinks: [{ name: 'details', link }],
        cause: { event: TaskEvents.assigned.name, eventId: 'e-1' },
        trace: eventTrace,
      },
    ]);
  });

  test('событие другого приложения — та же доставка: читатель шины зовёт подписчиков через deliver', async () => {
    const [own, foreign] = [await notify(), await notify({ foreign: true })];

    expect(foreign.delivery.delivered).toHaveLength(1);
    expect(foreign.delivery.delivered).toEqual(own.delivery.delivered);
  });

  test('read идёт от Caller получателя и со следом события', async () => {
    const { transport } = await notify();

    const [read] = transport.sent;
    expect(read?.module).toBe('todo');
    expect(read?.command.uc).toBe('listAssignedTasks');
    expect(read?.caller.subject()?.uuid).toBe(ASSIGNEE);
    expect(read?.trace.toJSON()).toEqual(eventTrace);
  });

  test('чтение данных отказало — запись refused и logger.warn, доставки нет', async () => {
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'canRead',
      denyMessage: 'нельзя',
    });
    const { delivery, observer, logger } = await notify({
      answers: { listAssignedTasks: err(ErrorDef.serialize(denied)) },
    });

    expect(delivery.delivered).toEqual([]);
    expect(observer.records).toEqual([
      expect.objectContaining({
        kind: 'refused',
        node: N_ID,
        code: 'ACCESS_DENIED',
      }),
    ]);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn' }),
    ]);
  });

  test('отказ резолвера получателя — доставки нет, запись refused', async () => {
    const denied = CoreErrors.DELEGATION_DENIED.make({ reason: 'revoked' });
    const callers = new StubRecipientCallers(new Map([[ASSIGNEE, denied]]));

    const { delivery, observer, transport } = await notify({ callers });

    expect(delivery.delivered).toEqual([]);
    expect(transport.sent).toEqual([]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'refused',
        node: N_ID,
        code: 'DELEGATION_DENIED',
      }),
    );
  });
});

describe('UiNotifier — внутренний путь вызова', () => {
  test('read уведомления: след события, причина — eventId, correlationId — цепочка запроса события, не eventId', async () => {
    const { transport } = await notify({
      envelope: envelopeOf(
        TaskEvents.assigned,
        { taskId: TASK_A, ownerId: OWNER, assigneeId: ASSIGNEE },
        'e-9',
        'r-chain',
      ),
    });

    expect(transport.sent.map((s) => s.trace.toJSON())).toEqual([
      { cause: { kind: 'event', eventId: 'e-9' }, correlationId: 'r-chain' },
    ]);
  });
});

describe('UiNotifier — warn отказа вызова', () => {
  test('каждый отказ — в лог: вызовы уведомления не от постороннего', async () => {
    // Причина длиннее предела — отказ приёма вызова на каждом чтении.
    const long = (tail: string) =>
      envelopeOf(
        TaskEvents.assigned,
        { taskId: TASK_A, ownerId: OWNER, assigneeId: ASSIGNEE },
        'e'.repeat(300) + tail,
        'r-chain',
      );
    const { bus, logger } = await notify({ envelope: long('1') });

    bus.publish(long('2'));
    await bus.delivered();

    expect(
      logger.records.filter(
        (r) => r.message === 'причина вызова UC не по схеме',
      ),
    ).toHaveLength(2);
  });
});

describe('UiNotifier — получатели из выхода query UC', () => {
  test('получатели — поля выхода UC, вызванного системой от приложения UI', async () => {
    const { delivery, transport } = await notify({
      app: ownerScene.app,
      codes: ownerCodes(),
      answers: { getTask: ok({ uuid: TASK_A, ownerId: OWNER }) },
    });

    const query = transport.sent.find(
      (s) => s.command.uc === GetTaskUcDef.name,
    );
    expect(query?.command.input).toEqual({ taskId: TASK_A });
    expect(query?.caller).toBeInstanceOf(SystemCaller);
    expect(query?.caller).toMatchObject({ from: { kind: 'app' } });
    expect(delivery.delivered).toMatchObject([
      { recipient: OWNER, actions: [] },
    ]);
  });
});

describe('UiNotifier — дефекты, сбои и записи', () => {
  test('ссылка на экран вне links() — дефект, доставки нет', async () => {
    class ForeignLink extends TaskAssignedNotificationCode {
      override links() {
        return [TaskCardScreenDef.at({ taskId: TASK_A })];
      }
    }

    const { delivery, observer } = await notify({
      codes: exampleCodes(
        { assignedNote: new ForeignLink() },
        ExampleStubUiAppDef,
      ),
    });

    expect(delivery.delivered).toEqual([]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'defect', node: N_ID }),
    );
  });

  test.each([
    ['поля из input нет в payload', { ownerId: OWNER, assigneeId: ASSIGNEE }],
    [
      'значение поля не по схеме входа UC',
      { taskId: 'not-a-uuid-mark', ownerId: OWNER, assigneeId: ASSIGNEE },
    ],
  ])('действие: %s — дефект, доставки нет', async (_, payload) => {
    const { delivery, observer } = await notify({
      ...actionApp({ taskId: 'taskId' }),
      envelope: envelopeOf(TaskEvents.assigned, payload, 'e-1', 'r-assign'),
    });

    expect(delivery.delivered).toEqual([]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'defect',
        node: REMIND_ID,
        text: expect.stringContaining('complete'),
      }),
    );
    expect(JSON.stringify(observer.records)).not.toContain('not-a-uuid-mark');
  });

  test('сбой доставки — logger.error без данных уведомления', async () => {
    class FailingDelivery extends StubDelivery {
      override async deliver(): Promise<void> {
        throw new Error('канал недоступен');
      }
    }

    const { logger } = await notify({ delivery: new FailingDelivery() });

    expect(JSON.stringify(logger.records)).not.toContain('Хлеб');
    expect(logger.records.map(({ level, meta }) => ({ level, meta }))).toEqual([
      {
        level: 'error',
        meta: {
          notification: N_ID,
          event: TaskEvents.assigned.name,
          eventId: 'e-1',
          error: 'канал недоступен',
        },
      },
    ]);
  });

  test('запись notified — получатель, eventId и след, без payload и данных', async () => {
    const { observer } = await notify();

    // `not.toContain` — до асимметричного сравнения: в Bun 1.4.4 после него
    // отрицание в том же тесте ложно проходит.
    const json = JSON.stringify(observer.records);
    expect(json).not.toContain(TASK_A);
    expect(json).not.toContain(OWNER);
    expect(json).not.toContain('Хлеб');
    expect(observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'notified',
        node: N_ID,
        recipient: ASSIGNEE,
        eventId: 'e-1',
        trace: eventTrace,
      }),
    );
  });

  test('канал: не дошло — записи notified нет, запись undelivered: получатель, eventId, след, repeat: false, без данных', async () => {
    const { observer } = await notify({ outcome: 'undelivered' });

    const json = JSON.stringify(observer.records);
    expect(json).not.toContain('Хлеб');
    expect(observer.kinds()).not.toContain('notified');
    expect(observer.records).toContainEqual({
      kind: 'undelivered',
      node: N_ID,
      trace: eventTrace,
      recipient: ASSIGNEE,
      eventId: 'e-1',
      repeat: false,
    });
  });

  test('канал: повтор по событию — запись undelivered с repeat: true, не notified', async () => {
    const { observer } = await notify({ outcome: 'repeat' });

    expect(observer.kinds()).not.toContain('notified');
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'undelivered', repeat: true }),
    );
  });

  test('канал: дошло — запись notified, undelivered нет', async () => {
    const { observer } = await notify({ outcome: 'delivered' });

    expect(observer.kinds()).toContain('notified');
    expect(observer.kinds()).not.toContain('undelivered');
  });

  test('бросок доставки — запись undelivered с repeat: false, notified нет', async () => {
    class FailingDelivery extends StubDelivery {
      override async deliver(): Promise<void> {
        throw new Error('канал недоступен');
      }
    }

    const { observer } = await notify({ delivery: new FailingDelivery() });

    expect(observer.kinds()).not.toContain('notified');
    expect(observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'undelivered',
        recipient: ASSIGNEE,
        repeat: false,
      }),
    );
  });
});

/** Писать не о чем: считает вызовы `links`. */
class Silent extends NotificationCode<typeof TaskAssignedNotificationDef> {
  linked = 0;

  override async load() {
    return ok(undefined);
  }

  override links() {
    this.linked += 1;
    return [];
  }
}

/** Писать не о чем получателю, чья зона — `Zone/silent`. */
class SilentForZone extends NotificationCode<AnyNotificationDef> {
  override async load({ place }: NotificationLoadContext<AnyNotificationDef>) {
    return ok(place?.timeZone === 'Zone/silent' ? undefined : {});
  }
}

describe('UiNotifier — уведомление «не нужно»', () => {
  const silent = (code: Silent) =>
    notify({
      codes: exampleCodes({ assignedNote: code }, ExampleStubUiAppDef),
    });

  test('ok(undefined) — доставки нет, одна запись skipped с получателем и eventId, лог пуст', async () => {
    const { delivery, observer, logger } = await silent(new Silent());

    expect(delivery.delivered).toEqual([]);
    expect(observer.records).toEqual([
      {
        kind: 'skipped',
        node: N_ID,
        trace: eventTrace,
        recipient: ASSIGNEE,
        eventId: 'e-1',
      },
    ]);
    expect(logger.records).toEqual([]);
  });

  test('«не нужно» — links кода не зовётся', async () => {
    const code = new Silent();

    await silent(code);

    expect(code.linked).toBe(0);
  });

  test('одному из двух получателей «не нужно» — второму доставлено', async () => {
    const codes = AppCodeLoaders.of(ownerScene.app, [
      CodeLoaders.of(ownerScene.module, [
        CodeLoader.notification(
          ownerNotification,
          async () => new SilentForZone(),
        ),
      ]),
    ]);
    const people: PersonPlaces = {
      place: async (uuid) => ({
        locale: 'ru-RU',
        timeZone: uuid === OWNER ? 'Zone/silent' : 'Zone/loud',
      }),
    };

    const { delivery, observer } = await notify({
      app: ownerScene.app,
      codes,
      people,
      answers: { getTask: ok([{ ownerId: OWNER }, { ownerId: ASSIGNEE }]) },
    });

    expect(delivery.delivered).toMatchObject([{ recipient: ASSIGNEE }]);
    expect(observer.records).toHaveLength(2);
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'skipped', recipient: OWNER }),
    );
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'notified', recipient: ASSIGNEE }),
    );
  });

  test('ok(null) — не «не нужно», а дефект: данные не по схеме', async () => {
    class Null extends NotificationCode<AnyNotificationDef> {
      override async load() {
        return ok(null);
      }
    }

    const { delivery, observer } = await notify({
      codes: AppCodeLoaders.of(ownerScene.app, [
        CodeLoaders.of(ownerScene.module, [
          CodeLoader.notification(ownerNotification, async () => new Null()),
        ]),
      ]),
      app: ownerScene.app,
      answers: { getTask: ok({ ownerId: OWNER }) },
    });

    expect(delivery.delivered).toEqual([]);
    expect(observer.kinds()).toEqual(['defect']);
  });
});

describe('UiNotifier — сборка и запуск', () => {
  const build = (codes = exampleCodes({}, ExampleStubUiAppDef)) => {
    const logger = new MemoryLogger();
    return new UiNotifier({
      app: ExampleStubUiAppDef,
      codes,
      dispatch: new ModuleApiDispatch([
        new ModuleApi(TodoModuleDef, new StubTransport(), logger),
      ]),
      people: STUB_PEOPLE,
      callers: new StubRecipientCallers(),
      delivery: new StubDelivery(),
      observer: new MemoryUiObserver(),
      context: { bus: new AwaitingBus(), logger },
    });
  };

  test('сборка другого приложения — бросок с именами приложений', () => {
    expect(() => build(exampleCodes({}, ExampleMenuStubUiAppDef))).toThrow(
      /UiNotifier.*exampleMenuStub.*exampleStub/,
    );
  });

  test('сборка набора — бросок с именами набора и приложения', () => {
    expect(() => build(exampleCodes())).toThrow(
      /UiNotifier.*exampleUi.*exampleStub/,
    );
  });

  test('повторный start() без остановки — бросок', () => {
    const notifier = build();
    notifier.start();

    expect(() => notifier.start()).toThrow('UiNotifier');
  });

  test('после остановки start() снова допустим', () => {
    const notifier = build();
    const stop = notifier.start();

    stop();

    expect(() => notifier.start()).not.toThrow();
  });
});

describe('UiNotifier — отказы и дефекты в логе', () => {
  test('отказ UC получателей — запись refused и logger.warn', async () => {
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'canManage',
      denyMessage: 'нет человека',
    });
    const { delivery, logger, observer } = await notify({
      app: ownerScene.app,
      codes: ownerCodes(),
      answers: { getTask: { ok: false, error: ErrorDef.serialize(denied) } },
    });

    expect(delivery.delivered).toEqual([]);
    expect(JSON.stringify(logger.records)).not.toContain('нет человека');
    expect(logger.records.map(({ level, meta }) => ({ level, meta }))).toEqual([
      {
        level: 'warn',
        meta: {
          notification: OWNER_N_ID,
          eventId: 'e-1',
          code: 'ACCESS_DENIED',
        },
      },
    ]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'refused', code: 'ACCESS_DENIED' }),
    );
  });

  test('сбой порта места получателя — refused SERVER_INTERNAL и error, не defect; доставки нет (R-69)', async () => {
    const people: PersonPlaces = {
      place: async () => {
        throw new Error('база мест недоступна');
      },
    };
    const { logger, observer, delivery } = await notify({ people });

    expect(delivery.delivered).toEqual([]);
    expect(observer.kinds()).toEqual(['refused']);
    expect(logger.records.map(({ level, meta }) => ({ level, meta }))).toEqual([
      {
        level: 'error',
        meta: {
          notification: N_ID,
          event: TaskEvents.assigned.name,
          eventId: 'e-1',
          error: 'порт места: бросок Error',
        },
      },
    ]);
  });

  test('сбой бэкенда UC получателей — refused SERVER_INTERNAL и error, не defect', async () => {
    const transport = new StubTransport();
    transport.send = async () => {
      throw new Error('сеть');
    };
    const { logger, observer } = await notify({
      app: ownerScene.app,
      codes: ownerCodes(),
      transport,
    });

    expect(observer.kinds()).toEqual(['refused']);
    expect(logger.records.map(({ level, meta }) => ({ level, meta }))).toEqual([
      {
        level: 'error',
        meta: {
          notification: OWNER_N_ID,
          event: TaskEvents.assigned.name,
          eventId: 'e-1',
          error: 'UC получателей: бросок Error',
        },
      },
    ]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'refused', code: 'SERVER_INTERNAL' }),
    );
  });

  test('бросок кода уведомления — defect без message и logger.error', async () => {
    class Throwing extends TaskAssignedNotificationCode {
      override async load(): Promise<never> {
        throw new Error('секрет Хлеб');
      }
    }

    const { logger, observer } = await notify({
      codes: exampleCodes(
        { assignedNote: new Throwing() },
        ExampleStubUiAppDef,
      ),
    });

    expect(JSON.stringify(observer.records)).not.toContain('секрет');
    expect(JSON.stringify(logger.records)).not.toContain('секрет');
    expect(logger.records.map(({ level, meta }) => ({ level, meta }))).toEqual([
      {
        level: 'error',
        meta: {
          notification: N_ID,
          event: TaskEvents.assigned.name,
          eventId: 'e-1',
          error: 'уведомление taskAssigned: бросок Error',
        },
      },
    ]);
    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'defect', node: N_ID }),
    );
  });
});

describe('UiNotifier — внутренний путь чтения', () => {
  test('длинный correlationId события не срывает чтение и доставку', async () => {
    const long = envelopeOf(
      TaskEvents.assigned,
      { taskId: TASK_A, ownerId: OWNER, assigneeId: ASSIGNEE },
      'e-1',
      'r'.repeat(300),
    );

    const { delivery, transport } = await notify({ envelope: long });

    expect(transport.names()).toEqual(['listAssignedTasks']);
    expect(delivery.delivered).toHaveLength(1);
  });
});
