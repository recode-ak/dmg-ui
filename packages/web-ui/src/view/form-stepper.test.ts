import { describe, expect, test } from 'bun:test';
import { ActionInput, FORM_TEXTS, fieldWhen, InputForm } from 'dmg-ui';
import * as v from 'valibot';
import { FormStepper } from './form-stepper';

// Шаговый режим формы: степпер хранит имя текущего шага, всё остальное
// читает из снимка формы при каждом вызове (подписки у него нет). Заявка:
// название, вид, организация (только для вида «org») и заметка.

const lead = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.minLength(3, 'Название короче трёх знаков'),
      v.title('Название'),
    ),
    kind: v.pipe(v.picklist(['person', 'org']), v.title('Вид')),
    org: v.optional(
      v.pipe(
        v.string(),
        v.nonEmpty('Нужно название'),
        v.title('Организация'),
        fieldWhen({ field: 'kind', in: ['org'] }),
      ),
    ),
    note: v.optional(v.pipe(v.string(), v.title('Заметка'))),
  }),
);

/** Условное поле стоит в конце: скрывшись, оно оставляет «ближайшим» только предыдущее. */
const tail = new ActionInput(
  v.object({
    title: v.pipe(v.string(), v.title('Название')),
    kind: v.pipe(v.picklist(['person', 'org']), v.title('Вид')),
    org: v.optional(
      v.pipe(
        v.string(),
        v.minLength(3, 'Организация короче трёх знаков'),
        v.title('Организация'),
        fieldWhen({ field: 'kind', in: ['org'] }),
      ),
    ),
  }),
);

const formOf = (
  input: ActionInput<v.ObjectSchema<v.ObjectEntries, undefined>> = lead,
  initial: Readonly<Record<string, unknown>> = { title: 'Задача', note: 'a' },
) =>
  InputForm.of(input, {
    // Правка: признак «изменено» у чипа есть только в ней.
    editing: { version: 1 },
    fields: input
      .fields()
      .map((field) =>
        field.name in initial
          ? { ...field, initial: initial[field.name] }
          : field,
      ),
  });

describe('FormStepper.of — текущий шаг', () => {
  test('без имени текущий — первое видимое поле', () => {
    expect(FormStepper.of(formOf()).current()).toBe('title');
  });

  test('с именем текущий — оно', () => {
    expect(FormStepper.of(formOf(), 'kind').current()).toBe('kind');
  });

  test('text() — «Шаг N/M» по видимым полям через FORM_TEXTS.step', () => {
    const form = formOf();

    expect(FormStepper.of(form, 'kind').text()).toBe(FORM_TEXTS.step(2, 3));

    form.enter('kind', 'org');

    expect(FormStepper.of(form, 'org').text()).toBe(FORM_TEXTS.step(3, 4));
  });
});

describe('FormStepper.chips — чипы шагов', () => {
  test('по одному чипу на видимое поле, подпись — «Шаг N/M: подпись»; скрытое не входит', () => {
    const form = formOf();

    const chips = FormStepper.of(form).chips();

    expect(chips.map((chip) => chip.name)).toEqual(['title', 'kind', 'note']);
    expect(chips.map((chip) => chip.text)).toEqual([
      `${FORM_TEXTS.step(1, 3)}: Название`,
      `${FORM_TEXTS.step(2, 3)}: Вид`,
      `${FORM_TEXTS.step(3, 3)}: Заметка`,
    ]);
    expect(chips.map((chip) => chip.label)).toEqual([
      'Название',
      'Вид',
      'Заметка',
    ]);
  });

  test('условное поле появляется чипом, когда становится видимым', () => {
    const form = formOf();
    form.enter('kind', 'org');

    const chips = FormStepper.of(form).chips();

    expect(chips.map((chip) => chip.name)).toEqual([
      'title',
      'kind',
      'org',
      'note',
    ]);
    expect(chips[2]?.text).toBe(`${FORM_TEXTS.step(3, 4)}: Организация`);
  });

  test('состояния: текущий, заполненный, пустой, правка', () => {
    const form = formOf();
    form.enter('note', 'b');

    const states = (current: string) =>
      FormStepper.of(form, current)
        .chips()
        .map((chip) => [chip.name, chip.state]);

    expect(states('kind')).toEqual([
      ['title', 'filled'],
      ['kind', 'current'],
      ['note', 'changed'],
    ]);
    expect(states('title')).toEqual([
      ['title', 'current'],
      ['kind', 'empty'],
      ['note', 'changed'],
    ]);
  });

  test('замечание приоритетнее текущего, текущий — правки и заполнения', () => {
    const form = formOf();
    form.enter('note', 'b');
    form.enter('title', 'ab');

    const byName = (current: string) =>
      Object.fromEntries(
        FormStepper.of(form, current)
          .chips()
          .map((chip) => [chip.name, chip.state]),
      );

    expect(byName('title').title).toBe('issue');
    expect(byName('kind').title).toBe('issue');
    expect(byName('note').note).toBe('current');
    expect(byName('kind').note).toBe('changed');
  });
});

