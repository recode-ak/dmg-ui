import { describe, expect, test } from 'bun:test';
import { ExampleUiSetDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { ActionSpec, RowSpec } from '../../manifest/screen-def';
import { RowActionRule } from './row-action.rule';

// UI-38 (D-UI-129): по ветке — одно нарушение с узлом действия и тем, что
// нарушено (путь, ключ, подпись, вход, основное); тексты — в rules.md.

const RULE = new RowActionRule(ExampleUiSetDef).id;
const ACTION = 'miniUi/todo/a/open';
const TEXTS = { label: 'Открыть', description: 'Открывает строку списка.' };

const described = <S extends v.GenericSchema>(schema: S) =>
  v.pipe(schema, v.description('Поле'));

/** Действие строки с одним полем входа, если `input` не задан иначе. */
const rowAction = (
  row: RowSpec,
  input: v.GenericSchema = v.object({ taskId: described(v.string()) }),
): ActionSpec => ({ ...TEXTS, input: input as ActionSpec['input'], row });

const ROW = { list: 'tasks', key: 'uuid', label: 'title' };

const TASK = v.object({
  uuid: described(v.string()),
  title: described(v.string()),
});

/** Экран `a` с данными `data` и действиями `actions`; нарушения правила строки. */
const violations = (
  data: Record<string, v.GenericSchema>,
  actions: Record<string, ActionSpec>,
) =>
  new UiScene({
    screens: [UiScene.screen('a', { data: v.object(data), actions })],
  })
    .report()
    .rule(RULE);

/** Нарушения одного действия строки `open` над данными `data`. */
const violationsOf = (
  data: Record<string, v.GenericSchema>,
  row: RowSpec = ROW,
  input?: v.GenericSchema,
) => violations(data, { open: rowAction(row, input) });

describe('правило строки: форма действия строки', () => {
  test('без нарушений: список объектов с ключом и строковой подписью, один вход', () => {
    expect(violationsOf({ tasks: v.array(TASK) })).toEqual([]);
  });

  test('без нарушений: список по вложенному пути через необязательного родителя', () => {
    const data = {
      course: v.optional(v.object({ moduleRows: v.array(TASK) })),
    };

    expect(
      violationsOf(data, {
        list: 'course.moduleRows',
        key: 'uuid',
        label: 'title',
      }),
    ).toEqual([]);
  });

  test('без нарушений: действия строки на разных списках экрана', () => {
    const data = { tasks: v.array(TASK), notes: v.array(TASK) };

    expect(
      violations(data, {
        open: rowAction(ROW),
        peek: rowAction({ ...ROW, list: 'notes' }),
      }),
    ).toEqual([]);
  });

  test('нарушение: путь list не ведёт ни к какому полю данных', () => {
    const found = violationsOf(
      { tasks: v.array(TASK) },
      {
        ...ROW,
        list: 'missing',
      },
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
    expect(found[0]).toContain('missing');
  });

  test('нарушение: list ведёт не к массиву', () => {
    const found = violationsOf({ tasks: described(v.string()) });

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
    expect(found[0]).toContain('tasks');
  });

  test('нарушение: элемент списка — не объект', () => {
    const found = violationsOf({ tasks: v.array(described(v.string())) });

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
    expect(found[0]).toContain('tasks');
  });

  test('нарушение: элемент списка — anyOf (union объектов)', () => {
    const other = v.object({
      uuid: described(v.string()),
      title: described(v.string()),
      extra: described(v.string()),
    });

    const found = violationsOf({ tasks: v.array(v.union([TASK, other])) });

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
    expect(found[0]).toContain('tasks');
  });

  test('нарушение: у элемента нет поля key', () => {
    const found = violationsOf(
      { tasks: v.array(v.object({ title: described(v.string()) })) },
      ROW,
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
    expect(found[0]).toContain('uuid');
  });

  test('нарушение: поле key элемента — не строка, число или булево', () => {
    const found = violationsOf({
      tasks: v.array(
        v.object({
          uuid: described(v.object({})),
          title: described(v.string()),
        }),
      ),
    });

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
    expect(found[0]).toContain('uuid');
  });

  test('нарушение: действие строки — основное действие экрана', () => {
    const found = new UiScene({
      screens: [
        UiScene.screen('a', {
          data: v.object({ tasks: v.array(TASK) }),
          actions: { open: rowAction(ROW) },
          primary: 'open',
        }),
      ],
    })
      .report()
      .rule(RULE);

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
  });

  test('нарушение: поле label элемента — не строка', () => {
    const found = violationsOf({
      tasks: v.array(
        v.object({
          uuid: described(v.string()),
          title: described(v.number()),
        }),
      ),
    });

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
    expect(found[0]).toContain('title');
  });

  test('без нарушений: chosen — булево поле элемента, line — строковое (D-UI-159)', () => {
    const task = v.object({
      uuid: described(v.string()),
      title: described(v.string()),
      line: described(v.string()),
      done: described(v.boolean()),
    });

    expect(
      violationsOf(
        { tasks: v.array(task) },
        { ...ROW, line: 'line', chosen: 'done', many: true },
      ),
    ).toEqual([]);
  });

  test('нарушение: поле chosen элемента — не булево или его нет', () => {
    const found = violationsOf(
      { tasks: v.array(TASK) },
      { ...ROW, chosen: 'title' },
    );
    const missing = violationsOf(
      { tasks: v.array(TASK) },
      { ...ROW, chosen: 'done' },
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toContain('chosen');
    expect(found[0]).toContain('title');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toContain('done');
  });

  test('нарушение: поле line элемента — не строка', () => {
    const found = violationsOf(
      {
        tasks: v.array(
          v.object({
            uuid: described(v.string()),
            title: described(v.string()),
            line: described(v.number()),
          }),
        ),
      },
      { ...ROW, line: 'line' },
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toContain('line');
  });

  test('нарушение: у input два поля', () => {
    const found = violationsOf(
      { tasks: v.array(TASK) },
      ROW,
      v.object({ taskId: described(v.string()), note: described(v.string()) }),
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toContain(ACTION);
  });
});

describe('правило строки: несколько действий строки на одном списке', () => {
  const DROP = 'miniUi/todo/a/drop';
  const tasks = { tasks: v.array(TASK) };

  test('без нарушений: одно, два и три действия строки на одном списке', () => {
    expect(violations(tasks, { open: rowAction(ROW) })).toEqual([]);
    expect(
      violations(tasks, { open: rowAction(ROW), drop: rowAction(ROW) }),
    ).toEqual([]);
    expect(
      violations(tasks, {
        open: rowAction(ROW),
        drop: rowAction(ROW),
        keep: rowAction(ROW),
      }),
    ).toEqual([]);
  });

  test('без нарушений: пары на двух разных списках экрана', () => {
    const data = { tasks: v.array(TASK), notes: v.array(TASK) };
    const NOTES = { ...ROW, list: 'notes' };

    expect(
      violations(data, {
        open: rowAction(ROW),
        drop: rowAction(ROW),
        peek: rowAction(NOTES),
        hide: rowAction(NOTES),
      }),
    ).toEqual([]);
  });

  test('без нарушений: два действия строки на вложенном пути', () => {
    const data = {
      course: v.optional(v.object({ moduleRows: v.array(TASK) })),
    };
    const nested = { list: 'course.moduleRows', key: 'uuid', label: 'title' };

    expect(
      violations(data, { open: rowAction(nested), drop: rowAction(nested) }),
    ).toEqual([]);
  });

  test('без нарушений: у действий одного списка разные поля ключа и подписи', () => {
    const task = v.object({
      uuid: described(v.string()),
      code: described(v.number()),
      title: described(v.string()),
      dropLabel: described(v.string()),
    });

    expect(
      violations(
        { tasks: v.array(task) },
        {
          open: rowAction(ROW),
          drop: rowAction({ list: 'tasks', key: 'code', label: 'dropLabel' }),
        },
      ),
    ).toEqual([]);
  });

  /** Нарушения пары: `open` по форме, второе действие `drop` — `second`. */
  const pairWith = (
    second: ActionSpec,
    data: Record<string, v.GenericSchema> = tasks,
  ) => violations(data, { open: rowAction(ROW), drop: second });

  /** Одно нарушение — у второго действия пары, с узлом и словом `word`. */
  const onlyDrop = (found: readonly string[], word: string) => {
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(DROP);
    expect(found[0]).not.toContain(ACTION);
    expect(found[0]).toContain(word);
  };

  test('нарушение у второго действия пары: нет поля ключа', () => {
    onlyDrop(pairWith(rowAction({ ...ROW, key: 'missing' })), 'missing');
  });

  test('нарушение у второго действия пары: подпись не строка', () => {
    const task = v.object({
      uuid: described(v.string()),
      title: described(v.string()),
      count: described(v.number()),
    });

    onlyDrop(
      pairWith(rowAction({ ...ROW, label: 'count' }), {
        tasks: v.array(task),
      }),
      'count',
    );
  });

  test('нарушение у второго действия пары: line и chosen не той формы', () => {
    onlyDrop(pairWith(rowAction({ ...ROW, line: 'missing' })), 'line');
    onlyDrop(pairWith(rowAction({ ...ROW, chosen: 'title' })), 'chosen');
  });

  test('нарушение у второго действия пары: у входа два поля', () => {
    onlyDrop(
      pairWith(
        rowAction(
          ROW,
          v.object({
            taskId: described(v.string()),
            note: described(v.string()),
          }),
        ),
      ),
      'полей 2',
    );
  });

  test('нарушение у второго действия пары: основное действие экрана', () => {
    const found = new UiScene({
      screens: [
        UiScene.screen('a', {
          data: v.object(tasks),
          actions: { open: rowAction(ROW), drop: rowAction(ROW) },
          primary: 'drop',
        }),
      ],
    })
      .report()
      .rule(RULE);

    onlyDrop(found, 'основным');
  });
});
