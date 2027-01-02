import { describe, expect, test } from 'bun:test';
import { type DomainError, ErrorDef, ErrorText, err, ok } from 'dmg-core';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ListTasksUcDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import {
  exampleCodes,
  TASK_A,
  TaskCardScreenCode,
  TaskCardScreenDef,
  taskState,
} from 'dmg-ui/example';
import {
  FORM_VERSION,
  FormKit,
  FormScreenCode,
  OLD_SECRET,
} from '../../testing/ui-form.fixture';
import { RuntimeKit, requestTrace } from '../../testing/ui-runtime.fixture';
import type { ActionEditing, ActionSteps } from '../screen/screen-code.types';

// Формы в исполнителе (D-UI-135): режим правки в виде, секрет вне вида,
// `catches` с полем и `expectedVersion` шагу `command`.

const trace = requestTrace('r-form');
const wire = (error: DomainError) => err(ErrorDef.serialize(error));
const OPEN_LIMIT = TaskErrors.TOO_MANY_OPEN.make({ limit: 5 });

const actionOf = async (name: string) => {
  const view = (await new FormKit().open()).view();
  const action = view.actions.find((item) => item.name === name);
  if (action === undefined) throw new Error(`нет действия ${name}`);
  return { view, action };
};

describe('вид экземпляра — режим правки и секрет', () => {
  test('код назвал правку — ActionView.editing с версией', async () => {
    const { action } = await actionOf('save');

    expect(action.editing).toEqual({ version: FORM_VERSION });
  });

  test('создание с умолчанием — ключа editing в виде нет', async () => {
    const { action } = await actionOf('create');

    expect(action.fields).toMatchObject([{ name: 'title', initial: 'Новая' }]);
    expect(action).not.toHaveProperty('editing');
  });

  test('правка без версии — editing есть и пуст', async () => {
    class NoVersion extends FormScreenCode {
      override editing(name: string) {
        return name === 'save' ? {} : undefined;
      }
    }
    const view = (await new FormKit(new NoVersion()).open()).view();

    expect(view.actions.find((a) => a.name === 'save')?.editing).toEqual({});
  });

  test('значения секрета нет нигде в виде', async () => {
    const { view } = await actionOf('save');

    expect(JSON.stringify(view)).not.toContain(OLD_SECRET);
  });
});

describe('ScreenInstance.act — секрет', () => {
  const SENT = 'not-a-key-42';

  test('замечание схемы секрета не повторяет значение', async () => {
    const form = await new FormKit().open();

    const outcome = await form.act({
      action: 'key',
      input: { key: SENT },
      revision: 1,
      trace,
    });

    expect(outcome).toEqual({
      kind: 'rejected',
      issues: [{ field: 'key', text: expect.any(String) }],
    });
    expect(JSON.stringify(outcome)).not.toContain(SENT);
  });
});

describe('ScreenInstance.act — catches с полем', () => {
  const create = { action: 'create', input: { title: 'Хлеб' }, revision: 1 };

  test('код с полем: refused с refusal.field, step.caught не вызван', async () => {
    const code = new FormScreenCode();
    const kit = new FormKit(code);
    kit.ucs.answer(CreateTaskUcDef, wire(OPEN_LIMIT));
    const form = await kit.open();

    const outcome = await form.act({ ...create, trace });

    expect(outcome).toEqual({
      kind: 'refused',
      refusal: {
        code: 'TASK_TOO_MANY_OPEN',
        text: ErrorText.of(OPEN_LIMIT).summary,
        caught: true,
        field: 'title',
      },
    });
    expect(code.caught).toEqual([]);
  });

  test('поля нет у входа действия — полем не считается, caught зовётся и ведёт на выход', async () => {
    const code = new FormScreenCode();
    const kit = new FormKit(code);
    kit.ucs.answer(CreateTaskUcDef, wire(OPEN_LIMIT));
    const form = await kit.open();

    const outcome = await form.act({
      action: 'createNote',
      input: { note: 'Хлеб' },
      revision: 1,
      trace,
    });

    expect(outcome).toEqual({
      kind: 'exited',
      exit: 'closed',
      caught: expect.objectContaining({ code: OPEN_LIMIT.code }),
    });
    expect(code.caught).toEqual([OPEN_LIMIT.code]);
  });

  test('код без поля — refusal без field, caught: true', async () => {
    const kit = new FormKit();
    kit.ucs.answer(CompleteTaskUcDef, wire(TaskErrors.ALREADY_DONE.make()));
    const form = await kit.open();

    const outcome = await form.act({ action: 'complete', revision: 1, trace });

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: 'TASK_ALREADY_DONE', caught: true },
    });
    expect(outcome).not.toHaveProperty('refusal.field');
  });
});

