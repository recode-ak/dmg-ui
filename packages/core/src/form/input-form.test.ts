import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import {
  counter,
  fieldsOf,
  formOf,
  kindsOf,
  PLACE,
  reasonOf,
  rowOf,
} from '../../testing/ui-form-bench.fixture';
import { type ActionField, ActionInput } from '../screen/action-input';
import { CodeDefect } from '../screen/code-defect';
import { InputForm } from './input-form';
import { FORM_TEXTS } from './input-form.const';
import type { FormJson } from './input-form.types';

// Ядро формы (D-UI-135): состояние ввода поверх `ActionInput` — поля, ввод
// строкой, готовность, итог, отправка, отказы сервера, возобновление из JSON.
// Экрана нет: поля собирает `fieldsOf` стенда так же, как `ScreenLogic.fields`.
// Выбор, условные поля, маршрут и очистка — в `input-form.*.test.ts`.

const task = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
    qty: v.optional(
      v.pipe(
        v.number('Введи количество'),
        v.integer('Только целое'),
        v.minValue(1, 'Не меньше одного'),
        v.title('Количество'),
      ),
    ),
    note: v.optional(v.pipe(v.string(), v.title('Комментарий'))),
  }),
);

describe('InputForm — создание: поля и готовность', () => {
  test('начальное значение — source initial, changed false; пустое — empty', () => {
    const form = formOf(task, { initial: { title: 'Новая' } });

    expect(form.fields().map((field) => field.name)).toEqual([
      'title',
      'qty',
      'note',
    ]);
    expect(form.field('title')).toMatchObject({
      value: 'Новая',
      source: 'initial',
      changed: false,
      assigned: false,
      issues: [],
    });
    expect(form.field('qty')).toMatchObject({
      value: undefined,
      source: 'empty',
    });
  });

  test('без fieldWhen поле видимо всегда: fields() отдаёт все поля с visible true', () => {
    const form = formOf(task);

    expect(form.fields()).toHaveLength(3);
    expect(form.fields().map((field) => field.visible)).toEqual([
      true,
      true,
      true,
    ]);
  });

  test('обязательное пустое — причина required с полем, необязательное не мешает', () => {
    const form = formOf(task);

    expect(form.readiness().ready).toBe(false);
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'title' },
    ]);
    expect(reasonOf(form)).toBe('Заполни: Название');
  });

  test('начальное значение обязательного поля — форма готова', () => {
    const form = formOf(task, { initial: { title: 'Новая' } });

    expect(form.readiness().ready).toBe(true);
    expect(form.readiness().reasons).toEqual([]);
    expect(reasonOf(form)).toBeUndefined();
  });

  test('принимает и ActionInput, и схему входа', () => {
    const byInput = formOf(task);
    const bySchema = InputForm.of(task.schema, { fields: fieldsOf(task) });

    expect(bySchema.readiness().reasons).toEqual(byInput.readiness().reasons);
  });

  test.each([
    [1, 'Заполни: A'],
    [2, 'Заполни: A, B'],
    [3, 'Заполни: A, B, C'],
    [4, 'Заполни: A, B, C и ещё 1'],
    [5, 'Заполни: A, B, C и ещё 2'],
  ])('обязательных пустых %i — текст «%s»', (count, text) => {
    const labels = ['A', 'B', 'C', 'D', 'E'].slice(0, count);
    const many = new ActionInput(
      v.object(
        Object.fromEntries(
          labels.map((label) => [
            `f${label}`,
            v.pipe(v.string(), v.nonEmpty(), v.title(label)),
          ]),
        ),
      ),
    );

    expect(reasonOf(formOf(many))).toBe(text);
  });
});

describe('InputForm.field — поле по имени', () => {
  test('то же, что в `fields()`: значение, источник, замечания', () => {
    const form = formOf(task, { initial: { title: 'Новая' } });
    form.enter('qty', '2');

    expect(form.fields()).toContainEqual(form.field('qty'));
    expect(form.field('qty')).toMatchObject({
      value: 2,
      source: 'entered',
      issues: [],
    });
  });

  test('нет поля — дефект кода, а не `undefined`', () => {
    expect(() => formOf(task).field('ghost')).toThrow(CodeDefect);
  });
});

describe('InputForm.enter — ввод строкой', () => {
  test('число: «3» — число 3, source entered, замечаний нет', () => {
    const form = formOf(task);

    form.enter('qty', '3');

    expect(form.field('qty')).toMatchObject({
      value: 3,
      source: 'entered',
      issues: [],
    });
  });

  test('число уже числом — как есть', () => {
    const form = formOf(task);

    form.enter('qty', 4);

    expect(form.field('qty').value).toBe(4);
  });

  test.each([
    ['«abc» — не число', 'abc', 'abc', 'Введи количество'],
    ['0 — меньше предела', '0', 0, 'Не меньше одного'],
    ['2.5 — не целое', '2.5', 2.5, 'Только целое'],
  ])(
    'значение вне схемы: %s — замечание поля её текстом, значение остаётся',
    (_, text, value, issue) => {
      const form = formOf(task, { initial: { title: 'Новая' } });

      form.enter('qty', text);

      expect(form.field('qty')).toMatchObject({ value, issues: [issue] });
      expect(form.readiness().ready).toBe(false);
      expect(form.readiness().reasons).toEqual([
        { kind: 'issue', field: 'qty', text: issue },
      ]);
      expect(reasonOf(form)).toBe('Исправь: Количество');
    },
  );

  test('следующий верный ввод снимает замечание поля', () => {
    const form = formOf(task, { initial: { title: 'Новая' } });
    form.enter('qty', '0');

    form.enter('qty', '2');

    expect(form.field('qty')).toMatchObject({ value: 2, issues: [] });
    expect(form.readiness().ready).toBe(true);
  });
});

