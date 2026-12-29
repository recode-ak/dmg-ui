import { describe, expect, test } from 'bun:test';
import { CoreErrors, type DomainError, err, ok, type Result } from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTasksUcDef,
  ListTasksUcDef,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import { OWNER, TASK_A } from 'dmg-ui/example';
import * as v from 'valibot';
import { MemoryUiObserver } from '../../testing/memory-ui-observer';
import { UiScene } from '../../testing/ui-arch';
import {
  envelopeOf,
  STUB_PEOPLE,
  StubDelivery,
  StubRecipientCallers,
  StubTransport,
} from '../../testing/ui-server.fixture';
import { NotificationDef } from '../manifest/notification-def';
import { PlugDef } from '../manifest/plug-def';
import { PlugShow } from '../manifest/plug-show';
import { SocketDef } from '../manifest/socket-def';
import { AppCodeLoaders } from '../runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../runtime/code-loaders';
import {
  NotificationCode,
  type NotificationDataOf,
  type NotificationLoadContext,
} from '../runtime/notification-code';
import {
  type PlugAnswer,
  type PlugAvailabilityFns,
  PlugCode,
  type PlugLoadContext,
} from '../screen/plug-code';
import { PlugRefused } from '../screen/plug-refused';
import { ModuleApiDispatch } from './module-api-dispatch';
import { UiNotifier } from './ui-notifier';

// Место на уведомлении: код уведомления берёт показ вклада по ключу через
// `plugs` и кладёт его в данные по пути `at`; тексты уведомления — из
// текстов вклада. Варианты вклада в уведомлении не показываются (действия
// уведомления — свои, D-UI-147).

const ASSIGNEE = testUuid(7);

/** Место «дело»: даёт владельца, берёт число; заголовок обязателен, текст уведомления — по желанию. */
const CaseSocketDef = SocketDef.define({
  name: 'case',
  label: 'Дело',
  description: 'Дело другого модуля.',
  given: v.object({ owner: v.string() }),
  take: v.object({ count: v.number() }),
  texts: {
    title: { label: 'Заголовок', description: 'Что за дело.', required: true },
    notice: { label: 'Новое дело', description: 'Текст уведомления.' },
  },
  variants: 'any',
});

/** Место, которого на уведомлении нет. */
const OtherSocketDef = SocketDef.define({
  name: 'other',
  label: 'Другое',
  description: 'Место не на уведомлении.',
  given: v.object({}),
  texts: {},
  variants: 'any',
});

const CaseOpenedNotificationDef = NotificationDef.define({
  name: 'caseOpened',
  label: 'Новое дело',
  description: 'Получатель узнаёт о новом деле.',
  event: TaskEvents.assigned,
  recipients: { from: 'payload', fields: ['assigneeId'] },
  reads: [],
  data: v.object({
    text: v.pipe(v.string(), v.description('Текст уведомления')),
    case: v.optional(PlugShow.schema(CaseSocketDef)),
  }),
  sockets: [{ socket: CaseSocketDef, at: 'case' }],
});

type CaseOpened = typeof CaseOpenedNotificationDef;

const TasksCasePlugDef = PlugDef.define({
  name: 'tasksCase',
  label: 'Задачи',
  description: 'Дело модуля задач.',
  socket: CaseSocketDef,
  key: 'tasks',
  reads: [ListTasksUcDef],
  data: v.object({ open: v.number() }),
  texts: { title: '📋 Задачи', notice: '📋 Новое дело: задач {open}' },
  variants: {
    completeAll: {
      label: 'Выполнить все',
      description: 'Решение вклада.',
      effect: 'выполнит задачи: {open}',
      uc: CompleteTasksUcDef,
    },
  },
});

type TasksCase = typeof TasksCasePlugDef;

/** Код уведомления: показ вклада первого ключа; текст — `notice`, без него — `title`. */
class CaseOpenedCode extends NotificationCode<CaseOpened> {
  constructor(private readonly socket: typeof CaseSocketDef = CaseSocketDef) {
    super();
  }

