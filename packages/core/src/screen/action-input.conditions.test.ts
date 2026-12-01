import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { formOf } from '../../testing/ui-form-bench.fixture';
import type { InputSchema } from '../manifest/screen-def.types';
import { FIELD_TEXTS } from '../schema/field-texts.const';
import { fieldWhen } from '../schema/field-when';
import { ActionInput } from './action-input';

// Условные поля на сервере (D-UI-135): условное поле в схеме
// необязательное, поэтому `check` срезает ключи скрытых и проверяет исходной
// схемой — без пересборки. Видимое условно-обязательное поле без значения
// получает замечание `FIELD_TEXTS.required` — то же, что форма считает
// причиной `required`.

const WHEN_ORG = fieldWhen({ field: 'kind', in: ['org'] });
const NEED_ORG = 'Нужно название';

const lead = new ActionInput(
  v.object({
    kind: v.picklist(['person', 'org']),
    org: v.optional(v.pipe(v.string(), v.nonEmpty(NEED_ORG), WHEN_ORG)),
  }),
);

describe('ActionInput.check — скрытые поля', () => {
  test('обязательное скрытое поле: ключа нет — вход принят, выход без ключа', () => {
    expect(lead.check({ kind: 'person' })).toEqual({
      ok: true,
      value: { kind: 'person' },
    });
  });

  test('ключ скрытого отбрасывается из выхода, его значение не проверяется', () => {
    const res = lead.check({ kind: 'person', org: 42 });

    expect(res.ok && res.value).toStrictEqual({ kind: 'person' });
  });

  test('условие выполнено — поле видимо: замечание схемы одно, без «Заполните»', () => {
    expect(lead.check({ kind: 'org', org: '' })).toEqual({
      ok: false,
      error: { issues: [{ field: 'org', text: NEED_ORG }] },
    });
    expect(lead.check({ kind: 'org', org: 'ACME' })).toEqual({
      ok: true,
      value: { kind: 'org', org: 'ACME' },
    });
  });

  test('видимое условно-обязательное без значения — замечание «Заполните»', () => {
    expect(lead.check({ kind: 'org' })).toEqual({
      ok: false,
      error: { issues: [{ field: 'org', text: FIELD_TEXTS.required }] },
    });
  });

  test('условие необязательно и при видимости: замечания нет', () => {
    const input = new ActionInput(
      v.object({
        kind: v.picklist(['person', 'org']),
        org: v.optional(
          v.pipe(
            v.string(),
            v.nonEmpty(NEED_ORG),
            fieldWhen({ field: 'kind', in: ['org'] }, { optional: true }),
          ),
        ),
      }),
    );

    expect(input.check({ kind: 'org' })).toEqual({
      ok: true,
      value: { kind: 'org' },
    });
  });

  test('управляющего поля нет: условие не выполнено, замечание только у управляющего', () => {
    const res = lead.check({});

    expect(res.ok ? [] : res.error.issues.map((issue) => issue.field)).toEqual([
      'kind',
    ]);
  });

  test('видимое поле и скрытый сосед: замечание видимого прежнее, скрытый молчит', () => {
    const input = new ActionInput(
      v.object({
        kind: v.picklist(['person', 'org']),
        title: v.pipe(v.string(), v.nonEmpty('Нужен заголовок')),
        org: v.optional(v.pipe(v.string(), v.nonEmpty(NEED_ORG), WHEN_ORG)),
      }),
    );

    expect(input.check({ kind: 'person', title: '' })).toEqual({
      ok: false,
      error: { issues: [{ field: 'title', text: 'Нужен заголовок' }] },
    });
  });
});