describe('InputForm.enter — даты', () => {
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
    }),
  );

  test('date и datetime — в виде ISO из текста человека', () => {
    const form = formOf(dates);

    form.enter('due', '31.12.2026');
    form.enter('at', '31.12.2026 09:05');

    expect(form.field('due').value).toBe('2026-12-31');
    expect(form.field('at').value).toBe('2026-12-31T09:05');
    expect(form.readiness().ready).toBe(true);
  });

  test('невалидная дата — строка остаётся, замечание — текст схемы', () => {
    const form = formOf(dates);

    form.enter('due', '31.02.2026');

    expect(form.field('due')).toMatchObject({
      value: '31.02.2026',
      issues: ['Дата в виде ГГГГ-ММ-ДД'],
    });
  });

  const days = new ActionInput(
    v.object({
      due: F.day('Срок'),
      plain: v.optional(v.pipe(v.string(), v.isoDate(), v.title('Без F'))),
    }),
  );

  test.each(['due', 'plain'])(
    '%s: дня нет в календаре — так и сказано, значение не принято',
    (name) => {
      const form = formOf(days);

      form.enter(name, '30.02.2027');

      expect(form.field(name)).toMatchObject({
        value: '30.02.2027',
        issues: ['Такого дня нет в календаре'],
      });
      expect(form.readiness().ready).toBe(false);
      expect(form.submit().ok).toBe(false);
      expect(form.field(name).issues).toEqual(['Такого дня нет в календаре']);
    },
  );

  test.each(['due', 'plain'])(
    '%s: не тот вид — вид называет форма, а не схема',
    (name) => {
      const form = formOf(days);

      form.enter(name, 'завтра');

      expect(form.field(name).issues).toEqual(['Нужен день в виде ДД.ММ.ГГГГ']);
    },
  );

  test('F.day: ISO не из календаря — тоже «нет в календаре»', () => {
    const form = formOf(days);

    form.enter('due', '2027-02-30');

    expect(form.field('due').issues).toEqual(['Такого дня нет в календаре']);
  });
});

describe('InputForm.enter — варианты', () => {
  const pick = new ActionInput(
    v.object({
      level: v.optional(
        v.pipe(
          v.picklist(['low', 'high'], 'Выбери уровень'),
          v.title('Уровень'),
        ),
      ),
      pair: v.optional(v.picklist(['a', 'b'])),
      done: v.optional(v.pipe(v.boolean(), v.title('Готово'))),
    }),
  );
  const choices = {
    level: [
      { value: 'low', label: 'Низкий' },
      { value: 'high', label: 'Высокий' },
    ],
    // Значение первого варианта совпадает с подписью второго.
    pair: [
      { value: 'a', label: 'b' },
      { value: 'b', label: 'c' },
    ],
  };

  test('строка — сначала значение варианта, затем подпись', () => {
    const form = formOf(pick, { choices });

    form.enter('level', 'low');
    expect(form.field('level').value).toBe('low');

    form.enter('level', 'Высокий');
    expect(form.field('level').value).toBe('high');
  });

  test('значение варианта побеждает подпись другого варианта', () => {
    const form = formOf(pick, { choices });

    form.enter('pair', 'b');
    expect(form.field('pair').value).toBe('b');

    form.enter('pair', 'c');
    expect(form.field('pair').value).toBe('b');
  });

  test('текст не из вариантов — остаётся строкой, замечание схемы', () => {
    const form = formOf(pick, { choices });

    form.enter('level', 'Средний');

    expect(form.field('level')).toMatchObject({
      value: 'Средний',
      issues: ['Выбери уровень'],
    });
  });

  test('булево: неявные «Да» и «Нет» и само булево значение', () => {
    const form = formOf(pick);

    form.enter('done', 'Да');
    expect(form.field('done').value).toBe(true);

    form.enter('done', 'Нет');
    expect(form.field('done').value).toBe(false);

    form.enter('done', true);
    expect(form.field('done').value).toBe(true);
  });
});

describe('InputForm — clear, restore, reset', () => {
  test('clear очищает поле: empty, обязательное снова требуется', () => {
    const form = formOf(task, { initial: { title: 'Новая' } });

    form.clear('title');

    expect(form.field('title')).toMatchObject({
      value: undefined,
      source: 'empty',
    });
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'title' },
    ]);
  });

  test('restore возвращает начальное значение поля', () => {
    const form = formOf(task, { initial: { title: 'Новая' } });
    form.enter('title', 'Другое');

    form.restore('title');

    expect(form.field('title')).toMatchObject({
      value: 'Новая',
      source: 'initial',
    });
  });

  test('restore поля без начального значения — ничего не меняет', () => {
    const form = formOf(task);
    form.enter('note', 'Срочно');

    form.restore('note');

    expect(form.field('note')).toMatchObject({
      value: 'Срочно',
      source: 'entered',
    });
  });

  test('reset возвращает всё как было: значения, источники, замечания', () => {
    const form = formOf(task, { initial: { title: 'Новая' } });
    form.enter('title', 'Другое');
    form.enter('qty', '0');
    form.enter('note', 'Срочно');
    form.clear('note');

    form.reset();

    expect(form.field('title')).toMatchObject({
      value: 'Новая',
      source: 'initial',
    });
    expect(form.field('qty')).toMatchObject({
      value: undefined,
      source: 'empty',
      issues: [],
    });
    expect(form.field('note').source).toBe('empty');
    expect(form.readiness().ready).toBe(true);
  });
});

describe('InputForm — правка', () => {
  const edit = (version?: number) =>
    formOf(task, {
      initial: { title: 'Хлеб', qty: 2 },
      editing: version === undefined ? {} : { version },
    });

  test('без изменений — причина unchanged и её текст', () => {
    const form = edit(3);

    expect(form.readiness().ready).toBe(false);
    expect(form.readiness().reasons).toEqual([{ kind: 'unchanged' }]);
    expect(reasonOf(form)).toBe('Ничего не изменилось');
  });

  test('правка снимает блок, возврат к исходному — возвращает', () => {
    const form = edit(3);

    form.enter('title', 'Масло');
    expect(form.readiness().ready).toBe(true);
    expect(form.field('title')).toMatchObject({ changed: true });

    form.enter('title', 'Хлеб');
    expect(form.readiness().reasons).toEqual([{ kind: 'unchanged' }]);
  });

  test('число, введённое строкой и равное начальному, — не изменение', () => {
    const form = edit(3);

    form.enter('qty', '2');

    expect(form.field('qty').changed).toBe(false);
    expect(kindsOf(form)).toEqual(['unchanged']);
  });

  test('порядок причин: required → issue → unchanged; reason() — первая', () => {
    const form = formOf(task, {
      initial: { qty: 2 },
      editing: { version: 1 },
    });
    form.reject({ issues: [{ field: 'qty', text: 'Слишком много' }] });

    expect(kindsOf(form)).toEqual(['required', 'issue', 'unchanged']);
    expect(reasonOf(form)).toBe('Заполни: Название');
  });
});

