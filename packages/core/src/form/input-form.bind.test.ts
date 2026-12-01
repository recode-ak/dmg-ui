import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import {
  counter,
  fieldOf,
  fieldsOf,
  formOf,
} from '../../testing/ui-form-bench.fixture';
import type { BoundChoice, FieldBinding } from '../index';
import { FieldDate } from '../schema/field-date';
import { fieldWhen } from '../schema/field-when';
import { ActionInput } from '../screen/action-input';
import { CodeDefect } from '../screen/code-defect';
import { InputForm } from './input-form';
import { FORM_TEXTS } from './input-form.const';

// Привязка поля к вводу (D-UI-138): `bind(name)` отдаёт данные для виджета —
// текст, варианты, замечания к показу — и обработчики `onInput`, `onToggle`,
// `onBlur`. Подписка и снимок — `input-form.observe.test.ts`.

const MAX_TEXT = 'Выбери не больше трёх';

const DAYS = [
  { value: 'mon', label: 'Пн' },
  { value: 'tue', label: 'Вт' },
  { value: 'wed', label: 'Ср' },
  { value: 'thu', label: 'Чт' },
];

const week = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
    days: v.pipe(
      v.array(v.picklist(['mon', 'tue', 'wed', 'thu'], 'Нет такого дня')),
      v.minLength(2, 'Выбери хотя бы два'),
      v.maxLength(3, MAX_TEXT),
      v.title('Дни'),
    ),
  }),
);

const pick = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
    qty: v.optional(
      v.pipe(
        v.number('Введите количество'),
        v.minValue(1, 'Не меньше одного'),
        v.title('Количество'),
      ),
    ),
    level: v.pipe(
      v.picklist(['low', 'high'], 'Выберите уровень'),
      v.title('Уровень'),
    ),
    done: v.optional(v.pipe(v.boolean(), v.title('Готово'))),
  }),
);

const dates = new ActionInput(
  v.object({
    due: v.pipe(
      v.string(),
      v.isoDate('Дата в виде ГГГГ-ММ-ДД'),
      v.title('Срок'),
    ),
    at: v.pipe(
      v.string(),
      v.isoDateTime('Время в виде ГГГГ-ММ-ДДTЧЧ:ММ'),
      v.title('Начало'),
    ),
    stamp: v.pipe(
      v.string(),
      v.isoTimestamp('Момент в виде ISO'),
      v.title('Создано'),
    ),
  }),
);

const login = new ActionInput(
  v.object({
    login: v.pipe(v.string(), v.nonEmpty('Нужен логин'), v.title('Логин')),
    password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
  }),
);

const lead = new ActionInput(
  v.object({
    kind: v.pipe(v.picklist(['person', 'org'], 'Выберите вид'), v.title('Вид')),
    org: v.optional(
      v.pipe(
        v.string(),
        v.nonEmpty('Нужно название'),
        v.title('Организация'),
        fieldWhen({ field: 'kind', in: ['org'] }),
      ),
    ),
  }),
);

const LEVELS = [
  { value: 'low', label: 'Низкий' },
  { value: 'high', label: 'Высокий' },
];

const pickOf = (initial: Readonly<Record<string, unknown>> = {}) =>
  formOf(pick, { initial, choices: { level: LEVELS } });

/** Неделя: название задано, дни — как заданы. */
const weekOf = (days?: readonly string[]) =>
  formOf(week, {
    initial: { title: 'Неделя', ...(days === undefined ? {} : { days }) },
    choices: { days: DAYS },
  });

/** Привязка поля набора: варианты обязательны. */
const choicesOf = (binding: FieldBinding): readonly BoundChoice[] => {
  if (binding.choices === undefined)
    throw new Error('у привязки нет вариантов');
  return binding.choices;
};

describe('InputForm.bind — привязка и стабильность', () => {
  test('поле привязки — то же, что отдаёт field()', () => {
    const form = pickOf({ title: 'Хлеб' });

    expect(form.bind('title').field).toEqual(form.field('title'));
  });

  test('неизвестное имя — CodeDefect, как у field()', () => {
    const form = pickOf();

    expect(() => form.bind('ghost')).toThrow(CodeDefect);
  });

  test('скрытое поле — привязка с visible false и без замечаний', () => {
    const form = formOf(lead);
    form.reject({ issues: [{ field: 'org', text: 'Чужое' }] });

    const binding = form.bind('org');

    expect(binding.field.visible).toBe(false);
    expect(binding.issues).toEqual([]);
  });

  test('та же ссылка, пока форма не менялась; bind снимок не трогает', () => {
    const form = pickOf({ title: 'Хлеб' });
    const snapshot = form.snapshot();
    const first = form.bind('title');

    expect(form.bind('title')).toBe(first);
    expect(form.snapshot()).toBe(snapshot);
  });

  test('после изменения привязка отражает новое значение', () => {
    const form = pickOf({ title: 'Хлеб' });
    const before = form.bind('title');

    form.enter('title', 'Масло');

    expect(form.bind('title').text).toBe('Масло');
    expect(before.text).toBe('Хлеб');
  });

  test('функции-обработчики — одни на всю жизнь формы, в том числе после изменений', () => {
    const form = pickOf({ title: 'Хлеб' });
    const before = form.bind('title');

    form.enter('qty', 2);
    form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] });
    form.leave('qty');
    const after = form.bind('title');

    expect(after.onInput).toBe(before.onInput);
    expect(after.onToggle).toBe(before.onToggle);
    expect(after.onBlur).toBe(before.onBlur);
  });

  test('обработчик старой привязки действует на живую форму', () => {
    const form = pickOf({ title: 'Хлеб' });
    const old = form.bind('title');
    form.enter('qty', 2);

    old.onInput('Масло');

    expect(fieldOf(form, 'title').value).toBe('Масло');
  });
});

