import { describe, expect, test } from 'bun:test';
import { ExampleUiSetDef } from 'dmg-ui/example';
import * as v from 'valibot';
import { ExampleMenuStubUiAppDef } from '../../../testing/ui-app.fixture';
import { ArchReport, UiScene } from '../../../testing/ui-arch';

const TEXTS = { label: 'Подпись', description: 'Описание.' };
const ACTION = 'miniUi/todo/a/go';
const described = <S extends v.GenericSchema>(schema: S) =>
  v.pipe(schema, v.description('Поле'));
const KINDS = '(string, number, boolean, date, choice, choices)';
const ROWS = described(
  v.array(described(v.object({ n: described(v.string()) }))),
);

const run = (over: Parameters<typeof UiScene.screen>[1]) =>
  new UiScene({ screens: [UiScene.screen('a', over)] }).report();
const viaAction = (shape: Record<string, v.GenericSchema>) =>
  run({ actions: { go: { ...TEXTS, input: v.object(shape) } } });

describe('UI-27: вид поля входа поддержан вводом человека', () => {
  test('нарушение: массив объектов — вид array и текст правила', () => {
    const report = viaAction({ tags: ROWS });

    expect(report.code).toBe(1);
    expect(report.rule('UI-27')).toEqual([
      `UI-27: ${ACTION}: поле tags схемы input имеет вид array, которого нет у ввода человека ${KINDS}`,
    ]);
  });

  test('нарушение: input локального действия — схема local.<имя>.input', () => {
    const input = v.object({ filter: described(v.object({})) });

    expect(
      run({ locals: { pick: { ...TEXTS, input } } }).rule('UI-27'),
    ).toEqual([
      `UI-27: miniUi/todo/a: поле filter схемы local.pick.input имеет вид object, которого нет у ввода человека ${KINDS}`,
    ]);
  });

  test('без нарушения: массив строк — множественный выбор choices', () => {
    const report = viaAction({ tags: described(v.array(v.string())) });

    expect(report.rule('UI-27')).toEqual([]);
  });

  test('учебный набор: правило не срабатывает', () => {
    const report = ArchReport.of(
      UiScene.appOf(ExampleUiSetDef, [ExampleMenuStubUiAppDef]),
    );

    expect(report.rule('UI-27')).toEqual([]);
  });
});