describe('FormStepper — переходы', () => {
  test('go(name) — свободный переход к видимому полю', () => {
    const stepper = FormStepper.of(formOf());

    stepper.go('note');

    expect(stepper.current()).toBe('note');
  });

  test('go к скрытому или чужому полю шаг не меняет', () => {
    const stepper = FormStepper.of(formOf(), 'kind');

    stepper.go('org');
    stepper.go('нет-такого');

    expect(stepper.current()).toBe('kind');
  });

  test('next() идёт к следующему видимому шагу, скрытое пропускает', () => {
    const form = formOf();
    form.enter('kind', 'person');
    const stepper = FormStepper.of(form, 'kind');

    expect(stepper.next()).toEqual({ ok: true, last: false });
    expect(stepper.current()).toBe('note');
  });

  test('next() видит поле, которое стало видимым после ввода', () => {
    const form = formOf();
    form.enter('kind', 'org');
    const stepper = FormStepper.of(form, 'kind');

    stepper.next();

    expect(stepper.current()).toBe('org');
  });

  test('next() не идёт дальше пустого обязательного поля: отказ с причиной ядра, шаг прежний', () => {
    const form = formOf();
    const stepper = FormStepper.of(form, 'kind');

    const result = stepper.next();

    expect(result).toEqual({ ok: false, reason: form.blockOf('kind') ?? '' });
    expect(form.blockOf('kind')).toStartWith(FORM_TEXTS.required);
    expect(stepper.current()).toBe('kind');
  });

  test('next() при замечании поля: отказ с текстом замечания и раскрытие поля', () => {
    const form = formOf();
    form.enter('title', 'ab');
    const stepper = FormStepper.of(form, 'title');

    const result = stepper.next();

    expect(result).toEqual({
      ok: false,
      reason: 'Название короче трёх знаков',
    });
    expect(form.snapshot().shown).toContain('title');
    expect(stepper.current()).toBe('title');
  });

  test('на последнем шаге next() отвечает last: true и остаётся на месте', () => {
    const form = formOf();
    form.enter('kind', 'person');
    const stepper = FormStepper.of(form, 'note');

    expect(stepper.next()).toEqual({ ok: true, last: true });
    expect(stepper.current()).toBe('note');
  });

  test('на последнем шаге с причиной next() тоже отказывает', () => {
    const form = formOf(tail, { title: 'Задача' });
    form.enter('kind', 'org');
    form.enter('org', 'ab');
    const stepper = FormStepper.of(form, 'org');

    const result = stepper.next();

    expect(result.ok).toBe(false);
  });

  test('prev() — к предыдущему видимому шагу; на первом остаётся', () => {
    const form = formOf();
    form.enter('kind', 'person');
    const stepper = FormStepper.of(form, 'note');

    stepper.prev();
    expect(stepper.current()).toBe('kind');

    stepper.prev();
    stepper.prev();
    expect(stepper.current()).toBe('title');
  });
});

describe('FormStepper.toIssue — к первому полю с причиной', () => {
  test('после отказа сервера — к первому полю с замечанием', () => {
    const form = formOf();
    form.reject({
      issues: [
        { field: 'note', text: 'Слишком длинно' },
        { field: 'kind', text: 'Нет такого вида' },
      ],
    });
    const stepper = FormStepper.of(form, 'title');

    expect(stepper.toIssue()).toBe('kind');
    expect(stepper.current()).toBe('kind');
  });

  test('после неготового «Отправить» — к первому пустому обязательному полю', () => {
    const form = formOf();
    expect(form.submit().ok).toBe(false);
    const stepper = FormStepper.of(form, 'note');

    expect(stepper.toIssue()).toBe('kind');
    expect(stepper.current()).toBe('kind');
  });

  test('причин нет — шаг прежний, ответ пуст', () => {
    const form = formOf();
    form.enter('kind', 'person');
    const stepper = FormStepper.of(form, 'note');

    expect(stepper.toIssue()).toBeUndefined();
    expect(stepper.current()).toBe('note');
  });
});

describe('FormStepper — текущий шаг скрылся', () => {
  test('условное поле скрылось — ближайший следующий видимый', () => {
    const form = formOf();
    form.enter('kind', 'org');
    const stepper = FormStepper.of(form, 'org');
    expect(stepper.current()).toBe('org');

    form.enter('kind', 'person');

    expect(stepper.current()).toBe('note');
    expect(stepper.chips().map((chip) => chip.name)).toEqual([
      'title',
      'kind',
      'note',
    ]);
  });

  test('следующего видимого нет — ближайший предыдущий', () => {
    const form = formOf(tail, { title: 'Задача' });
    form.enter('kind', 'org');
    const stepper = FormStepper.of(form, 'org');
    expect(stepper.current()).toBe('org');

    form.enter('kind', 'person');

    expect(stepper.current()).toBe('kind');
  });

  test('после скрытия next() идёт от нового текущего', () => {
    const form = formOf();
    form.enter('kind', 'org');
    const stepper = FormStepper.of(form, 'org');
    form.enter('kind', 'person');

    expect(stepper.next()).toEqual({ ok: true, last: true });
    expect(stepper.current()).toBe('note');
  });
});
