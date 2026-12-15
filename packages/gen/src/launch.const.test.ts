import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LAUNCH_SHEETS, LAUNCH_STEPS } from './launch.const';

// Имя шага живёт в двух местах — в данных листа и в дополнении описания продукта
// пакета: тест сводит их. Сквозной проход — `launch.const.cli.test.ts`.

const SUPPLEMENT = readFileSync(
  join(
    resolve(import.meta.dir, '../../..'),
    'docs/product/processes/describe.md',
  ),
  'utf8',
);

/** Шаги таблицы «Шаги» основы — описания продукта ядра */
const CORE_STEPS: readonly string[] = readFileSync(
  join(
    resolve(import.meta.dir, '../../..'),
    'node_modules/dmg-core/docs/product/processes/describe.md',
  ),
  'utf8',
)
  .split('\n')
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .filter((cells) => cells.length === 8 && /^\d+$/.test(cells[1] ?? ''))
  .map((cells) => cells[2] ?? '');

/** Ячейки строки шага `step` таблицы «После шага» дополнения */
const row = (step: string): readonly string[] | undefined =>
  SUPPLEMENT.split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .find((cells) => cells.length === 8 && cells[2] === step);

/** Шаги, которые добавляет слой: их листы заполняет человек */
const STEPS: readonly string[] = Object.values(LAUNCH_STEPS);

/** Листы шагов слоя; остальные ставит шаг ядра «Каркас» */
const asked = LAUNCH_SHEETS.filter((sheet) => STEPS.includes(sheet.step));

describe('листы запуска слоя UI — шаг листа против дополнения описания продукта', () => {
  it('шаг слоя — строка таблицы «После шага» и раздел вопросов дополнения, и у каждого есть лист', () => {
    for (const step of STEPS) {
      expect(row(step)).toBeDefined();
      expect(SUPPLEMENT).toContain(`\n### ${step}\n`);
    }
    expect(asked.map((sheet) => sheet.step).sort()).toEqual([...STEPS].sort());
  });

  it('шаг слоя встаёт после шага основы описания продукта', () => {
    expect(CORE_STEPS).toContain('Персоны');
    for (const step of STEPS)
      expect(CORE_STEPS).toContain(row(step)?.[1] ?? '');
  });

  it('у вопросов шага слоя — пример ответа в форме основы: цитата «Пример (чужой продукт)»', () => {
    for (const step of STEPS) {
      const section =
        SUPPLEMENT.split(`\n### ${step}\n`)[1]?.split('\n### ')[0] ?? '';
      const examples = section
        .split('\n')
        .filter((line) => line.startsWith('> Пример (чужой продукт): «'));
      expect(examples).toHaveLength(1);
      expect(examples[0]).toEndWith('»');
    }
  });

  it('обязательность листа равна колонке «Можно позже» его шага', () => {
    for (const sheet of asked) {
      expect(row(sheet.step)?.at(-2)).toBe(sheet.required ? 'нет' : 'да');
    }
  });

  it('лист шага слоя — часть описания продукта, лист каркаса — без части: часть шага ядра', () => {
    for (const sheet of LAUNCH_SHEETS)
      expect(sheet.part).toBe(
        STEPS.includes(sheet.step) ? 'product' : undefined,
      );
  });

  it('лист шага слоя несёт пометку «Заполнить» с именем своего шага, лист каркаса — без пометок', () => {
    for (const sheet of LAUNCH_SHEETS) {
      const marks = sheet.content
        .split('\n')
        .filter((line) => line.startsWith('> **Заполнить:**'));
      if (STEPS.includes(sheet.step)) {
        expect(marks.length).toBeGreaterThan(0);
        for (const mark of marks)
          expect(mark).toEndWith(` — шаг «${sheet.step}» описания продукта`);
      } else expect(marks).toEqual([]);
    }
  });
});
