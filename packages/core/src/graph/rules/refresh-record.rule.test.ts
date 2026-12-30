import { describe, expect, test } from 'bun:test';
import {
  AggregateDef,
  AppDef,
  BaseEntityFields,
  EventDef,
  ModuleDef,
} from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing';
import { TaskEvents } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { RefreshSpec } from '../../manifest/screen-def';

type Refresh = readonly RefreshSpec[];

const params = v.strictObject({
  taskId: v.pipe(v.string(), v.description('Задача')),
});
const run = (refresh: Refresh) =>
  new UiScene({ screens: [UiScene.screen('a', { params, refresh })] })
    .report()
    .rule('UI-17');
const completed = TaskEvents.completed;
const EVENT = 'example/todo/task/completed';

describe('UI-17: запись refresh согласована с экраном и событием', () => {
  test('нарушение: ключ записи — не параметр экрана', () => {
    const [line, ...rest] = run([
      { event: completed, params: { x: 'taskId' } },
    ]);

    expect(rest).toEqual([]);
    expect(line).toStartWith('UI-17: ');
    expect(line).toContain('miniUi/todo/a');
    expect(line).toContain('ключ x не параметр экрана');
  });

  test('нарушение: значение params — не поле payload события', () => {
    const [line] = run([{ event: completed, params: { taskId: 'nope' } }]);

    expect(line).toContain(`поля nope нет в payload события ${EVENT}`);
  });

  test('нарушение: subject — не поле payload события', () => {
    const [line] = run([{ event: completed, subject: 'nope' }]);

    expect(line).toContain(`поля nope нет в payload события ${EVENT}`);
  });

  test('нарушение: запись без params, subject и any', () => {
    const [line] = run([{ event: completed }]);

    expect(line).toStartWith('UI-17: ');
    expect(line).toContain('запись без params, subject и any');
  });

  test('без нарушения: any — явное «всем»', () => {
    expect(run([{ event: completed, any: true }])).toEqual([]);
  });

  test('без нарушения: ключ — параметр экрана, значение и subject — в payload', () => {
    const record = { event: completed, params: { taskId: 'taskId' } };

    expect(run([{ ...record, subject: 'ownerId' }])).toEqual([]);
  });

  test('две записи на одно событие: нарушает только неверная', () => {
    const lines = run([
      { event: completed, any: true },
      { event: completed, subject: 'nope' },
    ]);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('поля nope нет в payload события');
  });
});

const item = v.object({ id: v.string() });

/** Поля событий всех видов: простые, составные и те, чей вид не выводится. */
const PartEvents = EventDef.define('vendor.part', {
  changed: {
    label: 'Деталь изменена',
    description: 'Поля всех видов.',
    payload: v.object({
      id: v.string(),
      owner: item,
      tags: v.array(v.string()),
      either: v.union([item, v.array(item)]),
      mixed: v.union([v.string(), item]),
      maybe: v.nullable(item),
      note: v.nullable(v.string()),
      any: v.unknown(),
    }),
  },
  moved: {
    label: 'Деталь перемещена',
    description: 'Payload из двух веток.',
    payload: v.variant('kind', [
      v.object({ kind: v.literal('a'), at: item, to: item }),
      v.object({ kind: v.literal('b'), at: v.string(), to: v.array(item) }),
    ]),
  },
});

const PartAppDef = AppDef.define({
  name: ExampleAppDef.name,
  label: ExampleAppDef.label,
  description: ExampleAppDef.description,
  modules: [
    ...ExampleAppDef.modules,
    ModuleDef.define({
      name: 'vendor',
      label: 'Поставщик',
      description: 'Модуль с деталями.',
      external: true,
      dependsOn: [],
      aggregates: [
        AggregateDef.define({
          name: 'part',
          label: 'Деталь',
          description: 'Агрегат с событиями.',
          state: v.object({ ...BaseEntityFields }),
          events: PartEvents,
          errors: {},
        }),
      ],
      useCases: [],
      reactions: [],
      jobs: [],
    }),
  ],
});

