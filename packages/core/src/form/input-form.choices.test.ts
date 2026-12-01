import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import {
  fieldOf,
  formOf,
  kindsOf,
  reasonOf,
  rowOf,
} from '../../testing/ui-form-bench.fixture';
import { ActionInput } from '../screen/action-input';
import { CodeDefect } from '../screen/code-defect';
import { InputForm } from './input-form';
import { FORM_TEXTS } from './input-form.const';

// Множественный выбор (D-UI-135): набор вариантов как значение поля — `toggle`,
// `enter` набором, готовность, итог, правка, отправка и круг через JSON.

const DAYS = [
  { value: 'mon', label: 'Пн' },
  { value: 'tue', label: 'Вт' },
  { value: 'wed', label: 'Ср' },
  { value: 'thu', label: 'Чт' },
];

const MIN_TEXT = 'Выбери хотя бы два';
const MAX_TEXT = 'Выбери не больше трёх';
const UNKNOWN_TEXT = 'Нет такого дня';

const week = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
    days: v.pipe(
      v.array(v.picklist(['mon', 'tue', 'wed', 'thu'], UNKNOWN_TEXT)),
      v.minLength(2, MIN_TEXT),
      v.maxLength(3, MAX_TEXT),
      v.title('Дни'),
    ),
  }),
);

const optional = new ActionInput(
  v.object({
    tags: v.optional(v.pipe(v.array(v.picklist(['a', 'b'])), v.title('Метки'))),
  }),
);

/** Форма недели: название задано, подписи вариантов — от кода. */
const weekOf = (setup: Parameters<typeof formOf>[1] = {}) =>
  formOf(week, {
    initial: { title: 'Неделя' },
    choices: { days: DAYS },
    ...setup,
  });

describe('InputForm.toggle — добавить или снять вариант', () => {
  test('по значению и по подписи: добавляет, повторное нажатие снимает', () => {
    const form = weekOf();

    form.toggle('days', 'mon');
    expect(fieldOf(form, 'days').value).toEqual(['mon']);

    form.toggle('days', 'Вт');
    expect(fieldOf(form, 'days').value).toEqual(['mon', 'tue']);

    form.toggle('days', 'mon');
    expect(fieldOf(form, 'days').value).toEqual(['tue']);

    form.toggle('days', 'Вт');
    expect(fieldOf(form, 'days').value).toBeUndefined();
  });

  test('значение варианта побеждает подпись другого варианта — как у enter', () => {
    const form = formOf(optional, {
      choices: {
        tags: [
          { value: 'a', label: 'b' },
          { value: 'b', label: 'c' },
        ],
      },
    });

    form.toggle('tags', 'b');

    expect(fieldOf(form, 'tags').value).toEqual(['b']);
  });

  test('порядок набора — порядок вариантов, а не порядок нажатий', () => {
    const form = weekOf();

    form.toggle('days', 'thu');
    form.toggle('days', 'mon');
    form.toggle('days', 'wed');

    expect(fieldOf(form, 'days').value).toEqual(['mon', 'wed', 'thu']);
    expect(fieldOf(form, 'days').source).toBe('entered');
  });

  test('в пределах схемы замечаний нет', () => {
    const form = weekOf();

    form.toggle('days', 'mon');
    form.toggle('days', 'tue');

    expect(fieldOf(form, 'days').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
  });

  test('сверх maxLength вариант добавляется, замечание — текстом схемы', () => {
    const form = weekOf();
    for (const day of ['mon', 'tue', 'wed']) form.toggle('days', day);

    form.toggle('days', 'thu');

    expect(fieldOf(form, 'days')).toMatchObject({
      value: ['mon', 'tue', 'wed', 'thu'],
      issues: [MAX_TEXT],
    });
    expect(form.readiness().reasons).toEqual([
      { kind: 'issue', field: 'days', text: MAX_TEXT },
    ]);
  });

  test('снятие ниже минимума — замечание схемы, значение остаётся', () => {
    const form = weekOf();
    form.toggle('days', 'mon');
    form.toggle('days', 'tue');

    form.toggle('days', 'tue');

    expect(fieldOf(form, 'days')).toMatchObject({
      value: ['mon'],
      issues: [MIN_TEXT],
    });
    expect(reasonOf(form)).toBe('Исправьте: Дни');
  });

  test('следующее нажатие пересчитывает замечание: исправили — замечания нет', () => {
    const form = weekOf();
    form.toggle('days', 'mon');
    expect(fieldOf(form, 'days').issues).toEqual([MIN_TEXT]);

    form.toggle('days', 'tue');

    expect(fieldOf(form, 'days').issues).toEqual([]);
  });

  test('снят последний вариант — значения нет, но «введено» помнится', () => {
    const form = weekOf();
    form.toggle('days', 'mon');

    form.toggle('days', 'mon');

    expect(fieldOf(form, 'days').value).toBeUndefined();
    expect(form.toJSON().values).not.toHaveProperty('days');
    expect(form.toJSON().entered).toContain('days');
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'days' },
    ]);
  });

  test('неизвестный вариант — как enter: замечание на поле', () => {
    const form = weekOf();

    form.toggle('days', 'Пятница');

    expect(fieldOf(form, 'days').issues).toEqual([UNKNOWN_TEXT]);
    expect(form.readiness().ready).toBe(false);
  });

  test('поле не choices — CodeDefect', () => {
    const form = weekOf();

    expect(() => form.toggle('title', 'x')).toThrow(CodeDefect);
  });

  test('нет такого поля — CodeDefect', () => {
    const form = weekOf();

    expect(() => form.toggle('ghost', 'x')).toThrow(CodeDefect);
  });
});

