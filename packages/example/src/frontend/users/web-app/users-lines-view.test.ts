import { describe, expect, it } from 'bun:test';
import { InputForm } from 'dmg-ui';
import type { ModulePage, ModuleRegion, PageForm } from 'dmg-ui/web-ui';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as v from 'valibot';
import { ScreenSession } from '../../web-app-kit/screen-session';
import { UsersView } from './UsersView';
import { usersViews } from './users-lines';

const pageOf = (over: object = {}, create: object = {}): ModulePage => {
  const form = InputForm.of(
    v.object({ title: v.pipe(v.string(), v.minLength(3)) }),
    {
      fields: [
        {
          name: 'title',
          label: 'Название',
          kind: 'string',
          required: true,
          secret: false,
        } as never,
      ],
    },
  );
  form.bind('title').onInput('а');
  form.bind('title').onBlur();
  const region = {
    state: {
      status: 'ready',
      view: {},
      refreshing: false,
      issues: [],
      ...over,
    },
    forms: {
      forms: [
        {
          kind: 'action',
          name: 'create',
          key: 'r-1',
          label: 'Создать',
          description: '',
          primary: true,
          available: false,
          reason: 'Нельзя',
          form,
          ...create,
        } as unknown as PageForm,
      ],
      links: [],
      rows: [],
    },
  } as unknown as ModuleRegion;
  return {
    source: { get: () => region, subscribe: () => () => {} },
    confirm: () => new Promise(() => {}),
  } as unknown as ModulePage;
};

const nameOf = () => 'Анна';

const markup = (over: object = {}, page = pageOf(over)): string =>
  renderToStaticMarkup(createElement(UsersView, { page, nameOf } as never));

describe('вид карточки пользователя', () => {
  const shown = usersViews(nameOf)
    .find('app/users/userCard')
    ?.show({ userId: 'u-1', active: true }, {});

  it('«Закрыть» не рисует: это кнопка каркаса', () => {
    expect(shown?.omit).toContain('close');
  });

  it('«Учётная запись», имя и состояние; номера нет', () => {
    expect(shown).toMatchObject({
      before: 'Учётная запись',
      title: 'Анна',
      below: 'Активна',
    });
    expect(shown?.facts).toBeUndefined();
  });
});

describe('UsersView — разметка React', () => {
  it('недоступное с причиной — причина на месте кнопки', () => {
    const html = markup();

    expect(html).toContain('<small class="dmg-sub" data-why="create">Нельзя<');
    expect(html).not.toContain('<button');
  });

  it('полей и свёрнутых форм нет: у экранов людей их не бывает', () => {
    // Форма с полем и не главная — в виде Svelte она свёрнута.
    const page = pageOf({}, { primary: false, reason: undefined });

    expect(markup({}, page)).not.toMatch(/<input|<details|app-aside/);
  });

  it('«Проверить» — сразу после заметки, вне её (D-UI-248)', () => {
    expect(markup({ note: 'заметка' })).not.toContain('Проверить');
    expect(markup({ note: 'заметка', check: true })).toMatch(
      /заметка<\/p><button type="button" class="dmg-alt">Проверить<\/button>/,
    );
    expect(markup({ note: 'заметка', check: true, refreshing: true })).toMatch(
      /<button[^>]*aria-disabled="true"[^>]*>Проверить</,
    );
  });

  it('заметка — в своей рамке ответа', () => {
    expect(markup({ note: 'заметка' })).toContain(
      '<p class="dmg-note" role="status" tabindex="-1" data-answer="">заметка</p>',
    );
  });

  it('вопрос: «Отмена» рядом с «Да»; пока «Да» в пути, не нажать', () => {
    const over = {
      address: { screen: 'set/mod/list', params: {} },
      confirm: { action: 'remove', label: 'Убрать?', description: '' },
    };
    const page = pageOf(over);
    const no = (html: string) =>
      /<button[^>]*>Отмена<\/button>/.exec(html)?.[0];

    expect(no(markup(over, page))).toBe(
      '<button type="button" class="dmg-alt">Отмена</button>',
    );
    expect(markup(over, page)).toContain('<p class="dmg-part">Убрать?</p>');
    void ScreenSession.of(page).confirm();
    expect(no(markup(over, page))).toContain('aria-disabled="true"');
  });

  it('вопрос: цветная одна — кнопка действия, форм нет', () => {
    const html = markup({
      address: { screen: 'set/mod/list', params: {} },
      confirm: { action: 'create', label: 'Создать?', description: '' },
    });

    expect(html.match(/class="dmg-go"/g)).toHaveLength(1);
    expect(html).toContain('class="dmg-go">Создать</button>');
    expect(html).not.toContain('<form');
  });
});