describe('InputForm.bind — text', () => {
  test('строка и число — как есть строкой; пусто — пустая строка', () => {
    const form = pickOf({ title: 'Хлеб', qty: 3 });

    expect(form.bind('title').text).toBe('Хлеб');
    expect(form.bind('qty').text).toBe('3');
    expect(form.bind('done').text).toBe('');
  });

  test('секрет — всегда пустая строка, введённый тоже', () => {
    const SECRET = 'S3cr3t-Pass-9Q';
    const form = formOf(login);

    form.bind('password').onInput(SECRET);
    const binding = form.bind('password');

    expect(binding.field.source).toBe('entered');
    expect(binding.text).toBe('');
    expect(binding.field.value).toBeUndefined();
    expect(JSON.stringify(binding)).not.toContain(SECRET);
  });

  const initial = {
    due: '2026-12-31',
    at: '2026-12-31T09:05',
    stamp: '2026-03-29T10:30:00.000Z',
  };
  const zoned = () =>
    InputForm.of(dates, {
      fields: fieldsOf(dates, { initial }),
      requestIds: counter(),
      timeZone: 'Asia/Oral',
    });

  test('date — ISO для нативного ввода', () => {
    expect(zoned().bind('due').text).toBe('2026-12-31');
  });

  test('datetime — показ текстом человека', () => {
    const text = zoned().bind('at').text;

    expect(text).toBe(FieldDate.of('datetime', 'Asia/Oral').show(initial.at));
    expect(text).toBe('31.12.2026 09:05');
  });

  test('timestamp — показ в зоне формы', () => {
    const text = zoned().bind('stamp').text;

    expect(text).toBe(
      FieldDate.of('timestamp', 'Asia/Oral').show(initial.stamp),
    );
    expect(text).toBe('29.03.2026 15:30');
  });

  test('timestamp без зоны формы остаётся значением схемы', () => {
    const form = formOf(dates, { initial });

    expect(form.bind('stamp').text).toBe(initial.stamp);
  });

  test('введённый текст даты: значение — ISO, текст — снова показ человека', () => {
    const form = zoned();

    form.bind('at').onInput('01.02.2027 10:15');

    expect(fieldOf(form, 'at').value).toBe('2027-02-01T10:15');
    expect(form.bind('at').text).toBe('01.02.2027 10:15');
  });

  test('невалидный ввод даты показан как набран', () => {
    const form = zoned();

    form.bind('due').onInput('31.02.2026');
    form.bind('at').onInput('вчера');

    expect(form.bind('due').text).toBe('31.02.2026');
    expect(form.bind('at').text).toBe('вчера');
  });
});

