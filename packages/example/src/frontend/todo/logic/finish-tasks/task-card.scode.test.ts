import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import { CompleteTaskUcDef, ListTasksUcDef } from 'dmg-core/testing/example';
import type { InstanceView } from 'dmg-ui';
import { RuntimeKit, requestTrace } from 'dmg-ui/testing/fixtures';
import {
  CARD_ID,
  TASK_A,
  TaskCardScreenDef,
  taskState,
} from '../../../../platform/ui';
import type { TaskStateRow } from '../../../../platform/ui/todo/shared/task-state';

// Карточка задачи: «Выполнить» и «Назначить» решает Policy над задачей из
// state (`TaskAr.readonly`), «Выполнить» — ещё и статус. Чужому действия
// скрыты, выполненная задача отключает «Выполнить» с причиной. «Напомнить» —
// действие без UC с полями булева и даты; доступно, как «Выполнить».
// «Править» — форма правки без UC: начальные значения из строки, версия
// записи в режиме правки, доступность как у «Напомнить». «Выполнить» несёт
// версию строки: так на наборе работает настоящая проверка `expectedVersion`.

const OTHER = testUuid(2);
const ADMIN = testUuid(3);
const admin = { uuid: ADMIN, hasRole: (role: string) => role === 'admin' };

const task = (spec: Partial<TaskStateRow> = {}) =>
  taskState({ uuid: TASK_A, title: 'Хлеб', status: 'open', ...spec });

/** Карточка `TASK_A`: `listTasks` отвечает `rows`; `context` — поверх контекста по умолчанию. */
const cardOf = async (
  row: TaskStateRow,
  context: Parameters<RuntimeKit['openList']>[0] = {},
) => {
  const kit = new RuntimeKit();
  kit.ucs.answer(ListTasksUcDef, ok([row]));
  return kit.runtime.open(
    TaskCardScreenDef.at({ taskId: TASK_A }),
    RuntimeKit.options(context),
  );
};

/** Ответ о действии из вида: скрытого в виде нет. */
const answerOf = (view: InstanceView, name: string) =>
  view.actions.find((action) => action.name === name)?.availability ?? {
    kind: 'hidden',
  };

describe('экран taskCard: complete', () => {
  test('владелец открытой задачи — доступно', async () => {
    const card = await cardOf(task());

    expect(answerOf(card.view(), 'complete')).toEqual({ kind: 'available' });
  });

  test('чужая открытая задача — скрыто', async () => {
    const card = await cardOf(task({ ownerId: OTHER }));

    expect(answerOf(card.view(), 'complete')).toEqual({ kind: 'hidden' });
  });

  test('администратор — чужая открытая задача доступна', async () => {
    const card = await cardOf(task({ ownerId: OTHER }), { subject: admin });

    expect(answerOf(card.view(), 'complete')).toEqual({ kind: 'available' });
  });

  test('своя выполненная задача — отключено с причиной', async () => {
    const card = await cardOf(task({ status: 'done' }));

    expect(answerOf(card.view(), 'complete')).toEqual({
      kind: 'disabled',
      text: 'Задача уже выполнена',
    });
  });

  test('чужая выполненная — скрыто: скрытое сильнее отключённого', async () => {
    const card = await cardOf(task({ status: 'done', ownerId: OTHER }));

    expect(answerOf(card.view(), 'complete')).toEqual({ kind: 'hidden' });
  });

  test('субъекта нет — скрыто', async () => {
    const card = await cardOf(task(), { subject: undefined });

    expect(answerOf(card.view(), 'complete')).toEqual({ kind: 'hidden' });
  });
});

describe('экран taskCard: assign и back', () => {
  test('assign — владельцу и администратору доступно, чужому скрыто', async () => {
    const own = await cardOf(task());
    const foreign = await cardOf(task({ ownerId: OTHER }));
    const asAdmin = await cardOf(task({ ownerId: OTHER }), { subject: admin });

    expect(answerOf(own.view(), 'assign')).toEqual({ kind: 'available' });
    expect(answerOf(foreign.view(), 'assign')).toEqual({ kind: 'hidden' });
    expect(answerOf(asAdmin.view(), 'assign')).toEqual({ kind: 'available' });
  });

  test('assign без субъекта — скрыто', async () => {
    const card = await cardOf(task(), { subject: undefined });

    expect(answerOf(card.view(), 'assign')).toEqual({ kind: 'hidden' });
  });

  test('back не зависит от субъекта: доступно и чужому', async () => {
    const card = await cardOf(task({ ownerId: OTHER }));

    expect(answerOf(card.view(), 'back')).toEqual({ kind: 'available' });
  });
});