  override async load({
    payload,
    plugs,
  }: NotificationLoadContext<CaseOpened>): Promise<
    Result<NotificationDataOf<CaseOpened>, DomainError>
  > {
    const [key] = plugs.keys(this.socket);
    const show =
      key === undefined
        ? undefined
        : await plugs.show(this.socket, key, { owner: payload.ownerId });
    const text = show?.texts.notice ?? show?.texts.title ?? 'Новое дело';
    return ok(show === undefined ? { text } : { text, case: show });
  }
}

/**
 * Код вклада: число задач владельца; `none` — дела нет, `fault` — отказ
 * чтения или бросок. Хозяин и контекст загрузки — в `contexts`.
 */
class TasksCaseCode extends PlugCode<TasksCase> {
  readonly contexts: unknown[] = [];

  override readonly availability: Partial<PlugAvailabilityFns<TasksCase>> = {
    completeAll: () => {
      throw new Error('в уведомлении доступность не спрашивают');
    },
  };

  constructor(
    private readonly none = false,
    private readonly fault?: 'refusal' | 'throw',
  ) {
    super();
  }

  override async load(
    ctx: PlugLoadContext<TasksCase>,
  ): Promise<PlugAnswer<TasksCase>> {
    const { read, host, context } = ctx;
    const place = ctx.host === 'notification' ? ctx.place : undefined;
    this.contexts.push({ host, context, place });
    if (this.fault === 'throw') throw new Error('сломанный вклад');
    if (this.fault === 'refusal') {
      return err(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' }));
    }
    const listed = await read(ListTasksUcDef, {});
    if (!listed.ok || this.none) return undefined;
    return {
      data: { open: listed.value.length },
      take: { count: listed.value.length },
    };
  }
}

/** Код уведомления, который переживает отказ вклада. */
class TolerantCaseCode extends CaseOpenedCode {
  override async load(
    ctx: NotificationLoadContext<CaseOpened>,
  ): Promise<Result<NotificationDataOf<CaseOpened>, DomainError>> {
    try {
      return await super.load(ctx);
    } catch (fault) {
      if (!(fault instanceof PlugRefused)) throw fault;
      return ok({ text: `Новое дело, ${fault.error.code}` });
    }
  }
}

const scene = new UiScene({
  screens: [],
  notifications: [CaseOpenedNotificationDef],
  sockets: [CaseSocketDef],
  consumer: { plugs: [TasksCasePlugDef] },
  entries: {},
});

const consumer = scene.set.modules[1];

const deliver = async (
  code: NotificationCode<CaseOpened> = new CaseOpenedCode(),
  plug: TasksCaseCode = new TasksCaseCode(),
) => {
  if (consumer === undefined) throw new Error('нет модуля-потребителя сцены');
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const delivery = new StubDelivery();
  const observer = new MemoryUiObserver();
  const transport = new StubTransport().answer('listTasks', ok([]));
  new UiNotifier({
    app: scene.app,
    codes: AppCodeLoaders.of(scene.app, [
      CodeLoaders.of(scene.module, [
        CodeLoader.notification(CaseOpenedNotificationDef, async () => code),
      ]),
      CodeLoaders.of(consumer, [
        CodeLoader.plug(TasksCasePlugDef, async () => plug),
      ]),
    ]),
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, transport, logger),
    ]),
    people: STUB_PEOPLE,
    callers: new StubRecipientCallers(),
    delivery,
    observer,
    context: { bus, logger },
  }).start();
  bus.publish(
    envelopeOf(
      TaskEvents.assigned,
      { taskId: TASK_A, ownerId: OWNER, assigneeId: ASSIGNEE },
      'e-1',
    ),
  );
  await bus.delivered();
  return { delivery, observer, transport, plug, logger };
};

