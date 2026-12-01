import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { fieldOf, fieldsOf, formOf } from '../../testing/ui-form-bench.fixture';
import type { FormSnapshot } from '../index';
import { fieldWhen } from '../schema/field-when';
import { ActionInput } from '../screen/action-input';
import type { InputForm } from './input-form';
import { FORM_TEXTS } from './input-form.const';

// Готовность и раскрытие замечаний снимка формы (D-UI-138): `ready`/`reason` —
// единая точка отправки, `shown` ведут `leave`, `submit`, `reject`, `reset`.
// `rebase` раскрытое не снимает. Подписка и снимок — `input-form.observe.test.ts`.

const MIN_TEXT = 'Выбери хотя бы два';
const MAX_TEXT = 'Выбери не больше трёх';

const DAYS = [
  { value: 'mon', label: 'Пн' },
  { value: 'tue', label: 'Вт' },
  { value: 'wed', label: 'Ср' },
  { value: 'thu', label: 'Чт' },
];

const task = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
    qty: v.optional(
      v.pipe(
        v.number('Введите количество'),
        v.integer('Только целое'),
        v.minValue(1, 'Не меньше одного'),
        v.title('Количество'),
      ),
    ),
    note: v.optional(v.pipe(v.string(), v.title('Комментарий'))),
  }),
);

const week = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
    days: v.pipe(
      v.array(v.picklist(['mon', 'tue', 'wed', 'thu'], 'Нет такого дня')),
      v.minLength(2, MIN_TEXT),
      v.maxLength(3, MAX_TEXT),
      v.title('Дни'),
    ),
  }),
);

/** Два набора с разными пределами: порядок причин — по порядку полей. */
const twin = new ActionInput(
  v.object({
    days: v.pipe(
      v.array(v.picklist(['mon', 'tue', 'wed', 'thu'])),
      v.maxLength(3),
      v.title('Дни'),
    ),
    tags: v.pipe(
      v.array(v.picklist(['a', 'b'])),
      v.maxLength(1),
      v.title('Метки'),
    ),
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
    note: v.optional(v.pipe(v.string(), v.title('Заметка'))),
  }),
);

const profile = new ActionInput(
  v.object({
    name: v.pipe(v.string(), v.nonEmpty('Нужно имя'), v.title('Имя')),
    nick: v.nullish(v.pipe(v.string(), v.title('Ник'))),
  }),
);

const taskOf = () => formOf(task, { initial: { title: 'Хлеб' } });

/** Набор дней на пределе: выбрано три из четырёх, название задано. */
const weekOf = (initial: Readonly<Record<string, unknown>> = {}) =>
  formOf(week, {
    initial: { title: 'Неделя', ...initial },
    choices: { days: DAYS },
  });

/** Раскрытые имена по порядку алфавита: порядок внутри `shown` не контракт. */
const shownOf = (form: InputForm): string[] =>
  [...form.snapshot().shown].sort();

/** Все снимки, которые получил слушатель, по порядку. */
const watch = (form: InputForm): FormSnapshot[] => {
  const seen: FormSnapshot[] = [];
  form.subscribe((snapshot) => {
    seen.push(snapshot);
  });
  return seen;
};

describe('InputForm.snapshot — готовность и причина (единая точка)', () => {
  test('готовая форма: ready true, причины нет', () => {
    const form = weekOf({ days: ['mon', 'tue'] });
    const snapshot = form.snapshot();

    expect(snapshot.ready).toBe(true);
    expect(snapshot.reason).toBeUndefined();
  });

  test('не готова по готовности: ready false, reason — текст readiness()', () => {
    const form = formOf(task);
    const snapshot = form.snapshot();

    expect(snapshot.ready).toBe(false);
    expect(snapshot.reason).toBe(form.readiness().reason());
    expect(snapshot.reason).toBeDefined();
  });

  test('набор сверх предела: readiness() готов, а снимок — нет, причина словами ядра', () => {
    const form = weekOf({ days: ['mon', 'tue', 'wed', 'thu'] });

    expect(form.readiness().ready).toBe(true);
    const snapshot = form.snapshot();

    expect(snapshot.ready).toBe(false);
    expect(snapshot.reason).toBe(FORM_TEXTS.many(3));
    expect(snapshot.reason).toBe(form.blockOf('days'));
  });

  test('набор ниже предела: то же — причина few', () => {
    const form = weekOf({ days: ['mon'] });

    expect(form.readiness().ready).toBe(true);
    expect(form.snapshot().ready).toBe(false);
    expect(form.snapshot().reason).toBe(FORM_TEXTS.few(2));
  });

  test('снятие лишнего варианта возвращает готовность: снимок обновился', () => {
    const form = weekOf({ days: ['mon', 'tue', 'wed', 'thu'] });
    const seen = watch(form);

    form.toggle('days', 'thu');

    expect(seen.at(-1)?.ready).toBe(true);
    expect(seen.at(-1)?.reason).toBeUndefined();
  });

  test('причина готовности первее причины предела', () => {
    const form = weekOf({ title: '', days: ['mon', 'tue', 'wed', 'thu'] });
    expect(form.readiness().ready).toBe(false);

    expect(form.snapshot().reason).toBe(form.readiness().reason());
  });

  test('несколько наборов вне предела: причина первого по порядку полей', () => {
    const form = formOf(twin, {
      initial: { days: ['mon', 'tue', 'wed', 'thu'], tags: ['a', 'b'] },
      choices: {
        days: DAYS,
        tags: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ],
      },
    });
    expect(form.blockOf('tags')).toBe(FORM_TEXTS.many(1));

    expect(form.snapshot().reason).toBe(FORM_TEXTS.many(3));
  });
});

