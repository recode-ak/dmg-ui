import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  ErrorText,
  type OutputOf,
  ok,
  type SerializedResult,
} from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  TaskErrors,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import {
  ExampleUiSetDef,
  exampleCodes,
  TASK_A,
  TaskAssignedNotificationDef,
} from 'dmg-ui/example';
import * as v from 'valibot';
import { MemoryUiObserver } from '../../testing/memory-ui-observer';
import { UiScene } from '../../testing/ui-arch';
import { StubUcPort } from '../../testing/ui-runtime.fixture';
import {
  StubRecipientCallers,
  StubTransport,
} from '../../testing/ui-server.fixture';
import { NotificationDef } from '../manifest/notification-def';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import { ModuleApiDispatch } from '../server/module-api-dispatch';
import { UiServer } from '../server/ui-server';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';
import { NotificationActions } from './notification-actions';
import { NotificationCode } from './notification-code';
import type { NotificationDone } from './notification-code.types';

// Исполнитель действий уведомления: по записи «уведомление, действие, вход»
// вызывает command UC через порт сессии личности. Вызывающий — только из
// порта сессии, причина — `requestId` следа нажатия; отказ и сбой — итог, а
// не бросок. Мир — учебный набор: `taskAssigned/complete` (UC `completeTask`,
// перехват `TASK_ALREADY_DONE`, ответ «Задача «{title}» выполнена.» —
// готовый текст едет в записи нажатия).

/** Готовый `reply` записи: заполнен при доставке (D-UI-175). */
const REPLY = 'Задача «Хлеб» выполнена.';

const RECIPIENT = testUuid(7);
const STRANGER = testUuid(8);
const NOTIFICATION = 'exampleUi/todo/taskAssigned';
const ACTION_NODE = `${NOTIFICATION}/complete`;
const TRACE = {
  cause: { kind: 'request', requestId: 'r-press' },
  correlationId: 'r-press',
} as const;
const press = (input: unknown = { taskId: TASK_A }) => ({
  notification: NOTIFICATION,
  action: 'complete',
  input,
  reply: REPLY,
});

const failed = (error: DomainError): SerializedResult<never> => ({
  ok: false,
  error: ErrorDef.serialize(error),
});

/** Сборка кода сцены: у каждого уведомления — код без `done`. */
const sceneCodes = (scene: UiScene) =>
  AppCodeLoaders.ofSet(scene.set, [
    CodeLoaders.of(
      scene.module,
      scene.module.notifications.map((def: AnyNotificationDef) =>
        CodeLoader.notification(def, async () => ({
          load: async () => ok({}),
        })),
      ),
    ),
  ]);

/** Исполнитель на заглушке порта UC: ответы — по `ucs.answer` теста. */
const stubbed = () => {
  const ucs = new StubUcPort();
  const observer = new MemoryUiObserver();
  const actions = new NotificationActions({
    set: ExampleUiSetDef,
    codes: exampleCodes(),
    ucs,
    observer,
  });
  return { ucs, observer, actions };
};

/**
 * Исполнитель на настоящей сессии сервера личности `RECIPIENT`: вызывающий —
 * `callers.resolve(uuid)`, как в узле бесед; транспорт-заглушка записывает
 * то, что дошло до UC.
 */
const sessioned = () => {
  const logger = new MemoryLogger();
  const transport = new StubTransport();
  const callers = new StubRecipientCallers();
  const server = new UiServer({
    set: ExampleUiSetDef,
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, transport, logger),
    ]),
    context: { bus: new AwaitingBus(), logger },
  });
  const session = server.session({
    subjectId: RECIPIENT,
    resolve: (trace) => callers.resolve(RECIPIENT, trace),
  });
  const observer = new MemoryUiObserver();
  const actions = new NotificationActions({
    set: ExampleUiSetDef,
    codes: exampleCodes(),
    ucs: session,
    observer,
  });
  return { transport, callers, observer, actions };
};

