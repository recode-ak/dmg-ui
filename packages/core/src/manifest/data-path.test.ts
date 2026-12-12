import { describe, expect, test } from 'bun:test';
import { DataPath } from './data-path';

// Путь через точку по данным экрана: значение поля, адрес ссылки (непустая
// строка) и строгий обход для строк действия строки.

const DATA = {
  title: 'Группа',
  group: { inviteUrl: 'https://example.org/join/zq', empty: '', none: null },
  items: [{ id: 'a' }],
};

describe('DataPath.value — значение по пути', () => {
  test.each([
    ['поле верхнего уровня', 'title', 'Группа'],
    ['вложенное поле', 'group.inviteUrl', 'https://example.org/join/zq'],
    ['элемент массива по номеру', 'items.0.id', 'a'],
    ['значение null — как есть', 'group.none', null],
  ] as const)('%s', (_, path, expected) => {
    expect(DataPath.value(DATA, path)).toEqual(expected);
  });

  test.each([
    ['нет поля', 'missing'],
    ['нет родителя', 'missing.url'],
    ['родитель null', 'group.none.url'],
    ['родитель — строка', 'title.length.x'],
  ] as const)('%s — undefined', (_, path) => {
    expect(DataPath.value(DATA, path)).toBeUndefined();
  });

  test('данные не объект — undefined', () => {
    expect(DataPath.value(undefined, 'a')).toBeUndefined();
    expect(DataPath.value(null, 'a')).toBeUndefined();
    expect(DataPath.value('строка', 'a')).toBeUndefined();
  });
});

describe('DataPath.url — адрес ссылки', () => {
  test('непустая строка по пути — адрес как есть', () => {
    expect(DataPath.url(DATA, 'group.inviteUrl')).toBe(
      'https://example.org/join/zq',
    );
  });

  test.each([
    ['нет поля', 'group.missing'],
    ['пустая строка', 'group.empty'],
    ['null', 'group.none'],
    ['не строка', 'items'],
    ['нет родителя', 'other.url'],
  ] as const)('%s — undefined', (_, path) => {
    expect(DataPath.url(DATA, path)).toBeUndefined();
  });
});

describe('DataPath.strict — родитель не объект — бросок', () => {
  const defect = () => new Error('данные не той формы');

  test('путь найден — значение; родителя нет — undefined', () => {
    expect(DataPath.strict(DATA, 'items', defect)).toBe(DATA.items);
    expect(DataPath.strict({}, 'group.items', defect)).toBeUndefined();
  });

  test.each([
    ['родитель null', { group: null }],
    ['родитель — строка', { group: 'строка' }],
  ] as const)('%s — бросок переданной ошибки', (_, data) => {
    expect(() => DataPath.strict(data, 'group.items', defect)).toThrow(
      'данные не той формы',
    );
  });
});