describe('ScreenInstance.act — expectedVersion', () => {
  /** Версия записи в данных карточки: её называет режим правки кода экрана. */
  const SEEN = 7;

  /**
   * `complete` карточки пишет версию из контекста шага в вход UC; шаг
   * записывает контекст. Режима правки нет: здесь проверяется версия запроса.
   */
  class Versioned extends TaskCardScreenCode {
    readonly seen: object[] = [];
    override readonly actions: Partial<ActionSteps<typeof TaskCardScreenDef>> =
      {
        ...new TaskCardScreenCode().actions,
        complete: {
          command: (ctx) => {
            this.seen.push(ctx);
            return {
              taskId: ctx.params.taskId,
              ...(ctx.expectedVersion === undefined
                ? {}
                : { expectedVersion: ctx.expectedVersion }),
            };
          },
          done: ({ params }) => TaskCardScreenDef.at(params),
        },
      };

    override editing(_name: string): ActionEditing | undefined {
      return undefined;
    }
  }

  /**
   * Экран с режимом правки: версию записи называет код (`version`), а не
   * запрос канала.
   */
  class Editing extends Versioned {
    constructor(private readonly version: number) {
      super();
    }

    override editing(name: string) {
      return name === 'complete' ? { version: this.version } : undefined;
    }
  }

  /** Вызов UC `completeTask`: после него экран перечитывает данные. */
  const completeCall = (kit: RuntimeKit) =>
    kit.ucs.calls.find((call) => call.uc === 'completeTask');

  /** Карточка `TASK_A` с версией `SEEN` в данных и кодом `code`. */
  const cardWith = async (code: TaskCardScreenCode) => {
    const kit = new RuntimeKit(exampleCodes({ card: code }));
    kit.ucs.answer(
      ListTasksUcDef,
      ok([
        taskState({
          uuid: TASK_A,
          title: 'Хлеб',
          status: 'open',
          version: SEEN,
        }),
      ]),
    );
    kit.ucs.answer(CompleteTaskUcDef, ok({}));
    return { kit, card: await kit.openCard() };
  };

  const open = async () => {
    const code = new Versioned();
    const { kit, card } = await cardWith(code);
    return { code, kit, card };
  };

  test('версия запроса — в контексте шага и во входе UC', async () => {
    const { code, kit, card } = await open();

    await card.act({
      action: 'complete',
      revision: 1,
      trace,
      expectedVersion: 3,
    });

    expect(code.seen[0]).toMatchObject({ expectedVersion: 3 });
    expect(completeCall(kit)).toMatchObject({
      input: { taskId: TASK_A, expectedVersion: 3 },
    });
  });

  test('явная версия запроса главнее режима правки', async () => {
    const { kit, card } = await cardWith(new Editing(SEEN));

    await card.act({
      action: 'complete',
      revision: 1,
      trace,
      expectedVersion: 5,
    });

    expect(completeCall(kit)?.input).toStrictEqual({
      taskId: TASK_A,
      expectedVersion: 5,
    });
  });

  test.each([
    ['NaN', Number.NaN],
    ['отрицательная', -1],
    ['дробная', 1.5],
  ])(
    '%s версия запроса — rejected до command, не дефект',
    async (_, expectedVersion) => {
      const { code, kit, card } = await open();

      const outcome = await card.act({
        action: 'complete',
        revision: 1,
        trace,
        expectedVersion,
      });

      expect(outcome).toMatchObject({ kind: 'rejected' });
      expect(code.seen).toEqual([]);
      expect(completeCall(kit)).toBeUndefined();
      expect(kit.observer.kinds()).not.toContain('defect');
    },
  );

  test('версия режима правки не по схеме — дефект кода, а не отказ ввода', async () => {
    const { kit, card } = await cardWith(new Editing(-1));

    const outcome = await card.act({ action: 'complete', revision: 1, trace });

    expect(outcome).toMatchObject({
      kind: 'refused',
      refusal: { code: 'SERVER_INTERNAL', caught: false },
    });
    expect(completeCall(kit)).toBeUndefined();
    expect(kit.observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'defect',
        text: expect.stringContaining('версия режима правки'),
      }),
    );
  });

  test('без режима правки и без версии — ключа нет ни в контексте шага, ни во входе UC', async () => {
    const { code, kit, card } = await open();

    await card.act({ action: 'complete', revision: 1, trace });

    expect(code.seen[0]).not.toHaveProperty('expectedVersion');
    expect(completeCall(kit)?.input).toStrictEqual({ taskId: TASK_A });
  });
});
