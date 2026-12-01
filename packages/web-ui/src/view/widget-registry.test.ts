import { describe, expect, test } from 'bun:test';
import { type ActionField, ActionInput, InputForm } from 'dmg-ui';
import * as v from 'valibot';
import { WidgetRegistry } from './widget-registry';

// Реестр «вид → виджет»: ключ — `WidgetKeys.of` или привязка по имени поля,
// виджет — что угодно (`W`); здесь — строки. Реестр неизменяем: замена и
// привязка дают новый реестр, прежний не меняется.

const NO_SCHEMA = new ActionInput(v.object({}));

const bindingOf = (field: ActionField) =>
  InputForm.of(NO_SCHEMA, { fields: [field] }).bind(field.name);

const TEXT: ActionField = {
  name: 'title',
  label: 'Название',
  kind: 'string',
  optional: false,
};

const CHOICE: ActionField = {
  name: 'priority',
  label: 'Важность',
  kind: 'choice',
  optional: true,
  choices: [
    { value: 'low', label: 'Низкая' },
    { value: 'high', label: 'Высокая' },
  ],
};

/** Люди — выбор из многих: по виду это список, по имени — свой виджет. */
const PERSON: ActionField = {
  name: 'assigneeId',
  label: 'Исполнитель',
  kind: 'choice',
  optional: true,
  choices: [
    { value: 'a', label: 'Анна' },
    { value: 'b', label: 'Борис' },
  ],
};

const DEFAULTS = { text: 'виджет-text', select: 'виджет-select' };

describe('WidgetRegistry.of — виджет по ключу вида', () => {
  test('widget(binding) отдаёт виджет встроенного ключа', () => {
    const registry = WidgetRegistry.of(DEFAULTS);

    expect(registry.widget(bindingOf(TEXT))).toBe('виджет-text');
    expect(registry.widget(bindingOf(CHOICE))).toBe('виджет-select');
  });

  test('keyOf(binding) — ключ из WidgetKeys', () => {
    const registry = WidgetRegistry.of(DEFAULTS);

    expect(registry.keyOf(bindingOf(TEXT))).toBe('text');
    expect(registry.keyOf(bindingOf(CHOICE))).toBe('select');
  });

  test('ключ без виджета в реестре — бросок с ключом в тексте, а не молчаливая подмена', () => {
    const registry = WidgetRegistry.of({ text: 'виджет-text' });

    expect(() => registry.widget(bindingOf(CHOICE))).toThrow(Error);
    expect(() => registry.widget(bindingOf(CHOICE))).toThrow('select');
  });
});

describe('WidgetRegistry.replace — замена встроенного виджета', () => {
  test('новый реестр отдаёт новый виджет, прежний — прежний', () => {
    const base = WidgetRegistry.of(DEFAULTS);

    const replaced = base.replace('text', 'другой-text');

    expect(replaced).not.toBe(base);
    expect(replaced.widget(bindingOf(TEXT))).toBe('другой-text');
    expect(base.widget(bindingOf(TEXT))).toBe('виджет-text');
  });

  test('прочие ключи не затронуты', () => {
    const replaced = WidgetRegistry.of(DEFAULTS).replace('text', 'другой-text');

    expect(replaced.widget(bindingOf(CHOICE))).toBe('виджет-select');
  });

  test('ключ, которого не было, добавляется — под него можно привязать поле', () => {
    const registry = WidgetRegistry.of(DEFAULTS)
      .replace('person', 'виджет-person')
      .forField('assigneeId', 'person');

    expect(registry.widget(bindingOf(PERSON))).toBe('виджет-person');
  });
});

describe('WidgetRegistry.forField — свой ключ полю по имени', () => {
  test('случай «люди»: assigneeId → person, другие выборы — по виду', () => {
    const base = WidgetRegistry.of({ ...DEFAULTS, person: 'виджет-person' });

    const registry = base.forField('assigneeId', 'person');

    expect(registry.keyOf(bindingOf(PERSON))).toBe('person');
    expect(registry.widget(bindingOf(PERSON))).toBe('виджет-person');
    expect(registry.keyOf(bindingOf(CHOICE))).toBe('select');
  });

  test('прежний реестр привязки не получает', () => {
    const base = WidgetRegistry.of({ ...DEFAULTS, person: 'виджет-person' });

    const bound = base.forField('assigneeId', 'person');

    expect(bound).not.toBe(base);
    expect(base.keyOf(bindingOf(PERSON))).toBe('select');
  });

  test('секрет всегда виджетом `secret`: привязка по имени его не перебивает', () => {
    const secret: ActionField = {
      name: 'token',
      label: 'Токен',
      kind: 'string',
      optional: true,
      secret: true,
    };
    const base = WidgetRegistry.of({
      ...DEFAULTS,
      secret: 'виджет-secret',
    });
    const bound = base.forField('token', 'text');

    expect(base.keyOf(bindingOf(secret))).toBe('secret');
    expect(bound.keyOf(bindingOf(secret))).toBe('secret');
    expect(bound.widget(bindingOf(secret))).toBe('виджет-secret');
    expect(bound.forField('title', 'person').keyOf(bindingOf(TEXT))).toBe(
      'person',
    );
  });

  test('ключ привязки без виджета — бросок с этим ключом в тексте', () => {
    const registry = WidgetRegistry.of(DEFAULTS).forField(
      'assigneeId',
      'person',
    );

    expect(registry.keyOf(bindingOf(PERSON))).toBe('person');
    expect(() => registry.widget(bindingOf(PERSON))).toThrow('person');
  });
});
