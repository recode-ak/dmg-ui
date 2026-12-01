import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import { ExampleUiSetDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { ExampleMenuStubUiAppDef } from '../../../testing/ui-app.fixture';
import { ArchReport, UiScene } from '../../../testing/ui-arch';
import type { FieldCondition } from '../../schema/field-condition.types';
import { fieldWhen } from '../../schema/field-when';

const TEXTS = { label: 'Подпись', description: 'Описание.' };
const described = <S extends v.GenericSchema>(schema: S) =>
  v.pipe(schema, v.description('Поле'));
const when = (condition: FieldCondition) =>
  described(v.optional(v.pipe(v.string(), fieldWhen(condition))));

const run = (over: Parameters<typeof UiScene.screen>[1]) =>
  new UiScene({ screens: [UiScene.screen('a', over)] }).report();
const viaAction = (shape: Record<string, v.GenericSchema>) =>
  run({ actions: { go: { ...TEXTS, input: v.object(shape) } } });

/** Нарушение «ссылка не выше»: <id>: условие поля <поле> схемы <схема> ссылается на <ссылка>… */
const above = (id: string, field: string, scheme: string, ref: string) =>
  `UI-40: ${id}: условие поля ${field} схемы ${scheme} ссылается на ${ref}, которого нет выше по порядку полей`;
const ACTION = 'miniUi/todo/a/go';

describe('UI-40: условие поля ссылается только на поле выше по порядку', () => {
  test('нарушение: ссылка на поле ниже', () => {
    const report = viaAction({
      org: when({ field: 'kind', in: ['org'] }),
      kind: described(v.picklist(['person', 'org'])),
    });

    expect(report.code).toBe(1);
    expect(report.rule('UI-40')).toEqual([
      above(ACTION, 'org', 'input', 'kind'),
    ]);
  });

  test('нарушение: ссылка на себя', () => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      org: when({ field: 'org', filled: true }),
    });

    expect(report.rule('UI-40')).toEqual([
      above(ACTION, 'org', 'input', 'org'),
    ]);
  });

  test('нарушение: ссылка на несуществующее поле', () => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      org: when({ field: 'ghost', in: ['x'] }),
    });

    expect(report.rule('UI-40')).toEqual([
      above(ACTION, 'org', 'input', 'ghost'),
    ]);
  });

  test('нарушение: ссылка на секрет, даже если секрет выше', () => {
    const report = viaAction({
      pin: described(F.secret(v.string())),
      code: when({ field: 'pin', filled: true }),
    });

    expect(report.rule('UI-40')).toEqual([
      `UI-40: ${ACTION}: условие поля code схемы input ссылается на секрет pin`,
    ]);
  });

  test.each<[string, FieldCondition]>([
    [
      'all',
      {
        all: [
          { field: 'kind', in: ['org'] },
          { field: 'ghost', filled: true },
        ],
      },
    ],
    [
      'any',
      {
        any: [
          { field: 'ghost', filled: true },
          { field: 'kind', in: ['org'] },
        ],
      },
    ],
    ['not', { not: { field: 'ghost', filled: true } }],
    ['вложенное', { all: [{ not: { any: [{ field: 'ghost', in: ['x'] }] } }] }],
  ])('нарушение внутри %s: одна строка на неверную ссылку', (_, condition) => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      org: when(condition),
    });

    expect(report.rule('UI-40')).toEqual([
      above(ACTION, 'org', 'input', 'ghost'),
    ]);
  });

  test('нарушение: неразбираемое when', () => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      org: described(
        v.optional(v.pipe(v.string(), v.metadata({ when: { bogus: 1 } }))),
      ),
    });

    const lines = report.rule('UI-40');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith(
      `UI-40: ${ACTION}: условие поля org схемы input`,
    );
    expect(lines[0]).toContain('не разобрано');
  });

  test('нарушение: несколько полей — по строке на поле, в порядке полей', () => {
    const report = viaAction({
      first: when({ field: 'second', filled: true }),
      second: when({ field: 'ghost', filled: true }),
    });

    expect(report.rule('UI-40')).toEqual([
      above(ACTION, 'first', 'input', 'second'),
      above(ACTION, 'second', 'input', 'ghost'),
    ]);
  });

  test('нарушение: input локального действия — схема local.<имя>.input', () => {
    const input = v.object({
      org: when({ field: 'kind', in: ['org'] }),
      kind: described(v.picklist(['person', 'org'])),
    });

    expect(
      run({ locals: { pick: { ...TEXTS, input } } }).rule('UI-40'),
    ).toEqual([above('miniUi/todo/a', 'org', 'local.pick.input', 'kind')]);
  });

  test('нарушение: условное поле обязательно в схеме — значит, скрытым его потребуют', () => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      org: described(
        v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] })),
      ),
    });

    expect(report.rule('UI-40')).toEqual([
      `UI-40: ${ACTION}: условие поля org схемы input: условное поле должно быть необязательным в схеме`,
    ]);
  });

  test('нарушение: обязательное условное поле и ссылка вниз — по строке на нарушение', () => {
    const report = viaAction({
      org: described(
        v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] })),
      ),
      kind: described(v.picklist(['person', 'org'])),
    });

    expect(report.rule('UI-40')).toEqual([
      `UI-40: ${ACTION}: условие поля org схемы input: условное поле должно быть необязательным в схеме`,
      above(ACTION, 'org', 'input', 'kind'),
    ]);
  });

  test.each([
    ['v.optional', (entry: v.GenericSchema) => v.optional(entry)],
    ['v.exact_optional', (entry: v.GenericSchema) => v.exactOptional(entry)],
    ['v.nullish', (entry: v.GenericSchema) => v.nullish(entry)],
  ])('без нарушения: условное поле под %s', (_, wrap) => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      org: described(
        wrap(v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] }))),
      ),
    });

    expect(report.rule('UI-40')).toEqual([]);
  });

  test('без нарушения: ссылка на поле выше', () => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      org: when({ field: 'kind', in: ['org'] }),
      note: when({
        all: [
          { field: 'kind', in: ['org'] },
          { not: { field: 'org', filled: true } },
        ],
      }),
    });

    expect(report.rule('UI-40')).toEqual([]);
  });

  test('без нарушения: ссылка выше в input локального действия', () => {
    const input = v.object({
      kind: described(v.picklist(['person', 'org'])),
      org: when({ field: 'kind', in: ['org'] }),
    });

    expect(
      run({ locals: { pick: { ...TEXTS, input } } }).rule('UI-40'),
    ).toEqual([]);
  });

  test('без нарушения: поля без условий; поле с условием под optional', () => {
    const report = viaAction({
      kind: described(v.picklist(['person', 'org'])),
      title: described(v.string()),
      org: described(
        v.optional(
          v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] })),
        ),
      ),
    });

    expect(report.rule('UI-40')).toEqual([]);
  });

  test('без нарушения: условие в params, state и data выхода не проверяется — только input', () => {
    const bad = when({ field: 'ghost', filled: true });
    const report = run({
      params: v.strictObject({ bad }),
      state: v.strictObject({ bad }),
      exits: { done: { ...TEXTS, data: v.object({ bad }) } },
    });

    expect(report.rule('UI-40')).toEqual([]);
  });

  test('учебный набор: правило не срабатывает', () => {
    const report = ArchReport.of(
      UiScene.appOf(ExampleUiSetDef, [ExampleMenuStubUiAppDef]),
    );

    expect(report.rule('UI-40')).toEqual([]);
  });
});
