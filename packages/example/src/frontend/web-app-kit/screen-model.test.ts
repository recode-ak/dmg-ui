import { describe, expect, it } from 'bun:test';
import { InputForm } from 'dmg-ui';
import type { ModuleRegion } from 'dmg-ui/web-ui';
import * as v from 'valibot';
import { screenModel } from './screen-model';

const titleForm = (): InputForm =>
  InputForm.of(v.object({ title: v.pipe(v.string(), v.minLength(3)) }), {
    fields: [
      {
        name: 'title',
        label: 'Название',
        kind: 'string',
        required: true,
        secret: false,
      } as never,
    ],
  });

const region = (
  form: InputForm,
  over: Partial<ModuleRegion['state']> = {},
  key = 'r-1',
): ModuleRegion => {
  const head = {
    kind: 'action' as const,
    label: 'Создать',
    description: '',
    primary: true,
    available: true,
  };
  return {
    state: {
      status: 'ready',
      address: { screen: 'set/mod/list', params: { page: 0 } },
      refreshing: false,
      issues: [],
      ...over,
    },
    forms: {
      forms: [
        { ...head, name: 'create', key, form },
        { ...head, name: 'done', key: 'action:done', row: true },
      ],
      links: [
        { name: 'a', label: 'Свой', link: 'https://example.org/a' },
        { name: 'b', label: 'Чужой', link: 'javascript:alert(1)' },
      ],
      rows: [],
    },
  };
};

describe('screenModel — область глазами разметки', () => {
  it('экран, заметка и формы; действия строки своей формы не имеют', () => {
    const model = screenModel(
      region(titleForm(), { note: 'заметка' }),
      () => [],
    );

    expect(model.screen).toBe('set/mod/list');
    expect(model.params).toEqual({ page: 0 });
    expect(model.note).toBe('заметка');
    expect(model.forms.map((form) => form.name)).toEqual(['create']);
  });

  it('ключ поля — от ключа формы: новая форма — новое поле', () => {
    const form = titleForm();
    const keyOf = (key: string) =>
      screenModel(region(form, {}, key), () => []).forms[0]?.fields[0]?.key;

    expect(keyOf('r-1')).toBe(keyOf('r-1'));
    expect(keyOf('r-2')).not.toBe(keyOf('r-1'));
  });

  it('значение и замечания — из живой формы', () => {
    const form = titleForm();
    form.enter('title', 'ab');
    form.submit();

    const field = screenModel(region(form), () => []).forms[0]?.fields[0];

    expect(field?.value).toBe('ab');
    expect(field?.issues.length).toBeGreaterThan(0);
    expect(field?.form).toBe(form);
  });

  it('небезопасный адрес ссылки не становится ссылкой', () => {
    expect(screenModel(region(titleForm()), () => []).links).toEqual([
      { label: 'Свой', href: 'https://example.org/a' },
    ]);
  });

  it('строки данных — от видов экрана, только у готового вида с данными', () => {
    const lines = (screen: string, data: unknown) => [
      `${screen} ${JSON.stringify(data)}`,
    ];
    expect(screenModel(region(titleForm()), lines).lines).toEqual([]);

    const ready = region(titleForm(), { view: { data: { n: 1 } } as never });

    expect(screenModel(ready, lines).lines).toEqual(['set/mod/list {"n":1}']);
  });
});
