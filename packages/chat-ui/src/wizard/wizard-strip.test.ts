import { describe, expect, test } from 'bun:test';
import type { RouteStep } from 'dmg-ui';
import { leadForm, remindForm } from '../../testing/wizard-form.fixture';
import { STRIP_WIDTH } from './wizard.const';
import type { WizardCursor } from './wizard.types';
import { WizardStrip } from './wizard-strip';

// Полоса шагов мастера (D-UI-135, В-8, А-1б): первая строка сообщения шага.
// Ширина — в столбцах: значок (✅ 🔵 ⚪ ⚠️ ✏️ 🚫) — 2, прочая графема — 1,
// разделитель « › » — 3, стрелка счётчика — 1. Бюджет тесты передают
// явно; константа канала — одна. Строки таблицы пересчитаны алгоритмом со
// счётчиками-стрелками (`←k · `, ` · k→`); замечание среди скрытых — `k⚠️`.

const SEGMENTER = new Intl.Segmenter('ru', { granularity: 'grapheme' });
const ICONS = new Set(['✅', '🔵', '⚪', '⚠️', '✏️', '🚫']);

/** Ширина строки в столбцах — независимо от кода полосы. */
const widthOf = (text: string): number =>
  [...SEGMENTER.segment(text)].reduce(
    (sum, { segment }) => sum + (ICONS.has(segment) ? 2 : 1),
    0,
  );

/** Шаги «Заявки»: имя — `s0…`, подпись — как у формы. */
const LABELS = ['Название', 'Приоритет', 'Дни', 'Срок', 'Комментарий'];

type Marks = {
  readonly issues?: readonly number[];
  readonly changed?: readonly number[];
};

/**
 * Шаги «Заявки» при курсоре на `at`: предыдущие введены, последующие пусты;
 * на итоге все, кроме необязательного «Комментария», введены (СП-1).
 */
const requestSteps = (
  at: number | 'summary',
  { issues = [], changed = [] }: Marks = {},
): readonly RouteStep[] =>
  LABELS.map((label, index) => ({
    name: `s${index}`,
    label,
    state: issues.includes(index)
      ? 'issue'
      : (at === 'summary' ? index < 4 : index < at)
        ? 'filled'
        : 'empty',
    changed: changed.includes(index),
  }));

const cursorAt = (at: number | 'summary'): WizardCursor =>
  at === 'summary' ? { kind: 'summary' } : { kind: 'field', name: `s${at}` };

type Row = {
  readonly name: string;
  readonly at: number | 'summary';
  readonly budget: number;
  readonly marks?: Marks;
  readonly line: string;
  readonly width: number;
};

const ROWS: readonly Row[] = [
  {
    name: 'курсор на первом поле',
    at: 0,
    budget: 32,
    line: '🔵 Название › ⚪ Приоритет · 3→',
    width: 31,
  },
  {
    name: 'курсор на втором: слева счётчик',
    at: 1,
    budget: 32,
    line: '←1 · 🔵 Приоритет › ⚪ Дни · 2→',
    width: 31,
  },
  {
    name: 'курсор в середине: следующий виден, счётчики с обеих сторон',
    at: 2,
    budget: 32,
    line: '←2 · 🔵 Дни › ⚪ Срок · 1→',
    width: 26,
  },
  {
    name: 'скрытый «Итог» счётчика справа не даёт',
    at: 3,
    budget: 32,
    line: '←3 · 🔵 Срок › ⚪ Комментарий',
    width: 29,
  },
  {
    name: 'курсор на последнем поле: «Итог» без значка',
    at: 4,
    budget: 32,
    line: '←4 · 🔵 Комментарий › Итог',
    width: 26,
  },
  {
    name: 'итог при пустом необязательном «Комментарии»',
    at: 'summary',
    budget: 32,
    line: '←4 · ⚪ Комментарий › 🔵 Итог',
    width: 29,
  },
  {
    name: 'замечание на соседнем поле слева: оно видно вместо «Дней»',
    at: 1,
    budget: 32,
    marks: { issues: [0] },
    line: '⚠️ Название › 🔵 Приоритет · 3→',
    width: 31,
  },
  {
    name: 'замечание среди скрытых слева: ⚠️ у счётчика',
    at: 2,
    budget: 32,
    marks: { issues: [0] },
    line: '←2⚠️ · 🔵 Дни › ⚪ Срок · 1→',
    width: 28,
  },
  {
    name: 'замечание среди скрытых справа: ⚠️ у счётчика',
    at: 2,
    budget: 32,
    marks: { issues: [4] },
    line: '←2 · 🔵 Дни › ⚪ Срок · 1⚠️→',
    width: 28,
  },
  {
    name: 'замечания с обеих сторон',
    at: 2,
    budget: 32,
    marks: { issues: [0, 4] },
    line: '←2⚠️ · 🔵 Дни › ⚪ Срок · 1⚠️→',
    width: 30,
  },
  {
    name: 'счётчик справа с ⚠️ вытесняет подпись «Приоритет»',
    at: 0,
    budget: 32,
    marks: { issues: [3] },
    line: '🔵 Название · 4⚠️→',
    width: 18,
  },
  {
    name: 'счётчик справа с ⚠️ вытесняет подпись «Дни»',
    at: 1,
    budget: 32,
    marks: { issues: [3] },
    line: '←1 · 🔵 Приоритет · 3⚠️→',
    width: 24,
  },
  {
    name: 'курсор с замечанием: ⚠️ вместо 🔵',
    at: 3,
    budget: 32,
    marks: { issues: [3] },
    line: '←3 · ⚠️ Срок › ⚪ Комментарий',
    width: 29,
  },
  {
    name: 'бюджет 38, курсор в середине: влезает «Комментарий»',
    at: 2,
    budget: 38,
    line: '←2 · 🔵 Дни › ⚪ Срок › ⚪ Комментарий',
    width: 38,
  },
  {
    name: 'бюджет 38, курсор на «Сроке»: слева «Дни»',
    at: 3,
    budget: 38,
    line: '←2 · ✅ Дни › 🔵 Срок › ⚪ Комментарий',
    width: 38,
  },
  {
    name: 'бюджет 38, итог: «Срок» с левым счётчиком не помещается',
    at: 'summary',
    budget: 38,
    line: '←4 · ⚪ Комментарий › 🔵 Итог',
    width: 29,
  },
];

