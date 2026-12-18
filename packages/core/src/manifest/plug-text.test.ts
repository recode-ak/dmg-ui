import { describe, expect, test } from 'bun:test';
import { PlugText } from './plug-text';

// Ветка текста вклада (R-63): выбор шаблона по данным — `when` по наличию
// значения, `by` по значению; без совпадения и без `else` строки нет.

const KEEP = {
  when: 'keepAt',
  text: 'Всё ещё не занимается — {days} дн.',
  else: 'Не занимается {days} дн.',
};
const LAPSE = {
  by: 'lapse',
  cases: {
    warned: 'Предупреждение было {warnAt}',
    ahead: 'Предупредим {warnAt}',
  },
};

describe('PlugText.fill — строка и ветки', () => {
  test('строка — подстановки, как у DefText', () => {
    expect(PlugText.fill('{days} дн.', { days: 3 })).toBe('3 дн.');
  });

  test('when: значение есть — text, нет — else', () => {
    expect(PlugText.fill(KEEP, { keepAt: '1 дек', days: 7 })).toBe(
      'Всё ещё не занимается — 7 дн.',
    );
    expect(PlugText.fill(KEEP, { days: 5 })).toBe('Не занимается 5 дн.');
  });

  test('when: пустая строка, null и false — значения нет; 0 и объект — есть', () => {
    const line = { when: 'v', text: 'есть' };
    const of = (v: unknown) => PlugText.fill(line, { v });

    expect([of(''), of(null), of(false), of(undefined)]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect([of(0), of({ at: 1 }), of(true), of('x')]).toEqual([
      'есть',
      'есть',
      'есть',
      'есть',
    ]);
  });

  test('when без else и без значения — строки нет', () => {
    expect(PlugText.fill({ when: 'at', text: 'с {at}' }, {})).toBeUndefined();
  });

  test('by: шаблон по значению строки; нет совпадения и else — строки нет', () => {
    expect(PlugText.fill(LAPSE, { lapse: 'warned', warnAt: '3 дек' })).toBe(
      'Предупреждение было 3 дек',
    );
    expect(PlugText.fill(LAPSE, { lapse: 'gone' })).toBeUndefined();
    expect(PlugText.fill(LAPSE, {})).toBeUndefined();
  });

  test('by: логическое и число — ключ строкой; нет совпадения — else', () => {
    const line = {
      by: 'n',
      cases: { '1': 'одному', true: 'да' },
      else: 'многим',
    };

    expect(PlugText.fill(line, { n: 1 })).toBe('одному');
    expect(PlugText.fill(line, { n: true })).toBe('да');
    expect(PlugText.fill(line, { n: 4 })).toBe('многим');
  });

  test('путь выбора через точку', () => {
    expect(
      PlugText.fill({ when: 'keep.at', text: 'да' }, { keep: { at: 'x' } }),
    ).toBe('да');
  });
});

describe('PlugText.templates — все шаблоны строки для правил графа', () => {
  test('строка — она; when — text и else; by — случаи и else', () => {
    expect(PlugText.templates('a')).toEqual(['a']);
    expect(PlugText.templates(KEEP)).toEqual([KEEP.text, KEEP.else]);
    expect(PlugText.templates({ ...LAPSE, else: 'иначе' })).toEqual([
      LAPSE.cases.warned,
      LAPSE.cases.ahead,
      'иначе',
    ]);
  });
});
