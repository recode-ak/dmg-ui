import { describe, expect, test } from 'bun:test';
import { type DomainError, ErrorDef, err, ok } from 'dmg-core';
import { CompleteTasksUcDef, TaskErrors } from 'dmg-core/testing/example';
import {
  CARD_ID,
  exampleCodes,
  MainMenuScreenDef,
  TASK_A,
  TaskCardScreenCode,
  TaskCardScreenDef,
  TaskListScreenCode,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { RuntimeKit, requestTrace } from '../../testing/ui-runtime.fixture';
import type { ActionSteps } from '../screen/screen-code.types';
import type { Transition } from '../screen/transition.types';

// Заметки экрана (D-UI-175): переход `{ to, note }` из `done` и `caught`,
// исход `moved`/`stayed` с готовым текстом, сверка объявившего и данных.

type List = typeof TaskListScreenDef;
type Card = typeof TaskCardScreenDef;

const trace = requestTrace('r-note');
const listSteps = new TaskListScreenCode().actions;
const cardSteps = new TaskCardScreenCode().actions;
const wire = (error: DomainError) => err(ErrorDef.serialize(error));
const { completed, alreadyDone } = TaskListScreenDef.notes;

const COMPLETE = {
  action: 'completeSelected',
  revision: 1,
  confirmed: true,
  trace,
} as const;

/** Список с выбранной задачей `TASK_A`. */
const selectedList = async (kit: RuntimeKit) => {
  const list = await kit.openList();
  await list.local({ name: 'toggle', input: { taskId: TASK_A } });
  return list;
};

/** Список, где `open` уходит на карточку с переходом `transition`. */
class OpenWith extends TaskListScreenCode {
  constructor(private readonly transition: Transition) {
    super();
  }

  override readonly actions: Partial<ActionSteps<List>> = {
    ...listSteps,
    open: { done: () => this.transition },
  };
}

/** Карточка, где `back` остаётся на ней с заметкой чужого экрана. */
class ForeignNote extends TaskCardScreenCode {
  override readonly actions: Partial<ActionSteps<Card>> = {
    ...cardSteps,
    back: {
      done: () => ({
        to: TaskCardScreenDef.at({ taskId: TASK_A }),
        note: alreadyDone.with(),
      }),
    },
  };
}

const OPEN = {
  action: 'open',
  input: { taskId: TASK_A },
  revision: 1,
  trace,
} as const;

const refused = {
  kind: 'refused',
  refusal: { code: 'SERVER_INTERNAL', caught: false },
};

/** Текст записи `defect` наблюдателя: причина дефекта. */
const defectOf = (kit: RuntimeKit) =>
  kit.observer.records.find((entry) => entry.kind === 'defect');

describe('ScreenInstance.act — заметка экрана', () => {
  test('done → свой экран с заметкой: stayed с текстом из данных заметки', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(CompleteTasksUcDef, ok({}));
    const list = await selectedList(kit);

    const outcome = await list.act(COMPLETE);

    expect(outcome).toEqual({
      kind: 'stayed',
      revision: 2,
      note: 'Выполнено задач: 1.',
    });
  });

  test('caught → свой экран с заметкой: stayed с текстом отказа экрана', async () => {
    const kit = new RuntimeKit();
    kit.ucs.answer(CompleteTasksUcDef, wire(TaskErrors.ALREADY_DONE.make()));
    const list = await selectedList(kit);

    const outcome = await list.act(COMPLETE);

    expect(outcome).toEqual({
      kind: 'stayed',
      revision: 2,
      note: alreadyDone.label,
      caught: expect.objectContaining({ code: 'TASK_ALREADY_DONE' }),
    });
  });

  test('переход на экран из to с заметкой — moved с текстом', async () => {
    const kit = new RuntimeKit(
      exampleCodes({
        list: new OpenWith({
          to: TaskCardScreenDef.at({ taskId: TASK_A }),
          note: completed.with({ count: 3 }),
        }),
      }),
    );
    const list = await kit.openList();

    const outcome = await list.act(OPEN);

    expect(outcome).toEqual({
      kind: 'moved',
      address: { screen: CARD_ID, params: { taskId: TASK_A } },
      note: 'Выполнено задач: 3.',
    });
  });

  test('заметка чужого экрана — дефект', async () => {
    const kit = new RuntimeKit(exampleCodes({ card: new ForeignNote() }));
    const card = await kit.openCard();

    const outcome = await card.act({ action: 'back', revision: 1, trace });

    expect(outcome).toMatchObject(refused);
    expect(defectOf(kit)).toMatchObject({
      text: expect.stringContaining('заметка не своего экрана'),
    });
  });

  test('заметка не из notes, данные не по схеме, не значение заметки, to не адрес или вне to — дефект со своей причиной', async () => {
    const card = TaskCardScreenDef.at({ taskId: TASK_A });
    const bad: readonly (readonly [unknown, string])[] = [
      [
        { to: card, note: { screen: TaskListScreenDef, note: 'missing' } },
        'заметка missing не из notes экрана',
      ],
      [
        {
          to: card,
          note: { screen: TaskListScreenDef, note: 'completed', data: {} },
        },
        'данные заметки completed не по схеме',
      ],
      [{ to: card, note: 'alreadyDone' }, 'не значение заметки'],
      [
        { to: { screen: CARD_ID }, note: alreadyDone.with() },
        'to перехода с заметкой — не адрес',
      ],
      [{ to: MainMenuScreenDef.at({}), note: alreadyDone.with() }, 'вне to'],
    ];
    for (const [transition, reason] of bad) {
      const kit = new RuntimeKit(
        exampleCodes({ list: new OpenWith(transition as Transition) }),
      );
      const list = await kit.openList();

      expect(await list.act(OPEN)).toMatchObject(refused);
      expect(defectOf(kit)).toMatchObject({
        text: expect.stringContaining(reason),
      });
    }
  });
});