describe('UiNotifier — место вклада на уведомлении', () => {
  test('показ вклада по ключу: тексты, given, take, данные; текст уведомления — из текста вклада', async () => {
    const { delivery } = await deliver();

    expect(delivery.delivered).toEqual([
      expect.objectContaining({
        data: {
          text: '📋 Новое дело: задач 0',
          case: {
            plug: 'tasksCase',
            key: 'tasks',
            texts: { title: '📋 Задачи', notice: '📋 Новое дело: задач 0' },
            variants: [],
            given: { owner: OWNER },
            take: { count: 0 },
            data: { open: 0 },
          },
        },
      }),
    ]);
  });

  test('варианты вклада в показе нет, доступность не спрашивают; загрузка — хозяина notification, без субъекта, с местом получателя (R-69)', async () => {
    const { delivery, plug } = await deliver();

    expect(delivery.delivered).toHaveLength(1);
    expect(plug.contexts).toEqual([
      {
        host: 'notification',
        context: undefined,
        place: { locale: 'ru-RU', timeZone: 'UTC' },
      },
    ]);
  });

  test('чтение вклада — от имени получателя, по reads вклада', async () => {
    const { transport } = await deliver();

    expect(transport.names()).toEqual(['listTasks']);
    expect(transport.sent[0]?.caller.subject()).toEqual(
      expect.objectContaining({ uuid: ASSIGNEE }),
    );
  });

  test('дела нет — показа нет, уведомление без него', async () => {
    const { delivery } = await deliver(
      new CaseOpenedCode(),
      new TasksCaseCode(true),
    );

    expect(delivery.delivered).toEqual([
      expect.objectContaining({ data: { text: 'Новое дело' } }),
    ]);
  });

  test('место не на уведомлении — дефект кода уведомления, доставки нет', async () => {
    const { delivery, observer } = await deliver(
      new CaseOpenedCode(OtherSocketDef as unknown as typeof CaseSocketDef),
    );

    expect(delivery.delivered).toEqual([]);
    expect(observer.records).toEqual([
      expect.objectContaining({ kind: 'defect' }),
    ]);
    const [record] = observer.records;
    expect(record?.kind === 'defect' ? record.text : '').toContain(
      'место other не стоит на уведомлении',
    );
  });
});

describe('UiNotifier — отказ чтения вклада (D-UI-247)', () => {
  test('хозяин ничего не сделал — запись refused и logger.warn, доставки нет', async () => {
    const { delivery, observer, logger } = await deliver(
      new CaseOpenedCode(),
      new TasksCaseCode(false, 'refusal'),
    );

    expect(delivery.delivered).toEqual([]);
    expect(observer.records).toEqual([
      expect.objectContaining({
        kind: 'refused',
        code: 'SERVICE_UNAVAILABLE',
        caught: false,
        plug: 'tasksCase',
      }),
    ]);
    expect(logger.records.map(({ level, meta }) => ({ level, meta }))).toEqual([
      {
        level: 'warn',
        meta: expect.objectContaining({
          code: 'SERVICE_UNAVAILABLE',
          plug: 'tasksCase',
        }),
      },
    ]);
    expect(JSON.stringify([observer.records, logger.records])).not.toContain(
      TASK_A,
    );
  });

  test('отказ чтения самого уведомления — запись и warn без plug', async () => {
    class OwnRefusal extends CaseOpenedCode {
      override async load() {
        return err(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'todo' }));
      }
    }

    const { observer, logger } = await deliver(new OwnRefusal());

    const [record] = observer.records;
    expect(record?.kind).toBe('refused');
    expect(record).not.toHaveProperty('plug');
    expect(logger.records[0]?.meta).not.toHaveProperty('plug');
  });

  test('хозяин поймал PlugRefused — уведомление доставлено без дела', async () => {
    const { delivery, observer } = await deliver(
      new TolerantCaseCode(),
      new TasksCaseCode(false, 'refusal'),
    );

    expect(delivery.delivered).toEqual([
      expect.objectContaining({
        data: { text: 'Новое дело, SERVICE_UNAVAILABLE' },
      }),
    ]);
    expect(observer.records.map((entry) => entry.kind)).toEqual(['notified']);
  });

  test.each([
    ['хозяин ничего не сделал', new CaseOpenedCode()],
    ['хозяин ловит PlugRefused', new TolerantCaseCode()],
  ])('бросок вклада остаётся дефектом — %s', async (_, code) => {
    const { delivery, observer } = await deliver(
      code,
      new TasksCaseCode(false, 'throw'),
    );

    expect(delivery.delivered).toEqual([]);
    expect(observer.records).toEqual([
      expect.objectContaining({ kind: 'defect' }),
    ]);
  });

  test('«дела нет» — уведомление без дела, записей об отказе и дефекте нет', async () => {
    const { observer } = await deliver(
      new CaseOpenedCode(),
      new TasksCaseCode(true),
    );

    expect(observer.records.map((entry) => entry.kind)).toEqual(['notified']);
  });
});
