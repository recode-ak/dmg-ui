import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import {
  fieldsOf,
  formOf,
  kindsOf,
  visibleOf,
} from '../../testing/ui-form-bench.fixture';
import { fieldWhen } from '../schema/field-when';
import { ActionInput } from '../screen/action-input';
import { InputForm } from './input-form';
import { FORM_TEXTS } from './input-form.const';

// Очистка поля в правке (D-UI-135): по схеме входа. Поле допускает
// `null` — `clear` шлёт `null`; иначе у поля с начальным значением очистка
// недоступна: `clearable: false`, отказ без изменения состояния.

const profile = new ActionInput(
  v.object({
    name: v.pipe(v.string(), v.nonEmpty('Нужно имя'), v.title('Имя')),
    nick: v.nullish(v.pipe(v.string(), v.title('Ник'))),
    why: v.optional(
      v.pipe(
        v.string(),
        v.title('Почему'),
        fieldWhen({ field: 'nick', filled: true }, { optional: true }),
      ),
    ),
    bio: v.optional(v.pipe(v.string(), v.title('О себе'))),
    site: v.optional(v.pipe(v.string(), v.title('Сайт'))),
    tags: v.nullish(v.pipe(v.array(v.picklist(['a', 'b'])), v.title('Метки'))),
  }),
);

const INITIAL = { name: 'Ivan', nick: 'ivan', bio: 'text', tags: ['a'] };

const edit = () =>
  formOf(profile, { initial: INITIAL, editing: { version: 2 } });

const stored = (form: InputForm): Record<string, unknown> =>
  JSON.parse(JSON.stringify(form.toJSON()));

describe('InputForm.clear — nullable поле с начальным значением в правке', () => {
  test('очистка доступна: clearable true, clear — { ok: true }', () => {
    const form = edit();

    expect(form.field('nick').clearable).toBe(true);
    expect(form.clear('nick')).toEqual({ ok: true });
  });

  test('после clear: значения нет, source cleared, changed, блок «ничего не изменилось» снят', () => {
    const form = edit();
    expect(kindsOf(form)).toEqual(['unchanged']);

    form.clear('nick');

    expect(form.field('nick')).toMatchObject({
      value: undefined,
      source: 'cleared',
      changed: true,
    });
    expect(form.readiness().ready).toBe(true);
    expect(form.readiness().reasons).toEqual([]);
  });

  test('submit().input содержит null; ключ пустого поля иначе не шлётся', () => {
    const form = edit();
    form.clear('nick');

    const res = form.submit();

    expect(res.ok && res.value.input).toStrictEqual({
      name: 'Ivan',
      nick: null,
      bio: 'text',
      tags: ['a'],
    });
    expect(res.ok && profile.check(res.value.input).ok).toBe(true);
  });

  test('очистка набора nullable choices — тоже null', () => {
    const form = edit();

    expect(form.field('tags').clearable).toBe(true);
    form.clear('tags');

    const res = form.submit();
    expect(res.ok && res.value.input).toMatchObject({ tags: null });
  });

  test('cleared виден в toJSON', () => {
    const form = edit();

    form.clear('nick');

    expect(form.toJSON().cleared).toEqual(['nick']);
  });

  test('повторный clear — по-прежнему ok, метка одна', () => {
    const form = edit();
    form.clear('nick');

    expect(form.clear('nick')).toEqual({ ok: true });
    expect(form.toJSON().cleared).toEqual(['nick']);
  });

  test('для условий очищенное поле — «нет значения»: зависимое скрывается', () => {
    const form = edit();
    expect(visibleOf(form)).toContain('why');

    form.clear('nick');

    expect(visibleOf(form)).not.toContain('why');
  });
});

describe('InputForm — что снимает очистку', () => {
  test('enter: метка снята, source entered', () => {
    const form = edit();
    form.clear('nick');

    form.enter('nick', 'petr');

    expect(form.field('nick')).toMatchObject({
      value: 'petr',
      source: 'entered',
    });
    expect(form.toJSON().cleared ?? []).toEqual([]);
  });

  test('restore: возвращает начальное значение и снимает метку', () => {
    const form = edit();
    form.clear('nick');

    form.restore('nick');

    expect(form.field('nick')).toMatchObject({
      value: 'ivan',
      source: 'initial',
      changed: false,
    });
    expect(form.toJSON().cleared ?? []).toEqual([]);
    expect(kindsOf(form)).toEqual(['unchanged']);
  });

  test('reset: всё как в начале, метки нет', () => {
    const form = edit();
    form.clear('nick');

    form.reset();

    expect(form.field('nick')).toMatchObject({
      value: 'ivan',
      source: 'initial',
    });
    expect(form.toJSON().cleared ?? []).toEqual([]);
  });

  test('toggle: метка набора снята, набор собирается заново', () => {
    const form = edit();
    form.clear('tags');

    form.toggle('tags', 'b');

    expect(form.field('tags')).toMatchObject({
      value: ['b'],
      source: 'entered',
    });
    expect(form.toJSON().cleared ?? []).toEqual([]);
  });

  test('отправка без очистки: null не уходит', () => {
    const form = edit();
    form.enter('name', 'Petr');

    const res = form.submit();

    expect(res.ok && res.value.input).toStrictEqual({
      name: 'Petr',
      nick: 'ivan',
      bio: 'text',
      tags: ['a'],
    });
  });
});