describe('NotificationActions — исход нажатия', () => {
  test('успех: UC вызван с requestId следа нажатия, входом записи и вызывающим из порта сессии — итог done с reply и заметкой кода', async () => {
    const { transport, callers, actions } = sessioned();

    const result = await actions.run(press(), TRACE);

    // Заметка — та, что код выбрал по входу и выходу UC, с подстановками.
    const code = await exampleCodes().notification(TaskAssignedNotificationDef);
    const chosen = code.done?.({
      action: 'complete',
      input: { taskId: TASK_A },
      output: {},
    });
    expect(result).toEqual({
      kind: 'done',
      reply: REPLY,
      note: TaskAssignedNotificationDef.notes.completed.text(chosen?.data),
    });
    expect(transport.sent).toHaveLength(1);
    const [sent] = transport.sent;
    expect(sent?.module).toBe('todo');
    expect(sent?.command.uc).toBe('completeTask');
    expect(sent?.command.input).toEqual({ taskId: TASK_A });
    expect(sent?.trace.toJSON().cause).toEqual(TRACE.cause);
    expect(sent?.caller.subject()?.uuid).toBe(RECIPIENT);
    expect(callers.resolved).toEqual([RECIPIENT]);
  });

  test('отказ UC из catches — refused, caught: true, текст ошибки; запись refused без входа', async () => {
    const error = TaskErrors.ALREADY_DONE.make();
    const { ucs, observer, actions } = stubbed();
    ucs.answer(CompleteTaskUcDef, failed(error));

    const result = await actions.run(press(), TRACE);

    expect(result).toEqual({
      kind: 'refused',
      refusal: {
        code: 'TASK_ALREADY_DONE',
        text: ErrorText.of(error).summary,
        caught: true,
      },
    });
    expect(observer.records).toEqual([
      {
        kind: 'refused',
        node: ACTION_NODE,
        trace: TRACE,
        code: 'TASK_ALREADY_DONE',
        caught: true,
      },
    ]);
    expect(JSON.stringify(observer.records)).not.toContain(TASK_A);
  });

  test('чужой получатель: uuid во входе записи не меняет вызывающего — вызывающий из порта сессии, Policy UC отказывает, итог refused с текстом', async () => {
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'canManage',
      denyMessage: 'не владелец',
    });
    const { transport, callers, actions } = sessioned();
    transport.answer('completeTask', failed(denied));

    const result = await actions.run(
      press({ taskId: TASK_A, uuid: STRANGER, ownerId: STRANGER }),
      TRACE,
    );

    expect(result).toEqual({
      kind: 'refused',
      refusal: {
        code: 'ACCESS_DENIED',
        text: ErrorText.of(denied).summary,
        caught: false,
      },
    });
    expect(transport.sent.map((s) => s.caller.subject()?.uuid)).toEqual([
      RECIPIENT,
    ]);
    expect(callers.resolved).toEqual([RECIPIENT]);
  });
});

describe('NotificationActions — устаревшее действие и сбои', () => {
  test('уведомления нет в наборе — unknown, UC не вызван', async () => {
    const { ucs, observer, actions } = stubbed();

    const result = await actions.run(
      { ...press(), notification: 'exampleUi/todo/vanished' },
      TRACE,
    );

    expect(result).toEqual({ kind: 'unknown' });
    expect(ucs.calls).toEqual([]);
    expect(observer.records).toEqual([]);
  });

  test('имя действия из прототипа — unknown, UC не вызван', async () => {
    const { ucs, actions } = stubbed();

    const result = await actions.run(
      { ...press(), action: 'constructor' },
      TRACE,
    );

    expect(result).toEqual({ kind: 'unknown' });
    expect(ucs.calls).toEqual([]);
  });

  test('у уведомления нет такого действия — unknown, UC не вызван', async () => {
    const { ucs, actions } = stubbed();

    const result = await actions.run({ ...press(), action: 'vanished' }, TRACE);

    expect(result).toEqual({ kind: 'unknown' });
    expect(ucs.calls).toEqual([]);
  });

  test('бросок самого порта — refused SERVER_INTERNAL и запись defect без текста броска, не бросок', async () => {
    const observer = new MemoryUiObserver();
    const actions = new NotificationActions({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
      ucs: {
        call: async () => {
          throw new Error('секрет порта');
        },
      },
      observer,
    });

    const result = await actions.run(press(), TRACE);

    expect(result).toEqual({
      kind: 'refused',
      refusal: {
        code: 'SERVER_INTERNAL',
        text: ErrorText.of(CoreErrors.SERVER_INTERNAL.make()).summary,
        caught: false,
      },
    });
    expect(observer.kinds()).toEqual(['defect']);
    expect(observer.records).toMatchObject([
      { kind: 'defect', node: ACTION_NODE },
    ]);
    expect(JSON.stringify(observer.records)).not.toContain('секрет');
  });
});

describe('NotificationActions — действие-ссылка (D-UI-168)', () => {
  test('имя ссылки — unknown, UC не вызван', async () => {
    const invite = UiScene.notification('invite', {
      actions: {
        join: {
          label: 'Войти',
          description: 'Приглашение в группу.',
          link: 'invite',
        },
      },
    });
    const scene = new UiScene({ screens: [], notifications: [invite] });
    const ucs = new StubUcPort();
    const actions = new NotificationActions({
      set: scene.set,
      codes: sceneCodes(scene),
      ucs,
      observer: new MemoryUiObserver(),
    });

    const result = await actions.run(
      { notification: 'miniUi/todo/invite', action: 'join', input: {} },
      TRACE,
    );

    expect(result).toEqual({ kind: 'unknown' });
    expect(ucs.calls).toEqual([]);
  });
});