describe('ActionInput.check — корень схемы прежний', () => {
  const shape = {
    kind: v.picklist(['a', 'b']),
    extra: v.optional(
      v.pipe(
        v.string(),
        v.nonEmpty('Нужно'),
        fieldWhen({ field: 'kind', in: ['b'] }),
      ),
    ),
  };

  test('v.object: неизвестный ключ срезается, как прежде; скрытый — тоже', () => {
    const input = new ActionInput(v.object(shape));

    const res = input.check({ kind: 'a', extra: 'x', ghost: 1 });

    expect(res.ok && res.value).toStrictEqual({ kind: 'a' });
  });

  test('v.strictObject: ключ скрытого не даёт «неизвестный ключ», чужой — даёт', () => {
    const input = new ActionInput(v.strictObject(shape));

    const hidden = input.check({ kind: 'a', extra: 'x' });
    const ghost = input.check({ kind: 'a', ghost: 1 });

    expect(hidden.ok && hidden.value).toStrictEqual({ kind: 'a' });
    expect(ghost.ok).toBe(false);
    expect(
      ghost.ok ? [] : ghost.error.issues.map((issue) => issue.field),
    ).toEqual(['ghost']);
  });

  test('v.looseObject: неизвестный ключ остаётся в выходе, скрытый — нет', () => {
    const input = new ActionInput(
      UiScene.bypass<InputSchema>(v.looseObject(shape)),
    );

    const res = input.check({ kind: 'a', extra: 'x', ghost: 1 });

    expect(res.ok && res.value).toStrictEqual({ kind: 'a', ghost: 1 });
  });

  test.each([
    ['v.object', (m: string) => v.object(shape, m)],
    ['v.strictObject', (m: string) => v.strictObject(shape, m)],
    [
      'v.looseObject',
      (m: string) => UiScene.bypass<InputSchema>(v.looseObject(shape, m)),
    ],
  ])(
    '%s: текст ошибки корня сохраняется — не объект даёт то же замечание',
    (_, root) => {
      const input = new ActionInput(
        root('Ожидался объект полей') as InputSchema,
      );

      expect(input.check(42)).toEqual({
        ok: false,
        error: { issues: [{ text: 'Ожидался объект полей' }] },
      });
    },
  );

  test('v.forward(v.partialCheck(...)) на корне проверяется исходной схемой', () => {
    const TEXT = 'Только одно из двух';
    const input = new ActionInput(
      v.pipe(
        v.object({
          kind: v.picklist(['one', 'both']),
          a: v.optional(v.string()),
          b: v.optional(
            v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['both'] })),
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

    expect(input.check({ kind: 'both', a: 'x', b: 'y' })).toEqual({
      ok: false,
      error: { issues: [{ field: 'b', text: TEXT }] },
    });
    const hidden = input.check({ kind: 'one', a: 'x', b: 'y' });
    expect(hidden.ok && hidden.value).toStrictEqual({ kind: 'one', a: 'x' });
  });

  test('иной корень с условием работает: пересборки схемы нет', () => {
    const input = new ActionInput(
      UiScene.bypass<InputSchema>(
        v.objectWithRest(
          {
            kind: v.picklist(['a', 'b']),
            extra: v.optional(
              v.pipe(
                v.string(),
                v.nonEmpty('Нужно'),
                fieldWhen({ field: 'kind', in: ['b'] }),
              ),
            ),
          },
          v.string(),
        ),
      ),
    );

    expect(input.check({ kind: 'a', extra: 'x', more: 'y' })).toEqual({
      ok: true,
      value: { kind: 'a', more: 'y' },
    });
    expect(input.fields()).toHaveLength(2);
  });
});

describe('ActionInput.check — цепочка условий и согласие с формой', () => {
  const chain = new ActionInput(
    v.object({
      a: v.picklist(['yes', 'no']),
      b: v.optional(
        v.pipe(
          v.string(),
          fieldWhen({ field: 'a', in: ['yes'] }, { optional: true }),
        ),
      ),
      c: v.optional(
        v.pipe(
          v.string(),
          fieldWhen({ field: 'b', filled: true }, { optional: true }),
        ),
      ),
    }),
  );

  test.each([
    ['всё скрыто', { a: 'no', b: 'x', c: 'y' }],
    ['всё видимо', { a: 'yes', b: 'x', c: 'y' }],
    ['c скрыто', { a: 'yes', c: 'y' }],
    ['только a', { a: 'yes' }],
  ])('вход формы и сервер видят одно: %s', (_, raw) => {
    const form = formOf(chain);
    for (const [name, value] of Object.entries(raw)) form.enter(name, value);

    const submitted = form.submit();
    const checked = chain.check(raw);

    expect(checked.ok).toBe(true);
    expect(submitted.ok && submitted.value.input).toStrictEqual(
      checked.ok ? checked.value : {},
    );
  });

  test.each([[42], [null], [undefined], ['text']])(
    'вход не объект (%p) — прежнее замечание схемы без поля',
    (raw) => {
      const input = new ActionInput(
        v.object(
          {
            kind: v.picklist(['a', 'b']),
            extra: v.optional(
              v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['b'] })),
            ),
          },
          'Ожидался объект полей',
        ),
      );

      expect(input.check(raw)).toEqual({
        ok: false,
        error: { issues: [{ text: 'Ожидался объект полей' }] },
      });
    },
  );
});

// Условный секрет (D-UI-135): значение секрета в условия не идёт, но
// заполненность своего поля считается по исходным значениям — иначе
// заполненный секрет требовали бы всегда.
describe('ActionInput.check — условный секрет', () => {
  const PIN = '1234';
  const guarded = new ActionInput(
    v.object({
      kind: v.picklist(['person', 'org']),
      code: F.secret(
        v.optional(
          v.pipe(v.string(), fieldWhen({ field: 'kind', in: ['org'] })),
        ),
      ),
    }),
  );

  test('заполненный видимый секрет проходит проверку', () => {
    expect(guarded.check({ kind: 'org', code: PIN })).toEqual({
      ok: true,
      value: { kind: 'org', code: PIN },
    });
  });

  test('пустой видимый секрет — «Заполните»', () => {
    expect(guarded.check({ kind: 'org' })).toEqual({
      ok: false,
      error: { issues: [{ field: 'code', text: FIELD_TEXTS.required }] },
    });
  });

  test('секрет скрыт: ключ отбрасывается, вход принят', () => {
    expect(guarded.check({ kind: 'person', code: PIN })).toEqual({
      ok: true,
      value: { kind: 'person' },
    });
  });

  test('InputForm.submit: введённый секрет проходит, пустой держит required', () => {
    const form = formOf(guarded);
    form.enter('kind', 'org');

    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'code' },
    ]);

    form.enter('code', PIN);
    const res = form.submit();

    expect(res.ok && res.value.input).toStrictEqual({ kind: 'org', code: PIN });
  });
});