describe('экран taskCard: remind — напоминание без UC', () => {
  /** Карточка с `kit`: по нему видно, какие UC ушли. */
  const cardKit = async (row: TaskStateRow) => {
    const kit = new RuntimeKit();
    kit.ucs.answer(ListTasksUcDef, ok([row]));
    const card = await kit.runtime.open(
      TaskCardScreenDef.at({ taskId: TASK_A }),
      RuntimeKit.options(),
    );
    return { kit, card };
  };

  const remindWith = (
    card: Awaited<ReturnType<typeof cardKit>>['card'],
    input: unknown,
  ) =>
    card.act({
      action: 'remind',
      input,
      revision: 1,
      trace: requestTrace('r-remind'),
    });

  const fieldsOf = (view: InstanceView) =>
    view.actions.find((action) => action.name === 'remind')?.fields;

  test('своя открытая задача — доступно', async () => {
    const card = await cardOf(task());

    expect(answerOf(card.view(), 'remind')).toEqual({ kind: 'available' });
  });

  test('своя выполненная — отключено с причиной «Задача уже выполнена»', async () => {
    const card = await cardOf(task({ status: 'done' }));

    expect(answerOf(card.view(), 'remind')).toEqual({
      kind: 'disabled',
      text: 'Задача уже выполнена',
    });
  });

  test('чужая открытая задача — скрыто', async () => {
    const card = await cardOf(task({ ownerId: OTHER }));

    expect(answerOf(card.view(), 'remind')).toEqual({ kind: 'hidden' });
  });

  test('чужая выполненная — скрыто: скрытое сильнее отключённого', async () => {
    const card = await cardOf(task({ status: 'done', ownerId: OTHER }));

    expect(answerOf(card.view(), 'remind')).toEqual({ kind: 'hidden' });
  });

  test('администратор — чужая открытая задача доступна', async () => {
    const card = await cardOf(task({ ownerId: OTHER }), { subject: admin });

    expect(answerOf(card.view(), 'remind')).toEqual({ kind: 'available' });
  });

  test('субъекта нет — скрыто', async () => {
    const card = await cardOf(task(), { subject: undefined });

    expect(answerOf(card.view(), 'remind')).toEqual({ kind: 'hidden' });
  });

  test('поля в виде: urgent — булево с подсказкой без примера, remindOn — дата с подсказкой и примером; оба обязательные', async () => {
    const card = await cardOf(task());

    const fields = fieldsOf(card.view());

    expect(fields).toHaveLength(2);
    expect(fields?.[0]).toMatchObject({
      name: 'urgent',
      label: 'Срочно',
      kind: 'boolean',
      optional: false,
      hint: 'Срочное напоминание придёт сразу',
    });
    expect(fields?.[0]).not.toHaveProperty('example');
    expect(fields?.[1]).toMatchObject({
      name: 'remindOn',
      label: 'Когда',
      kind: 'date',
      optional: false,
      hint: 'День напоминания',
      example: '2026-12-31',
    });
  });

  test('«завтра» — rejected текстом схемы у поля remindOn, UC не вызван', async () => {
    const { kit, card } = await cardKit(task());
    const before = kit.ucs.names();

    const outcome = await remindWith(card, {
      urgent: false,
      remindOn: 'завтра',
    });

    expect(outcome).toEqual({
      kind: 'rejected',
      issues: [{ field: 'remindOn', text: 'Дата в виде ГГГГ-ММ-ДД' }],
    });
    expect(kit.ucs.names()).toEqual(before);
  });

  test('верный вход — остаётся на той же карточке (stayed), записывающих UC нет: только перечитывание списка', async () => {
    const { kit, card } = await cardKit(task());

    const outcome = await remindWith(card, {
      urgent: true,
      remindOn: '2026-12-31',
    });

    expect(outcome).toMatchObject({ kind: 'stayed' });
    expect(card.view().address).toEqual({
      screen: CARD_ID,
      params: { taskId: TASK_A },
    });
    expect(kit.ucs.names().filter((name) => name !== 'listTasks')).toEqual([]);
  });
});

describe('экран taskCard: complete — версия записи', () => {
  const trace = requestTrace('r-complete');
  const SEEN = 4;

  const completeAt = (expectedVersion?: number) => async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(ListTasksUcDef, ok([task({ version: SEEN })]));
    kit.ucs.answer(CompleteTaskUcDef, ok({}));
    const card = await kit.runtime.open(
      TaskCardScreenDef.at({ taskId: TASK_A }),
      RuntimeKit.options(),
    );
    await card.act({
      action: 'complete',
      revision: 1,
      trace,
      ...(expectedVersion === undefined ? {} : { expectedVersion }),
    });
    return kit.ucs.calls.find((call) => call.uc === 'completeTask');
  };

  test('в виде действие несёт режим правки: версия строки, которую видел человек', async () => {
    const card = await cardOf(task({ version: SEEN }));

    const action = card.view().actions.find((a) => a.name === 'complete');

    expect(action?.editing).toEqual({ version: SEEN });
  });

  test('версия запроса доходит до входа completeTask', async () => {
    const call = await completeAt(SEEN)();

    expect(call?.input).toStrictEqual({
      taskId: TASK_A,
      expectedVersion: SEEN,
    });
  });

  test('запрос без версии — уходит версия строки из вида действия', async () => {
    const call = await completeAt()();

    expect(call?.input).toStrictEqual({
      taskId: TASK_A,
      expectedVersion: SEEN,
    });
  });
});

