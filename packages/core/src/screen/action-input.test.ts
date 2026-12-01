import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { ActionInput } from './action-input';

const input = new ActionInput(
  v.object(
    {
      title: v.pipe(
        v.string(),
        v.nonEmpty('Название не может быть пустым'),
        v.description('Название задачи'),
      ),
      note: v.optional(
        v.pipe(v.string('Комментарий — строка'), v.description('Комментарий')),
      ),
    },
    'Ожидался объект полей',
  ),
);

describe('ActionInput', () => {
  test('вход по схеме — ok с выходом схемы', () => {
    expect(input.check({ title: 'Хлеб' })).toEqual({
      ok: true,
      value: { title: 'Хлеб' },
    });
  });

  test('поля не по схеме — по issue на поле: с ключом поля и текстом схемы', () => {
    expect(input.check({ title: '', note: 1 })).toEqual({
      ok: false,
      error: {
        issues: [
          { field: 'title', text: 'Название не может быть пустым' },
          { field: 'note', text: 'Комментарий — строка' },
        ],
      },
    });
  });

  test('не объект — issue без поля', () => {
    expect(input.check(42)).toEqual({
      ok: false,
      error: { issues: [{ text: 'Ожидался объект полей' }] },
    });
  });
});

describe('ActionInput.fields — неявные варианты', () => {
  test('булево поле, в том числе необязательное — неявные варианты Да и Нет, вид остаётся boolean', () => {
    const flags = new ActionInput(
      v.object({ done: v.boolean(), later: v.optional(v.boolean()) }),
    );
    const yesNo = [
      { value: true, label: 'Да' },
      { value: false, label: 'Нет' },
    ];

    expect(flags.fields()).toStrictEqual([
      {
        name: 'done',
        label: 'done',
        kind: 'boolean',
        optional: false,
        choices: yesNo,
      },
      {
        name: 'later',
        label: 'later',
        kind: 'boolean',
        optional: true,
        choices: yesNo,
      },
    ]);
  });

  test('picklist — варианты из options, value равен label; options в поле нет', () => {
    const picks = new ActionInput(
      v.object({ level: v.picklist(['low', 'high']) }),
    );

    const [field] = picks.fields();

    expect(field).toStrictEqual({
      name: 'level',
      label: 'level',
      kind: 'choice',
      optional: false,
      choices: [
        { value: 'low', label: 'low' },
        { value: 'high', label: 'high' },
      ],
    });
  });
});

describe('ActionInput.check — межполевая проверка схемы', () => {
  const TEXT = 'Нужно заполнить хотя бы одно';
  const cross = new ActionInput(
    v.pipe(
      v.object({ a: v.optional(v.string()), b: v.optional(v.string()) }),
      v.forward(
        v.partialCheck(
          [['a'], ['b']],
          ({ a, b }) => !(a !== undefined && b !== undefined),
          TEXT,
        ),
        ['b'],
      ),
    ),
  );

  test('нарушение — замечание у поля-адресата с текстом схемы', () => {
    expect(cross.check({ a: 'x', b: 'y' })).toEqual({
      ok: false,
      error: { issues: [{ field: 'b', text: TEXT }] },
    });
  });
});