describe('InputForm.submit', () => {
  test('правка: вход целиком, версия правки и requestId', () => {
    const form = formOf(task, {
      initial: { title: 'Хлеб', qty: 2 },
      editing: { version: 3 },
    });
    form.enter('qty', '5');

    const res = form.submit();

    expect(res.ok).toBe(true);
    expect(res.ok && res.value).toStrictEqual({
      input: { title: 'Хлеб', qty: 5 },
      requestId: 'r-1',
      expectedVersion: 3,
    });
  });

  test('создание и правка без версии — ключа expectedVersion нет', () => {
    const created = formOf(task);
    created.enter('title', 'Хлеб');
    const edited = formOf(task, {
      initial: { title: 'Хлеб' },
      editing: {},
    });
    edited.enter('title', 'Масло');

    const first = created.submit();
    const second = edited.submit();
    expect(first.ok && first.value).toStrictEqual({
      input: { title: 'Хлеб' },
      requestId: 'r-1',
    });
    expect(second.ok && second.value).not.toHaveProperty('expectedVersion');
  });

  test('не готова — err с причинами готовности', () => {
    const form = formOf(task);

    const res = form.submit();

    expect(res.ok).toBe(false);
    expect(res.ok ? undefined : res.error).toMatchObject({
      reasons: [{ kind: 'required', field: 'title' }],
    });
  });

  test('готова — вход проходит ActionInput.check', () => {
    const form = formOf(task, { initial: { title: 'Хлеб' } });
    form.enter('qty', '5');

    const res = form.submit();

    expect(res.ok && task.check(res.value.input).ok).toBe(true);
  });
});

describe('InputForm — requestId', () => {
  test('живёт с начала черновика, повторный submit — тот же', () => {
    const form = formOf(task, { initial: { title: 'Хлеб' } });

    const first = form.submit();
    const again = form.submit();

    expect(form.toJSON().requestId).toBe('r-1');
    expect(first.ok && first.value.requestId).toBe('r-1');
    expect(again.ok && again.value.requestId).toBe('r-1');
  });

  test('reset меняет requestId, дальше submit несёт новый', () => {
    const form = formOf(task, { initial: { title: 'Хлеб' } });

    form.reset();
    const res = form.submit();

    expect(form.toJSON().requestId).toBe('r-2');
    expect(res.ok && res.value.requestId).toBe('r-2');
  });

  test('генератор по умолчанию — свой непустой ключ у каждой формы', () => {
    const one = InputForm.of(task, { fields: fieldsOf(task) }).toJSON();
    const two = InputForm.of(task, { fields: fieldsOf(task) }).toJSON();

    expect(one.requestId).toMatch(/\S/);
    expect(one.requestId).not.toBe(two.requestId);
  });
});

describe('InputForm.summary', () => {
  const shown = new ActionInput(
    v.object({
      title: v.pipe(v.string(), v.title('Название')),
      qty: v.pipe(v.number(), v.title('Количество')),
      level: v.pipe(v.picklist(['low', 'high']), v.title('Приоритет')),
      done: v.pipe(v.boolean(), v.title('Готово')),
      note: v.optional(v.pipe(v.string(), v.title('Комментарий'))),
      due: v.pipe(v.string(), v.isoDate(), v.title('Срок')),
      at: v.pipe(v.string(), v.isoDateTime(), v.title('Начало')),
      stamp: v.pipe(v.string(), v.isoTimestamp(), v.title('Создано')),
    }),
  );
  const initial = {
    title: 'Хлеб',
    qty: 3,
    level: 'high',
    done: true,
    due: '2026-12-31',
    at: '2026-12-31T09:05',
    stamp: '2026-03-29T10:30:00.000Z',
  };
  const choices = {
    level: [
      { value: 'low', label: 'Низкий' },
      { value: 'high', label: 'Высокий' },
    ],
  };
  const form = () => formOf(shown, { initial, choices });

  test.each([
    ['title', 'Название: Хлеб'],
    ['qty', 'Количество: 3'],
    ['level', 'Приоритет: Высокий'],
    ['done', 'Готово: Да'],
    ['note', 'Комментарий: —'],
    ['due', 'Срок: 31.12.2026'],
    ['at', 'Начало: 31.12.2026 09:05'],
  ])('%s — «%s»', (name, text) => {
    expect(rowOf(form(), name)).toMatchObject({
      name,
      text,
      label: text.split(':')[0],
    });
  });

  test('булево «Нет»', () => {
    const f = form();
    f.enter('done', false);

    expect(rowOf(f, 'done').text).toBe('Готово: Нет');
  });

  test('timestamp показан в зоне места', () => {
    expect(rowOf(form(), 'stamp').text).toBe('Создано: 29.03.2026 15:30');
  });

  test('правка: changed — только у изменённых полей', () => {
    const f = formOf(shown, { initial, choices, editing: { version: 1 } });
    f.enter('title', 'Масло');

    expect(rowOf(f, 'title')).toMatchObject({
      text: 'Название: Масло',
      changed: true,
    });
    expect(rowOf(f, 'qty').changed).toBe(false);
  });
});

