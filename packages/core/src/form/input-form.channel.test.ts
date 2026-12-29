import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import {
  fieldsOf,
  formOf,
  PLACE,
  reasonOf,
} from '../../testing/ui-form-bench.fixture';
import { fieldWhen } from '../schema/field-when';
import type { Place } from '../screen/action-context.types';
import { ActionInput } from '../screen/action-input';
import { InputForm } from './input-form';
import { FORM_TEXTS } from './input-form.const';

// Ядро для канала-мастера (D-UI-135): тексты `FORM_TEXTS`,
// значение одного поля `valueText`, причина блокировки поля `blockOf`,
// замечания формы без поля `notes`, признак длинного текста в `fields()` и
// в черновике. Регистр новых текстов — «ты».

const UTC: Place = { timeZone: 'UTC', locale: 'ru-RU' };

const DAYS = [
  { value: 'mon', label: 'Пн' },
  { value: 'tue', label: 'Вт' },
  { value: 'wed', label: 'Ср' },
  { value: 'thu', label: 'Чт' },
];

describe('FORM_TEXTS — тексты для канала', () => {
  test('экспортируется из входа пакета тем же объектом', async () => {
    const entry = await import('../index');

    expect(Object.hasOwn(entry, 'FORM_TEXTS')).toBe(true);
    expect((entry as Record<string, unknown>).FORM_TEXTS).toBe(FORM_TEXTS);
  });

  test('secretHint — оставить как есть', () => {
    expect(FORM_TEXTS.secretHint).toBe('Пустой ввод — оставить как есть');
  });

  test('conflict — свежие значения подставлены, введённое осталось', () => {
    expect(FORM_TEXTS.conflict).toBe(
      'Данные изменились — свежие значения подставлены, введённое осталось',
    );
  });

  test('неизвестный исход — отдельные предложения, канал собирает из них', () => {
    expect([
      FORM_TEXTS.unsure,
      FORM_TEXTS.stillRunning,
      FORM_TEXTS.check,
      FORM_TEXTS.superseded,
    ]).toEqual([
      'Записалось ли, неизвестно.',
      'Прошлая отправка ещё выполняется.',
      'Проверь, прежде чем повторить.',
      'Эта отправка не записана, а прошлая могла записаться. Проверь, прежде чем отправлять ещё раз.',
    ]);
  });

  test('reenter — «Введи заново: <подпись>», помещается в тост 200 знаков', () => {
    expect(FORM_TEXTS.reenter('Пароль')).toBe('Введи заново: Пароль');
    expect(FORM_TEXTS.reenter('Пароль').length).toBeLessThanOrEqual(200);
  });

  test('conflict помещается в тост 200 знаков', () => {
    expect(FORM_TEXTS.conflict.length).toBeLessThanOrEqual(200);
  });

  test.each([
    ['date', 'Формат: ДД.ММ.ГГГГ'],
    ['datetime', 'Формат: ДД.ММ.ГГГГ ЧЧ:ММ'],
    ['timestamp', 'Формат: ДД.ММ.ГГГГ ЧЧ:ММ'],
  ] as const)('format(%s) — «%s»', (format, text) => {
    expect(FORM_TEXTS.format(format)).toBe(text);
  });

  test.each([
    [1, 'Выбери хотя бы 1'],
    [2, 'Выбери хотя бы 2'],
    [10, 'Выбери хотя бы 10'],
  ])('few(%i) — «%s»', (n, text) => {
    expect(FORM_TEXTS.few(n)).toBe(text);
  });

  test.each([
    [1, 'Не больше 1 — сними один из выбранных'],
    [3, 'Не больше 3 — сними один из выбранных'],
  ])('many(%i) — «%s»', (m, text) => {
    expect(FORM_TEXTS.many(m)).toBe(text);
  });
});