describe('NotificationActions — reply с подстановками (D-UI-175)', () => {
  /** Исполнитель набора с действием `accept`: `reply` — `reply` теста. */
  const replying = (reply: string) => {
    const remind = UiScene.notification('remind', {
      actions: {
        accept: {
          label: 'Принять',
          description: 'Принимает задачу.',
          uc: CompleteTaskUcDef,
          input: { taskId: 'taskId' },
          reply,
        },
      },
    });
    const scene = new UiScene({ screens: [], notifications: [remind] });
    const ucs = new StubUcPort().answer(CompleteTaskUcDef, {
      ok: true,
      value: {},
    });
    return new NotificationActions({
      set: scene.set,
      codes: sceneCodes(scene),
      ucs,
      observer: new MemoryUiObserver(),
    });
  };
  const accept = (reply?: string) => ({
    notification: 'miniUi/todo/remind',
    action: 'accept',
    input: { taskId: TASK_A },
    ...(reply === undefined ? {} : { reply }),
  });

  test('готовый текст записи — ответ успеха', async () => {
    const result = await replying('Принято: {who}.').run(
      accept('Принято: Айгерим.'),
      TRACE,
    );

    expect(result).toEqual({ kind: 'done', reply: 'Принято: Айгерим.' });
  });

  test('запись без готового текста (до 0.35.0) — reply Def с пустыми подстановками', async () => {
    const result = await replying('Принято: {who}.').run(accept(), TRACE);

    expect(result).toEqual({ kind: 'done', reply: 'Принято: .' });
  });

  test('reply Def без подстановки — текст Def, текст записи не читается', async () => {
    const result = await replying('Готово.').run(accept('Старое.'), TRACE);

    expect(result).toEqual({ kind: 'done', reply: 'Готово.' });
  });
});

