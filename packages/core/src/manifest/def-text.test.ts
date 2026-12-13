import { describe, expect, test } from 'bun:test';
import { DefText } from './def-text';

// Подстановки `{путь}` в Def-тексте: путь через точку по данным, шаг —
// `[A-Za-z0-9_]`; прочие фигурные скобки — текст.

const DATA = {
  name: 'Айгерим',
  count: 3,
  group: { title: 'Девятый «А»', none: null, flag: true },
  items: [{ id: 'a' }],
};

describe('DefText.slots — пути подстановок', () => {
  test.each([
    ['без подстановок', 'Готово.', []],
    ['одна', 'Принято: {name}.', ['name']],
    ['вложенный путь', 'Класс {group.title}', ['group.title']],
    ['по порядку, без повторов', '{b} и {a}, снова {b}', ['b', 'a']],
    ['номер элемента массива', '{items.0.id}', ['items.0.id']],
  ] as const)('%s', (_, text, expected) => {
    expect(DefText.slots(text)).toEqual(expected);
  });

  test.each([
    ['пустые скобки', 'а {} б'],
    ['пробел внутри', '{ name }'],
    ['пустой шаг', '{a..b}'],
    ['точка в начале', '{.a}'],
    ['точка в конце', '{a.}'],
    ['дефис', '{first-name}'],
    ['кириллица', '{имя}'],
    ['незакрытая', '{name'],
  ] as const)('не подстановка: %s', (_, text) => {
    expect(DefText.slots(text)).toEqual([]);
  });
});

describe('DefText.fill — текст с данными', () => {
  test.each([
    ['строка как есть', 'Принято: {name}.', 'Принято: Айгерим.'],
    ['число — String', 'Задач: {count}', 'Задач: 3'],
    ['вложенное поле', 'Класс {group.title}', 'Класс Девятый «А»'],
    ['элемент массива', 'Строка {items.0.id}', 'Строка a'],
    ['повтор подстановки', '{name}, {name}', 'Айгерим, Айгерим'],
    ['null — пусто', '[{group.none}]', '[]'],
    ['логическое — пусто', '[{group.flag}]', '[]'],
    ['объект — пусто', '[{group}]', '[]'],
    ['нет поля — пусто', '[{missing.at}]', '[]'],
    ['родитель — строка, не обход', '[{name.length}]', '[]'],
    ['прочие скобки — текст', '{ name } и {}', '{ name } и {}'],
    ['без подстановок — как есть', 'Готово.', 'Готово.'],
  ] as const)('%s', (_, text, expected) => {
    expect(DefText.fill(text, DATA)).toBe(expected);
  });

  test('данных нет — подстановки пусты', () => {
    expect(DefText.fill('Принято: {name}.', undefined)).toBe('Принято: .');
  });

  test('подстановка не раскрывается повторно: значение со скобками — как есть', () => {
    expect(DefText.fill('{a}', { a: '{b}', b: 'нет' })).toBe('{b}');
  });
});