describe('InputForm.rebase — очищенное поле остаётся очищенным', () => {
  test('rebase после clear: свежий initial не подставляется, во вход уходит null', () => {
    const form = edit();
    form.clear('nick');

    form.rebase({
      fields: fieldsOf(profile, {
        initial: { ...INITIAL, nick: 'petrov' },
        editing: { version: 3 },
      }),
      editing: { version: 3 },
    });

    expect(form.field('nick')).toMatchObject({
      value: undefined,
      source: 'cleared',
      changed: true,
    });
    expect(form.toJSON().cleared).toEqual(['nick']);
    const res = form.submit();
    expect(res.ok && res.value.input).toMatchObject({ nick: null });
  });

  test('rebase без очистки: нетронутое поле получает свежий initial', () => {
    const form = edit();

    form.rebase({
      fields: fieldsOf(profile, {
        initial: { ...INITIAL, nick: 'petrov' },
        editing: { version: 3 },
      }),
    });

    expect(form.field('nick')).toMatchObject({
      value: 'petrov',
      source: 'initial',
    });
  });
});

describe('InputForm.clear — круг через JSON', () => {
  test('cleared переживает круг: источник, null во входе и clearable', () => {
    const form = edit();
    form.clear('nick');

    const res = InputForm.fromJson(stored(form), profile);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.toJSON()).toEqual(form.toJSON());
    expect(res.value.field('nick')).toMatchObject({
      source: 'cleared',
      clearable: true,
    });
    const submitted = res.value.submit();
    expect(submitted.ok && submitted.value.input).toMatchObject({ nick: null });
  });

  test('старый FormJson без cleared читается: метки нет, поля прежние', () => {
    const form = edit();
    const old = stored(form);
    delete old.cleared;

    const res = InputForm.fromJson(old, profile);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.field('nick')).toMatchObject({
      value: 'ivan',
      source: 'initial',
    });
    expect(res.value.toJSON().cleared ?? []).toEqual([]);
  });
});

describe('InputForm.clear — необязательное не-nullable поле с начальным значением в правке', () => {
  test('очистка недоступна: clearable false', () => {
    expect(edit().field('bio').clearable).toBe(false);
  });

  test('clear — отказ с текстом FORM_TEXTS.clearRefused', () => {
    const form = edit();

    const res = form.clear('bio');

    expect(typeof FORM_TEXTS.clearRefused).toBe('string');
    expect(res).toEqual({ ok: false, reason: FORM_TEXTS.clearRefused });
  });

  test('отказ не меняет состояние: значение, источник, JSON', () => {
    const form = edit();
    form.enter('name', 'Petr');
    const before = stored(form);

    form.clear('bio');

    expect(stored(form)).toEqual(before);
    expect(form.field('bio')).toMatchObject({
      value: 'text',
      source: 'initial',
    });
  });

  test('отказ не создаёт null во входе', () => {
    const form = edit();
    form.enter('name', 'Petr');
    form.clear('bio');

    const res = form.submit();

    expect(res.ok && res.value.input).toMatchObject({ bio: 'text' });
  });
});

describe('InputForm.clear — прежнее поведение вне очистки по схеме', () => {
  test('создание: clearable true у всех полей, clear убирает значение и ключ из input', () => {
    const form = formOf(profile, { initial: INITIAL });

    expect(form.fields().every((field) => field.clearable)).toBe(true);
    expect(form.clear('bio')).toEqual({ ok: true });
    expect(form.field('bio')).toMatchObject({
      value: undefined,
      source: 'empty',
    });
    const res = form.submit();
    expect(res.ok && res.value.input).not.toHaveProperty('bio');
    expect(form.toJSON().cleared ?? []).toEqual([]);
  });

  test('правка, обязательное поле: clearable true, clear — ok, поле снова требуется', () => {
    const form = edit();

    expect(form.field('name').clearable).toBe(true);
    expect(form.clear('name')).toEqual({ ok: true });
    expect(form.readiness().reasons).toEqual([
      { kind: 'required', field: 'name' },
    ]);
  });

  test('правка, необязательное поле без начального значения: clearable true, clear — ok', () => {
    const form = edit();
    form.enter('site', 'example.org');

    expect(form.field('site').clearable).toBe(true);
    expect(form.clear('site')).toEqual({ ok: true });
    expect(form.field('site')).toMatchObject({
      value: undefined,
      source: 'empty',
    });
  });

  test('правка, секрет: clearable true, clear — ok, ключа во входе нет', () => {
    const input = new ActionInput(
      v.object({
        login: v.pipe(v.string(), v.title('Логин')),
        password: v.optional(v.pipe(F.secret(v.string()), v.title('Пароль'))),
      }),
    );
    const form = formOf(input, {
      initial: { login: 'ivan' },
      assigned: ['password'],
      editing: { version: 2 },
    });
    form.enter('password', 'S3cr3t-Pass-9Q');

    expect(form.field('password').clearable).toBe(true);
    expect(form.clear('password')).toEqual({ ok: true });
    expect(form.field('password').source).toBe('empty');
  });
});
