import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import {
  fieldOf,
  formOf,
  kindsOf,
  PLACE,
  visibleOf,
} from '../../testing/ui-form-bench.fixture';
import { fieldWhen } from '../schema/field-when';
import { ActionInput } from '../screen/action-input';
import { InputForm } from './input-form';
import { FORM_TEXTS } from './input-form.const';

// Условные поля формы (D-UI-135): поле с `fieldWhen` скрыто, пока условие
// ложно. Скрытое — не обязательное, без замечаний, вне input, итога и маршрута;
// его значение, «введено» и замечания состояния форма помнит.

const ORG_TEXT = 'Нужно название';

const lead = new ActionInput(
  v.object({
    kind: v.pipe(v.picklist(['person', 'org'], 'Выберите вид'), v.title('Вид')),
    org: v.optional(
      v.pipe(
        v.string(),
        v.nonEmpty(ORG_TEXT),
        v.title('Организация'),
        fieldWhen({ field: 'kind', in: ['org'] }),
      ),
    ),
    qty: v.optional(
      v.pipe(
        v.number('Введите количество'),
        v.minValue(1, 'Не меньше одного'),
        v.title('Количество'),
      ),
    ),
    note: v.optional(v.pipe(v.string(), v.title('Заметка'))),
  }),
);

describe('InputForm — условное поле скрыто, пока условие ложно', () => {
  test('условие не выполнено: visible false, поле не требуется', () => {
    const form = formOf(lead);

    expect(fieldOf(form, 'org').visible).toBe(false);
    expect(visibleOf(form)).toEqual(['kind', 'qty', 'note']);
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'kind' },
    ]);
  });

  test('kind person: org не мешает ни готовности, ни submit, ни итогу, ни маршруту', () => {
    const form = formOf(lead);
    form.enter('kind', 'person');

    const res = form.submit();

    expect(fieldOf(form, 'org').visible).toBe(false);
    expect(form.readiness().ready).toBe(true);
    expect(res.ok && res.value.input).toStrictEqual({ kind: 'person' });
    expect(form.summary(PLACE).map((row) => row.name)).toEqual([
      'kind',
      'qty',
      'note',
    ]);
    expect(form.route().steps.map((step) => step.name)).toEqual([
      'kind',
      'qty',
      'note',
    ]);
  });

  test('kind org: поле видимо и обязательно', () => {
    const form = formOf(lead);

    form.enter('kind', 'org');

    expect(fieldOf(form, 'org').visible).toBe(true);
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'org' },
    ]);
    expect(form.summary(PLACE).map((row) => row.name)).toContain('org');
  });

  test('введённое до скрытия значение возвращается вместе с видимостью', () => {
    const form = formOf(lead);
    form.enter('kind', 'org');
    form.enter('org', 'ACME');

    form.enter('kind', 'person');
    expect(fieldOf(form, 'org')).toMatchObject({
      visible: false,
      value: 'ACME',
      source: 'entered',
    });
    const hidden = form.submit();
    expect(hidden.ok && hidden.value.input).toStrictEqual({ kind: 'person' });

    form.enter('kind', 'org');
    expect(fieldOf(form, 'org')).toMatchObject({
      visible: true,
      value: 'ACME',
      source: 'entered',
    });
    const shown = form.submit();
    expect(shown.ok && shown.value.input).toStrictEqual({
      kind: 'org',
      org: 'ACME',
    });
  });

  test('описание условия идёт в поле формы', () => {
    const form = formOf(lead);

    expect(fieldOf(form, 'org').when).toEqual({ field: 'kind', in: ['org'] });
    expect(fieldOf(form, 'note')).not.toHaveProperty('when');
  });

  test('замечание скрытого поля не показывается и не блокирует; в состоянии остаётся', () => {
    const form = formOf(lead);
    form.enter('kind', 'person');
    form.reject({ issues: [{ field: 'org', text: 'Название занято' }] });

    expect(fieldOf(form, 'org').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
    expect(form.toJSON().issues).toEqual([
      { field: 'org', text: 'Название занято' },
    ]);
  });

  test('замечание, пока поле было скрыто, возвращается вместе с видимостью', () => {
    const form = formOf(lead);
    form.enter('kind', 'person');
    form.reject({ issues: [{ field: 'org', text: 'Название занято' }] });

    form.enter('kind', 'org');

    expect(fieldOf(form, 'org').issues).toEqual(['Название занято']);
    expect(form.readiness().reasons).toContainEqual({
      kind: 'issue',
      field: 'org',
      text: 'Название занято',
    });
  });

  test('замечание поля в видимом состоянии, затем скрытие: замечаний на скрытое нет', () => {
    const form = formOf(lead);
    form.enter('kind', 'org');
    form.enter('org', '');
    expect(fieldOf(form, 'org').issues).toEqual([ORG_TEXT]);

    form.enter('kind', 'person');

    expect(fieldOf(form, 'org').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
  });
});

