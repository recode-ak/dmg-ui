import { describe, expect, test } from 'bun:test';
import { F, toJsonSchema } from 'dmg-core';
import { TaskErrors, TaskEvents } from 'dmg-core/testing/example';
import { TASK_A, TaskCardScreenDef, TaskListScreenDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { type AnyScreenDef, ScreenDef, type ScreenSpec } from './screen-def';

const list = TaskListScreenDef;
const json = (schema: v.GenericSchema) => toJsonSchema(schema);

describe('ScreenDef — форма', () => {
  test('нормализованная форма: схемы — JSON Schema, ссылки — именами', () => {
    expect(list.normalize()).toEqual({
      dmg: 'screen',
      name: 'taskList',
      label: 'Мои задачи',
      description: 'Список задач вызывающего с выбором для выполнения.',
      visible: false,
      hint: list.hint,
      params: json(list.params),
      reads: ['listTasks'],
      data: json(list.data),
      state: json(list.state!),
      actions: [
        {
          name: 'open',
          label: 'Открыть задачу',
          description: list.actions.open.description,
          visible: false,
          input: json(list.actions.open.input!),
          row: { list: 'tasks', key: 'uuid', label: 'title' },
          uc: undefined,
          to: ['taskCard'],
          confirm: undefined,
        },
        {
          name: 'complete',
          label: '✅ Выполнить',
          description: list.actions.complete.description,
          visible: false,
          input: json(list.actions.complete.input!),
          row: { list: 'tasks', key: 'uuid', label: 'completeLabel' },
          uc: 'completeTask',
          to: [],
          confirm: undefined,
        },
        {
          name: 'create',
          label: 'Создать задачу',
          description: 'Новая задача в списке.',
          visible: true,
          input: json(list.actions.create.input!),
          uc: 'createTask',
          to: [],
          confirm: undefined,
        },
        expect.objectContaining({
          name: 'plan',
          label: 'Запланировать',
          input: json(list.actions.plan.input!),
          uc: 'createTask',
          to: [],
          confirm: undefined,
        }),
        {
          name: 'completeSelected',
          label: 'Выполнить выбранные',
          description: 'Отмечает выбранные открытые задачи выполненными.',
          visible: false,
          input: undefined,
          uc: 'completeTasks',
          to: [],
          confirm: {
            label: 'Выполнить выбранные задачи?',
            description: 'Выполненную задачу нельзя вернуть в работу.',
          },
        },
        {
          name: 'jumpTo',
          label: 'К части',
          description: 'Переход к части списка по её номеру.',
          hint: 'Укажи номер части списка, чтобы не листать по одной',
          visible: false,
          input: json(list.actions.jumpTo.input!),
          uc: undefined,
          to: [],
          confirm: undefined,
        },
        {
          name: 'next',
          label: 'Дальше',
          description: 'Следующая часть списка.',
          visible: false,
          input: undefined,
          uc: undefined,
          to: [],
          confirm: undefined,
        },
        {
          name: 'prev',
          label: list.actions.prev.label,
          description: 'Предыдущая часть списка.',
          visible: false,
          input: undefined,
          uc: undefined,
          to: [],
          confirm: undefined,
        },
        {
          name: 'close',
          label: 'Закрыть',
          description: 'Закончить работу со списком.',
          visible: false,
          input: undefined,
          uc: undefined,
          to: [],
          confirm: undefined,
        },
      ],
      locals: [
        {
          name: 'toggle',
          label: 'Отметить задачу',
          description: 'Добавляет задачу в выбор или убирает из него.',
          input: json(list.locals.toggle.input!),
        },
      ],
      primary: 'create',
      exits: [
        {
          name: 'created',
          label: 'Задача создана',
          description: 'Создание задачи завершило сторис.',
          data: json(list.exits.created.data!),
        },
        {
          name: 'closed',
          label: 'Список закрыт',
          description: 'Пользователь закрыл список.',
          data: undefined,
        },
      ],
      notes: [
        {
          name: 'completed',
          label: 'Выполнено задач: {count}.',
          description: 'Выбранные задачи выполнены, список остаётся на месте.',
          data: json(list.notes.completed.data!),
        },
        {
          name: 'alreadyDone',
          label: 'Часть выбранных задач уже выполнена — список обновлён.',
          description:
            'Выбранную задачу выполнили раньше: список перечитан, выбор можно повторить.',
          data: undefined,
        },
      ],
      refresh: [
        {
          event: 'todo.task.created',
          params: {},
          subject: 'ownerId',
          any: false,
        },
        {
          event: 'todo.task.completed',
          params: {},
          subject: 'ownerId',
          any: false,
        },
      ],
      catches: ['TASK_TOO_MANY_OPEN', 'TASK_ALREADY_DONE'],
      catchFields: { TASK_TOO_MANY_OPEN: 'title' },
      examples: ['empty', 'full'],
    });
  });

  test('запись any — в форме any: true без субъекта', () => {
    // В примере записи `any` нет: форма — на локальном Def.
    const everyone = ScreenDef.define({
      name: 'everyone',
      label: 'Всем',
      description: 'Перечитывается у всех по архивации задачи.',
      reads: [],
      data: v.object({}),
      refresh: [{ event: TaskEvents.archived, any: true }],
    });

    expect(everyone.normalize().refresh).toEqual([
      {
        event: 'todo.task.archived',
        params: {},
        subject: undefined,
        any: true,
      },
    ]);
  });

  test('без необязательных полей: пустые параметры, без состояния, пустые списки', () => {
    const about = ScreenDef.define({
      name: 'about',
      label: 'О программе',
      description: 'Справка без действий.',
      reads: [],
      data: v.object({}),
    });

    expect(about.normalize()).toEqual({
      dmg: 'screen',
      name: 'about',
      label: 'О программе',
      description: 'Справка без действий.',
      visible: false,
      params: json(v.strictObject({})),
      reads: [],
      data: json(v.object({})),
      state: undefined,
      actions: [],
      locals: [],
      primary: undefined,
      exits: [],
      refresh: [],
      catches: [],
      examples: [],
    });
  });

  test('взаимные ссылки двух экранов раскрываются через thunk', () => {
    expect(list.actions.open.targets()).toEqual([TaskCardScreenDef]);
    expect(TaskCardScreenDef.actions.back.targets()[0]).toBe(list);
    expect(TaskCardScreenDef.normalize().actions[0]?.to).toEqual(['taskList']);
  });

  test('schemas() перечисляет параметры, данные, состояние, входы, данные выходов и заметок', () => {
    expect(list.schemas().map(([name]) => name)).toEqual([
      'params',
      'data',
      'state',
      'action.open.input',
      'action.complete.input',
      'action.create.input',
      'action.plan.input',
      'action.jumpTo.input',
      'local.toggle.input',
      'exit.created.data',
      'note.completed.data',
    ]);
  });
});

describe('ScreenDef — типы и адрес', () => {
  test('действия и выходы — по именам спеки', () => {
    expect(list.actions.create.name).toBe('create');
    expect(list.exits.created.name).toBe('created');
    // @ts-expect-error — действия missing в спеке нет (TST-10)
    expect(list.actions.missing).toBeUndefined();
    // @ts-expect-error — выхода missing в спеке нет (TST-10)
    expect(list.exits.missing).toBeUndefined();
  });

  test('конкретный экран присваивается AnyScreenDef (без at)', () => {
    const asAny: AnyScreenDef = list;
    expect(asAny.name).toBe('taskList');
  });

  // `at()` — на карточке: имя параметра списка сканер слов канала в `src` не пускает.
  test('at() строит адрес на свой Def с выходом схемы параметров', () => {
    const address = TaskCardScreenDef.at({ taskId: TASK_A });

    expect(address.screen).toBe(TaskCardScreenDef);
    expect(address.params).toEqual({ taskId: TASK_A });
  });

  test('at() с параметрами не по схеме — бросок с именем экрана', () => {
    expect(() => TaskCardScreenDef.at({ taskId: 'не uuid' })).toThrow(
      'taskCard',
    );
  });

  test('at() с параметром F.secret не по схеме — бросок без значения (ERR-07)', () => {
    const SecretScreenDef = ScreenDef.define({
      name: 'secretParams',
      label: 'Экран по коду',
      description: 'Адрес несёт код приглашения.',
      params: v.strictObject({
        code: v.pipe(F.secret(v.string()), v.regex(/^[A-Z]{4}$/)),
      }),
      reads: [],
      data: v.object({}),
    });

    expect(() => SecretScreenDef.at({ code: 'tajna-42' })).toThrow(
      'Экран secretParams: параметры адреса не по схеме — code: Значение не подходит',
    );
    expect(() => SecretScreenDef.at({ code: 'tajna-42' })).not.toThrow(
      'tajna-42',
    );
  });

  test('at() с параметрами не того типа — ошибка типа', () => {
    // @ts-expect-error — taskId не число (TST-10)
    expect(() => TaskCardScreenDef.at({ taskId: 42 })).toThrow('taskCard');
  });
});

describe('ScreenDef — подсказка', () => {
  const hinted = ScreenDef.define({
    name: 'hinted',
    label: 'С подсказками',
    description: 'Экран с подсказкой у себя, действия и локального действия.',
    reads: [],
    data: v.object({}),
    hint: 'Подсказка экрана',
    actions: {
      go: {
        label: 'Вперёд',
        description: 'Переход.',
        hint: 'Подсказка действия',
      },
      stop: { label: 'Стоп', description: 'Без подсказки.' },
    },
    locals: {
      pick: {
        label: 'Выбрать',
        description: 'Локальное.',
        hint: 'Подсказка локального',
      },
      plain: { label: 'Простое', description: 'Без подсказки.' },
    },
  });

  test('hint экрана, действия и локального — свойства Def', () => {
    expect(hinted.hint).toBe('Подсказка экрана');
    expect(hinted.actions.go.hint).toBe('Подсказка действия');
    expect(hinted.locals.pick.hint).toBe('Подсказка локального');
  });

  test('нет подсказки — свойство hint не задано', () => {
    expect(hinted.actions.stop.hint).toBeUndefined();
    expect(hinted.locals.plain.hint).toBeUndefined();
    expect(UiScene.screen('plain').hint).toBeUndefined();
  });

  test('normalize кладёт hint экрана, действия и локального', () => {
    const normalized = hinted.normalize();

    expect(normalized.hint).toBe('Подсказка экрана');
    expect(normalized.actions.find((a) => a.name === 'go')?.hint).toBe(
      'Подсказка действия',
    );
    expect(normalized.locals.find((l) => l.name === 'pick')?.hint).toBe(
      'Подсказка локального',
    );
  });

  test('normalize без подсказки — ключа hint нет (экран, действие, локальное)', () => {
    const normalized = hinted.normalize();

    expect(
      normalized.actions.find((a) => a.name === 'stop'),
    ).not.toHaveProperty('hint');
    expect(
      normalized.locals.find((l) => l.name === 'plain'),
    ).not.toHaveProperty('hint');
    expect(UiScene.screen('plain').normalize()).not.toHaveProperty('hint');
  });

  test('учебный набор: подсказки у экрана taskList и действия jumpTo', () => {
    const normalized = list.normalize();

    expect(normalized.hint).toBeString();
    expect(normalized.hint).not.toBe('');
    expect(
      normalized.actions.find((a) => a.name === 'jumpTo')?.hint,
    ).toBeString();
  });

  test('jumpTo — действие списка без UC, с входом part', () => {
    const jumpTo = list.normalize().actions.find((a) => a.name === 'jumpTo');

    expect(jumpTo).toMatchObject({
      name: 'jumpTo',
      uc: undefined,
      to: [],
      input: json(list.actions.jumpTo.input!),
    });
  });
});

describe('ScreenDef — catches с полем (D-UI-135)', () => {
  const screen = (catches: ScreenSpec['catches']) =>
    ScreenDef.define({
      name: 'form',
      label: 'Форма',
      description: 'Экран с перехваченными ошибками.',
      reads: [],
      data: v.object({}),
      catches,
    });

  test('запись с полем: код — в catches вместе с прочими, поле — в catchFields', () => {
    const form = screen([
      TaskErrors.ALREADY_DONE,
      { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
    ]);

    expect(form.catches.map((error) => error.code)).toEqual([
      'TASK_ALREADY_DONE',
      'TASK_TOO_MANY_OPEN',
    ]);
    expect(form.catchFields).toEqual({ TASK_TOO_MANY_OPEN: 'title' });
  });

  test('без записей с полем catchFields пуст', () => {
    expect(screen([TaskErrors.ALREADY_DONE]).catchFields).toEqual({});
    expect(screen(undefined).catchFields).toEqual({});
  });

  test('нормализованная форма: catchFields — ключ только если есть привязка', () => {
    const bound = screen([{ error: TaskErrors.TOO_MANY_OPEN, field: 'title' }]);
    const plain = screen([TaskErrors.TOO_MANY_OPEN]);

    expect(bound.normalize()).toMatchObject({
      catches: ['TASK_TOO_MANY_OPEN'],
      catchFields: { TASK_TOO_MANY_OPEN: 'title' },
    });
    expect(plain.normalize().catches).toEqual(['TASK_TOO_MANY_OPEN']);
    expect(plain.normalize()).not.toHaveProperty('catchFields');
  });

  test.each([
    [
      'с полем дважды',
      [
        { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
        { error: TaskErrors.TOO_MANY_OPEN, field: 'note' },
      ],
    ],
    [
      'без поля и с полем',
      [
        TaskErrors.TOO_MANY_OPEN,
        { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
      ],
    ],
  ] as const)('код %s — бросок ScreenDef.define', (_, catches) => {
    expect(() => screen(catches)).toThrow('TASK_TOO_MANY_OPEN');
  });
});

describe('ScreenDef — catches на форме (D-UI-235)', () => {
  const screen = (catches: ScreenSpec['catches']) =>
    ScreenDef.define({
      name: 'form',
      label: 'Форма',
      description: 'Экран с перехваченными ошибками.',
      reads: [],
      data: v.object({}),
      catches,
    });
  const mixed = screen([
    TaskErrors.ALREADY_DONE,
    { error: TaskErrors.TOO_MANY_OPEN, form: true },
  ]);

  test('запись с form: код — в catches вместе с прочими и в catchForms, поля нет', () => {
    expect(mixed.catches.map((error) => error.code)).toEqual([
      'TASK_ALREADY_DONE',
      'TASK_TOO_MANY_OPEN',
    ]);
    expect([...mixed.catchForms]).toEqual(['TASK_TOO_MANY_OPEN']);
    expect(mixed.catchFields).toEqual({});
  });

  test('нормализованная форма: catchForms — ключ только если есть такие коды', () => {
    expect(mixed.normalize()).toMatchObject({
      catchForms: ['TASK_TOO_MANY_OPEN'],
    });
    expect(screen([TaskErrors.ALREADY_DONE]).normalize()).not.toHaveProperty(
      'catchForms',
    );
  });

  test('код с полем и на форме — бросок ScreenDef.define', () => {
    expect(() =>
      screen([
        { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
        { error: TaskErrors.TOO_MANY_OPEN, form: true },
      ]),
    ).toThrow('TASK_TOO_MANY_OPEN');
  });

  test('form вместе с field и form: false — отказ типов', () => {
    const rejected = () => {
      // @ts-expect-error: код лежит или на поле, или на форме.
      screen([{ error: TaskErrors.TOO_MANY_OPEN, field: 'a', form: true }]);
      // @ts-expect-error: form — только true.
      screen([{ error: TaskErrors.TOO_MANY_OPEN, form: false }]);
    };

    expect(rejected).toBeFunction();
  });
});
