import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LAUNCH_SHEETS } from './launch.const';

// Имя шага живёт в двух местах — в данных листа и в дополнении листа запуска
// пакета: тест сводит их. Сквозной проход — `launch.const.cli.test.ts`.

const SUPPLEMENT = readFileSync(
  join(
    resolve(import.meta.dir, '../../..'),
    'docs/product/processes/launch.md',
  ),
  'utf8',
);

/** Ячейки строки шага `step` таблицы «После шага» дополнения */
const row = (step: string): readonly string[] | undefined =>
  SUPPLEMENT.split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .find((cells) => cells[2] === step);

describe('листы запуска слоя UI — шаг листа против дополнения листа запуска', () => {
  it('шаг каждого листа — строка таблицы «После шага» и раздел вопросов дополнения', () => {
    for (const sheet of LAUNCH_SHEETS) {
      expect(row(sheet.step)).toBeDefined();
      expect(SUPPLEMENT).toContain(`\n### ${sheet.step}\n`);
    }
  });

  it('обязательность листа равна колонке «Можно позже» его шага', () => {
    for (const sheet of LAUNCH_SHEETS) {
      expect(row(sheet.step)?.at(-2)).toBe(sheet.required ? 'нет' : 'да');
    }
  });
});