describe('WizardStrip — таблица «состояние → строка → ширина»', () => {
  test.each(ROWS)('$name', ({ at, budget, marks, line, width }) => {
    const result = WizardStrip.of(
      requestSteps(at, marks),
      cursorAt(at),
      budget,
    );

    expect(result).toBe(line);
    expect(widthOf(line)).toBe(width);
    expect(width).toBeLessThanOrEqual(budget);
  });
});

describe('WizardStrip — целиком, когда влезает', () => {
  const remind = (
    first: RouteStep['state'],
    second: RouteStep['state'],
    changed = false,
  ): readonly RouteStep[] => [
    { name: 'urgent', label: 'Срочно', state: first, changed },
    { name: 'remindOn', label: 'Когда', state: second, changed: false },
  ];

  test('два поля, курсор на первом: «Итог» без значка', () => {
    const line = WizardStrip.of(
      remind('empty', 'empty'),
      { kind: 'field', name: 'urgent' },
      32,
    );

    expect(line).toBe('🔵 Срочно › ⚪ Когда › Итог');
    expect(widthOf(line ?? '')).toBe(27);
  });

  test('курсор на втором поле', () => {
    expect(
      WizardStrip.of(
        remind('filled', 'empty'),
        { kind: 'field', name: 'remindOn' },
        32,
      ),
    ).toBe('✅ Срочно › 🔵 Когда › Итог');
  });

  test('итог: «🔵 Итог», поля введены', () => {
    expect(
      WizardStrip.of(remind('filled', 'filled'), { kind: 'summary' }, 32),
    ).toBe('✅ Срочно › ✅ Когда › 🔵 Итог');
  });

  test.each([
    [
      'замечание выше курсора',
      'issue',
      true,
      'field',
      '⚠️ Срочно › ⚪ Когда › Итог',
    ],
    [
      'курсор выше изменённого',
      'filled',
      true,
      'field',
      '🔵 Срочно › ⚪ Когда › Итог',
    ],
    [
      'изменённое выше введённого',
      'filled',
      true,
      'summary',
      '✏️ Срочно › ⚪ Когда › 🔵 Итог',
    ],
    [
      'введённое выше пустого',
      'filled',
      false,
      'summary',
      '✅ Срочно › ⚪ Когда › 🔵 Итог',
    ],
  ] as const)('значок: %s', (_name, state, changed, at, line) => {
    const cursor: WizardCursor =
      at === 'summary'
        ? { kind: 'summary' }
        : { kind: 'field', name: 'urgent' };

    expect(WizardStrip.of(remind(state, 'empty', changed), cursor, 32)).toBe(
      line,
    );
  });

  test('подпись длиннее 12 знаков: 11 и «…», ровно 12 — целиком', () => {
    const steps: readonly RouteStep[] = [
      { name: 'a', label: 'Двенадцать_12', state: 'empty', changed: false },
      { name: 'b', label: 'Ровно_12_зн.', state: 'empty', changed: false },
    ];

    expect(WizardStrip.of(steps, { kind: 'field', name: 'a' }, 50)).toBe(
      '🔵 Двенадцать_… › ⚪ Ровно_12_зн. › Итог',
    );
  });
});