const CHANGED = 'example/vendor/part/changed';
const COMPOUND =
  'объект или массив: значения сравниваются через === и не совпадут';

describe('UI-17: сравниваются только простые значения', () => {
  const screenParams = v.strictObject({
    id: v.string(),
    filter: item,
    ids: v.array(v.string()),
    open: v.unknown(),
  });
  const onScreen = (refresh: Refresh) =>
    new UiScene({
      app: PartAppDef,
      screens: [UiScene.screen('a', { params: screenParams, refresh })],
    })
      .report()
      .rule('UI-17');
  const changed = PartEvents.changed;

  test.each(['owner', 'tags', 'either'])(
    'нарушение: поле payload %s',
    (field) => {
      expect(onScreen([{ event: changed, params: { id: field } }])).toEqual([
        `UI-17: экран miniUi/todo/a: запись refresh события ${CHANGED}: поле ${field} события — ${COMPOUND}`,
      ]);
    },
  );

  test.each(['filter', 'ids'])('нарушение: параметр экрана %s', (key) => {
    expect(onScreen([{ event: changed, params: { [key]: 'id' } }])).toEqual([
      `UI-17: экран miniUi/todo/a: запись refresh события ${CHANGED}: ключ ${key} — ${COMPOUND}`,
    ]);
  });

  test('нарушение: subject — объект', () => {
    expect(onScreen([{ event: changed, subject: 'owner' }])).toEqual([
      expect.stringContaining(`поле owner события — ${COMPOUND}`),
    ]);
  });

  test.each(['mixed', 'maybe', 'note', 'any'])(
    'без нарушения: вид поля %s не выводится или простой',
    (field) => {
      expect(onScreen([{ event: changed, params: { id: field } }])).toEqual([]);
    },
  );

  test('без нарушения: вид параметра не выводится', () => {
    expect(onScreen([{ event: changed, params: { open: 'id' } }])).toEqual([]);
  });

  test('payload из веток: составное во всех — нарушение, не во всех — молчит', () => {
    const moved = PartEvents.moved;

    expect(onScreen([{ event: moved, params: { id: 'at' } }])).toEqual([]);
    expect(onScreen([{ event: moved, params: { id: 'to' } }])).toEqual([
      expect.stringContaining(`поле to события — ${COMPOUND}`),
    ]);
  });
});

describe('UI-17: запись refresh вклада — по полям given места', () => {
  const socket = UiScene.socket({
    given: v.object({ owner: v.string(), pick: item }),
  });
  const onPlug = (refresh: Refresh) =>
    new UiScene({
      app: PartAppDef,
      screens: [UiScene.screen('a')],
      sockets: [socket],
      plugs: [UiScene.plug(socket, { refresh })],
    })
      .report()
      .rule('UI-17');
  const changed = PartEvents.changed;
  const head = `UI-17: вклад miniUi/todo/probe: запись refresh события ${CHANGED}: `;

  test('без нарушения: ключ — поле given, значение и subject — в payload', () => {
    expect(
      onPlug([{ event: changed, params: { owner: 'id' }, subject: 'note' }]),
    ).toEqual([]);
  });

  test.each([
    [{ x: 'id' }, 'ключ x не поле given места'],
    [{ owner: 'nope' }, `поля nope нет в payload события ${CHANGED}`],
    [{ pick: 'id' }, `ключ pick — ${COMPOUND}`],
    [{ owner: 'tags' }, `поле tags события — ${COMPOUND}`],
  ])('нарушение: params %o', (params, text) => {
    expect(onPlug([{ event: changed, params }])).toEqual([`${head}${text}`]);
  });

  test('нарушение: запись без params, subject и any', () => {
    expect(onPlug([{ event: changed }])).toEqual([
      `${head}запись без params, subject и any`,
    ]);
  });
});
