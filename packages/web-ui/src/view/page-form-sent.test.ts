import { describe, expect, test } from 'bun:test';
import { type ActionField, InputForm } from 'dmg-ui';
import * as v from 'valibot';
import { PageFormSent } from './page-form-sent';

const field = (name: string, rest: Partial<ActionField> = {}): ActionField => ({
  name,
  label: name,
  kind: 'string',
  optional: true,
  ...rest,
});

const INPUT = v.object({
  title: v.string(),
  count: v.optional(v.number()),
  day: v.optional(v.string()),
  at: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
  done: v.optional(v.boolean()),
  note: v.optional(v.nullable(v.string())),
});

const FIELDS: readonly ActionField[] = [
  field('title', { optional: false }),
  field('count', { kind: 'number' }),
  field('day', { kind: 'date', format: 'date' }),
  field('at', { kind: 'date', format: 'timestamp' }),
  field('tags', {
    kind: 'choices',
    choices: [
      { value: 'a', label: 'А' },
      { value: 'b', label: 'Б' },
    ],
  }),
  field('done', { kind: 'boolean' }),
  field('note', { initial: 'было' }),
];

describe('PageFormSent.renew', () => {
  test('тот же экземпляр, новый requestId, набранное без изменений', () => {
    let n = 0;
    const form = InputForm.of(INPUT, {
      fields: FIELDS,
      editing: { version: 4 },
      requestIds: () => `r-${++n}`,
      timeZone: 'Asia/Oral',
    });
    form.enter('title', 'Отчёт');
    form.enter('count', '12');
    form.enter('day', '01.02.2026');
    form.enter('at', '01.02.2026 10:30');
    form.toggle('tags', 'b');
    form.enter('done', false);
    form.clear('note');
    const before = form.toJSON();

    PageFormSent.renew(form);

    expect(form.toJSON()).toEqual({ ...before, requestId: 'r-2' });
  });
});