describe('InputForm.valueText — значение одного поля', () => {
  const shown = new ActionInput(
    v.object({
      title: v.pipe(v.string(), v.title('Название')),
      qty: v.pipe(v.number(), v.title('Количество')),
      level: v.pipe(v.picklist(['low', 'high']), v.title('Приоритет')),
      days: v.optional(
        v.pipe(
          v.array(v.picklist(['mon', 'tue', 'wed', 'thu'])),
          v.title('Дни'),
        ),
      ),
      done: v.pipe(v.boolean(), v.title('Готово')),
      note: v.optional(v.pipe(v.string(), v.title('Комментарий'))),
      due: v.pipe(v.string(), v.isoDate(), v.title('Срок')),
      at: v.pipe(v.string(), v.isoDateTime(), v.title('Начало')),
      stamp: v.pipe(v.string(), v.isoTimestamp(), v.title('Создано')),
      password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
    }),
  );
  const initial = {
    title: 'Хлеб',
    qty: 3,
    level: 'high',
    days: ['mon', 'wed'],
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
    days: DAYS,
  };
  const form = () => formOf(shown, { initial, choices });

  test.each([
    ['title', 'Хлеб'],
    ['qty', '3'],
    ['level', 'Высокий'],
    ['days', 'Пн, Ср'],
    ['done', 'Да'],
    ['due', '31.12.2026'],
    ['at', '31.12.2026 09:05'],
    ['stamp', '29.03.2026 15:30'],
  ])(
    '%s — «%s» (подпись варианта, подписи набора, Да, дата в зоне места)',
    (name, text) => {
      expect(form().valueText(name, PLACE)).toBe(text);
    },
  );

  test('булево «Нет»', () => {
    const f = form();
    f.enter('done', false);

    expect(f.valueText('done', PLACE)).toBe(FORM_TEXTS.no);
  });

  test('набор — подписи через запятую в порядке вариантов, а не нажатий', () => {
    const f = form();
    f.enter('days', []);
    f.toggle('days', 'thu');
    f.toggle('days', 'mon');
    f.toggle('days', 'tue');

    expect(f.valueText('days', PLACE)).toBe('Пн, Вт, Чт');
  });

  test('timestamp — в зоне переданного места', () => {
    expect(form().valueText('stamp', UTC)).toBe('29.03.2026 10:30');
  });

  test('значения нет — undefined: необязательное пустое', () => {
    expect(form().valueText('note', PLACE)).toBeUndefined();
  });

  test('значения нет — undefined: пустая строка', () => {
    const f = form();
    f.enter('title', '');

    expect(f.valueText('title', PLACE)).toBeUndefined();
  });

  test('значения нет — undefined: набор снят целиком', () => {
    const f = form();
    f.enter('days', []);

    expect(f.valueText('days', PLACE)).toBeUndefined();
  });

  test('секрет не задан — «не задано», а не undefined', () => {
    expect(form().valueText('password', PLACE)).toBe(FORM_TEXTS.secretUnset);
  });

  test('секрет введён — «задано», значения в тексте нет', () => {
    const f = form();
    f.enter('password', 'S3cr3t-Pass-9Q');

    const text = f.valueText('password', PLACE);

    expect(text).toBe(FORM_TEXTS.secretSet);
    expect(text).not.toContain('S3cr3t');
  });

  test('секрет задан на сервере (правка) — «задано»', () => {
    const f = formOf(shown, {
      initial,
      choices,
      assigned: ['password'],
      editing: { version: 1 },
    });

    expect(f.valueText('password', PLACE)).toBe(FORM_TEXTS.secretSet);
  });

  test('текст — то же значение, что в строке итога после «Подпись: »', () => {
    const f = form();
    f.enter('password', 'S3cr3t-Pass-9Q');
    for (const row of f.summary(PLACE)) {
      const text = f.valueText(row.name, PLACE) ?? FORM_TEXTS.empty;

      expect(row.text).toBe(`${row.label}: ${text}`);
    }
    const empty = formOf(shown, { choices });
    for (const row of empty.summary(PLACE)) {
      const text = empty.valueText(row.name, PLACE) ?? FORM_TEXTS.empty;

      expect(row.text).toBe(`${row.label}: ${text}`);
    }
  });
});