describe('InputForm.toggleBlock — можно ли добавить вариант', () => {
  test('невыбранный при набранном пределе — причина `many`; набор не меняется', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue', 'wed']);

    const reason = form.toggleBlock('days', 'thu');

    expect(reason).toBe(FORM_TEXTS.many(3));
    expect(fieldOf(form, 'days').value).toEqual(['mon', 'tue', 'wed']);
    expect(fieldOf(form, 'days').issues).toEqual([]);
  });

  test('выбранный снимается всегда — и когда набор сверх предела', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue', 'wed', 'thu']);

    expect(form.toggleBlock('days', 'mon')).toBeUndefined();
    expect(form.toggleBlock('days', 'thu')).toBeUndefined();
    expect(form.toggleBlock('days', 'mon')).toBeUndefined();
  });

  test('в пределах набора — добавлять можно', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue']);

    expect(form.toggleBlock('days', 'wed')).toBeUndefined();
  });

  test('освободилось место — невыбранный снова добавляется', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue', 'wed']);

    form.toggle('days', 'tue');

    expect(form.toggleBlock('days', 'thu')).toBeUndefined();
  });

  test('подпись варианта — как у `toggle`: выбранный находится по подписи', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue', 'wed']);

    expect(form.toggleBlock('days', 'Пн')).toBeUndefined();
    expect(form.toggleBlock('days', 'Чт')).toBe(FORM_TEXTS.many(3));
  });

  test('у набора без предела `maxLength` — всегда можно', () => {
    const form = formOf(optional, { choices: { tags: DAYS.slice(0, 2) } });
    form.enter('tags', ['a']);

    expect(form.toggleBlock('tags', 'b')).toBeUndefined();
  });

  test('у поля не набора предел не действует — `undefined`', () => {
    expect(weekOf().toggleBlock('title', 'text')).toBeUndefined();
  });

  test('нет поля — `CodeDefect`', () => {
    expect(() => weekOf().toggleBlock('ghost', 'x')).toThrow(CodeDefect);
  });
});

describe('InputForm.enter — набор целиком', () => {
  test('массив строк — набор целиком, source entered', () => {
    const form = weekOf();

    form.enter('days', ['mon', 'wed']);

    expect(fieldOf(form, 'days')).toMatchObject({
      value: ['mon', 'wed'],
      source: 'entered',
      issues: [],
    });
  });

  test('строка у choices — набор из одного варианта', () => {
    const form = weekOf();

    form.enter('days', 'mon');

    expect(fieldOf(form, 'days').value).toEqual(['mon']);
  });

  test('пустая строка — пустой набор, а не вариант из пустой строки', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue']);

    form.enter('days', '');

    expect(fieldOf(form, 'days').value).toBeUndefined();
    expect(form.toJSON().values).not.toHaveProperty('days');
  });

  test('массив у поля не choices — CodeDefect, а не склейка через пробел', () => {
    const form = weekOf();

    expect(() => form.enter('title', ['a', 'b'])).toThrow(CodeDefect);
    expect(fieldOf(form, 'title').value).toBe('Неделя');
  });

  test('новый набор заменяет прежний, а не дополняет', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue']);

    form.enter('days', ['wed', 'thu']);

    expect(fieldOf(form, 'days').value).toEqual(['wed', 'thu']);
  });

  test('пустой набор — значения нет: ключа в values нет, entered сохранён', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue']);

    form.enter('days', []);

    expect(fieldOf(form, 'days').value).toBeUndefined();
    expect(form.toJSON().values).not.toHaveProperty('days');
    expect(form.toJSON().entered).toContain('days');
  });

  test('набор вне схемы — замечание схемы, набор не теряется', () => {
    const form = weekOf();

    form.enter('days', ['mon']);

    expect(fieldOf(form, 'days')).toMatchObject({
      value: ['mon'],
      issues: [MIN_TEXT],
    });
  });
});

