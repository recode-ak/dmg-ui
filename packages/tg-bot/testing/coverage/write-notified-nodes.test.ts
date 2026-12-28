import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TraceJson } from 'dmg-core';
import { useTempDir } from 'dmg-core/testing';
import type { UiRecord } from 'dmg-ui';
import { stubWorld } from '../world/telegram-world.fixture';
import { NOTIFIED_DIR_ENV } from './notification-coverage.const';
import { writeNotifiedNodes } from './write-notified-nodes';

// Запись доставленных узлов миром (D-UI-212): файл на мир в каталоге из
// переменной окружения; переменной нет — ничего.

const tmp = useTempDir('dmg-ui-notified-');

const TRACE: TraceJson = {
  cause: { kind: 'event', eventId: 'e-1' },
  correlationId: 'r-1',
};

/** Записи наблюдателя: два доставленных (одно дважды, одно — место), недошедшие и «не нужно» человеку и месту, открытие экрана. */
const RECORDS: readonly UiRecord[] = [
  {
    kind: 'notified',
    node: 'app/m/b',
    trace: TRACE,
    recipient: 'u',
    eventId: 'e-1',
  },
  {
    kind: 'notified',
    node: 'app/m/a',
    trace: TRACE,
    to: 'place',
    eventId: 'e-2',
  },
  {
    kind: 'notified',
    node: 'app/m/b',
    trace: TRACE,
    recipient: 'u',
    eventId: 'e-3',
  },
  {
    kind: 'undelivered',
    node: 'app/m/c',
    trace: TRACE,
    recipient: 'u',
    eventId: 'e-4',
    repeat: false,
  },
  {
    kind: 'undelivered',
    node: 'app/m/d',
    trace: TRACE,
    to: 'place',
    eventId: 'e-5',
    repeat: false,
  },
  {
    kind: 'skipped',
    node: 'app/m/e',
    trace: TRACE,
    recipient: 'u',
    eventId: 'e-6',
  },
  {
    kind: 'skipped',
    node: 'app/m/f',
    trace: TRACE,
    to: 'place',
    eventId: 'e-7',
  },
  { kind: 'opened', node: 'app/m/screen', trace: TRACE, revision: 1 },
];

/** Содержимое файлов каталога по порядку имён. */
const files = (dir: string): unknown[] =>
  readdirSync(dir)
    .sort()
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')));

describe('writeNotifiedNodes — запись доставленных узлов', () => {
  test('уборка мира с переменной окружения — файл в каталоге: id узлов записей notified, без повторов, по порядку; недошедшее и «не нужно» не в счёт', async () => {
    const dir = join(tmp().path, 'вложенный');
    const before = process.env[NOTIFIED_DIR_ENV];
    process.env[NOTIFIED_DIR_ENV] = dir;
    try {
      const { world } = await stubWorld();
      for (const record of RECORDS) world.observer.record(record);
      await world.cleanup();
    } finally {
      if (before === undefined) delete process.env[NOTIFIED_DIR_ENV];
      else process.env[NOTIFIED_DIR_ENV] = before;
    }

    expect(readdirSync(dir)).toEqual([expect.stringMatching(/\.json$/)]);
    expect(files(dir)).toEqual([['app/m/a', 'app/m/b']]);
  });

  test('два мира — два файла: воркеры и миры не перезаписывают друг друга', () => {
    const env = { [NOTIFIED_DIR_ENV]: tmp().path };

    writeNotifiedNodes(RECORDS, env);
    writeNotifiedNodes([], env);

    expect(files(tmp().path)).toContainEqual(['app/m/a', 'app/m/b']);
    expect(files(tmp().path)).toContainEqual([]);
  });

  test.each([
    ['нет', {}],
    ['пустая', { [NOTIFIED_DIR_ENV]: '' }],
  ])('переменной %s — ничего не пишется', (_, env) => {
    const dir = join(tmp().path, 'не создан');

    writeNotifiedNodes(RECORDS, { ...env, OTHER: dir });

    expect(existsSync(dir)).toBe(false);
    expect(readdirSync(tmp().path)).toEqual([]);
  });
});