describe('InputForm.blockOf — почему с поля нельзя идти дальше', () => {
  const MIN_TEXT = 'Нужно хотя бы два дня';
  const MAX_TEXT = 'Слишком много дней';
  const week = new ActionInput(
    v.object({
      title: v.pipe(
        v.string(),
        v.nonEmpty('Название не может быть пустым'),
        v.maxLength(10, 'Название длиннее десяти'),
        v.title('Название'),
      ),
      qty: v.optional(
        v.pipe(
          v.number('Введи количество'),
          v.minValue(1, 'Не меньше одного'),
          v.title('Количество'),
        ),
      ),
      days: v.pipe(
        v.array(v.picklist(['mon', 'tue', 'wed', 'thu'])),
        v.minLength(2, MIN_TEXT),
        v.maxLength(3, MAX_TEXT),
        v.title('Дни'),
      ),
      tags: v.optional(
        v.pipe(
          v.array(v.picklist(['a', 'b', 'c'])),
          v.minLength(2, MIN_TEXT),
          v.title('Метки'),
        ),
      ),
    }),
  );
  const weekOf = (setup: Parameters<typeof formOf>[1] = {}) =>
    formOf(week, {
      initial: { title: 'Неделя' },
      choices: {
        days: DAYS,
        tags: [
          { value: 'a', label: 'А' },
          { value: 'b', label: 'Б' },
          { value: 'c', label: 'В' },
        ],
      },
      ...setup,
    });

  test('обязательное пустое — тот же текст, что даёт готовность', () => {
    const form = formOf(week, { choices: { days: DAYS } });

    expect(form.blockOf('title')).toBe('Заполни: Название');
    expect(form.blockOf('days')).toBe('Заполни: Дни');
    expect(reasonOf(form)).toBe('Заполни: Название, Дни');
  });

  test('обязательное заполнено — undefined', () => {
    expect(weekOf().blockOf('title')).toBeUndefined();
  });

  test('необязательное пустое — undefined', () => {
    const form = weekOf();

    expect(form.blockOf('qty')).toBeUndefined();
    expect(form.blockOf('tags')).toBeUndefined();
  });

  test('пустая строка у обязательного — «Заполни», а не замечание схемы', () => {
    const form = weekOf();
    form.enter('title', '');

    expect(form.field('title').issues).not.toEqual([]);
    expect(form.blockOf('title')).toBe('Заполни: Название');
  });

  test('замечание поля — его текст', () => {
    const form = weekOf();
    form.enter('qty', '0');

    expect(form.blockOf('qty')).toBe('Не меньше одного');
  });

  test('замечание сервера на поле — его текст, правка снимает', () => {
    const form = weekOf();
    form.reject({ issues: [{ field: 'title', text: 'Уже есть' }] });

    expect(form.blockOf('title')).toBe('Уже есть');

    form.enter('title', 'Другая');

    expect(form.blockOf('title')).toBeUndefined();
  });

  test('отказ домена с полем — текст отказа', () => {
    const form = weekOf();
    form.reject({
      refusal: {
        code: 'TOO_MANY',
        text: 'Слишком много задач',
        caught: true,
        field: 'title',
      },
    });

    expect(form.blockOf('title')).toBe('Слишком много задач');
  });

  test('соседнее поле замечанием не затронуто', () => {
    const form = weekOf();
    form.enter('qty', '0');

    expect(form.blockOf('title')).toBeUndefined();
  });

  test('choices ниже минимума — few(minLength) вместо текста схемы', () => {
    const form = weekOf();
    form.toggle('days', 'mon');

    expect(form.field('days').issues).toEqual([MIN_TEXT]);
    expect(form.blockOf('days')).toBe(FORM_TEXTS.few(2));
    expect(form.blockOf('days')).toBe('Выбери хотя бы 2');
  });

  test('необязательное choices ниже минимума — тоже few', () => {
    const form = weekOf();
    form.toggle('tags', 'a');

    expect(form.blockOf('tags')).toBe('Выбери хотя бы 2');
  });

  test('choices выше максимума — many(maxLength) вместо текста схемы', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue', 'wed', 'thu']);

    expect(form.field('days').issues).toEqual([MAX_TEXT]);
    expect(form.blockOf('days')).toBe(FORM_TEXTS.many(3));
    expect(form.blockOf('days')).toBe('Не больше 3 — сними один из выбранных');
  });

  test('choices в пределах — undefined, снятие лишнего снимает блок', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue', 'wed', 'thu']);

    form.toggle('days', 'thu');

    expect(form.blockOf('days')).toBeUndefined();
  });

  test('choices с нулём выбранных у обязательного — «Заполни», а не few', () => {
    const form = weekOf();
    form.toggle('days', 'mon');
    form.toggle('days', 'mon');

    expect(form.blockOf('days')).toBe('Заполни: Дни');
  });

  test('замечание сервера на choices в пределах — его текст, а не few/many', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue']);
    form.reject({ issues: [{ field: 'days', text: 'Понедельник занят' }] });

    expect(form.blockOf('days')).toBe('Понедельник занят');
  });

  test('readiness() не меняется: причина — прежнее «Исправь» с текстом схемы', () => {
    const form = weekOf();
    form.toggle('days', 'mon');

    expect(form.readiness().reasons).toEqual([
      { kind: 'issue', field: 'days', text: MIN_TEXT },
    ]);
    expect(reasonOf(form)).toBe('Исправь: Дни');
  });

  describe('условные поля', () => {
    const ORG_TEXT = 'Нужно название';
    const lead = new ActionInput(
      v.object({
        kind: v.pipe(
          v.picklist(['person', 'org'], 'Выбери вид'),
          v.title('Вид'),
        ),
        org: v.optional(
          v.pipe(
            v.string(),
            v.nonEmpty(ORG_TEXT),
            v.title('Организация'),
            fieldWhen({ field: 'kind', in: ['org'] }),
          ),
        ),
      }),
    );

    test('видимое условно-обязательное пустое — «Заполни», как у готовности', () => {
      const form = formOf(lead);
      form.enter('kind', 'org');

      expect(form.blockOf('org')).toBe('Заполни: Организация');
      expect(reasonOf(form)).toBe('Заполни: Организация');
    });

    test('условно-обязательное заполнено — undefined', () => {
      const form = formOf(lead);
      form.enter('kind', 'org');
      form.enter('org', 'ACME');

      expect(form.blockOf('org')).toBeUndefined();
    });

    test('скрытое поле — undefined, даже с замечанием в состоянии', () => {
      const form = formOf(lead);
      form.enter('kind', 'org');
      form.enter('org', '');
      form.reject({ issues: [{ field: 'org', text: 'Занято' }] });

      form.enter('kind', 'person');

      expect(form.field('org').visible).toBe(false);
      expect(form.blockOf('org')).toBeUndefined();
    });
  });

  describe('секрет', () => {
    const login = new ActionInput(
      v.object({
        password: v.pipe(
          F.secret(v.string()),
          v.nonEmpty('Нужен пароль'),
          v.title('Пароль'),
        ),
      }),
    );

    test('обязательный секрет не задан — «Заполни»', () => {
      expect(formOf(login).blockOf('password')).toBe('Заполни: Пароль');
    });

    test('секрет введён — undefined', () => {
      const form = formOf(login);
      form.enter('password', 'S3cr3t-Pass-9Q');

      expect(form.blockOf('password')).toBeUndefined();
    });

    test('необязательный секрет, введённый до перезапуска: после восстановления — «Введи заново: Пароль» (D-UI-136)', () => {
      const optional = new ActionInput(
        v.object({
          note: v.optional(v.string()),
          password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
        }),
      );
      const form = formOf(optional);
      form.enter('password', 'S3cr3t-Pass-9Q');
      const restored = InputForm.fromJson(
        JSON.parse(JSON.stringify(form.toJSON())),
        optional,
      );

      expect(restored.ok && restored.value.blockOf('password')).toBe(
        'Введи заново: Пароль',
      );
      expect(restored.ok && restored.value.blockOf('note')).toBeUndefined();
    });
  });

  describe('межполевая проверка', () => {
    const TEXT = 'Нужно заполнить только одно';
    const pair = new ActionInput(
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

    test('замечание межполевой проверки — на поле-адресате, текстом схемы', () => {
      const form = formOf(pair);
      form.enter('a', 'x');
      form.enter('b', 'y');

      expect(form.blockOf('b')).toBe(TEXT);
      expect(form.blockOf('a')).toBeUndefined();
    });
  });
});

