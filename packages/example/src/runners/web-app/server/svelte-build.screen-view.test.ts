import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { InputForm } from 'dmg-ui';
import type { ModulePage, ModuleRegion, PageForm } from 'dmg-ui/web-ui';
import { createRawSnippet } from 'svelte';
import * as v from 'valibot';
import type { ScreenSession } from '../../../frontend/web-app-kit/screen-session';
import type { ScreenShow } from '../../../frontend/web-app-kit/screen-views';
import { svelteRender } from './svelte-render.fixture';

const kit = (file: string) =>
  resolve(import.meta.dir, '../../../frontend/web-app-kit', file);

const view = await svelteRender<{ ScreenSession: typeof ScreenSession }>(
  kit('ScreenView.svelte'),
  [kit('screen-session.ts')],
);

const QUESTION = { action: 'complete', label: 'Выполнить?', description: 'Ой' };

const field = (name: string) => ({
  name,
  label: name,
  kind: 'string',
  required: true,
  secret: false,
});

/** Форма «название»: набранное коротко — у поля замечание. */
const titled = (typed = 'а') => {
  const form = InputForm.of(
    v.object({ title: v.pipe(v.string(), v.minLength(3, 'Коротко')) }),
    { fields: [field('title') as never] },
  );
  form.bind('title').onInput(typed);
  form.bind('title').onBlur();
  return form;
};

const create = (over: object = {}) =>
  ({
    kind: 'action',
    name: 'create',
    key: 'r-1',
    label: 'Создать',
    description: '',
    primary: true,
    available: true,
    form: titled(),
    ...over,
  }) as unknown as PageForm;

const SHOW: ScreenShow = {
  items: {
    list: 'tasks',
    none: '',
    pick: { form: 'toggle', field: 'taskId' },
    rows: [{ title: 'Хлеб', pick: { value: 'a', chosen: false } }],
  },
};

const TOGGLE = {
  kind: 'local',
  name: 'toggle',
  key: 'r-2',
  label: 'Отметить',
  available: true,
} as unknown as PageForm;

type Over = {
  readonly state?: object;
  readonly forms?: readonly PageForm[];
  readonly show?: ScreenShow;
  readonly rows?: readonly object[];
};

const pageOf = ({ state, forms = [], rows = [] }: Over = {}): ModulePage => {
  const region = {
    state: {
      status: 'ready',
      address: { screen: 'set/mod/list', params: {} },
      view: { data: {} },
      refreshing: false,
      issues: [],
      ...state,
    },
    forms: {
      forms,
      links: [],
      rows: rows.length === 0 ? [] : [{ list: 'other', rows: [rows] }],
    },
  } as unknown as ModuleRegion;
  return {
    source: { get: () => region, subscribe: () => () => {} },
    confirm: () => new Promise(() => {}),
  } as unknown as ModulePage;
};

const markup = (
  over: Over = {},
  page = pageOf(over),
  props: object = {},
): string =>
  view
    .render({
      page,
      draws: () => ({ title: 'Задачи', show: () => over.show ?? {} }),
      ...props,
    })
    // Метки гидратации тестам не нужны.
    .replace(/<!--.*?-->/g, '')
    .replace(/\s+/g, ' ');

/** Открывающий тег первого элемента, чей тег подходит, и его содержимое. */
const tagWith = (html: string, pattern: RegExp): string =>
  pattern.exec(html)?.[0] ?? '';

