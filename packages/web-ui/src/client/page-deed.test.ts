import { describe, expect, test } from 'bun:test';
import type { InstanceView } from 'dmg-ui';
import { deedOf } from './page-deed';

// Имя дела «кнопка — строка», взятое из показанного вида в миг нажатия.

/** Действие строки: строки — по месту в списке, значения — ключи `k1`, `k2`… */
const rows = (name: string, labels: readonly string[]) => ({
  name,
  availability: { kind: 'available' },
  rows: labels.map((label, index) => ({ value: `k${index + 1}`, label })),
});

const view = (...actions: object[]) =>
  ({ screen: 'tasks', actions }) as unknown as InstanceView;

const DEFS = {
  open: { label: 'Открыть задачу', row: { list: 'tasks' } },
  complete: { label: 'Выполнить', row: { list: 'tasks' } },
  several: { label: 'Выполнить выбранные' },
  create: { label: 'Создать задачу' },
} as unknown as Parameters<typeof deedOf>[1];

/** «Открыть задачу» называет строку, «Выполнить» — одной подписью на всех. */
const TASKS = view(
  rows('open', ['Купить молоко', 'Позвонить маме']),
  rows('complete', ['Выполнить', 'Выполнить']),
);

const named = (label: string, action = 'open') =>
  deedOf(view(rows(action, [label, 'Другая'])), DEFS, action, {
    taskId: 'k1',
  });

describe('deedOf — имя дела', () => {
  test('действие строки со своей подписью строки', () => {
    expect(deedOf(TASKS, DEFS, 'open', { taskId: 'k2' })).toBe(
      'Открыть задачу — Позвонить маме',
    );
  });

  test('своя подпись равна подписи действия — берётся соседнего того же списка', () => {
    expect(deedOf(TASKS, DEFS, 'complete', { taskId: 'k1' })).toBe(
      'Выполнить — Купить молоко',
    );
  });

  test('одинаковые у всех строк подписи строку не различают', () => {
    const same = view(
      rows('complete', ['Готово', 'Готово']),
      rows('open', ['Молоко', 'Мама']),
    );
    expect(deedOf(same, DEFS, 'complete', { taskId: 'k2' })).toBe(
      'Выполнить — Мама',
    );
    expect(
      deedOf(view(rows('complete', ['Готово', 'Готово'])), DEFS, 'complete', {
        taskId: 'k2',
      }),
    ).toBe('Выполнить');
  });

  test('пустая подпись строки не различает', () => {
    expect(named('  ')).toBe('Открыть задачу');
  });

  test('единственная строка: своя подпись годится, подпись действия — нет', () => {
    const one = view(rows('complete', ['Молоко']));
    expect(deedOf(one, DEFS, 'complete', { taskId: 'k1' })).toBe(
      'Выполнить — Молоко',
    );
    const own = view(rows('complete', ['Выполнить']));
    expect(deedOf(own, DEFS, 'complete', { taskId: 'k1' })).toBe('Выполнить');
  });

  test('кнопка без строки — подпись действия: карточка, «Выполнить выбранные»', () => {
    const card = view({
      name: 'complete',
      availability: { kind: 'available' },
    });
    expect(deedOf(card, DEFS, 'complete', {})).toBe('Выполнить');
    expect(deedOf(TASKS, DEFS, 'several', undefined)).toBe(
      'Выполнить выбранные',
    );
  });

  test('набранное в форме в имя не попадает — и когда совпало с подписью', () => {
    const typed = { title: 'Купить молоко' };
    expect(deedOf(TASKS, DEFS, 'create', typed)).toBe('Создать задачу');
    // Значение входа только сравнивается с ключами строк.
    expect(deedOf(TASKS, DEFS, 'open', { taskId: 'тайна' })).toBe(
      'Открыть задачу',
    );
    expect(deedOf(TASKS, DEFS, 'open', { a: 'k1', secret: 'тайна' })).toBe(
      'Открыть задачу',
    );
  });

  test('длиннее 60 знаков обрезано с «…», ровно 60 — целиком', () => {
    const sixty = 'а'.repeat(60);
    expect(named(sixty)).toBe(`Открыть задачу — ${sixty}`);
    expect(named(`${sixty}б`)).toBe(`Открыть задачу — ${'а'.repeat(59)}…`);
  });

  test('знак вне BMP не режется пополам', () => {
    expect(named('🥛'.repeat(61))).toBe(`Открыть задачу — ${'🥛'.repeat(59)}…`);
  });

  test('пробелы и переносы сжаты', () => {
    expect(named('  Купить\n\n  молоко\t! ')).toBe(
      'Открыть задачу — Купить молоко !',
    );
  });

  test('rowGroups бросил — подпись действия', () => {
    const broken = view(
      rows('open', ['Молоко']),
      rows('complete', ['Молоко', 'Мама']),
    );
    expect(deedOf(broken, DEFS, 'open', { taskId: 'k1' })).toBe(
      'Открыть задачу',
    );
  });

  test('действия нет в наборе — имени нет', () => {
    expect(deedOf(TASKS, DEFS, 'нет', {})).toBeUndefined();
    expect(deedOf(TASKS, DEFS, 'toString', {})).toBeUndefined();
  });
});