describe('InputForm.notes — замечания формы без поля', () => {
  const task = new ActionInput(
    v.object({
      title: v.pipe(
        v.string(),
        v.nonEmpty('Название не может быть пустым'),
        v.title('Название'),
      ),
      qty: v.optional(v.pipe(v.number(), v.title('Количество'))),
    }),
  );
  const ready = () => formOf(task, { initial: { title: 'Хлеб', qty: 2 } });

  test('у новой формы замечаний нет', () => {
    expect(ready().notes()).toEqual([]);
  });

  test('отказ домена без поля — текст отказа', () => {
    const form = ready();

    form.reject({
      refusal: {
        code: 'TASK_TOO_MANY_OPEN',
        text: 'Слишком много открытых задач',
        caught: true,
      },
    });

    expect(form.notes()).toEqual(['Слишком много открытых задач']);
  });

  test('замечание схемы без поля и замечание с полем не из формы — оба в notes, в порядке прихода', () => {
    const form = ready();

    form.reject({
      issues: [
        { text: 'Общее' },
        { field: 'title', text: 'Слишком длинное' },
        { field: 'ghost', text: 'Чужое' },
        { text: 'Ещё общее' },
      ],
    });

    expect(form.notes()).toEqual(['Общее', 'Чужое', 'Ещё общее']);
  });

  test('замечание поля в notes не входит, а у поля остаётся', () => {
    const form = ready();

    form.reject({ issues: [{ field: 'title', text: 'Слишком длинное' }] });

    expect(form.notes()).toEqual([]);
    expect(form.field('title').issues).toEqual(['Слишком длинное']);
  });

  test('то же замечание второй раз не дублируется', () => {
    const form = ready();

    form.reject({ issues: [{ text: 'Общее' }] });
    form.reject({ issues: [{ text: 'Общее' }] });

    expect(form.notes()).toEqual(['Общее']);
  });

  test('замечание формы отправку не держит: готовность прежняя', () => {
    const form = ready();

    form.reject({ issues: [{ text: 'Общее' }] });

    expect(form.readiness().ready).toBe(true);
    expect(form.notes()).toEqual(['Общее']);
  });

  test.each([
    ['enter', (form: InputForm) => form.enter('title', 'Масло')],
    ['clear', (form: InputForm) => form.clear('qty')],
    ['restore', (form: InputForm) => form.restore('title')],
    ['reset', (form: InputForm) => form.reset()],
    [
      'rebase',
      (form: InputForm) =>
        form.rebase({
          fields: fieldsOf(task, { initial: { title: 'Хлеб-2', qty: 5 } }),
        }),
    ],
    ['submit', (form: InputForm) => void form.submit()],
  ])('%s снимает замечания формы', (_, act) => {
    const form = ready();
    form.reject({ issues: [{ text: 'Общее' }] });

    act(form);

    expect(form.notes()).toEqual([]);
  });

  test('toggle множественного выбора снимает замечания формы', () => {
    const form = formOf(
      new ActionInput(
        v.object({
          days: v.optional(
            v.pipe(v.array(v.picklist(['mon', 'tue'])), v.title('Дни')),
          ),
        }),
      ),
      { choices: { days: DAYS } },
    );
    form.reject({ issues: [{ text: 'Общее' }] });

    form.toggle('days', 'mon');

    expect(form.notes()).toEqual([]);
  });

  test('проверка схемы всей формы при submit — замечание формы, а не поля', () => {
    const TEXT = 'Нужно заполнить хотя бы одно';
    const either = new ActionInput(
      v.pipe(
        v.object({ a: v.optional(v.string()), b: v.optional(v.string()) }),
        v.check(({ a, b }) => a !== undefined || b !== undefined, TEXT),
      ),
    );
    const form = formOf(either);

    const res = form.submit();

    expect(res.ok).toBe(false);
    expect(form.notes()).toEqual([TEXT]);
    for (const field of form.fields()) expect(field.issues).toEqual([]);
  });

  test('круг через JSON сохраняет замечания формы', () => {
    const form = ready();
    form.reject({ issues: [{ text: 'Общее' }] });

    const res = InputForm.fromJson(
      JSON.parse(JSON.stringify(form.toJSON())),
      task,
    );

    expect(res.ok && res.value.notes()).toEqual(['Общее']);
  });
});
