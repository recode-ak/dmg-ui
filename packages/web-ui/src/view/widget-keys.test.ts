import { describe, expect, test } from 'bun:test';
import { type ActionField, ActionInput, InputForm } from 'dmg-ui';
import * as v from 'valibot';
import { WIDGET_LIMITS } from './widget.const';
import { WidgetKeys } from './widget-keys';

// Выбор виджета — одна чистая точка без DOM: ключ по привязке поля ядра.
// Правила идут сверху вниз, первое подходящее побеждает. Привязка — настоящая
// `InputForm.bind`: поле описано данными, как его отдаёт вид экземпляра.

const NO_SCHEMA = new ActionInput(v.object({}));

const bindingOf = (field: ActionField) =>
  InputForm.of(NO_SCHEMA, { fields: [field] }).bind(field.name);

const field = (
  kind: ActionField['kind'],
  rest: Partial<ActionField> = {},
): ActionField => ({
  name: 'f',
  label: 'Поле',
  kind,
  optional: false,
  ...rest,
});

/** `n` вариантов `v1…vn` — подпись и значение совпадают. */
const options = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    value: `v${i + 1}`,
    label: `V${i + 1}`,
  }));

const YES_NO = [
  { value: true, label: 'Да' },
  { value: false, label: 'Нет' },
];

describe('WIDGET_LIMITS', () => {
  test('порог радио — пять вариантов', () => {
    expect(WIDGET_LIMITS.radioMax).toBe(5);
  });
});

describe('WidgetKeys.of — ключ виджета по привязке поля', () => {
  test.each<[string, ActionField, string]>([
    ['секрет', field('string', { secret: true, optional: true }), 'secret'],
    [
      'секрет побеждает длинный текст',
      field('string', { secret: true, long: true }),
      'secret',
    ],
    [
      'набор вариантов — флажки',
      field('choices', { choices: options(3) }),
      'checkboxes',
    ],
    [
      'необязательный набор — тоже флажки',
      field('choices', { choices: options(3), optional: true }),
      'checkboxes',
    ],
    [
      'набор из многих вариантов — флажки, а не список',
      field('choices', { choices: options(WIDGET_LIMITS.radioMax + 3) }),
      'checkboxes',
    ],
    [
      'обязательное да/нет с начальным значением — один флажок',
      field('boolean', { choices: YES_NO, initial: false }),
      'checkbox',
    ],
    [
      'обязательное да/нет без начального значения — радио «Да/Нет»: явный выбор',
      field('boolean', { choices: YES_NO }),
      'radio',
    ],
    [
      'необязательное да/нет — список с пустым пунктом',
      field('boolean', { choices: YES_NO, optional: true }),
      'select',
    ],
    [
      'логическое не с двумя вариантами — как выбор: радио',
      field('boolean', { choices: options(3) }),
      'radio',
    ],
    [
      'раскладка в ряд — шкала',
      field('choice', { choices: options(3), layout: 'row' }),
      'scale',
    ],
    [
      'шкала не зависит от числа вариантов',
      field('choice', {
        choices: options(WIDGET_LIMITS.radioMax + 4),
        layout: 'row',
      }),
      'scale',
    ],
    [
      'шкала не зависит от необязательности',
      field('choice', { choices: options(3), layout: 'row', optional: true }),
      'scale',
    ],
    [
      'обязательный выбор из двух — радио',
      field('choice', { choices: options(2) }),
      'radio',
    ],
    [
      'обязательный выбор ровно до порога — радио',
      field('choice', { choices: options(WIDGET_LIMITS.radioMax) }),
      'radio',
    ],
    [
      'обязательный выбор сверх порога — список',
      field('choice', { choices: options(WIDGET_LIMITS.radioMax + 1) }),
      'select',
    ],
    [
      'необязательный выбор — список: нужен пустой пункт',
      field('choice', { choices: options(2), optional: true }),
      'select',
    ],
    [
      'варианты у числа выбирают раньше вида число',
      field('number', { choices: options(3) }),
      'radio',
    ],
    ['число', field('number'), 'number'],
    [
      'число с пределами — тоже число',
      field('number', { limits: { min: 1, max: 99, integer: true } }),
      'number',
    ],
    ['дата с форматом date', field('date', { format: 'date' }), 'date'],
    ['дата без формата', field('date'), 'date'],
    [
      'дата и время — текстовый ввод',
      field('date', { format: 'datetime' }),
      'datetime',
    ],
    [
      'момент времени — тоже текстовый ввод',
      field('date', { format: 'timestamp' }),
      'datetime',
    ],
    ['длинный текст', field('string', { long: true }), 'textarea'],
    [
      'необязательный длинный текст',
      field('string', { long: true, optional: true }),
      'textarea',
    ],
    [
      'текст с оформлением без long',
      field('string', { marked: true }),
      'textarea',
    ],
    ['строка', field('string'), 'text'],
    [
      'строка с пределами длины',
      field('string', { limits: { minLength: 1, maxLength: 80 } }),
      'text',
    ],
  ])('%s → %s', (_name, source, key) => {
    expect(WidgetKeys.of(bindingOf(source))).toBe(key);
  });
});
