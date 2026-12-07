import { describe, expect, test } from 'bun:test';
import { mermaidId, mermaidLabel } from './mermaid-text';

describe('mermaidId: id узла диаграммы', () => {
  test('id начинается с n_, косая черта кодируется как _2f', () => {
    expect(mermaidId('exampleUi/todo/taskList')).toBe(
      'n_exampleUi_2ftodo_2ftaskList',
    );
  });

  test('дефис, точка и подчёркивание кодируются кодом в шестнадцатеричной записи', () => {
    expect(mermaidId('a-b')).toBe('n_a_2db');
    expect(mermaidId('a.b')).toBe('n_a_2eb');
    expect(mermaidId('a_b')).toBe('n_a_5fb');
  });

  test('кодирование инъективно: похожие id дают разные id узлов', () => {
    const ids = ['a-b', 'a_b', 'a.b', 'a_2eb', 'a/b', 'a_2fb'];

    const encoded = ids.map((id) => mermaidId(id));

    expect(new Set(encoded).size).toBe(ids.length);
  });

  test('разные id дают разные id узлов и на границе двух и шести знаков', () => {
    expect(mermaidId('a/b')).not.toBe(mermaidId('a˻'));
    expect(mermaidId('a\u0010' + '0')).not.toBe(mermaidId('aĀ'));
    expect(mermaidId('a😀')).toBe('n_a_u01f600');
  });

  test('id не совпадает со словом Mermaid', () => {
    expect(mermaidId('end')).toBe('n_end');
  });
});

describe('mermaidLabel: подпись узла и ребра', () => {
  test.each([
    ['#', '#35;'],
    ['"', '#quot;'],
    ['&', '#amp;'],
    ['<', '#lt;'],
    ['>', '#gt;'],
    ['|', '#124;'],
    ['`', '#96;'],
  ])('символ %s заменяется на %s', (symbol, escaped) => {
    expect(mermaidLabel(`a${symbol}b`)).toBe(`a${escaped}b`);
  });

  test('перевод строки и возврат каретки — пробел', () => {
    expect(mermaidLabel('a\nb\r\nc')).toBe('a b  c');
  });

  test('один проход: результат замены повторно не экранируется', () => {
    expect(mermaidLabel('&#')).toBe('#amp;#35;');
  });

  test('эмодзи и кириллица остаются как есть', () => {
    expect(mermaidLabel('📚 Мой курс — ёж')).toBe('📚 Мой курс — ёж');
  });
});
