import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  ErrorDef,
  ok,
  SystemCaller,
  Trace,
  UseCaseDef,
} from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { MemoryLogger } from 'dmg-core/testing';
import {
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  ListTasksUcDef,
  TaskEvents,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { StubTransport } from '../../testing/ui-server.fixture';
import type {
  AnyNotificationDef,
  NotificationSpec,
} from '../manifest/notification-def';
import { ModuleApiDispatch } from './module-api-dispatch';
import { RecipientList } from './recipient-list';

// Места уведомления (D-UI-143): `RecipientList.placesOf` читает выход query UC,
// вызванного системой от приложения UI: строки `{ community, topic }` (объект
// или элементы массива). Строка без непустой строки в `community` или `topic`
// пропускается — без темы запись ушла бы в общую ленту; пары без повторов;
// не больше `MAX_PLACES` (16), лишние отброшены с `warn` без значений. Отказ
// query — `err` (как `of` у людей). Нужен только `logger` и `source` сверх
// `set` и `dispatch`: новых обязательных полей у `RecipientListSpec` нет.

const NODE = 'miniUi/todo/placeNote';
const SOURCE = 'ui:miniConsole';
const MAX_PLACES = 16;
const TASK = 'task-1';
const payload = { taskId: TASK, ownerId: 'owner-1', assigneeId: 'a-1' };
const trace = Trace.fromEvent({ eventId: 'e-1', correlationId: 'r-1' });

/** Уведомление в место: query `getTask` отдаёт строки `{ community, topic }`. */
const placeNote = (over: Partial<NotificationSpec> = {}) =>
  UiScene.notification('placeNote', {
    event: TaskEvents.assigned,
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

const setup = (answer: unknown, def: AnyNotificationDef = placeNote()) => {
  const scene = new UiScene({ screens: [], notifications: [def] });
  const logger = new MemoryLogger();
  const transport = new StubTransport().answer(
    'getTask',
    answer as ReturnType<typeof ok>,
  );
  const list = new RecipientList({
    set: scene.set,
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, transport, logger),
    ]),
    logger,
    source: SOURCE,
  });
  return { list, transport, logger, def, scene };
};

const placesOf = async (rows: unknown) => {
  const { list, def, transport, logger } = setup(ok(rows));
  const result = await list.placesOf(def, payload, trace);
  return { result, transport, logger };
};

describe('RecipientList.placesOf — места из выхода query', () => {
  test('объект выхода — одно место; query вызвана системой от приложения UI со входом из payload', async () => {
    const { result, transport } = await placesOf({
      community: 'students',
      topic: 't-1',
    });

    expect(result).toEqual(ok([{ community: 'students', topic: 't-1' }]));
    const [query] = transport.sent;
    expect(query?.command.uc).toBe('getTask');
    expect(query?.command.input).toEqual({ taskId: TASK });
    expect(query?.caller).toBeInstanceOf(SystemCaller);
    expect(query?.caller).toMatchObject({ from: { kind: 'app' } });
  });

  test('массив строк — места по порядку; лишние поля строки не попадают в место', async () => {
    const { result } = await placesOf([
      { community: 'students', topic: 't-1', extra: 'x' },
      { community: 'students', topic: 't-2' },
      { community: 'mentors', topic: 't-1' },
    ]);

    expect(result).toEqual(
      ok([
        { community: 'students', topic: 't-1' },
        { community: 'students', topic: 't-2' },
        { community: 'mentors', topic: 't-1' },
      ]),
    );
  });

  test('пустой массив — мест нет (поток без темы), не отказ', async () => {
    const { result } = await placesOf([]);

    expect(result).toEqual(ok([]));
  });

  test.each([
    ['пустой topic', { community: 'students', topic: '' }],
    [
      'нет topic (иначе запись ушла бы в общую ленту)',
      { community: 'students' },
    ],
    ['пустой community', { community: '', topic: 't-1' }],
    ['нет community', { topic: 't-1' }],
    ['topic — число', { community: 'students', topic: 7 }],
    ['community — null', { community: null, topic: 't-1' }],
    ['строка — не объект', 'students'],
    ['строка — null', null],
  ])(
    'строка без пары непустых строк пропущена: %s; остальные остаются',
    async (_, bad) => {
      const { result } = await placesOf([
        bad,
        { community: 'students', topic: 't-9' },
      ]);

      expect(result).toEqual(ok([{ community: 'students', topic: 't-9' }]));
    },
  );

  test('пары без повторов: та же пара — одно место; то же сообщество с другой темой и та же тема в другом сообществе — разные', async () => {
    const { result } = await placesOf([
      { community: 'students', topic: 't-1' },
      { community: 'students', topic: 't-1' },
      { community: 'students', topic: 't-2' },
      { community: 'mentors', topic: 't-1' },
    ]);

    expect(result).toEqual(
      ok([
        { community: 'students', topic: 't-1' },
        { community: 'students', topic: 't-2' },
        { community: 'mentors', topic: 't-1' },
      ]),
    );
  });

  test('ровно MAX_PLACES разных мест — все на месте, записей лога нет', async () => {
    const rows = Array.from({ length: MAX_PLACES }, (_, i) => ({
      community: 'students',
      topic: `t-${i}`,
    }));

    const { result, logger } = await placesOf(rows);

    expect(result).toEqual(ok(rows));
    expect(logger.records).toEqual([]);
  });

  test('больше MAX_PLACES — первые 16, лишние отброшены, одна запись warn с узлом без значений мест', async () => {
    const rows = Array.from({ length: MAX_PLACES + 4 }, (_, i) => ({
      community: 'students',
      topic: `secret-topic-${i}`,
    }));

    const { result, logger } = await placesOf(rows);

    expect(result).toEqual(ok(rows.slice(0, MAX_PLACES)));
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'warn',
      source: SOURCE,
      meta: { notification: NODE },
    });
    const json = JSON.stringify(logger.records);
    expect(json).not.toContain('secret-topic');
    expect(json).not.toContain('students');
  });

  test('повторы и пропущенные строки в предел не считаются', async () => {
    const rows = [
      ...Array.from({ length: MAX_PLACES }, (_, i) => ({
        community: 'students',
        topic: `t-${i}`,
      })),
      { community: 'students', topic: 't-0' },
      { community: 'students', topic: '' },
    ];

    const { result, logger } = await placesOf(rows);

    expect(result.ok && result.value).toHaveLength(MAX_PLACES);
    expect(logger.records).toEqual([]);
  });

  test('отказ query — err с кодом, мест нет', async () => {
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'canManage',
      denyMessage: 'нет человека',
    });
    const { list, def } = setup({
      ok: false,
      error: ErrorDef.serialize(denied),
    });

    const result = await list.placesOf(def, payload, trace);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.code).toBe('ACCESS_DENIED');
  });
});

describe('RecipientList — UC мест вне приложения', () => {
  test('UC мест не из модулей приложения — бросок конструктора с именами UC и уведомления', () => {
    const stray = UseCaseDef.define({
      name: 'strayQuery',
      label: 'Чужой UC',
      description: 'UC, которого нет ни в одном модуле приложения.',
      type: 'query',
      aggregate: ListTasksUcDef.aggregate,
      callers: ['system'],
      policy: ListTasksUcDef.policy,
      input: v.object({}),
      output: v.object({}),
      errors: [],
    });
    const def = placeNote({
      recipients: {
        from: 'place',
        uc: stray,
        input: {},
        place: { community: 'community', topic: 'topic' },
      },
    });

    expect(() => setup(ok([]), def)).toThrow(
      /RecipientList.*strayQuery.*placeNote.*вне приложения/,
    );
  });
});