describe('InputForm.leave — раскрытие замечаний (shown)', () => {
  test('без действий ничего не раскрыто', () => {
    expect(formOf(task).snapshot().shown).toEqual([]);
  });

  test('введённое поле раскрывается, пустое нетронутое — нет', () => {
    const form = formOf(task);

    form.leave('title');
    expect(form.snapshot().shown).toEqual([]);

    form.enter('qty', 0);
    form.leave('qty');
    expect(form.snapshot().shown).toEqual(['qty']);
  });

  test('начальное нетронутое значение не раскрывается', () => {
    const form = taskOf();

    form.leave('title');

    expect(form.snapshot().shown).toEqual([]);
  });

  test('набрано и стёрто: поле раскрывается с замечанием схемы', () => {
    const form = taskOf();
    form.enter('title', '');

    form.leave('title');

    expect(form.snapshot().shown).toEqual(['title']);
    expect(fieldOf(form, 'title').issues).toEqual([
      'Название не может быть пустым',
    ]);
  });

  test('очищенное в правке поле (source cleared) раскрывается', () => {
    const form = formOf(profile, {
      initial: { name: 'Ivan', nick: 'ivan' },
      editing: { version: 1 },
    });
    form.clear('nick');
    expect(fieldOf(form, 'nick').source).toBe('cleared');

    form.leave('nick');

    expect(form.snapshot().shown).toEqual(['nick']);
  });

  test('скрытое поле не раскрывается, даже введённое', () => {
    const form = formOf(lead);
    form.enter('kind', 'org');
    form.enter('org', 'Рога');
    form.enter('kind', 'person');
    expect(fieldOf(form, 'org').visible).toBe(false);

    form.leave('org');

    expect(form.snapshot().shown).toEqual([]);
  });

  test('повторный и пустой leave — та же ссылка снимка, слушатель молчит', () => {
    const form = taskOf();
    form.enter('title', '');
    form.leave('title');
    const seen = watch(form);
    const before = form.snapshot();

    form.leave('title');
    form.leave('note');

    expect(form.snapshot()).toBe(before);
    expect(seen).toHaveLength(1);
  });

  test('раскрытие не меняет fields() и readiness()', () => {
    const form = taskOf();
    form.enter('title', '');
    const fields = form.fields();
    const ready = form.readiness();

    form.leave('title');

    expect(form.fields()).toEqual(fields);
    expect(form.readiness()).toEqual(ready);
  });

  test('отказ submit по готовности раскрывает все видимые поля, скрытые — нет', () => {
    const form = formOf(lead);

    expect(form.submit().ok).toBe(false);

    expect(shownOf(form)).toEqual(['kind', 'note']);
  });

  test('отказ схемы внутри submit раскрывает поля с замечаниями', () => {
    const form = formOf(task, { initial: { title: 'Хлеб', qty: 0 } });
    expect(form.readiness().ready).toBe(true);

    const res = form.submit();

    expect(res.ok).toBe(false);
    expect(form.snapshot().shown).toEqual(['qty']);
    expect(form.snapshot().ready).toBe(false);
  });

  test('успешный submit ничего не раскрывает', () => {
    const form = taskOf();

    expect(form.submit().ok).toBe(true);

    expect(form.snapshot().shown).toEqual([]);
  });

  test.each([
    [
      'замечания схемы',
      { issues: [{ field: 'title', text: 'Слишком длинное' }] },
      ['title'],
    ],
    [
      'отказ действия с полем',
      {
        refusal: {
          code: 'TASK_TOO_MANY_OPEN',
          text: 'Слишком много открытых задач',
          caught: true,
          field: 'title',
        },
      },
      ['title'],
    ],
    ['замечание на всю форму', { issues: [{ text: 'Общее' }] }, []],
    [
      'замечание поля, которого нет у формы',
      { issues: [{ field: 'ghost', text: 'Чужое' }] },
      [],
    ],
  ] as const)('reject: %s — раскрыто %j', (_name, rejection, expected) => {
    const form = taskOf();

    form.reject(rejection);

    expect(form.snapshot().shown).toEqual(expected);
  });

  test('reject раскрывает нетронутое поле без blur', () => {
    const form = formOf(task, { initial: { title: 'Хлеб' } });

    form.reject({ issues: [{ field: 'qty', text: 'Слишком много' }] });

    expect(form.snapshot().shown).toEqual(['qty']);
  });

  test('reset очищает раскрытое', () => {
    const form = formOf(task);
    form.submit();
    expect(form.snapshot().shown.length).toBeGreaterThan(0);

    form.reset();

    expect(form.snapshot().shown).toEqual([]);
  });

  test('rebase раскрытое не очищает', () => {
    const form = formOf(task, {
      initial: { title: 'Хлеб' },
      editing: { version: 1 },
    });
    form.enter('title', '');
    form.leave('title');

    form.rebase({
      fields: fieldsOf(task, { initial: { title: 'Хлеб-2' } }),
      editing: { version: 2 },
    });

    expect(form.snapshot().shown).toEqual(['title']);
  });
});