describe('InputForm — готовность и итог множественного выбора', () => {
  test('обязательное choices с пустым набором — причина required', () => {
    const form = weekOf();

    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'days' },
    ]);
    expect(reasonOf(form)).toBe('Заполните: Дни');

    form.enter('days', []);
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'days' },
    ]);
  });

  test('необязательное choices с пустым набором готовность не держит; итог — «—»', () => {
    const form = formOf(optional);

    expect(form.readiness().ready).toBe(true);
    expect(rowOf(form, 'tags').text).toBe('Метки: —');
  });

  test('итог: подписи вариантов через запятую', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'wed']);

    expect(rowOf(form, 'days').text).toBe('Дни: Пн, Ср');
  });

  test('итог: пустой набор — «—»', () => {
    const form = weekOf();
    form.toggle('days', 'mon');
    form.toggle('days', 'mon');

    expect(rowOf(form, 'days').text).toBe('Дни: —');
  });

  test('итог без подписей кода — подпись равна значению', () => {
    const form = formOf(week, { initial: { title: 'Неделя' } });
    form.enter('days', ['mon', 'tue']);

    expect(rowOf(form, 'days').text).toBe('Дни: mon, tue');
  });
});

describe('InputForm — правка множественного выбора', () => {
  const edit = () =>
    weekOf({
      initial: { title: 'Неделя', days: ['mon', 'tue'] },
      editing: { version: 2 },
    });

  test('начальный набор: значение, source initial, changed false', () => {
    expect(fieldOf(edit(), 'days')).toMatchObject({
      value: ['mon', 'tue'],
      source: 'initial',
      changed: false,
    });
  });

  test('тот же набор в другом порядке ввода — не изменение', () => {
    const form = edit();

    form.enter('days', ['tue', 'mon']);

    expect(fieldOf(form, 'days').changed).toBe(false);
    expect(kindsOf(form)).toEqual(['unchanged']);
  });

  test('отличие набора — changed, блок «ничего не изменилось» снят', () => {
    const form = edit();

    form.toggle('days', 'wed');

    expect(fieldOf(form, 'days').changed).toBe(true);
    expect(form.readiness().ready).toBe(true);
    expect(rowOf(form, 'days')).toMatchObject({
      text: 'Дни: Пн, Вт, Ср',
      changed: true,
    });
  });

  test('возврат к начальному набору возвращает блок', () => {
    const form = edit();
    form.toggle('days', 'wed');

    form.toggle('days', 'wed');

    expect(fieldOf(form, 'days').changed).toBe(false);
    expect(kindsOf(form)).toEqual(['unchanged']);
  });

  test('restore возвращает начальный набор', () => {
    const form = edit();
    form.enter('days', ['wed', 'thu']);

    form.restore('days');

    expect(fieldOf(form, 'days')).toMatchObject({
      value: ['mon', 'tue'],
      source: 'initial',
    });
  });
});

describe('InputForm.submit — набор уходит массивом', () => {
  test('input несёт набор массивом, requestId и вход проходит ActionInput.check', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'wed']);

    const res = form.submit();

    expect(res.ok && res.value.input).toStrictEqual({
      title: 'Неделя',
      days: ['mon', 'wed'],
    });
    expect(res.ok && week.check(res.value.input).ok).toBe(true);
  });

  test('необязательное choices с пустым набором — ключа в input нет', () => {
    const form = formOf(optional);
    form.toggle('tags', 'a');
    form.toggle('tags', 'a');

    const res = form.submit();

    expect(res.ok && res.value.input).toStrictEqual({});
  });

  test('набор вне схемы — отправка не готова, причина issue', () => {
    const form = weekOf();
    form.enter('days', ['mon']);

    const res = form.submit();

    expect(res.ok).toBe(false);
    expect(res.ok ? undefined : res.error.reasons).toEqual([
      { kind: 'issue', field: 'days', text: MIN_TEXT },
    ]);
  });
});

describe('InputForm — множественный выбор через JSON', () => {
  const stored = (form: InputForm): Record<string, unknown> =>
    JSON.parse(JSON.stringify(form.toJSON()));

  test('набор в values и initial переживает круг toJSON → fromJson → toJSON', () => {
    const form = weekOf({
      initial: { title: 'Неделя', days: ['mon', 'tue'] },
      editing: { version: 1 },
    });
    form.toggle('days', 'wed');

    const json = stored(form);
    const res = InputForm.fromJson(json, week);

    expect(json.values).toEqual({
      title: 'Неделя',
      days: ['mon', 'tue', 'wed'],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.toJSON()).toEqual(form.toJSON());
    expect(res.value.fields()).toEqual(form.fields());
    expect(res.value.readiness().reasons).toEqual(form.readiness().reasons);
  });

  test('набор в черновике приводится к порядку вариантов и без дублей', () => {
    const form = weekOf();
    form.enter('days', ['mon', 'tue']);
    const json = {
      ...stored(form),
      values: { title: 'Неделя', days: ['wed', 'mon', 'mon'] },
    };

    const res = InputForm.fromJson(json, week);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.toJSON().values).toMatchObject({ days: ['mon', 'wed'] });
  });

  test('вид choices с подписями вариантов переживает круг', () => {
    const form = weekOf();
    const res = InputForm.fromJson(stored(form), week);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(fieldOf(res.value, 'days')).toMatchObject({
      kind: 'choices',
      choices: DAYS,
      limits: { minLength: 2, maxLength: 3 },
    });
  });
});
