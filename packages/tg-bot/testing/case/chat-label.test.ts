import { describe, expect, test } from 'bun:test';
import { ChatLabel } from './chat-label';

// Подпись сверки мира и панели (D-UI-210, D-UI-214): эмодзи снимаются с обеих
// сторон; подпись только из эмодзи сравнивается точно.

describe('ChatLabel', () => {
  test.each([
    ['Хлеб', '✅ Хлеб'],
    ['✅ Хлеб', 'Хлеб'],
    ['🚫  Хлеб', 'Хлеб'],
    ['👍', '👍'],
  ])('«%s» и «%s» — одна подпись', (a, b) => {
    expect(ChatLabel.same(a, b)).toBe(true);
  });

  test.each([
    ['👍', '👎'],
    ['👎', '👍'],
    ['👍', ''],
    ['', '👍'],
    ['👍', '👍 '],
  ])('«%s» и «%s» — только эмодзи хоть с одной стороны: разные', (a, b) => {
    expect(ChatLabel.same(a, b)).toBe(false);
  });

  test('разные слова — разные подписи; пробелы сжаты, не сняты', () => {
    expect(ChatLabel.same('Хлеб', 'Молоко')).toBe(false);
    expect(ChatLabel.same('Хлеб и молоко', 'Хлебимолоко')).toBe(false);
    expect(ChatLabel.plain(' ✅ Хлеб\n и  молоко ')).toBe('Хлеб и молоко');
  });
});
