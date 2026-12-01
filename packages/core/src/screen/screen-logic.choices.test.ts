import { describe, expect, test } from 'bun:test';
import {
  ChoiceScreenCode,
  ChoiceScreenDef,
} from '../../testing/ui-choice.fixture';
import { CodeDefect } from './code-defect';
import { ScreenLogic } from './screen-logic';

// `ScreenLogic.fields` и множественный выбор (D-UI-135): вид `choices`
// сохраняется при вариантах от кода, у одиночного выбора вид по-прежнему
// `choice`, массив без вариантов — дефект кода экрана.

const logicOf = (code: ChoiceScreenCode = new ChoiceScreenCode()) =>
  new ScreenLogic(ChoiceScreenDef, code);

const fieldsOf = (
  name: 'days' | 'tags' | 'bare' | 'level' | 'plan',
  code?: ChoiceScreenCode,
) => logicOf(code).fields(name, {}, undefined);

describe('ScreenLogic.fields — множественный выбор', () => {
  test('код дал варианты массиву строк — вид choices, подписи от кода, options нет', () => {
    const [field] = fieldsOf('tags');

    expect(field).toStrictEqual({
      name: 'tags',
      label: 'Метки',
      kind: 'choices',
      optional: false,
      choices: [
        { value: 'a', label: 'Первая' },
        { value: 'b', label: 'Вторая' },
      ],
    });
  });

  test('массив picklist без вариантов от кода — choices с вариантами схемы, подпись равна значению', () => {
    const [field] = fieldsOf('days');

    expect(field).toMatchObject({
      name: 'days',
      kind: 'choices',
      limits: { minLength: 1, maxLength: 2 },
      choices: [
        { value: 'mon', label: 'mon' },
        { value: 'tue', label: 'tue' },
        { value: 'wed', label: 'wed' },
      ],
    });
  });

  test('код переопределил подписи массива picklist — вид остаётся choices', () => {
    class Labelled extends ChoiceScreenCode {
      override choices(name: string) {
        return name === 'days'
          ? {
              days: [
                { value: 'mon', label: 'Пн' },
                { value: 'tue', label: 'Вт' },
                { value: 'wed', label: 'Ср' },
              ],
            }
          : super.choices(name);
      }
    }

    const [field] = fieldsOf('days', new Labelled());

    expect(field).toMatchObject({
      kind: 'choices',
      choices: [
        { value: 'mon', label: 'Пн' },
        { value: 'tue', label: 'Вт' },
        { value: 'wed', label: 'Ср' },
      ],
    });
  });

  test('одиночный picklist с вариантами кода — вид choice, как прежде', () => {
    const [field] = fieldsOf('level');

    expect(field).toStrictEqual({
      name: 'level',
      label: 'Уровень',
      kind: 'choice',
      optional: false,
      choices: [
        { value: 'low', label: 'Низкий' },
        { value: 'high', label: 'Высокий' },
      ],
    });
  });

  test('массив строк без вариантов — CodeDefect при сборке вида', () => {
    expect(() => fieldsOf('bare')).toThrow(CodeDefect);
  });

  test('код дал пустой список вариантов — CodeDefect, как без вариантов', () => {
    class Empty extends ChoiceScreenCode {
      override choices(name: string) {
        return name === 'tags' ? { tags: [] } : super.choices(name);
      }
    }

    expect(() => fieldsOf('tags', new Empty())).toThrow(CodeDefect);
  });

  test('начальный набор из defaults — initial массивом строк', () => {
    const [field] = fieldsOf('days');

    expect(field?.initial).toEqual(['mon']);
  });

  test('defaults с вариантом вне схемы — бросок с именем действия', () => {
    class Broken extends ChoiceScreenCode {
      override defaults() {
        return { days: ['fri'] };
      }
    }

    expect(() => fieldsOf('days', new Broken())).toThrow('days');
  });
});

describe('ScreenLogic.fields — условие, раскладка, null', () => {
  test('поле плана несёт layout, when и nullable из описания схемы', () => {
    const [kind, org, nick] = fieldsOf('plan');

    expect(kind).toMatchObject({ name: 'kind', kind: 'choice', layout: 'row' });
    expect(org).toStrictEqual({
      name: 'org',
      label: 'Организация',
      kind: 'string',
      optional: true,
      when: { field: 'kind', in: ['org'] },
    });
    expect(nick).toMatchObject({
      name: 'nick',
      optional: true,
      nullable: true,
      initial: 'ivan',
    });
  });
});