// Здесь, а не рядом с компонентом: набор деталей раннера не берёт (UI-33).
describe('ScreenView — разметка Svelte', () => {
  it('заметка — в своей рамке ответа; замечание экрана — под ней', () => {
    const html = markup({
      state: { note: 'заметка', issues: [{ text: 'замечание экрана' }] },
    });

    expect(html).toMatch(
      /<p class="dmg-note" role="status" tabindex="-1" data-answer[^>]*> ?заметка ?<\/p>/,
    );
    expect(html).toMatch(
      /<p class="dmg-note" tabindex="-1" data-answer[^>]*>замечание экрана<\/p>/,
    );
  });

  it('«Проверить» — сразу после заметки, вне её; при перечитывании не нажать', () => {
    const checked = (state: object) =>
      markup({ state: { note: 'заметка', ...state } });

    expect(checked({})).not.toContain('Проверить');
    expect(checked({ check: true })).toMatch(
      /заметка ?<\/p> ?<button type="button" class="dmg-alt"> ?Проверить ?<\/button>/,
    );
    expect(checked({ check: true, refreshing: true })).toMatch(
      /<button[^>]*aria-disabled="true"[^>]*> ?Проверить/,
    );
  });

  it('своё тело — после сведений, перед главным действием; без него места нет', () => {
    const over: Over = {
      forms: [create()],
      show: { facts: [{ label: 'Срок', text: 'завтра' }] },
    };
    const body = createRawSnippet(() => ({ render: () => '<p>Тело</p>' }));

    expect(markup(over, pageOf(over), { body })).toMatch(
      /завтра.*<\/dl> ?<p>Тело<\/p> ?<form data-form="create"/,
    );
    expect(markup(over)).toMatch(/завтра.*<\/dl> ?<form data-form="create"/);
  });

  it('вопрос: «Да» и «Отмена»; пока «Да» в пути, не нажать обе', () => {
    const over = { state: { confirm: QUESTION } };
    const page = pageOf(over);
    const no = (html: string) => tagWith(html, /<button[^>]*>Отмена<\/button>/);

    const asked = markup(over, page);
    expect(no(asked)).toContain('class="dmg-alt"');
    expect(no(asked)).not.toContain('aria-disabled');
    expect(asked).toContain(`<p class="dmg-part">${QUESTION.label}</p>`);

    void view.ScreenSession.of(page).confirm();
    expect(no(markup(over, page))).toContain('aria-disabled="true"');
  });

  it('замечание поля — под ним и связано с ним, поле помечено негодным', () => {
    const html = markup({ forms: [create()] });
    const input = tagWith(html, /<input[^>]*>/);

    expect(input).toContain('aria-invalid="true"');
    expect(input).toContain('aria-describedby="f-r-1:title-issues"');
    expect(html).toMatch(
      /<span id="f-r-1:title-issues"> ?<p class="dmg-note" data-kind="wrong">Коротко<\/p>/,
    );
  });

  it('отправка недоступной формы — aria-disabled, причина рядом с кнопкой', () => {
    const submit = (html: string) =>
      tagWith(html, /<button type="submit"[^>]*>/);

    expect(submit(markup({ forms: [create()] }))).not.toContain(
      'aria-disabled',
    );

    const html = markup({
      forms: [create({ available: false, reason: 'Нельзя' })],
    });
    const id = /aria-describedby="(why-[^"]+)"/.exec(submit(html))?.[1];
    expect(submit(html)).toContain('aria-disabled="true"');
    expect(html).toContain(
      `</button> <p class="dmg-sub" id="${id}">Нельзя</p>`,
    );
  });

  it('причина словами — у главного действия; у действия строки нет ни кнопки, ни причины', () => {
    const html = markup({
      forms: [create({ form: undefined, available: false, reason: 'Нечего' })],
      rows: [
        {
          action: 'open',
          label: 'Открыть',
          input: {},
          available: false,
          reason: 'Закрыто',
        },
      ],
    });

    expect(html).toMatch(/<small class="dmg-sub" data-why="create">Нечего</);
    expect(html).not.toContain('Закрыто');
    expect(html).not.toContain('Открыть');
  });

  it('свёрнутая — справа строкой `.dmg-fold`; `.dmg-go` в области одна', () => {
    const folded = create({
      name: 'plan',
      key: 'r-3',
      label: 'Запланировать',
      primary: false,
    });
    const html = markup({ forms: [create(), folded] });

    expect(html).toMatch(
      /<div class="app-aside[^"]*"> ?<details class="dmg-fold[^"]*"> ?<summary[^>]*>Запланировать/,
    );
    expect(html.match(/class="dmg-go"/g)).toHaveLength(1);
    expect(html).toMatch(/<button type="submit" class="dmg-even"/);
  });

  it('отметка строки без связи не нажимается', () => {
    const box = (state: object) =>
      tagWith(
        markup({ forms: [TOGGLE], show: SHOW, state }),
        /<input type="checkbox"[^>]*>/,
      );

    expect(box({})).not.toContain('disabled');
    expect(box({ stale: 'offline' })).toContain('disabled');
  });

  const assign = (over: object = {}) =>
    create({ name: 'assign', key: 'r-4', label: 'Назначить', ...over });
  const card = (over: object = {}) =>
    create({
      name: 'card',
      key: 'r-5',
      label: 'Карточка',
      form: undefined,
      primary: false,
      ...over,
    });
  const inRow = (row: object): ScreenShow => ({
    items: { list: 'tasks', none: '', rows: [{ title: 'Хлеб', ...row }] },
  });
  const rowOf = (html: string) => tagWith(html, /<li[^>]*>.*<\/li>/);

  it('форма действия строки: в строке свёрнута надписью, в общем списке её нет', () => {
    const html = markup({
      forms: [assign()],
      show: inRow({ forms: ['assign'] }),
    });

    expect(rowOf(html)).toMatch(
      /<div class="app-acts[^"]*"> ?<details class="app-add[^"]*"> ?<summary class="dmg-alt[^"]*">Назначить<\/summary> ?<form data-form="assign"/,
    );
    expect(html.match(/data-form="assign"/g)).toHaveLength(1);
    expect(html).not.toContain('app-aside');
  });

  it('форма действия строки без полей — кнопкой в ряду строки', () => {
    const html = markup({
      forms: [assign({ form: undefined })],
      show: inRow({ forms: ['assign'] }),
    });

    expect(rowOf(html)).toMatch(
      /<div class="app-acts[^"]*"> ?<form data-form="assign"[^>]*> ?<button type="submit"/,
    );
    expect(rowOf(html)).not.toContain('<details');
    expect(html.match(/data-form="assign"/g)).toHaveLength(1);
  });

  it('действие, которым строку открывают: кнопка на месте названия, больше нигде', () => {
    const html = markup({
      forms: [card()],
      show: inRow({ opens: 'card' }),
    });

    expect(rowOf(html)).toMatch(
      /<div class="app-pick[^"]*">.*<div> ?<form data-form="card"[^>]*> ?<button type="submit"[^>]*>.*?Хлеб.*?<\/button>/,
    );
    expect(html).not.toContain('Карточка');
    expect(html.match(/data-form="card"/g)).toHaveLength(1);
  });

  it('открывающее действие с причиной: название текстом, причина — в ряду строки', () => {
    const html = markup({
      forms: [card({ available: false, reason: 'Нет доступа' })],
      show: inRow({ opens: 'card' }),
    });

    expect(rowOf(html)).toMatch(
      /<div class="app-pick[^"]*">.*<p[^>]*> ?Хлеб.*?<\/p>/,
    );
    expect(rowOf(html)).toMatch(
      /<div class="app-acts[^"]*"> ?<form data-form="card"[^>]*> ?<small class="dmg-sub" data-why="card">Нет доступа</,
    );
    expect(html.match(/data-form="card"/g)).toHaveLength(1);
  });
});