describe('InputForm.reject — отказ сервера', () => {
  const ready = () => formOf(task, { initial: { title: 'Хлеб' } });

  test('замечания схемы ложатся на поля и блокируют готовность', () => {
    const form = ready();

    form.reject({
      issues: [
        { field: 'title', text: 'Слишком длинное' },
        { field: 'title', text: 'Уже есть' },
      ],
    });

    expect(form.field('title').issues).toEqual(['Слишком длинное', 'Уже есть']);
    expect(form.readiness().ready).toBe(false);
    expect(reasonOf(form)).toBe('Исправь: Название');
  });

  test('замечание без поля и поля нет у формы — на форму, поля чисты', () => {
    const form = ready();

    form.reject({
      issues: [{ text: 'Общее' }, { field: 'ghost', text: 'Чужое' }],
    });

    expect(form.toJSON().issues).toEqual([
      { text: 'Общее' },
      { text: 'Чужое' },
    ]);
    for (const field of form.fields()) expect(field.issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
    expect(form.readiness().reasons).toEqual([]);
  });

  test('то же замечание второй раз не дублируется', () => {
    const form = ready();
    const issues = [
      { field: 'title', text: 'Слишком длинное' },
      { text: 'Общее' },
    ];

    form.reject({ issues });
    form.reject({ issues });

    expect(form.toJSON().issues).toEqual([
      { field: 'title', text: 'Слишком длинное' },
      { text: 'Общее' },
    ]);
  });

  test('новый ввод в поле снимает его замечание', () => {
    const form = ready();
    form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] });

    form.enter('title', 'Масло');

    expect(form.field('title').issues).toEqual([]);
    expect(form.toJSON().issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
  });

  const refusal = (over: { readonly field?: string } = {}) => ({
    refusal: {
      code: 'TASK_TOO_MANY_OPEN',
      text: 'Слишком много открытых задач',
      caught: true,
      ...over,
    },
  });

  test('отказ с полем — замечание поля его текстом', () => {
    const form = ready();

    form.reject(refusal({ field: 'title' }));

    expect(form.field('title').issues).toEqual([
      'Слишком много открытых задач',
    ]);
  });

  test.each([
    ['без поля', refusal()],
    ['с полем не из формы', refusal({ field: 'ghost' })],
  ])('отказ %s — на форму', (_, rejection) => {
    const form = ready();

    form.reject(rejection);

    expect(form.toJSON().issues).toEqual([
      { text: 'Слишком много открытых задач' },
    ]);
    for (const field of form.fields()) expect(field.issues).toEqual([]);
  });
});

describe('InputForm.rebase — после конфликта версии', () => {
  const edit = () => {
    const form = formOf(task, {
      initial: { title: 'Хлеб', qty: 2 },
      editing: { version: 3 },
    });
    form.enter('title', 'Масло');
    return form;
  };
  const fresh = fieldsOf(task, { initial: { title: 'Хлеб-2', qty: 5 } });

  test('нетронутое берёт свежее, введённое остаётся, версия новая, requestId тот же', () => {
    const form = edit();

    form.rebase({ fields: fresh, editing: { version: 4 } });

    expect(form.field('qty')).toMatchObject({
      value: 5,
      source: 'initial',
      changed: false,
    });
    expect(form.field('title')).toMatchObject({
      value: 'Масло',
      source: 'entered',
      changed: true,
    });
    expect(form.toJSON()).toMatchObject({
      requestId: 'r-1',
      editing: { version: 4 },
    });
    const res = form.submit();
    expect(res.ok && res.value.expectedVersion).toBe(4);
  });

  test('замечания не мешают: нетронутое поле обновляется', () => {
    const form = edit();
    form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] });

    form.rebase({ fields: fresh, editing: { version: 4 } });

    expect(form.field('qty').value).toBe(5);
    expect(form.field('title').value).toBe('Масло');
  });
});

describe('InputForm — секрет', () => {
  const SECRET = 'S3cr3t-Pass-9Q';
  const login = v.pipe(v.string(), v.nonEmpty('Нужен логин'), v.title('Логин'));
  const required = new ActionInput(
    v.object({
      login,
      password: v.pipe(
        F.secret(v.string()),
        v.nonEmpty('Нужен пароль'),
        v.title('Пароль'),
      ),
    }),
  );
  const optional = new ActionInput(
    v.object({
      login,
      password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
    }),
  );
  const created = (input: ActionInput = required) => {
    const form = formOf(input);
    form.enter('login', 'ivan');
    form.enter('password', SECRET);
    return form;
  };
  /** Правка: логин начальный, секрет задан на сервере (`assigned`), версия 2. */
  const edited = (input: ActionInput = optional) =>
    formOf(input, {
      initial: { login: 'ivan' },
      assigned: ['password'],
      editing: { version: 2 },
    });

  test('создание: введённый секрет уходит в submit().input', () => {
    const res = created().submit();

    expect(res.ok && res.value.input).toStrictEqual({
      login: 'ivan',
      password: SECRET,
    });
  });

  test('значения секрета нет в toJSON(), fields() и summary()', () => {
    const form = created();

    expect(JSON.stringify(form.toJSON())).not.toContain(SECRET);
    expect(JSON.stringify(form.fields())).not.toContain(SECRET);
    expect(JSON.stringify(form.summary(PLACE))).not.toContain(SECRET);
    expect(form.field('password').value).toBeUndefined();
  });

  test('итог: введён — «задано», не введён и не assigned — «не задано»', () => {
    expect(rowOf(created(optional), 'password').text).toBe('Пароль: задано');
    expect(rowOf(formOf(optional), 'password').text).toBe('Пароль: не задано');
  });

  test('обязательный секрет без ввода — причина required', () => {
    const form = formOf(required);
    form.enter('login', 'ivan');

    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'password' },
    ]);
  });

  test('правка, пустой ввод: секрета нет в input, готовность не блокирует, «задано»', () => {
    const form = edited();
    form.enter('login', 'petr');

    const res = form.submit();

    expect(form.readiness().ready).toBe(true);
    expect(res.ok && res.value.input).toStrictEqual({ login: 'petr' });
    expect(rowOf(form, 'password').text).toBe('Пароль: задано');
  });

  test('правка, пустой ввод и больше ничего — «Ничего не изменилось»', () => {
    expect(kindsOf(edited())).toEqual(['unchanged']);
  });

  test('правка, новый ввод: секрет в input, поле changed, блок снят', () => {
    const form = edited();
    form.enter('password', SECRET);

    const res = form.submit();

    expect(form.readiness().ready).toBe(true);
    expect(res.ok && res.value.input).toStrictEqual({
      login: 'ivan',
      password: SECRET,
    });
    expect(rowOf(form, 'password')).toMatchObject({
      text: 'Пароль: задано',
      changed: true,
    });
  });

  test('правка, секрет обязателен по схеме — готовность есть, отправку отвергает схема', () => {
    const form = edited(required);
    form.enter('login', 'petr');

    expect(form.readiness().ready).toBe(true);
    expect(form.submit().ok).toBe(false);
  });
});

