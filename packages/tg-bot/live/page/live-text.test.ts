import { describe, expect, test } from 'bun:test';
import { LiveText } from './live-text';

// Тексты сверки панели (D-UI-214): эмодзи и пробелы — на обеих сторонах,
// пометка адресата dev-режима — первая строка до `\n`.

const MARK = '→ {name}\n';

describe('LiveText — сверка без эмодзи', () => {
  test('пробелы сжаты до одного, не убраны', () => {
    expect(LiveText.same('Хлеб  и\nмолоко', 'Хлеб и молоко')).toBe(true);
    expect(LiveText.has('Хлеб и молоко', 'Хлебимолоко')).toBe(false);
  });

  test('эмодзи сняты с обеих сторон: и на экране, и во фрагменте кейса', () => {
    expect(LiveText.has('Задача ✅ готова', 'Задача готова')).toBe(true);
    expect(LiveText.has('Задача готова', 'Задача ✅ готова')).toBe(true);
  });
});

describe('LiveText — пометка адресата', () => {
  test.each([
    ['→ Анна\nМеню', { to: 'Анна', body: 'Меню' }],
    ['→ Я\nМеню\nХлеб', { to: 'Я', body: 'Меню\nХлеб' }],
    ['→ \nМеню', { to: undefined, body: '→ \nМеню' }],
    ['→ Анна', { to: undefined, body: '→ Анна' }],
    ['Меню\nХлеб', { to: undefined, body: 'Меню\nХлеб' }],
  ])('%p', (text, expected) => {
    expect(LiveText.addressed(text, MARK)).toEqual(expected);
  });
});