describe('NotificationActions — заметка действия', () => {
  const QueueNotificationDef = NotificationDef.define({
    ...UiScene.notificationSpec('queue'),
    actions: {
      accept: {
        label: 'Принять',
        description: 'Принимает задачу.',
        uc: CreateTaskUcDef,
        input: { title: 'title' },
        catches: [TaskErrors.TOO_MANY_OPEN],
        reply: 'Принято.',
      },
    },
    notes: {
      moved: {
        label: 'Принято. Следующая — «{next}».',
        description: 'Очередь сдвинулась.',
        data: v.object({
          next: v.pipe(v.string(), v.description('Следующая')),
        }),
      },
      blank: {
        label: '{next}',
        description: 'Пусто после подстановки.',
        data: v.object({ next: v.optional(v.string()) }),
      },
    },
  });
  type Queue = typeof QueueNotificationDef;
  const OtherNotificationDef = NotificationDef.define({
    ...UiScene.notificationSpec('other'),
    notes: { moved: { label: 'Чужая.', description: 'Чужая заметка.' } },
  });
  const NODE = 'miniUi/todo/queue/accept';

  /** Код без `done`: ответ — `reply`. */
  class PlainCode extends NotificationCode<Queue> {
    override async load() {
      return ok({});
    }
  }

  /** Код с `done`: выбор — `pick` теста; полученное — в `seen`. */
  class PickingCode extends NotificationCode<Queue> {
    readonly seen: NotificationDone<Queue>[] = [];

    constructor(
      private readonly pick: (done: NotificationDone<Queue>) => unknown,
    ) {
      super();
    }

    override async load() {
      return ok({});
    }

    override done(done: NotificationDone<Queue>) {
      this.seen.push(done);
      // Значение — от теста: дефектные значения код мог бы собрать и сам.
      return this.pick(done) as ReturnType<
        NonNullable<NotificationCode<Queue>['done']>
      >;
    }
  }

  /** Исполнитель сцены с кодом уведомления `load`; UC отвечает `answer`. */
  const queued = (
    load: () => Promise<NotificationCode<Queue>>,
    answer: SerializedResult<OutputOf<typeof CreateTaskUcDef>> = {
      ok: true,
      value: { taskId: TASK_A },
    },
  ) => {
    const scene = new UiScene({
      screens: [],
      notifications: [QueueNotificationDef, OtherNotificationDef],
    });
    const codes = AppCodeLoaders.ofSet(scene.set, [
      CodeLoaders.of(scene.module, [
        CodeLoader.notification(QueueNotificationDef, load),
        CodeLoader.notification(OtherNotificationDef, async () => ({
          load: async () => ok({}),
        })),
      ]),
    ]);
    const ucs = new StubUcPort().answer(CreateTaskUcDef, answer);
    const observer = new MemoryUiObserver();
    const actions = new NotificationActions({
      set: scene.set,
      codes,
      ucs,
      observer,
    });
    return { actions, observer, ucs };
  };
  const accept = {
    notification: 'miniUi/todo/queue',
    action: 'accept',
    input: { title: 'Хлеб' },
  };

  test('код выбрал заметку по выходу UC — done с reply и текстом заметки; код получил действие, вход и выход', async () => {
    const code = new PickingCode((done) =>
      done.action === 'accept'
        ? QueueNotificationDef.notes.moved.with({ next: done.output.taskId })
        : undefined,
    );
    const { actions, observer } = queued(async () => code);

    const result = await actions.run(accept, TRACE);

    expect(result).toEqual({
      kind: 'done',
      reply: 'Принято.',
      note: `Принято. Следующая — «${TASK_A}».`,
    });
    expect(code.seen).toEqual([
      {
        action: 'accept',
        input: { title: 'Хлеб' },
        output: { taskId: TASK_A },
      },
    ]);
    expect(observer.records).toEqual([]);
  });

  test('код без done — done с reply, ключа note нет', async () => {
    const { actions } = queued(async () => new PlainCode());

    expect(await actions.run(accept, TRACE)).toEqual({
      kind: 'done',
      reply: 'Принято.',
    });
  });

  test('done вернул undefined или заметку, пустую после подстановок, — done с reply, без дефекта', async () => {
    for (const pick of [
      () => undefined,
      () => QueueNotificationDef.notes.blank.with({}),
    ]) {
      const { actions, observer } = queued(async () => new PickingCode(pick));

      expect(await actions.run(accept, TRACE)).toEqual({
        kind: 'done',
        reply: 'Принято.',
      });
      expect(observer.records).toEqual([]);
    }
  });

  test.each([
    [
      'бросок done',
      () => {
        throw new Error('секрет кода');
      },
      'код уведомления: бросок Error',
    ],
    [
      'заметка чужого уведомления',
      () => OtherNotificationDef.notes.moved.with(),
      'Уведомление queue, действие accept: заметка не своего уведомления',
    ],
    [
      'не значение заметки',
      () => 'секрет кода',
      'Уведомление queue, действие accept: заметка — не значение заметки',
    ],
    [
      'имя не из notes',
      () => ({ notification: QueueNotificationDef, note: 'vanished' }),
      'Уведомление queue, действие accept: заметка vanished не из notes уведомления',
    ],
    [
      'имя из прототипа',
      () => ({ notification: QueueNotificationDef, note: 'constructor' }),
      'Уведомление queue, действие accept: заметка constructor не из notes уведомления',
    ],
    [
      'данные не по схеме',
      () => ({
        notification: QueueNotificationDef,
        note: 'moved',
        data: { next: 7 },
      }),
      'Уведомление queue, действие accept: данные заметки moved не по схеме',
    ],
  ])(
    '%s — дефект в наблюдатель, человеку reply: успех UC не становится отказом',
    async (_, pick, text) => {
      const { actions, observer } = queued(async () => new PickingCode(pick));

      const result = await actions.run(accept, TRACE);

      expect(result).toEqual({ kind: 'done', reply: 'Принято.' });
      expect(observer.records).toEqual([
        { kind: 'defect', node: NODE, trace: TRACE, text },
      ]);
      expect(JSON.stringify(observer.records)).not.toContain('секрет');
    },
  );

  test('бросок загрузчика кода — дефект в наблюдатель, человеку reply', async () => {
    const { actions, observer } = queued(async () => {
      throw new Error('секрет загрузчика');
    });

    const result = await actions.run(accept, TRACE);

    expect(result).toEqual({ kind: 'done', reply: 'Принято.' });
    expect(observer.records).toEqual([
      {
        kind: 'defect',
        node: NODE,
        trace: TRACE,
        text: 'код уведомления: бросок Error',
      },
    ]);
  });

  test('ожидаемый отказ (catches) — refused, done не вызван, заметки нет', async () => {
    const code = new PickingCode(() =>
      QueueNotificationDef.notes.moved.with({ next: 'x' }),
    );
    const { actions } = queued(
      async () => code,
      failed(TaskErrors.TOO_MANY_OPEN.make({ limit: 3 })),
    );

    const result = await actions.run(accept, TRACE);

    expect(result).toMatchObject({
      kind: 'refused',
      refusal: { code: 'TASK_TOO_MANY_OPEN', caught: true },
    });
    expect(code.seen).toEqual([]);
  });

  test('загрузчики кода другого набора — бросок при сборке', () => {
    const scene = new UiScene({ screens: [] });

    expect(
      () =>
        new NotificationActions({
          set: scene.set,
          codes: exampleCodes(),
          ucs: new StubUcPort(),
          observer: new MemoryUiObserver(),
        }),
    ).toThrow(
      'NotificationActions: загрузчики кода набора exampleUi, а исполнитель — miniUi',
    );
  });
});