describe('InputForm — круг через JSON', () => {
  const draft = () => {
    const form = formOf(task, {
      initial: { title: 'Хлеб', qty: 2 },
      editing: { version: 4 },
    });
    form.enter('title', 'Масло');
    form.enter('qty', '0');
    form.reject({ issues: [{ text: 'Общее' }] });
    form.enter('note', 'Срочно');
    form.clear('note');
    return form;
  };
  const stored = (form: InputForm): unknown =>
    JSON.parse(JSON.stringify(form.toJSON()));

  test('toJSON → fromJson → toJSON — то же, поля и готовность те же', () => {
    const form = draft();
    const json = stored(form);

    const res = InputForm.fromJson(json, task);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.toJSON()).toEqual(form.toJSON());
    expect(res.value.fields()).toEqual(form.fields());
    expect(res.value.readiness().reasons).toEqual(form.readiness().reasons);
  });

  test('toJSON: версия формата 1, requestId и правка', () => {
    expect(draft().toJSON()).toMatchObject({
      form: 1,
      requestId: 'r-1',
      editing: { version: 4 },
    });
  });

  test.each([
    ['чужая версия', { ...(stored(draft()) as object), form: 2 }],
    ['без версии', {}],
    ['не объект: число', 42],
    ['не объект: строка', 'form'],
    ['не объект: null', null],
  ])('%s — err', (_, json) => {
    expect(InputForm.fromJson(json, task).ok).toBe(false);
  });

  /** Поле черновика теста: его портят пределом. */
  const fieldJson = (): ActionField => {
    const [field] = formOf(task).toJSON().fields;
    if (field === undefined) throw new Error('у формы теста нет поля');
    return field;
  };

  test.each<[string, (json: FormJson) => unknown]>([
    [
      'полей больше 64',
      (json) => ({
        ...json,
        fields: Array.from({ length: 65 }, (_, i) => ({
          ...fieldJson(),
          name: `f${i}`,
        })),
      }),
    ],
    [
      'значений больше 64',
      (json) => ({
        ...json,
        values: Object.fromEntries(
          Array.from({ length: 65 }, (_, i) => [`f${i}`, i]),
        ),
      }),
    ],
    [
      'введённых имён больше 64',
      (json) => ({
        ...json,
        entered: Array.from({ length: 65 }, (_, i) => `f${i}`),
      }),
    ],
    [
      'вариантов поля больше 1024',
      (json) => ({
        ...json,
        fields: [
          {
            ...fieldJson(),
            choices: Array.from({ length: 1025 }, (_, i) => ({
              value: String(i),
              label: String(i),
            })),
          },
        ],
      }),
    ],
    [
      'подпись поля длиннее 1024',
      (json) => ({
        ...json,
        fields: [{ ...fieldJson(), label: 'л'.repeat(1025) }],
      }),
    ],
    [
      'имя поля длиннее 256',
      (json) => ({
        ...json,
        fields: [{ ...fieldJson(), name: 'n'.repeat(257) }],
      }),
    ],
    [
      'строка значения длиннее 65536',
      (json) => ({ ...json, values: { title: 'я'.repeat(65_537) } }),
    ],
  ])('черновик сверх предела: %s — негоден', (_name, spoil) => {
    expect(InputForm.fromJson(spoil(formOf(task).toJSON()), task).ok).toBe(
      false,
    );
  });

  test('fromJson: значение и имя секрета из черновика срезаны', () => {
    const SECRET = 'S3cr3t-Pass-9Q';
    const input = new ActionInput(
      v.object({
        login: v.pipe(v.string(), v.title('Логин')),
        password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
      }),
    );
    const json = {
      ...(stored(formOf(input, { initial: { login: 'ivan' } })) as object),
      values: { login: 'ivan', password: SECRET },
      entered: ['password', 'login'],
    };

    const res = InputForm.fromJson(json, input);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(JSON.stringify(res.value.toJSON())).not.toContain(SECRET);
    expect(res.value.toJSON().values).not.toHaveProperty('password');
    expect(res.value.toJSON().entered).toEqual(['login']);
  });

  test('секрет после круга пуст, обязательный секрет снова нужен', () => {
    const SECRET = 'S3cr3t-Pass-9Q';
    const input = new ActionInput(
      v.object({
        password: v.pipe(F.secret(v.string()), v.title('Пароль')),
      }),
    );
    const form = formOf(input);
    form.enter('password', SECRET);

    const json = stored(form);
    const res = InputForm.fromJson(json, input);

    expect(JSON.stringify(json)).not.toContain(SECRET);
    expect(res.ok && res.value.readiness().reasons).toEqual([
      { kind: 'required', field: 'password' },
    ]);
  });
});

