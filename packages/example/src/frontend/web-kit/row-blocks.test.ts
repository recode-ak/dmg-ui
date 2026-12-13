import { describe, expect, test } from 'bun:test';
import type { PageRowBlock, PageRowButton } from 'dmg-ui/web-ui';
import { RowBlocks } from './row-blocks';

// Блок строк на странице — общий кирпич примера: строки, кнопки, отключённые
// с причиной; действия-жесты примера в кнопки не идут.

const button = (
  action: string,
  label: string,
  taskId: string,
  rest: Partial<PageRowButton> = {},
): PageRowButton => ({
  action,
  label,
  input: { taskId },
  available: true,
  ...rest,
});

const PAIR: PageRowBlock = {
  list: 'tasks',
  rows: [
    [button('open', 'Хлеб', 'a'), button('complete', '✅ Выполнить', 'a')],
    [button('open', 'Молоко', 'b'), button('complete', '✅ Выполнить', 'b')],
  ],
};

describe('RowBlocks — блок строк из модели формы пакета', () => {
  test('строки по порядку, у строки кнопки в порядке набора: подпись, ключ строки (значение входа строкой), вход, enabled', () => {
    expect(RowBlocks.of([PAIR], [])).toStrictEqual([
      {
        list: 'tasks',
        rows: [
          [
            {
              action: 'open',
              label: 'Хлеб',
              key: 'a',
              input: { taskId: 'a' },
              enabled: true,
            },
            {
              action: 'complete',
              label: '✅ Выполнить',
              key: 'a',
              input: { taskId: 'a' },
              enabled: true,
            },
          ],
          [
            {
              action: 'open',
              label: 'Молоко',
              key: 'b',
              input: { taskId: 'b' },
              enabled: true,
            },
            {
              action: 'complete',
              label: '✅ Выполнить',
              key: 'b',
              input: { taskId: 'b' },
              enabled: true,
            },
          ],
        ],
      },
    ]);
  });

  test('действие-жест в кнопки не идёт; блок, где остались только жесты, не идёт', () => {
    const single: PageRowBlock = {
      list: 'notes',
      rows: [[button('open', 'Заметка', 'n')]],
    };

    const blocks = RowBlocks.of([PAIR, single], ['open']);

    expect(blocks.map((block) => block.list)).toEqual(['tasks']);
    expect(
      blocks[0]?.rows.map((row) => row.map((each) => each.action)),
    ).toEqual([['complete'], ['complete']]);
  });

  test('отключённое видом — enabled false и причина; приглушённое без причины — enabled false, ключа reason нет', () => {
    const block: PageRowBlock = {
      list: 'tasks',
      rows: [
        [
          button('open', 'Хлеб', 'a', { available: false }),
          button('complete', '✅ Выполнить', 'a', {
            available: false,
            reason: 'Задач нет',
          }),
        ],
      ],
    };

    const [open, complete] = RowBlocks.of([block], [])[0]?.rows[0] ?? [];

    expect(open?.enabled).toBe(false);
    expect(open).not.toHaveProperty('reason');
    expect(complete).toMatchObject({ enabled: false, reason: 'Задач нет' });
  });

  test('подтверждение в кнопку не идёт: его спрашивает ядро исходом confirm', () => {
    const block: PageRowBlock = {
      list: 'tasks',
      rows: [
        [
          button('complete', '✅ Выполнить', 'a', {
            confirm: { label: 'Выполнить?', description: 'Без возврата.' },
          }),
        ],
      ],
    };

    expect(RowBlocks.of([block], [])[0]?.rows[0]?.[0]).not.toHaveProperty(
      'confirm',
    );
  });
});

test('RowBlocks.button: ключ строки — значение единственного поля входа строкой (число тоже)', () => {
  expect(
    RowBlocks.button({
      action: 'pick',
      label: 'Три',
      input: { n: 3 },
      available: true,
    }).key,
  ).toBe('3');
});