describe('экран taskCard: edit — форма правки без UC', () => {
  const trace = requestTrace('r-edit');
  const VERSION = 6;
  const FILLED = {
    title: 'Хлеб ржаной',
    priority: 'normal',
    labels: ['work'],
  };

  const editWith = async (input: unknown, spec: Partial<TaskStateRow> = {}) => {
    const kit = new RuntimeKit();
    kit.ucs.answer(ListTasksUcDef, ok([task(spec)]));
    const card = await kit.runtime.open(
      TaskCardScreenDef.at({ taskId: TASK_A }),
      RuntimeKit.options(),
    );
    const outcome = await card.act({
      action: 'edit',
      input,
      revision: 1,
      trace,
    });
    return { kit, card, outcome };
  };

  const editField = (view: InstanceView, name: string) =>
    view.actions
      .find((action) => action.name === 'edit')
      ?.fields.find((field) => field.name === name);

  test.each([
    ['своя открытая', {}, {}],
    ['своя выполненная', { status: 'done' as const }, {}],
    ['чужая открытая', { ownerId: OTHER }, {}],
    ['чужая выполненная', { status: 'done' as const, ownerId: OTHER }, {}],
    ['чужая открытая, администратор', { ownerId: OTHER }, { subject: admin }],
    ['без субъекта', {}, { subject: undefined }],
  ])('доступность как у remind: %s', async (_, spec, context) => {
    const card = await cardOf(task(spec), context);

    expect(answerOf(card.view(), 'edit')).toEqual(
      answerOf(card.view(), 'remind'),
    );
  });

  test('свою выполненную править нельзя — отключено с причиной; чужую открытую не видно', async () => {
    const done = await cardOf(task({ status: 'done' }));
    const foreign = await cardOf(task({ ownerId: OTHER }));

    expect(answerOf(done.view(), 'edit')).toEqual({
      kind: 'disabled',
      text: 'Задача уже выполнена',
    });
    expect(answerOf(foreign.view(), 'edit')).toEqual({ kind: 'hidden' });
  });

  test('поля в виде: пять, без dueOn, effort и remindMe; название — из данных строки', async () => {
    const card = await cardOf(task({ title: 'Хлеб ржаной' }));

    const names = card
      .view()
      .actions.find((action) => action.name === 'edit')
      ?.fields.map((field) => field.name);

    expect(names).toEqual([
      'title',
      'priority',
      'reason',
      'labels',
      'accessCode',
    ]);
    expect(editField(card.view(), 'title')).toMatchObject({
      initial: 'Хлеб ржаной',
    });
  });

  test('defaults: priority «normal», метки — [work]; reason без начального значения', async () => {
    const card = await cardOf(task());

    expect(editField(card.view(), 'priority')).toMatchObject({
      initial: 'normal',
    });
    expect(editField(card.view(), 'labels')).toMatchObject({
      initial: ['work'],
    });
    expect(editField(card.view(), 'reason')).not.toHaveProperty('initial');
  });

  test('секрет accessCode: помечен заданным, значения в виде нет', async () => {
    const card = await cardOf(task());

    const secret = editField(card.view(), 'accessCode');

    expect(secret).toMatchObject({ secret: true, assigned: true });
    expect(secret).not.toHaveProperty('initial');
  });

  test('editing: версия — из данных строки', async () => {
    const card = await cardOf(task({ version: VERSION }));

    const action = card.view().actions.find((a) => a.name === 'edit');

    expect(action?.editing).toEqual({ version: VERSION });
  });

  test('верный вход — остаётся на той же карточке (stayed), записывающих UC нет', async () => {
    const { kit, card, outcome } = await editWith(FILLED);

    expect(outcome).toMatchObject({ kind: 'stayed' });
    expect(card.view().address).toEqual({
      screen: CARD_ID,
      params: { taskId: TASK_A },
    });
    expect(kit.ucs.names().filter((name) => name !== 'listTasks')).toEqual([]);
  });

  test('приоритет «высокий» без reason — rejected у поля reason, правки нет', async () => {
    const { outcome } = await editWith({ ...FILLED, priority: 'high' });

    expect(outcome).toMatchObject({
      kind: 'rejected',
      issues: [{ field: 'reason' }],
    });
  });

  test('пустой набор меток — rejected у поля labels', async () => {
    const { outcome } = await editWith({ ...FILLED, labels: [] });

    expect(outcome).toMatchObject({
      kind: 'rejected',
      issues: [{ field: 'labels' }],
    });
  });

  test('секрет в отказе схемы не повторяется', async () => {
    const SENT = 'секрет-0451';

    const { outcome } = await editWith({
      ...FILLED,
      labels: [],
      accessCode: SENT,
    });

    expect(JSON.stringify(outcome)).not.toContain(SENT);
  });
});
