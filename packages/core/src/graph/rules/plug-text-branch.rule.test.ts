import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { PlugSpec } from '../../manifest/plug-def';

// UI-50 (R-63): ветка текста вклада сходится со схемой `data` вклада — путь
// выбора есть; у `by` поле — строка, число или логическое; ключи случаев —
// значения поля; перечень значений без `else` покрыт целиком.

/** Строки UI-50 у вклада `probe` с текстами `texts` и данными `data`. */
const lines = (
  data: PlugSpec['data'],
  texts: PlugSpec['texts'],
): readonly string[] => {
  const socket = UiScene.socket({
    texts: {
      title: { label: 'Заголовок', description: 'Строка.' },
      lines: { label: 'Строки', description: 'Сведения.', many: true },
    },
  });
  return new UiScene({
    screens: [],
    sockets: [socket],
    plugs: [UiScene.plug(socket, { data, texts })],
  })
    .report()
    .rule('UI-50');
};

const ID = 'UI-50: miniUi/todo/probe';

const DATA = v.object({
  keepAt: v.optional(v.pipe(v.string(), v.description('Когда оставлен'))),
  lapse: v.optional(
    v.pipe(v.picklist(['warned', 'ahead']), v.description('Цепочка срока')),
  ),
  told: v.pipe(v.boolean(), v.description('Сказано ли')),
  count: v.pipe(v.number(), v.description('Сколько')),
  whole: v.pipe(v.number(), v.integer(), v.description('Целое')),
  mixed: v.pipe(
    v.union([v.string(), v.number()]),
    v.description('Строка или число'),
  ),
  diag: F.sensitive(
    v.pipe(v.picklist(['flu', 'cold']), v.description('Диагноз')),
  ),
  maybe: v.pipe(
    v.nullable(v.picklist(['on', 'off'])),
    v.description('Может не быть'),
  ),
  ending: v.pipe(
    v.union([v.literal('done'), v.literal('dropped')]),
    v.description('Исход'),
  ),
  keep: v.pipe(
    v.object({ at: v.pipe(v.string(), v.description('Когда')) }),
    v.description('Решение'),
  ),
});

describe('UI-50: ветка текста вклада сходится со схемой data', () => {
  test('when по любому полю, by по перечню, логическому, числу и строке — нарушений нет', () => {
    expect(
      lines(DATA, {
        title: { when: 'keep', text: 'Оставлен {keep.at}' },
        lines: [
          { by: 'lapse', cases: { warned: 'Было', ahead: 'Будет' } },
          { by: 'told', cases: { true: 'Сказано', false: 'Нет' } },
          { by: 'count', cases: { '1': 'Один' }, else: 'Много' },
          { by: 'ending', cases: { done: 'Закончил' }, else: 'Ушёл' },
          { by: 'keepAt', cases: { x: 'икс' } },
          { by: 'whole', cases: { '2': 'два' } },
          { by: 'maybe', cases: { on: 'вкл', off: 'выкл' } },
        ],
      }),
    ).toEqual([]);
  });

  test('нарушение: пути выбора нет в data вклада', () => {
    expect(
      lines(DATA, {
        title: { when: 'gone', text: 'а' },
        lines: [{ by: 'keep.when', cases: { a: 'б' } }],
      }),
    ).toEqual([
      `${ID}: текст title: ветка по {gone} — пути нет в data вклада`,
      `${ID}: текст lines: ветка по {keep.when} — пути нет в data вклада`,
    ]);
  });

  test('нарушение: by по объекту — не строка, число или логическое', () => {
    expect(lines(DATA, { title: { by: 'keep', cases: { a: 'б' } } })).toEqual([
      `${ID}: текст title: ветка по {keep} — поле не строка, число или логическое`,
    ]);
  });

  test('нарушение: ключ случая — не значение поля', () => {
    expect(
      lines(DATA, {
        title: { by: 'lapse', cases: { warned: 'а', late: 'б' }, else: 'в' },
        lines: [{ by: 'told', cases: { yes: 'а' }, else: 'б' }],
      }),
    ).toEqual([
      `${ID}: текст title: случай «late» — не значение поля {lapse}`,
      `${ID}: текст lines: случай «yes» — не значение поля {told}`,
    ]);
  });

  test('нарушение: перечень без else покрыт не целиком', () => {
    expect(
      lines(DATA, {
        title: { by: 'ending', cases: { done: 'а' } },
        lines: [{ by: 'told', cases: { true: 'а' } }],
      }),
    ).toEqual([
      `${ID}: текст title: ветка по {ending} без else не покрывает «dropped»`,
      `${ID}: текст lines: ветка по {told} без else не покрывает «false»`,
    ]);
  });

  test('нарушение: ветка по полю с F.sensitive — выбор раскрывает значение, как подстановка', () => {
    expect(
      lines(DATA, {
        title: { by: 'diag', cases: { flu: 'а', cold: 'б' } },
        lines: [{ when: 'diag', text: 'есть' }],
      }),
    ).toEqual([
      `${ID}: текст title: ветка по {diag} — поле с F.sensitive`,
      `${ID}: текст lines: ветка по {diag} — поле с F.sensitive`,
    ]);
  });

  test('нарушение: у числа без перечня ключ случая — не число', () => {
    expect(
      lines(DATA, { title: { by: 'count', cases: { '2': 'а', one: 'б' } } }),
    ).toEqual([`${ID}: текст title: случай «one» — не значение поля {count}`]);
  });

  test('строка среди ветвей поля — ключи любые, хоть есть и число', () => {
    expect(
      lines(DATA, { title: { by: 'mixed', cases: { '2': 'а', one: 'б' } } }),
    ).toEqual([]);
  });
});