describe('InputForm — цепочка условий', () => {
  const chain = new ActionInput(
    v.object({
      a: v.pipe(v.picklist(['yes', 'no']), v.title('A')),
      b: v.optional(
        v.pipe(
          v.string(),
          v.title('B'),
          fieldWhen({ field: 'a', in: ['yes'] }, { optional: true }),
        ),
      ),
      c: v.optional(
        v.pipe(
          v.string(),
          v.title('C'),
          fieldWhen({ field: 'b', filled: true }, { optional: true }),
        ),
      ),
      d: v.optional(
        v.pipe(
          v.string(),
          v.title('D'),
          fieldWhen({ not: { field: 'b', filled: true } }, { optional: true }),
        ),
      ),
    }),
  );

  test('b скрыто — условие c видит «нет значения», хотя значение b осталось в форме', () => {
    const form = formOf(chain);
    form.enter('a', 'yes');
    form.enter('b', 'x');
    form.enter('c', 'y');

    form.enter('a', 'no');

    expect(fieldOf(form, 'b')).toMatchObject({ visible: false, value: 'x' });
    expect(fieldOf(form, 'c')).toMatchObject({ visible: false, value: 'y' });
    expect(visibleOf(form)).toEqual(['a', 'd']);
    const res = form.submit();
    expect(res.ok && res.value.input).toStrictEqual({ a: 'no' });
  });
});

describe('InputForm — правка с условными полями', () => {
  const edit = () =>
    formOf(lead, {
      initial: { kind: 'person', org: 'Старая', note: 'n' },
      editing: { version: 2 },
    });

  test('скрытое поле с начальным значением не идёт во вход', () => {
    const form = edit();
    form.enter('note', 'm');

    const res = form.submit();

    expect(res.ok && res.value.input).toStrictEqual({
      kind: 'person',
      note: 'm',
    });
  });

  test('изменение только скрытого поля не снимает «Ничего не изменилось»', () => {
    const form = edit();
    expect(kindsOf(form)).toEqual(['unchanged']);

    form.enter('org', 'Новая');

    expect(kindsOf(form)).toEqual(['unchanged']);
    expect(form.submit().ok).toBe(false);
  });

  test('изменение видимого поля снимает блок, и org всё равно не идёт во вход', () => {
    const form = edit();
    form.enter('org', 'Новая');

    form.enter('note', 'm');

    expect(form.readiness().ready).toBe(true);
    const res = form.submit();
    expect(res.ok && res.value.input).toStrictEqual({
      kind: 'person',
      note: 'm',
    });
  });

  test('скрытое поле не входит в итог правки', () => {
    const form = edit();
    form.enter('org', 'Новая');

    expect(form.summary(PLACE).map((row) => row.name)).not.toContain('org');
  });
});

describe('InputForm — очистка условного поля', () => {
  test('в правке условное поле с начальным значением очищается как обязательное', () => {
    const form = formOf(lead, {
      initial: { kind: 'org', org: 'ACME' },
      editing: { version: 2 },
    });

    expect(fieldOf(form, 'org').clearable).toBe(true);
    expect(form.clear('org')).toEqual({ ok: true });

    expect(fieldOf(form, 'org')).toMatchObject({
      value: undefined,
      visible: true,
      source: 'empty',
    });
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'org' },
    ]);
  });

  test('условие необязательно при видимости: очистка в правке — отказ, как у необязательного', () => {
    const input = new ActionInput(
      v.object({
        kind: v.picklist(['person', 'org']),
        org: v.optional(
          v.pipe(
            v.string(),
            v.title('Организация'),
            fieldWhen({ field: 'kind', in: ['org'] }, { optional: true }),
          ),
        ),
      }),
    );
    const form = formOf(input, {
      initial: { kind: 'org', org: 'ACME' },
      editing: { version: 2 },
    });

    expect(fieldOf(form, 'org').clearable).toBe(false);
    expect(form.clear('org')).toEqual({
      ok: false,
      reason: FORM_TEXTS.clearRefused,
    });
  });
});

