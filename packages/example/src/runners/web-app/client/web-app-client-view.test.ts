import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import type { PageNotice, RegionBar, RegionPlace } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import type { InstallWay } from '../page-kit/install-offer';
import type { LinkState } from '../page-kit/link-press';
import type { ExitWay } from '../page-kit/telegram-exit';
import { svelteRender } from '../server/svelte-render.fixture';

const view = await svelteRender(resolve(import.meta.dir, 'Shell.svelte'));
const entryView = await svelteRender(
  resolve(import.meta.dir, '../page-kit/NoteEntry.svelte'),
);

const markup = (
  place: RegionPlace,
  notice: Partial<PageNotice> = {},
  person?: ExamplePerson,
  way?: InstallWay,
  link: LinkState = 'quiet',
  telegram = false,
  /** Встроенный браузер Telegram: куда из него вывести. */
  inside?: ExitWay,
): string => {
  const bar: RegionBar = {
    region: 'main',
    open: true,
    closable: false,
    front: true,
    place,
    first: false,
    href: '/',
  };
  return view
    .render({
      shell: {
        bars: () => [bar],
        notice: () => ({
          link: 'online',
          outdated: false,
          leftActs: [],
          notes: [],
          ...notice,
        }),
      },
      passports: [],
      person,
      telegram,
      exit: {
        way: inside,
        address: () =>
          inside === 'safari' || inside === 'browser'
            ? `out-${inside}:/tasks`
            : undefined,
      },
      install: { way, watch: () => {}, ask: async () => {} },
      link: { get: () => link, subscribe: () => () => {} },
      theme: {
        choice: { get: () => 'system', subscribe: () => () => {} },
        choose: () => {},
      },
    })
    .replace(/<!--.*?-->/g, '')
    .replace(/\s+/g, ' ');
};

const buttons = (html: string, label: string): string[] =>
  html.match(new RegExp(`<button[^>]*> ?${label} ?</button>`, 'g')) ?? [];

describe('Shell — слова каркаса на месте области', () => {
  it('«Сейчас недоступно» — с «Повторить»; без связи не нажать', () => {
    const online = markup({ kind: 'failed' });

    expect(online).toContain('Сейчас недоступно');
    expect(buttons(online, 'Повторить')).toHaveLength(1);
    expect(buttons(online, 'Повторить')[0]).toContain('aria-disabled="false"');
    expect(
      buttons(markup({ kind: 'failed' }, { link: 'offline' }), 'Повторить')[0],
    ).toContain('aria-disabled="true"');
  });

  it('чтение не ответило — те же слова, а не текст ошибки; заметка остаётся', () => {
    const html = markup({
      kind: 'refused',
      text: 'Произошёл сбой',
      note: 'Действие выполнено',
      retry: true,
    });

    expect(html).toContain('>Сейчас недоступно</h1>');
    expect(html).toContain('Попробуй позже');
    expect(html).not.toContain('Произошёл сбой');
    expect(html).toContain('Действие выполнено');
    expect(buttons(html, 'Повторить')).toHaveLength(1);
  });

  it('отказ-ответ — своим текстом, без «Попробуй позже» и «Повторить»', () => {
    const html = markup({ kind: 'refused', text: 'Задача не найдена' });

    expect(html).toContain('>Задача не найдена</h1>');
    expect(html).not.toContain('Попробуй позже');
    expect(buttons(html, 'Повторить')).toHaveLength(0);
  });

  it('«Войди, чтобы открыть» — формы входа под заголовком, равные', () => {
    const html = markup({ kind: 'signIn' });
    const place = html.slice(html.indexOf('data-place="signIn"'));

    expect(place).toContain('Вход учебный, без пароля');
    for (const key of ['anna', 'boris']) {
      expect(place).toContain(`action="/_enter/${key}"`);
    }
    expect(place.match(/class="dmg-even"/g)).toHaveLength(2);
    expect(place).not.toContain('class="dmg-go"');
  });

  it('без связи кнопки входа на месте области и в шапке не нажать', () => {
    const enter = (link: 'online' | 'offline') =>
      markup({ kind: 'signIn' }, { link }).match(
        /<button[^>]*data-enter="[^"]*"[^>]*>/g,
      ) ?? [];
    const off = (buttons: readonly string[]) =>
      buttons.filter((button) => / disabled[ =>]/.test(button));

    // Две в шапке и две на месте области.
    expect(enter('offline')).toHaveLength(4);
    expect(off(enter('offline'))).toHaveLength(4);
    expect(off(enter('online'))).toHaveLength(0);
  });

  it('«Вход закончился» — полоса с «Войти»', () => {
    const html = markup({ kind: 'shown' }, { link: 'signed-out' });

    expect(buttons(html, 'Войти').join()).toContain('class="dmg-alt"');
  });
});