describe('InputForm — введённый секрет и перезапуск: имя без значения (D-UI-136)', () => {
  const SECRET = 'S3cr3t-Pass-9Q';
  const login = v.pipe(v.string(), v.nonEmpty('Нужен логин'), v.title('Логин'));
  const optional = new ActionInput(
    v.object({
      login,
      password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
    }),
  );
  const stored = (form: InputForm): Record<string, unknown> =>
    JSON.parse(JSON.stringify(form.toJSON()));
  /** Форма после перезапуска: только то, что лежало в хранилище. */
  const restart = (form: InputForm): InputForm => {
    const res = InputForm.fromJson(stored(form), optional);
    if (!res.ok) throw new Error(res.error.reason);
    return res.value;
  };
  /** Правка: логин изменён, секрет задан на сервере и введён заново сейчас. */
  const edited = () => {
    const form = formOf(optional, {
      initial: { login: 'ivan' },
      assigned: ['password'],
      editing: { version: 2 },
    });
    form.enter('login', 'petr');
    form.enter('password', SECRET);
    return form;
  };
  /** Создание: секрета на сервере нет, человек ввёл необязательный. */
  const created = () => {
    const form = formOf(optional);
    form.enter('login', 'ivan');
    form.enter('password', SECRET);
    return form;
  };

  test('toJSON: имя введённого секрета в `secrets`, значения нет нигде; без введённого — список пуст', () => {
    const json = stored(edited());

    expect(json.secrets).toEqual(['password']);
    expect(JSON.stringify(json)).not.toContain(SECRET);
    expect(stored(formOf(optional)).secrets ?? []).toEqual([]);
  });

  test('после перезапуска правки секрет не задан заново — причина reenter, «Отправить» не готова, текст — «Введи заново: Пароль»', () => {
    const form = restart(edited());

    expect(form.readiness().ready).toBe(false);
    expect(form.readiness().reasons).toEqual([
      { kind: 'reenter', field: 'password' },
    ]);
    expect(form.readiness().reason()).toBe(FORM_TEXTS.reenter('Пароль'));
    expect(form.readiness().reason()).toBe('Введи заново: Пароль');
  });

  test('после перезапуска создания необязательный секрет — тоже reenter: пустым он не уходит', () => {
    const form = restart(created());

    expect(form.readiness().reasons).toEqual([
      { kind: 'reenter', field: 'password' },
    ]);
    expect(form.submit().ok).toBe(false);
  });

  test('submit после перезапуска — отказ с причиной reenter, вызова без секрета нет', () => {
    const res = restart(edited()).submit();

    expect(res.ok).toBe(false);
    expect(!res.ok && res.error.reasons).toEqual([
      { kind: 'reenter', field: 'password' },
    ]);
  });

  test('значение в итоге после перезапуска — не «задано» как ввод: поле не changed, источник пуст', () => {
    const form = restart(edited());

    expect(form.field('password')).toMatchObject({
      source: 'empty',
      changed: false,
      value: undefined,
    });
    expect(rowOf(form, 'password').changed).toBe(false);
  });

  test('секрет введён заново: причины нет, секрет уходит во вход, в JSON — снова имя без значения', () => {
    const form = restart(edited());

    form.enter('password', SECRET);
    const res = form.submit();

    expect(form.readiness().ready).toBe(true);
    expect(res.ok && res.value.input).toStrictEqual({
      login: 'petr',
      password: SECRET,
    });
    expect(stored(form).secrets).toEqual(['password']);
    expect(JSON.stringify(stored(form))).not.toContain(SECRET);
  });

  test('пустой ввод («оставить как есть») и clear снимают требование: ключа секрета во входе нет', () => {
    for (const drop of [
      (form: InputForm) => form.enter('password', ''),
      (form: InputForm) => form.clear('password'),
    ]) {
      const form = restart(edited());

      drop(form);
      const res = form.submit();

      expect(form.readiness().ready).toBe(true);
      expect(res.ok && res.value.input).toStrictEqual({ login: 'petr' });
      expect(stored(form).secrets ?? []).toEqual([]);
    }
  });

  test('второй перезапуск без нового ввода: требование сохранено, причина прежняя', () => {
    const first = restart(edited());

    const second = restart(first);

    expect(stored(first).secrets).toEqual(['password']);
    expect(second.readiness().reasons).toEqual([
      { kind: 'reenter', field: 'password' },
    ]);
  });

  test('reset — всё как в начале: требования нет', () => {
    const form = restart(edited());

    form.reset();

    expect(kindsOf(form)).not.toContain('reenter');
    expect(stored(form).secrets ?? []).toEqual([]);
  });

  test.each([
    ['поле не секрет', 'login'],
    ['поля нет в форме', 'ghost'],
  ])('имя в `secrets`, где %s: игнорируется, причины нет', (_, name) => {
    const json = { ...stored(edited()), secrets: [name] };

    const res = InputForm.fromJson(json, optional);

    expect(res.ok).toBe(true);
    expect(res.ok && kindsOf(res.value)).not.toContain('reenter');
  });

  test('`secrets` не массив строк — черновик негоден', () => {
    const json = { ...stored(edited()), secrets: 'password' };

    expect(InputForm.fromJson(json, optional).ok).toBe(false);
  });
});

describe('InputForm — секрет: замечание без значения', () => {
  const BAD = 'not-a-secret-42';
  /** Замечание есть, значения в нём нет; точный формат — у `IssueText`. */
  const closed = expect.stringMatching(/\S/);
  const input = new ActionInput(
    v.object({
      login: v.pipe(v.string(), v.title('Логин')),
      token: v.pipe(
        F.secret(v.string()),
        v.regex(/^[A-Z0-9]{8}$/),
        v.title('Ключ'),
      ),
    }),
  );
  /** Форма с введённым секретом вне схемы: замечание уже в поле. */
  const form = () => {
    const created = formOf(input, { initial: { login: 'ivan' } });
    created.enter('token', BAD);
    return created;
  };

  test('enter: текст замечания общий, значения нет нигде', () => {
    const f = form();

    expect(f.field('token').issues).toEqual([closed]);
    expect(f.field('token').issues.join()).not.toContain(BAD);
    expect(f.readiness().reasons).toEqual([
      { kind: 'issue', field: 'token', text: closed },
    ]);
    expect(JSON.stringify(f.toJSON())).not.toContain(BAD);
    expect(JSON.stringify(f.fields())).not.toContain(BAD);
    expect(JSON.stringify(f.readiness())).not.toContain(BAD);
  });

  test('submit не готов: значения нет в отказе отправки', () => {
    const res = form().submit();

    expect(res.ok).toBe(false);
    expect(res.ok ? undefined : res.error.reasons).toEqual([
      { kind: 'issue', field: 'token', text: closed },
    ]);
    expect(JSON.stringify(res)).not.toContain(BAD);
  });

  test('отказ сервера по замечанию схемы: значения нет в форме', () => {
    const checked = input.check({ login: 'ivan', token: BAD });
    const f = formOf(input, { initial: { login: 'ivan' } });
    f.reject(checked.ok ? { issues: [] } : checked.error);

    expect(f.field('token').issues).toEqual([closed]);
    expect(f.field('token').issues.join()).not.toContain(BAD);
    expect(JSON.stringify(f.toJSON())).not.toContain(BAD);
  });
});