describe('InputForm — v.forward и скрытый участник', () => {
  const TEXT = 'Заполни одно из двух';
  const pair = new ActionInput(
    v.pipe(
      v.object({
        mode: v.pipe(v.picklist(['one', 'both']), v.title('Режим')),
        a: v.optional(v.pipe(v.string(), v.title('А'))),
        b: v.optional(
          v.pipe(
            v.string(),
            v.title('Б'),
            fieldWhen({ field: 'mode', in: ['both'] }),
          ),
        ),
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

  const both = () => {
    const form = formOf(pair);
    form.enter('mode', 'both');
    form.enter('a', 'x');
    form.enter('b', 'y');
    return form;
  };

  test('видимые участники нарушают — замечание у b', () => {
    const form = both();

    expect(fieldOf(form, 'b').issues).toEqual([TEXT]);
    expect(form.readiness().ready).toBe(false);
  });

  test('b скрыто: замечание не показывается, готовность не блокируется, сервер принимает', () => {
    const form = both();

    form.enter('mode', 'one');

    expect(fieldOf(form, 'b')).toMatchObject({ visible: false, issues: [] });
    expect(form.readiness().reasons).toEqual([]);
    const res = form.submit();
    expect(res.ok && res.value.input).toStrictEqual({ mode: 'one', a: 'x' });
  });

  test('b снова видимо: замечание считается заново', () => {
    const form = both();
    form.enter('mode', 'one');

    form.enter('mode', 'both');

    expect(fieldOf(form, 'b').issues).toEqual([TEXT]);
    expect(form.readiness().reasons).toEqual([
      { kind: 'issue', field: 'b', text: TEXT },
    ]);
  });

  test('правка a при видимом b снимает замечание', () => {
    const form = both();

    form.clear('a');

    expect(fieldOf(form, 'b').issues).toEqual([]);
    expect(form.readiness().ready).toBe(true);
  });
});

describe('InputForm — условные поля через JSON', () => {
  const stored = (form: InputForm): Record<string, unknown> =>
    JSON.parse(JSON.stringify(form.toJSON()));

  const draft = () => {
    const form = formOf(lead);
    form.enter('kind', 'org');
    form.enter('org', 'ACME');
    form.enter('kind', 'person');
    return form;
  };

  test('значения и «введено» скрытых сохранены в toJSON', () => {
    const json = draft().toJSON();

    expect(json.values).toMatchObject({ kind: 'person', org: 'ACME' });
    expect(json.entered).toContain('org');
  });

  test('круг toJSON → fromJson: видимость вычисляется заново, поля те же', () => {
    const form = draft();

    const res = InputForm.fromJson(stored(form), lead);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.toJSON()).toEqual(form.toJSON());
    expect(res.value.fields()).toEqual(form.fields());
    expect(fieldOf(res.value, 'org')).toMatchObject({
      visible: false,
      value: 'ACME',
      when: { field: 'kind', in: ['org'] },
    });
  });

  test('после круга скрытое поле возвращается видимым с прежним значением', () => {
    const res = InputForm.fromJson(stored(draft()), lead);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    res.value.enter('kind', 'org');

    expect(fieldOf(res.value, 'org')).toMatchObject({
      visible: true,
      value: 'ACME',
    });
  });
});

describe('InputForm.route — маршрут по видимым полям', () => {
  test('видимые поля по порядку; total растёт с ответами', () => {
    const form = formOf(lead);

    expect(form.route().steps.map((step) => step.name)).toEqual([
      'kind',
      'qty',
      'note',
    ]);
    expect(form.route().total).toBe(3);

    form.enter('kind', 'org');

    expect(form.route().steps.map((step) => step.name)).toEqual([
      'kind',
      'org',
      'qty',
      'note',
    ]);
    expect(form.route().total).toBe(4);
  });

  test('шаг: имя, подпись, состояние filled / empty / issue и changed', () => {
    const form = formOf(lead);
    form.enter('kind', 'org');
    form.enter('qty', '0');

    expect(form.route().steps).toEqual([
      { name: 'kind', label: 'Вид', state: 'filled', changed: false },
      { name: 'org', label: 'Организация', state: 'empty', changed: false },
      { name: 'qty', label: 'Количество', state: 'issue', changed: false },
      { name: 'note', label: 'Заметка', state: 'empty', changed: false },
    ]);
  });

  test('issue приоритетнее filled: поле с замечанием заполнено, но шаг — issue', () => {
    const form = formOf(lead);
    form.enter('qty', '0');

    expect(fieldOf(form, 'qty').value).toBe(0);
    expect(form.route().steps.find((step) => step.name === 'qty')?.state).toBe(
      'issue',
    );
  });

  test('начальное значение — filled, как введённое', () => {
    const form = formOf(lead, { initial: { kind: 'person', note: 'n' } });

    expect(form.route().steps.map((step) => step.state)).toEqual([
      'filled',
      'empty',
      'filled',
    ]);
  });

  test('changed в правке: только у изменённых шагов', () => {
    const form = formOf(lead, {
      initial: { kind: 'person', note: 'n' },
      editing: { version: 1 },
    });
    form.enter('note', 'm');

    expect(form.route().steps.map((step) => [step.name, step.changed])).toEqual(
      [
        ['kind', false],
        ['qty', false],
        ['note', true],
      ],
    );
  });

  test('position и text: «Шаг N/M» по порядку видимых полей', () => {
    const form = formOf(lead);
    form.enter('kind', 'org');
    const route = form.route();

    expect(route.position('kind')).toEqual({ number: 1, total: 4 });
    expect(route.position('org')).toEqual({ number: 2, total: 4 });
    expect(route.text('org')).toBe('Шаг 2/4');
    expect(route.text('note')).toBe('Шаг 4/4');
  });

  test('скрытое и неизвестное поле: position и text — undefined', () => {
    const route = formOf(lead).route();

    expect(route.position('org')).toBeUndefined();
    expect(route.text('org')).toBeUndefined();
    expect(route.position('ghost')).toBeUndefined();
    expect(route.text('ghost')).toBeUndefined();
  });
});
