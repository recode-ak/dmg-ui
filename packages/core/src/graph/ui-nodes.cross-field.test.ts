import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import type { InputSchema } from '../manifest/screen-def.types';

// Межполевая проверка схемы входа (D-115 dmg-core): граф переводит схему
// действия в JSON Schema без исключения, нарушений правил нет.

const TEXTS = { label: 'Подпись', description: 'Описание.' };

const range = v.pipe(
  v.object({
    from: v.optional(v.pipe(v.string(), v.description('От'))),
    to: v.optional(v.pipe(v.string(), v.description('До'))),
  }),
  v.forward(
    v.partialCheck(
      [['from'], ['to']],
      ({ from, to }) => !(from !== undefined && to !== undefined),
      'Задайте одно из двух',
    ),
    ['to'],
  ),
);

const plain = v.object({
  from: v.optional(v.pipe(v.string(), v.description('От'))),
  to: v.optional(v.pipe(v.string(), v.description('До'))),
});

/** Нарушения сцены с одним действием на схеме `input`. */
const linesOf = (input: InputSchema, local = false) =>
  new UiScene({
    screens: [
      UiScene.screen(
        'a',
        local
          ? { locals: { pick: { ...TEXTS, input } } }
          : { actions: { go: { ...TEXTS, input } } },
      ),
    ],
  }).report().lines;

// Общие нарушения голой сцены (сторис, UC без экрана) в тест не входят:
// проверка добавляет к ним ровно ничего.
describe('граф: схема действия с межполевой проверкой', () => {
  test('действие на такой схеме собирается: нарушения те же, что без проверки', () => {
    expect(linesOf(range)).toEqual(linesOf(plain));
  });

  test('то же для локального действия', () => {
    expect(linesOf(range, true)).toEqual(linesOf(plain, true));
  });
});
