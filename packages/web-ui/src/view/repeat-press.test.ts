import { describe, expect, it } from 'bun:test';
import { type PressFacts, RepeatPress } from './repeat-press';

describe('RepeatPress.extra — лишнее нажатие', () => {
  it.each([
    // Клавиатура и `.click()` из кода: счёта щелчков нет.
    [0, false],
    [1, false],
    [2, true],
    [3, true],
  ])('щелчок с detail %d — лишний: %p', (detail, extra) => {
    expect(RepeatPress.extra({ kind: 'click', detail })).toBe(extra);
  });

  it.each<[string, boolean, boolean]>([
    ['Enter', true, true],
    // Два отдельных Enter — два намеренных нажатия.
    ['Enter', false, false],
    // Зажатый пробел сам шлёт один `click`.
    [' ', true, false],
    [' ', false, false],
  ])('клавиша «%s», повтор %p — лишнее: %p', (key, repeat, extra) => {
    const press: PressFacts = { kind: 'key', key, repeat };

    expect(RepeatPress.extra(press)).toBe(extra);
  });
});