describe('InputForm — секрет: пустой ввод и начальное значение', () => {
  const SECRET = 'S3cr3t-Pass-9Q';
  const input = new ActionInput(
    v.object({
      login: v.pipe(v.string(), v.title('Логин')),
      password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
    }),
  );
  const edited = () =>
    formOf(input, {
      initial: { login: 'ivan' },
      assigned: ['password'],
      editing: { version: 2 },
    });

  test('enter пустой строкой = clear: ключа нет во входе, changed false, source не entered', () => {
    const form = edited();
    form.enter('login', 'petr');
    form.enter('password', SECRET);

    form.enter('password', '');

    expect(form.field('password')).toMatchObject({
      value: undefined,
      source: 'empty',
      changed: false,
      assigned: true,
    });
    const res = form.submit();
    expect(res.ok && res.value.input).toStrictEqual({ login: 'petr' });
  });

  test('restore секрета в правке = clear: введённый снят, changed false, ключа нет', () => {
    const form = edited();
    form.enter('login', 'petr');
    form.enter('password', SECRET);

    form.restore('password');

    expect(form.field('password')).toMatchObject({
      value: undefined,
      source: 'empty',
      changed: false,
      assigned: true,
    });
    const res = form.submit();
    expect(res.ok && res.value.input).toStrictEqual({ login: 'petr' });
  });

  test('initial секрета срезан уже в fields()', () => {
    const form = formOf(input, {
      initial: { login: 'ivan', password: SECRET },
    });

    expect(form.field('password').value).toBeUndefined();
    expect(form.field('password')).not.toHaveProperty('initial');
    expect(JSON.stringify(form.fields())).not.toContain(SECRET);
  });

  test('создание: введённый секрет не помечается изменённым', () => {
    const form = formOf(input);
    form.enter('login', 'ivan');
    form.enter('password', SECRET);

    expect(form.field('password').changed).toBe(false);
  });
});

describe('InputForm — замечание на всю форму', () => {
  const ready = () => formOf(task, { initial: { title: 'Хлеб', qty: 2 } });

  test('submit снимает замечание формы', () => {
    const form = ready();
    form.reject({ issues: [{ text: 'Общее' }] });

    const res = form.submit();

    expect(res.ok).toBe(true);
    expect(form.toJSON().issues).toEqual([]);
  });

  test.each([
    ['enter', (form: InputForm) => form.enter('title', 'Масло')],
    ['clear', (form: InputForm) => form.clear('title')],
    ['restore', (form: InputForm) => form.restore('title')],
  ])('%s снимает замечание формы', (_, act) => {
    const form = ready();
    form.reject({
      issues: [{ text: 'Общее' }, { field: 'ghost', text: 'Чужое' }],
    });

    act(form);

    expect(form.toJSON().issues).toEqual([]);
  });

  test('отказ, rebase и submit — тот же ключ черновика', () => {
    const form = formOf(task, {
      initial: { title: 'Хлеб', qty: 2 },
      editing: { version: 3 },
    });
    form.enter('title', 'Масло');
    form.reject({ issues: [{ text: 'Общее' }] });

    form.rebase({
      fields: fieldsOf(task, { initial: { title: 'Хлеб-2', qty: 5 } }),
      editing: { version: 4 },
    });

    expect(form.toJSON()).toMatchObject({ requestId: 'r-1', issues: [] });
    const res = form.submit();
    expect(res.ok && res.value).toMatchObject({
      requestId: 'r-1',
      expectedVersion: 4,
    });
  });
});