describe('Shell — полоса связи', () => {
  const strips = (link: 'online' | 'offline', pressed: LinkState) => {
    const html = markup(
      { kind: 'shown' },
      { link },
      undefined,
      undefined,
      pressed,
    );
    return (
      html.match(/<div role="status">(.*?)<\/div>/)?.[1] ?? 'нет role="status"'
    ).trim();
  };

  it('место объявления есть и без полос: появившуюся в нём прочтут', () => {
    expect(strips('online', 'quiet')).toBe('');
  });

  it('без связи полоса отложенная, после нажатия — сразу', () => {
    expect(strips('offline', 'quiet')).toContain('data-late');
    expect(strips('offline', 'unsent')).toContain('data-late');
    expect(strips('offline', 'trying')).not.toContain('data-late');
    expect(strips('offline', 'trying')).toContain(
      'Нет связи. Пробуем соединиться',
    );
    expect(strips('offline', 'failed')).not.toContain('data-late');
    expect(strips('offline', 'failed')).not.toContain('Пробуем');
  });

  it('связь вернулась — «Нажатое без неё не отправлено»', () => {
    expect(strips('online', 'unsent')).toContain(
      'Связь вернулась. Нажатое без неё не отправлено',
    );
  });
});

describe('Shell — несделанное на покинутых экранах', () => {
  const leftActs = [
    {
      region: 'main' as const,
      address: { screen: 'taskList', params: {} },
      screen: 'Мои задачи',
      action: '✅ Выполнить',
      text: 'Не выполнено: там уже что-то изменилось',
    },
  ];

  it('строка называет действие и экран; «Открыть» и «Скрыть»', () => {
    const html = markup({ kind: 'shown' }, { leftActs });

    expect(html).toContain(
      '«Выполнить» на экране «Мои задачи». Не выполнено: там уже что-то изменилось',
    );
    expect(buttons(html, 'Открыть')).toHaveLength(1);
    expect(buttons(html, 'Скрыть')).toHaveLength(1);
  });

  it('без связи открывать нечем: «Открыть» нет, «Скрыть» есть', () => {
    const html = markup({ kind: 'shown' }, { link: 'offline', leftActs });

    expect(buttons(html, 'Открыть')).toHaveLength(0);
    expect(buttons(html, 'Скрыть')).toHaveLength(1);
  });

  it('вход кончился — строка цела, «Открыть» нет', () => {
    const html = markup({ kind: 'shown' }, { link: 'signed-out', leftActs });

    expect(buttons(html, 'Открыть')).toHaveLength(0);
    expect(buttons(html, 'Скрыть')).toHaveLength(1);
  });

  it('область для объявления есть и пустой', () => {
    expect(markup({ kind: 'shown' })).toMatch(
      /class="app-strips[^"]*"> ?<div role="status"> ?<\/div>/,
    );
  });
});

describe('Shell — уведомления', () => {
  const note = {
    key: '1',
    at: '19:05',
    label: 'Тебе назначена задача',
    text: 'Хлеб',
    links: [{ label: 'Поручения', address: { screen: 'a', params: {} } }],
    outlinks: [],
  };
  const notes = [note, { ...note, key: '2' }];

  it('в строке — подпись, слова, «ещё N», «Открыть» и «Скрыть»', () => {
    const html = markup({ kind: 'shown' }, { notes });

    expect(html).toContain('<b>Тебе назначена задача</b> Хлеб');
    expect(html).toContain('ещё 1');
    expect(html).toMatch(/data-note="open"/);
    expect(html).toMatch(/data-note="hide".*?<span[^>]*>Скрыть<\/span>/);
  });

  it('вход кончился — строка цела, «Открыть» нет', () => {
    const html = markup({ kind: 'shown' }, { link: 'signed-out', notes });

    expect(html).toContain('data-note="hide"');
    expect(html).not.toContain('data-note="open"');
  });

  it('записей нет — нет и строки, а место для объявления есть', () => {
    const html = markup({ kind: 'shown' });

    expect(html).toMatch(
      /<p class="app-said[^"]*" role="status">\s*<span><\/span>\s*<\/p>/,
    );
    expect(html).not.toContain('data-note=');
  });
});