describe('WizardStrip — маршрут формы', () => {
  test('одно видимое поле — полосы нет', () => {
    const steps = remindForm().route().steps.slice(0, 1);

    expect(
      WizardStrip.of(steps, { kind: 'field', name: 'urgent' }, 32),
    ).toBeUndefined();
  });

  test('скрытые условные шаги в полосу не входят, открытые — входят', () => {
    const form = leadForm();

    const closed = WizardStrip.of(
      form.route().steps,
      { kind: 'field', name: 'kind' },
      STRIP_WIDTH,
    );
    form.enter('kind', 'org');
    const opened = WizardStrip.of(
      form.route().steps,
      { kind: 'field', name: 'kind' },
      STRIP_WIDTH,
    );

    expect(closed).toBe('🔵 Вид › ⚪ Заметка › Итог');
    expect(opened).toBe('🔵 Вид › ⚪ Организация · 2→');
  });

  test('бюджет канала — 32 столбца', () => {
    expect(STRIP_WIDTH).toBe(32);
  });
});

// Свойство: при любых подписях, числе полей и положении курсора строка не
// шире бюджета, не переносится, курсор на месте (`🔵 подпись` или `⚠️ подпись`,
// СП-2); влезшая целиком — рисуется как есть.

/** Подпись поля `index` длиной `length` знаков: у каждого поля своя буква. */
const labelOf = (index: number, length: number): string =>
  String.fromCodePoint(0x430 + index).repeat(length);

/** Подпись после обрезки до 12 знаков. */
const shown = (label: string): string =>
  [...label].length <= 12 ? label : `${[...label].slice(0, 11).join('')}…`;

describe('WizardStrip — свойство: бюджет и курсор', () => {
  const COUNTS = [2, 3, 4, 5, 6, 8, 10, 12] as const;

  describe.each([32, 38] as const)('бюджет %i', (budget) => {
    test.each(COUNTS)(
      '%i полей, подписи 1…20 знаков, курсор везде',
      (count) => {
        const violations: string[] = [];
        for (let length = 1; length <= 20; length++) {
          for (let at = 0; at <= count; at++) {
            const labels = Array.from({ length: count }, (_, index) =>
              labelOf(index, ((length + index * 5 - 1) % 20) + 1),
            );
            const steps: RouteStep[] = labels.map((label, index) => ({
              name: `f${index}`,
              label,
              state:
                index % 5 === 1 ? 'issue' : index < at ? 'filled' : 'empty',
              changed: index % 4 === 0,
            }));
            const cursor: WizardCursor =
              at === count
                ? { kind: 'summary' }
                : { kind: 'field', name: `f${at}` };

            const line = WizardStrip.of(steps, cursor, budget);

            const where = `n=${count} длина=${length} курсор=${at}`;
            if (line === undefined) {
              violations.push(`${where}: полосы нет`);
              continue;
            }
            if (widthOf(line) > budget) {
              violations.push(`${where}: ширина ${widthOf(line)}: ${line}`);
            }
            if (line.includes('\n')) violations.push(`${where}: перенос`);
            const step = steps[at];
            const mark =
              step === undefined
                ? '🔵 Итог'
                : `${step.state === 'issue' ? '⚠️' : '🔵'} ${shown(step.label)}`;
            if (!line.includes(mark)) {
              violations.push(`${where}: нет курсора «${mark}»: ${line}`);
            }
          }
        }

        expect(violations).toEqual([]);
      },
    );
  });

  test('влезшая целиком полоса — без счётчиков и с «Итог»', () => {
    const violations: string[] = [];
    for (const budget of [32, 38]) {
      for (let length = 1; length <= 6; length++) {
        for (let count = 2; count <= 4; count++) {
          const steps: RouteStep[] = Array.from({ length: count }, (_, i) => ({
            name: `f${i}`,
            label: labelOf(i, length),
            state: 'empty',
            changed: false,
          }));
          const full = `${steps
            .map((step, i) => `${i === 0 ? '🔵' : '⚪'} ${step.label}`)
            .join(' › ')} › Итог`;
          if (widthOf(full) > budget) continue;

          const line = WizardStrip.of(
            steps,
            { kind: 'field', name: 'f0' },
            budget,
          );

          if (line !== full)
            violations.push(`${budget}/${length}/${count}: ${line}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
