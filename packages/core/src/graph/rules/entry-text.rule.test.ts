import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { ScreenSpec } from '../../manifest/screen-def';
import type { EntrySpec } from '../../manifest/ui-app-def';

// UI-52: вход с текстом ведёт на экран с основным действием из одного поля,
// не секрета; тексты — в rules.md.

const RULE = 'UI-52';
const SCREEN = 'miniUi/todo/a';
const ACTION = `${SCREEN}/ask`;
const HEAD = `${RULE}: приложение miniConsole: вход start с текстом:`;

const described = <S extends v.GenericSchema>(schema: S) =>
  v.pipe(schema, v.description('Поле'));

const askWith = (input?: v.ObjectSchema<v.ObjectEntries, undefined>) => ({
  label: 'Спросить',
  description: 'Принимает вопрос.',
  ...(input === undefined ? {} : { input }),
});

/** Строки UI-52 сцены с одним входом на экран `a`. */
const lines = (over: Partial<ScreenSpec>, entry: Partial<EntrySpec> = {}) => {
  const screen = UiScene.screen('a', over);
  return new UiScene({
    screens: [screen],
    entries: { start: { ...UiScene.entry(screen), ...entry } },
  })
    .report()
    .rule(RULE);
};

const primaryWith = (
  input?: v.ObjectSchema<v.ObjectEntries, undefined>,
): Partial<ScreenSpec> => ({
  primary: 'ask',
  actions: { ask: askWith(input) },
});

describe('UI-52: вход с текстом', () => {
  test('без нарушений: основное действие с одним полем', () => {
    const one = v.object({ question: described(v.string()) });

    expect(lines(primaryWith(one), { text: true })).toEqual([]);
  });

  test('нарушение: у экрана нет основного действия', () => {
    expect(lines({}, { text: true })).toEqual([
      `${HEAD} у экрана ${SCREEN} нет основного действия`,
    ]);
  });

  test.each<[number, v.ObjectSchema<v.ObjectEntries, undefined> | undefined]>([
    [0, undefined],
    [
      2,
      v.object({
        question: described(v.string()),
        note: described(v.string()),
      }),
    ],
  ])('нарушение: полей %i, а не одно', (count, input) => {
    expect(lines(primaryWith(input), { text: true })).toEqual([
      `${HEAD} у действия ${ACTION} полей ${count}, нужно одно`,
    ]);
  });

  test('нарушение: поле — секрет', () => {
    const secret = v.object({ password: described(F.secret(v.string())) });

    expect(lines(primaryWith(secret), { text: true })).toEqual([
      `${HEAD} поле password действия ${ACTION} — секрет, а команда остаётся в переписке`,
    ]);
  });

  test('без нарушений: вход без text на экран без основного действия', () => {
    expect(lines({})).toEqual([]);
  });
});