describe('Shell — шапка и низ страницы', () => {
  const [anna] = EXAMPLE_PEOPLE;
  const account = (html: string): string =>
    html.match(/<details class="app-me[^>]*>.*?<\/details>/)?.[0] ?? '';

  it('порядок: имя приложения в `span`, меню, человек — всё в `header`', () => {
    const header =
      markup({ kind: 'shown' }).match(/<header.*?<\/header>/)?.[0] ?? '';

    expect(header).toMatch(/<span>Задачник<\/span>/);
    const menu = header.indexOf('class="app-menu');
    expect(menu).toBeGreaterThan(header.indexOf('class="app-brand'));
    expect(header.indexOf('class="app-me"')).toBeGreaterThan(menu);
  });

  it('у гостя свёрнуто: «Войти», внутри «Я Анна» и «Я Борис»', () => {
    const found = account(markup({ kind: 'shown' }));

    expect(found).not.toMatch(/<details[^>]* open/);
    expect(found).toMatch(/<summary[^>]*>Войти<\/summary>/);
    expect(buttons(found, 'Я Анна')).toHaveLength(1);
    expect(buttons(found, 'Я Борис')).toHaveLength(1);
  });

  it('вошедший назван именем без «Ты:», в списке — другой человек', () => {
    const found = account(markup({ kind: 'shown' }, {}, anna));

    expect(found).toMatch(/<summary[^>]*>Анна<\/summary>/);
    expect(found).not.toContain('Ты');
    expect(buttons(found, 'Войти: Борис')).toHaveLength(1);
    expect(buttons(found, 'Войти: Анна')).toHaveLength(0);
  });

  const INSTALL = 'Добавить на главный экран';

  it.each(['button', 'steps'] as const)(
    '«Добавить на главный экран» (%s) — вошедшему, перед «Сменить права»; шаги свёрнуты',
    (way) => {
      const found = account(markup({ kind: 'shown' }, {}, anna, way));

      expect(buttons(found, INSTALL)).toHaveLength(1);
      expect(found.indexOf(INSTALL)).toBeLessThan(
        found.indexOf('Сменить права'),
      );
      expect(found).not.toContain('Поделиться');
    },
  );

  it('нечем поставить, гость и «Вход закончился» — пункта нет', () => {
    for (const html of [
      markup({ kind: 'shown' }, {}, anna),
      markup({ kind: 'shown' }, {}, undefined, 'button'),
      markup({ kind: 'shown' }, {}, undefined, 'steps'),
      markup({ kind: 'shown' }, { link: 'signed-out' }, anna, 'button'),
    ]) {
      expect(html).not.toContain(INSTALL);
    }
  });

  it('«Учебные сбои» свёрнуты', () => {
    expect(markup({ kind: 'shown' })).toMatch(
      /<details class="app-faults[^>]*> ?<summary[^>]*>Учебные сбои<\/summary>/,
    );
  });
});

describe('NoteEntry — запись списка уведомлений', () => {
  it('внешняя ссылка — только безопасная, открывается рядом', () => {
    const html = entryView.render({
      note: {
        key: '1',
        at: '19:05',
        label: 'Тебе назначена задача',
        links: [],
        outlinks: [
          { name: 'bad', label: 'Плохая', link: 'javascript:alert(1)' },
          { name: 'ok', label: 'Отчёт', link: 'https://example.org/r' },
        ],
      },
      words: { hide: 'Скрыть' },
      canOpen: true,
    });

    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('Плохая');
    expect(html).toContain('href="https://example.org/r"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});

describe('Shell — выбор темы', () => {
  it('список из трёх в листе — и гостю, и вошедшему', () => {
    for (const person of [undefined, EXAMPLE_PEOPLE[0]]) {
      const html = markup({ kind: 'closed' }, {}, person);
      const sheet = html.slice(
        html.indexOf('class="app-me"'),
        html.indexOf('</details>'),
      );

      expect(sheet).toContain('Тема');
      const options = [...sheet.matchAll(/<option[^>]*>([^<]*)/g)];
      expect(options.map(([, label = '']) => label.trim())).toEqual([
        'Как в системе',
        'Светлая',
        'Тёмная',
      ]);
    }
  });
});

describe('Shell — вход через Telegram (точка `main-telegram`)', () => {
  const tg = (
    place: RegionPlace,
    notice: Partial<PageNotice> = {},
    person?: ExamplePerson,
  ) => markup(place, notice, person, undefined, 'quiet', true);
  const ready: RegionPlace = { kind: 'shown' };
  const header = (html: string) =>
    html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  const enters = (html: string) =>
    html.match(/<form method="post" action="\/_enter">/g) ?? [];

  it('гостю — кнопка в шапке мимо листа, имя полное; лист — «Настройки»', () => {
    const found = header(tg(ready));
    const outside = found.slice(0, found.indexOf('<details'));

    expect(enters(outside)).toHaveLength(1);
    expect(outside).toContain('aria-label="Войти через Telegram"');
    expect(found).toContain('aria-label="Настройки"');
    expect(found).not.toContain('/_enter/');
  });

  it('под «Войди, чтобы открыть» — кнопка и слова об уходе, без учебных', () => {
    const html = tg({ kind: 'signIn' });
    const place = html.slice(html.indexOf('data-place="signIn"'));

    expect(enters(place)).toHaveLength(1);
    expect(place).toContain('class="dmg-go"');
    expect(place).toContain('Откроется Telegram');
    expect(place).not.toContain('Вход учебный');
    expect(place).not.toContain('/_enter/');
  });

  it('вошедшему — прежняя шапка без входа', () => {
    const html = tg(ready, {}, EXAMPLE_PEOPLE[0]);

    expect(enters(html)).toHaveLength(0);
    expect(header(html)).not.toContain('/_enter/');
    expect(header(html)).not.toContain('Настройки');
  });

  it('«Вход закончился»: «Войти» в полосе — сама форма входа', () => {
    const html = tg(ready, { link: 'signed-out' }, EXAMPLE_PEOPLE[0]);
    const strip = html.slice(html.indexOf('data-notice="signed-out"'));

    expect(enters(strip.slice(0, strip.indexOf('</p>')))).toHaveLength(1);
    expect(html).not.toContain('/_enter/');
  });

  it('без признака кнопки нет', () => {
    expect(enters(markup({ kind: 'signIn' }))).toHaveLength(0);
  });
});

describe('Shell — встроенный браузер Telegram: вход снаружи', () => {
  const inside = (
    way: ExitWay,
    place: RegionPlace,
    notice: Partial<PageNotice> = {},
    person?: ExamplePerson,
    telegram = true,
  ) => markup(place, notice, person, undefined, 'quiet', telegram, way);
  const header = (html: string) =>
    html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  const strip = (html: string) => {
    const from = html.slice(html.indexOf('data-notice="signed-out"'));
    return from.slice(0, from.indexOf('</p>'));
  };
  const place = (html: string) =>
    html.slice(html.indexOf('data-place="signIn"'));
  const links = (html: string) =>
    [...html.matchAll(/<a[^>]*href="(out-[^"]*)"[^>]*>([^<]*)<\/a>/g)].map(
      ([, href, label = '']) => [href, label.trim()],
    );
  const HOW = 'Открой эту страницу в браузере — через меню этого окна';

  it.each([
    ['safari', 'Открыть в Safari'],
    ['browser', 'Открыть в браузере'],
  ] as const)('%s — ссылка вместо формы во всех трёх местах', (way, label) => {
    const link = [[`out-${way}:/tasks`, label]];
    const guest = inside(way, { kind: 'signIn' });
    const lost = inside(
      way,
      { kind: 'shown' },
      { link: 'signed-out' },
      EXAMPLE_PEOPLE[0],
    );

    expect(links(header(guest))).toEqual(link);
    expect(links(place(guest))).toEqual(link);
    expect(links(strip(lost))).toEqual(link);
    for (const html of [guest, lost]) {
      expect(html).not.toContain('action="/_enter');
      expect(html).not.toContain('Войти через Telegram');
    }
    expect(place(guest)).toContain(HOW);
    expect(place(guest)).not.toContain('Откроется Telegram');
    // Без `target`: страница остаётся на месте.
    expect(guest).not.toContain('target=');
  });

  it('адреса нет — ни кнопки, ни ссылки, только слова', () => {
    const guest = inside('menu', { kind: 'signIn' });
    const lost = inside(
      'menu',
      { kind: 'shown' },
      { link: 'signed-out' },
      EXAMPLE_PEOPLE[0],
    );

    expect(header(guest)).toContain('Вход — в браузере');
    expect(strip(lost)).toContain('Вход — в браузере');
    expect(place(guest)).toContain(HOW);
    for (const html of [guest, lost]) {
      expect(links(html)).toEqual([]);
      expect(html).not.toContain('action="/_enter');
    }
  });

  it('вошедший и учебный вход без Telegram — как в обычном браузере', () => {
    const anna = EXAMPLE_PEOPLE[0];

    expect(inside('safari', { kind: 'shown' }, {}, anna)).toBe(
      markup({ kind: 'shown' }, {}, anna, undefined, 'quiet', true),
    );
    expect(inside('safari', { kind: 'signIn' }, {}, undefined, false)).toBe(
      markup({ kind: 'signIn' }),
    );
  });
});
