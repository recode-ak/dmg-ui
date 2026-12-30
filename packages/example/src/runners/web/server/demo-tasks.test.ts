import { describe, expect, test } from 'bun:test';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { DemoTasks } from './demo-tasks';

// Учебные задачи пустого каталога: состав и даты эскиза; каталог, где задачи
// уже есть, не меняется.

const tmp = useTempDir('example-web-demo-');
const NOW = Date.parse('2026-12-29T12:00:00.000Z');
const DAY_MS = 86_400_000;

type Row = {
  readonly ownerId: string;
  readonly title: string;
  readonly createdAt: number;
  readonly completedAt?: number;
  readonly assignment?: { readonly assigneeId: string };
};

const seed = () =>
  DemoTasks.seed({
    dataDir: tmp().path,
    now: () => NOW,
    logger: new MemoryLogger(),
  });

const person = (uuid: string | undefined) =>
  EXAMPLE_PEOPLE.find((found) => found.uuid === uuid)?.key;

/** Сколько дней назад. */
const ago = (at: number) => (NOW - at) / DAY_MS;

describe('DemoTasks', () => {
  test('пустой каталог — задачи Анны и Бориса с датами прошедших дней', async () => {
    await seed();

    const rows: Row[] = await Bun.file(tmp().file('tasks.json')).json();
    const told = rows
      .toSorted((a, b) => a.createdAt - b.createdAt)
      .map((row) => [
        person(row.ownerId),
        row.title,
        ago(row.createdAt),
        row.completedAt === undefined ? 'открыта' : ago(row.completedAt),
        person(row.assignment?.assigneeId) ?? '',
      ]);
    expect(told).toEqual([
      ['anna', 'Отвезти куртку в химчистку', 14, 11, ''],
      ['anna', 'Продлить страховку', 12, 9, ''],
      ['boris', 'Заплатить за квартиру', 8, 6, ''],
      ['anna', 'Записаться к врачу', 7, 'открыта', ''],
      ['anna', 'Купить подарок маме', 6, 5, ''],
      ['boris', 'Вызвать сантехника на кухню', 4, 'открыта', ''],
      ['anna', 'Забрать посылку на почте', 3, 'открыта', 'boris'],
      ['anna', 'Оплатить интернет', 2.5, 2, ''],
      ['boris', 'Купить корм коту', 2, 'открыта', ''],
      ['boris', 'Полить цветы', 1, 'открыта', ''],
    ]);
  });

  test('каталог с задачами — ничего не добавлено и не переписано', async () => {
    await Bun.write(tmp().file('tasks.json'), '[]');

    await seed();

    expect(await Bun.file(tmp().file('tasks.json')).text()).toBe('[]');
    expect(await Bun.file(tmp().file('oplog')).exists()).toBe(false);
  });
});