describe('InputForm — зона даты', () => {
  const stamped = new ActionInput(
    v.object({
      at: v.pipe(
        v.string(),
        v.isoTimestamp('Момент в виде ISO'),
        v.title('Момент'),
      ),
    }),
  );
  const at = '31.12.2026 09:05';

  test('без зоны текст timestamp не разбирается: остаётся строкой, замечание схемы', () => {
    const form = InputForm.of(stamped, {
      fields: fieldsOf(stamped),
      requestIds: counter(),
    });

    form.enter('at', at);

    expect(form.field('at')).toMatchObject({
      value: at,
      issues: ['Момент в виде ISO'],
    });
  });

  test('зона формы — момент разбирается по ней', () => {
    const form = InputForm.of(stamped, {
      fields: fieldsOf(stamped),
      requestIds: counter(),
      timeZone: 'Asia/Oral',
    });

    form.enter('at', at);

    expect(form.field('at')).toMatchObject({
      value: '2026-12-31T04:05:00.000Z',
      issues: [],
    });
  });

  test('fromJson с генератором: reset берёт подставленный ключ', () => {
    const json = InputForm.of(stamped, {
      fields: fieldsOf(stamped),
      requestIds: counter(),
      timeZone: 'Asia/Oral',
    }).toJSON();

    const res = InputForm.fromJson(json, stamped, {
      timeZone: 'Asia/Oral',
      requestIds: () => 'r-9',
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.toJSON().requestId).toBe('r-1');
    res.value.reset();
    expect(res.value.toJSON().requestId).toBe('r-9');
  });
});

describe('InputForm — F.sensitive в форме: обычное поле', () => {
  const CONTACT = 'ivan@example.org';
  const input = new ActionInput(
    v.object({
      login: v.pipe(v.string(), v.title('Логин')),
      contact: v.optional(v.pipe(F.sensitive(v.string()), v.title('Контакт'))),
    }),
  );
  const edited = () =>
    formOf(input, {
      initial: { login: 'ivan', contact: CONTACT },
      editing: { version: 2 },
    });

  test('правка: начальное значение подставлено в поле, toJSON и итог', () => {
    const form = edited();

    expect(form.field('contact')).toMatchObject({
      value: CONTACT,
      source: 'initial',
    });
    expect(form.toJSON().values).toMatchObject({ contact: CONTACT });
    expect(form.field('contact').value).toBe(CONTACT);
    expect(JSON.stringify(form.summary(PLACE))).toContain(CONTACT);
  });

  test('ввод нового значения: оно в input и в итоге', () => {
    const form = edited();
    form.enter('contact', 'petr@example.org');

    const res = form.submit();

    expect(res.ok && res.value.input).toStrictEqual({
      login: 'ivan',
      contact: 'petr@example.org',
    });
    expect(rowOf(form, 'contact').changed).toBe(true);
    expect(JSON.stringify(form.summary(PLACE))).toContain('petr@example.org');
  });
});

describe('InputForm — межполевая проверка схемы входа', () => {
  const TEXT = 'Нужно заполнить хотя бы одно';
  const input = new ActionInput(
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

  test('заполнено одно поле — замечания нет', () => {
    const form = formOf(input);
    form.enter('a', 'x');

    expect(form.field('a').issues).toEqual([]);
    expect(form.field('b').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
  });

  const both = () => {
    const form = formOf(input);
    form.enter('a', 'x');
    form.enter('b', 'y');
    return form;
  };

  test('заполнены оба и нарушают — замечание у b сразу после ввода, текст схемы', () => {
    const form = both();

    expect(form.field('b').issues).toEqual([TEXT]);
    expect(form.field('a').issues).toEqual([]);
  });

  const secretInput = new ActionInput(
    v.pipe(
      v.object({
        a: v.optional(F.secret(v.string())),
        b: v.optional(F.secret(v.string())),
      }),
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

  test('участники — секреты: текст замечания скрыт, значений нет в полях и в toJSON', () => {
    const form = formOf(secretInput);
    form.enter('a', 'секрет-а');
    form.enter('b', 'секрет-б');

    expect(form.field('b').issues).toHaveLength(1);
    expect(form.readiness().reasons).toEqual([
      { kind: 'issue', field: 'b', text: expect.any(String) },
    ]);
    expect(JSON.stringify(form.readiness())).not.toContain('секрет-');
    const fields = JSON.stringify(form.fields());
    expect(fields).not.toContain('секрет-а');
    expect(fields).not.toContain('секрет-б');
    const json = JSON.stringify(form.toJSON());
    expect(json).not.toContain('секрет-а');
    expect(json).not.toContain('секрет-б');
  });

  test('замечание блокирует готовность причиной issue у b', () => {
    const readiness = both().readiness();

    expect(readiness.ready).toBe(false);
    expect(readiness.reasons).toEqual([
      { kind: 'issue', field: 'b', text: TEXT },
    ]);
  });

  test('submit при нарушении — err с замечанием b', () => {
    const res = both().submit();

    expect(res.ok).toBe(false);
    expect(res.ok ? undefined : res.error.reasons).toEqual([
      { kind: 'issue', field: 'b', text: TEXT },
    ]);
  });

  test('правка a (не b) исправляет нарушение: замечание исчезло, форма готова', () => {
    const form = both();

    form.clear('a');

    expect(form.field('b').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
    expect(form.submit().ok).toBe(true);
  });

  test('правка b тоже снимает замечание', () => {
    const form = both();

    form.clear('b');

    expect(form.field('b').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
  });

  test('отказ сервера тем же замечанием, что живое межполевое, не дублирует и не залипает', () => {
    const form = both();

    form.reject({ issues: [{ field: 'b', text: TEXT }] });

    expect(form.field('b').issues).toEqual([TEXT]);
    form.clear('a');
    expect(form.field('b').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
  });

  test('toJSON замечания не несёт, после fromJson оно вычислено снова', () => {
    const form = both();
    const json = JSON.parse(JSON.stringify(form.toJSON()));

    expect(json.issues).toEqual([]);
    const res = InputForm.fromJson(json, input);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.field('b').issues).toEqual([TEXT]);
    expect(res.value.readiness().ready).toBe(false);
  });
});

describe('InputForm — служебное поле (F.service) форму не меняет', () => {
  const build = (mark: (s: v.GenericSchema) => v.GenericSchema) =>
    new ActionInput(
      v.object({
        title: v.pipe(v.string(), v.nonEmpty('Нужно'), v.title('Название')),
        trace: v.optional(mark(v.pipe(v.string(), v.title('След')))),
      }),
    );
  const plain = build((s) => s);
  const marked = build((s) => F.service(s));

  test('поля, готовность и сводка — те же, что у поля без метки', () => {
    const a = formOf(plain);
    const b = formOf(marked);
    expect(b.fields()).toEqual(a.fields());
    expect(b.readiness()).toEqual(a.readiness());

    for (const form of [a, b]) {
      form.enter('title', 'Хлеб');
      form.enter('trace', 'x1');
    }

    expect(b.fields()).toEqual(a.fields());
    expect(b.readiness()).toEqual(a.readiness());
    expect(b.field('trace').value).toBe('x1');
  });

  test('отправка — тот же вход, значение служебного поля уходит', () => {
    const forms = [formOf(plain), formOf(marked)];
    for (const form of forms) {
      form.enter('title', 'Хлеб');
      form.enter('trace', 'x1');
    }

    const [a, b] = forms.map((form) => form.submit());

    expect(a?.ok && a.value.input).toStrictEqual({
      title: 'Хлеб',
      trace: 'x1',
    });
    expect(b?.ok && b.value.input).toStrictEqual({
      title: 'Хлеб',
      trace: 'x1',
    });
  });
});
