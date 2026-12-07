import { describe, expect, test } from 'bun:test';
import type { ViewOption } from './view.types';
import { ViewRows } from './view-rows';

// Ряд вариантов экрана в представлении (D-UI-148): представление ставит
// однотипным вариантам один ключ ряда, беседа переносит его в сообщение.
// `join` ставит названные варианты подряд на место первого из них — ряд
// собирается только из соседей (`MessageRows`).

const OPTIONS: readonly ViewOption[] = [
  { kind: 'action', name: 'prev', label: '◀️ Пред.' },
  { kind: 'action', name: 'toLesson', label: '📖 К уроку' },
  { kind: 'action', name: 'next', label: 'След. ▶️' },
  { kind: 'disabled', name: 'begin', label: '🚫 Начать' },
  { kind: 'local', name: 'more', label: 'Ещё' },
  { kind: 'row', name: 'open', value: 'a', label: 'Строка' },
  { kind: 'back', label: 'Назад' },
];

const labels = (options: readonly ViewOption[]) =>
  options.map((option) => option.label);

const rowOf = (option: ViewOption | undefined) => option?.row;

// Строки действия `pick` вперемежку с другими вариантами (D-UI-129): ряд
// цифр вопроса с выбором. `other` — строки другого действия.
const pickRow = (value: string, label: string): ViewOption => ({
  kind: 'row',
  name: 'pick',
  value,
  label,
});

const PREV: ViewOption = {
  kind: 'action',
  name: 'prev',
  label: 'Назад к вопросу',
};
const SKIP: ViewOption = { kind: 'action', name: 'skip', label: 'Пропустить' };
const OTHER: ViewOption = {
  kind: 'row',
  name: 'other',
  value: 'x',
  label: 'Чужая',
};
const BACK: ViewOption = { kind: 'back', label: 'Назад' };

const WITH_ROWS: readonly ViewOption[] = [
  PREV,
  pickRow('a', '1'),
  SKIP,
  pickRow('b', '2'),
  OTHER,
  pickRow('c', '3'),
  BACK,
];

describe('ViewRows', () => {
  test('join: названные варианты — один ключ ряда, подряд на месте первого; остальные на местах', () => {
    const options = ViewRows.of(OPTIONS).join('nav', ['prev', 'next']).options;

    expect(labels(options)).toEqual([
      '◀️ Пред.',
      'След. ▶️',
      '📖 К уроку',
      '🚫 Начать',
      'Ещё',
      'Строка',
      'Назад',
    ]);
    expect(rowOf(options[0])).toBe('nav');
    expect(rowOf(options[1])).toBe('nav');
    expect(
      options.filter((option) => rowOf(option) !== undefined),
    ).toHaveLength(2);
  });

  test('join берёт действия, локальные и отключённые по имени; порядок — как в вариантах, а не в списке имён', () => {
    const options = ViewRows.of(OPTIONS).join('session', [
      'more',
      'begin',
      'toLesson',
    ]).options;

    expect(labels(options).slice(0, 4)).toEqual([
      '◀️ Пред.',
      '📖 К уроку',
      '🚫 Начать',
      'Ещё',
    ]);
    expect(options.slice(1, 4).map(rowOf)).toEqual([
      'session',
      'session',
      'session',
    ]);
  });

  test('имени нет в вариантах (действие скрыто) — без ошибки, ряд из оставшихся', () => {
    const options = ViewRows.of(OPTIONS).join('nav', [
      'prev',
      'missing',
    ]).options;

    expect(rowOf(options[0])).toBe('nav');
    expect(labels(options)).toEqual(labels(OPTIONS));
  });

  test('join по имени действия строки (D-UI-129), в том числе вместе с действием: все названные — один ключ, подряд на месте первой, порядок как в вариантах; значения и подписи прежние, остальные на местах', () => {
    const options = ViewRows.of(WITH_ROWS).join('digits', [
      'skip',
      'pick',
    ]).options;

    expect(options).toEqual([
      PREV,
      { ...pickRow('a', '1'), row: 'digits' },
      { ...SKIP, row: 'digits' },
      { ...pickRow('b', '2'), row: 'digits' },
      { ...pickRow('c', '3'), row: 'digits' },
      OTHER,
      BACK,
    ]);
  });

  test('несколько рядов — цепочкой; исходные варианты не меняются', () => {
    const options = ViewRows.of(OPTIONS)
      .join('nav', ['prev', 'next'])
      .join('tail', ['begin', 'more']).options;

    expect(options.map(rowOf)).toEqual([
      'nav',
      'nav',
      undefined,
      'tail',
      'tail',
      undefined,
      undefined,
    ]);
    expect(OPTIONS.every((option) => rowOf(option) === undefined)).toBe(true);
  });

  test('пустой ключ ряда — дефект представления, бросок', () => {
    expect(() => ViewRows.of(OPTIONS).join('', ['prev'])).toThrow('ключ ряда');
  });
});