describe('InputForm.bind — choices', () => {
  test('поле без вариантов — ключа choices нет', () => {
    expect(pickOf().bind('title').choices).toBeUndefined();
  });

  test('одиночный выбор: chosen — совпадение со значением, blocked нет', () => {
    const form = pickOf({ level: 'high' });

    expect(form.bind('level').choices).toEqual([
      { value: 'low', label: 'Низкий', chosen: false },
      { value: 'high', label: 'Высокий', chosen: true },
    ]);
  });

  test('булево: варианты «Да»/«Нет», chosen — по значению', () => {
    const form = pickOf({ done: false });

    expect(form.bind('done').choices).toEqual([
      { value: true, label: 'Да', chosen: false },
      { value: false, label: 'Нет', chosen: true },
    ]);
  });

  test('набор: chosen у выбранных, пока предел не достигнут — blocked нет', () => {
    const form = weekOf(['mon', 'tue']);

    expect(form.bind('days').choices).toEqual([
      { value: 'mon', label: 'Пн', chosen: true },
      { value: 'tue', label: 'Вт', chosen: true },
      { value: 'wed', label: 'Ср', chosen: false },
      { value: 'thu', label: 'Чт', chosen: false },
    ]);
    for (const choice of choicesOf(form.bind('days'))) {
      expect(choice).not.toHaveProperty('blocked');
    }
  });

  test('набор на пределе: невыбранные blocked текстом ядра, выбранные — нет', () => {
    const form = weekOf(['mon', 'tue', 'wed']);

    const choices = choicesOf(form.bind('days'));

    expect(choices.map((choice) => choice.chosen)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(choices[3]?.blocked).toBe(FORM_TEXTS.many(3));
    expect(choices[3]?.blocked).toBe(form.toggleBlock('days', 'thu'));
    for (const choice of choices.slice(0, 3)) {
      expect(choice).not.toHaveProperty('blocked');
    }
  });

  test('onToggle по blocked молчит: набор, снимок и слушатели не затронуты', () => {
    const form = weekOf(['mon', 'tue', 'wed']);
    const binding = form.bind('days');
    const snapshot = form.snapshot();
    let calls = 0;
    form.subscribe(() => {
      calls += 1;
    });

    binding.onToggle('thu');

    expect(fieldOf(form, 'days').value).toEqual(['mon', 'tue', 'wed']);
    expect(form.snapshot()).toBe(snapshot);
    expect(calls).toBe(1);
  });

  test('onToggle: добавляет свободный вариант и снимает выбранный даже на пределе', () => {
    const form = weekOf(['mon', 'tue']);

    form.bind('days').onToggle('wed');
    expect(fieldOf(form, 'days').value).toEqual(['mon', 'tue', 'wed']);

    form.bind('days').onToggle('mon');
    expect(fieldOf(form, 'days').value).toEqual(['tue', 'wed']);
    expect(
      choicesOf(form.bind('days')).find((choice) => choice.value === 'thu'),
    ).not.toHaveProperty('blocked');
  });

  test('набор сверх предела (начальный): выбранный снимается', () => {
    const form = weekOf(['mon', 'tue', 'wed', 'thu']);

    form.bind('days').onToggle('thu');

    expect(fieldOf(form, 'days').value).toEqual(['mon', 'tue', 'wed']);
  });
});

describe('InputForm.bind — issues к показу, reason, обработчики', () => {
  test('замечания скрыты до leave и появляются после onBlur', () => {
    const form = pickOf({ title: 'Хлеб' });
    form.bind('qty').onInput(0);

    expect(fieldOf(form, 'qty').issues).toEqual(['Не меньше одного']);
    expect(form.bind('qty').issues).toEqual([]);

    form.bind('qty').onBlur();

    expect(form.bind('qty').issues).toEqual(['Не меньше одного']);
    expect(form.snapshot().shown).toEqual(['qty']);
  });

  test('onBlur нетронутого поля замечаний не раскрывает', () => {
    const form = pickOf();

    form.bind('title').onBlur();

    expect(form.bind('title').issues).toEqual([]);
    expect(form.snapshot().shown).toEqual([]);
  });

  test('замечание сервера видно сразу, без ухода из поля', () => {
    const form = pickOf({ title: 'Хлеб' });

    form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] });

    expect(form.bind('title').issues).toEqual(['Слишком длинное']);
  });

  test('отказ submit раскрывает замечания всех видимых полей', () => {
    const form = pickOf();

    form.submit();

    expect(form.bind('title').issues).toEqual([
      `${FORM_TEXTS.required}: Название`,
    ]);
  });

  test('reset прячет замечания снова', () => {
    const form = pickOf();
    form.submit();

    form.reset();

    expect(form.bind('title').issues).toEqual([]);
  });

  test('причина набора первой, затем замечание схемы без повтора', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue', 'wed', 'thu']);
    form.bind('days').onBlur();

    const binding = form.bind('days');

    expect(binding.issues).toEqual([FORM_TEXTS.many(3), MAX_TEXT]);
    expect(binding.reason).toBe(FORM_TEXTS.many(3));
  });

  test('замечание поля не повторяется, когда оно же — причина', () => {
    const form = pickOf({ title: 'Хлеб' });
    form.bind('qty').onInput(0);
    form.bind('qty').onBlur();

    const binding = form.bind('qty');

    expect(binding.reason).toBe('Не меньше одного');
    expect(binding.issues).toEqual(['Не меньше одного']);
  });

  test('reason — blockOf и не зависит от раскрытия', () => {
    const form = pickOf();

    const binding = form.bind('title');

    expect(binding.issues).toEqual([]);
    expect(binding.reason).toBe(form.blockOf('title'));
    expect(binding.reason).toBeDefined();
    expect(pickOf({ title: 'Хлеб' }).bind('title').reason).toBeUndefined();
  });

  test('onInput — enter: приведение по виду поля', () => {
    const form = pickOf({ title: 'Хлеб' });

    form.bind('qty').onInput('5');
    form.bind('level').onInput('Высокий');
    form.bind('done').onInput(true);

    expect(fieldOf(form, 'qty').value).toBe(5);
    expect(fieldOf(form, 'level').value).toBe('high');
    expect(fieldOf(form, 'done').value).toBe(true);
  });

  test('onBlur — leave: имя попадает в shown', () => {
    const form = pickOf({ title: 'Хлеб' });
    form.enter('title', '');

    form.bind('title').onBlur();

    expect(form.snapshot().shown).toEqual(['title']);
  });
});
