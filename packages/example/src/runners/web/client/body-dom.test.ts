import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type {
  RegionModel,
  RowBlockModel,
  ScreenBody,
} from '../../../frontend/web-kit/region-model.types';
import type { Gestures } from '../view/gestures';
import type { RegionFrame } from '../view/region-frame';
import { BodyDom } from './body-dom';
import type { DragDom } from './drag-dom';
import { FakeDocument, type FakeElement } from './testing/fake-document';

// Ссылки тела (D-UI-168) на поддельном документе: безопасный адрес —
// `<a href target rel>`, небезопасный (модель без `href`) — `span` с
// подписью; раздел другого модуля в теле профиля — строки, кнопки, ссылки и
// форма варианта. Жесты и перетаскивание не нужны — их заглушки пустые.

const LINKS = [
  { label: 'Справка', href: 'https://example.org/help' },
  { label: 'Небезопасная' },
];

const bodyDom = () =>
  new BodyDom({
    name: 'main',
    gestures: {} as Gestures,
    frame: {} as RegionFrame,
    drag: {} as DragDom,
    redraw: () => {},
    focus: () => {},
  });

const region = (body: ScreenBody): RegionModel => ({
  status: 'ready',
  title: 'Экран',
  marks: [],
  busy: false,
  retry: false,
  revision: 1,
  body,
});

/** Элементы ссылок среди построенных: класс `link`. */
const linksOf = (built: readonly HTMLElement[]): FakeElement[] =>
  built
    .map((element) => FakeDocument.of(element))
    .filter((element) => element.className === 'link');

beforeEach(() => FakeDocument.install());
afterEach(() => FakeDocument.restore());

describe('BodyDom — ссылки тела', () => {
  test.each<[string, ScreenBody]>([
    ['user', { kind: 'user', userId: 'u1', status: 'Активна', links: LINKS }],
    [
      'menu',
      { kind: 'menu', actions: [], forms: [], links: LINKS, blocks: [] },
    ],
    ['assigned', { kind: 'assigned', rows: [], actions: [], links: LINKS }],
    [
      'list',
      {
        kind: 'list',
        rows: [],
        actions: [],
        forms: [],
        links: LINKS,
        blocks: [],
      },
    ],
  ])(
    'тело %s: безопасный адрес — <a> с target и rel, небезопасный — span',
    (_, body) => {
      const [safe, unsafe] = linksOf(bodyDom().build(region(body)));

      expect(safe?.tagName).toBe('A');
      expect(safe?.textContent).toBe('Справка');
      expect(Object.fromEntries(safe?.attributes ?? [])).toEqual({
        href: 'https://example.org/help',
        target: '_blank',
        rel: 'noopener noreferrer',
      });
      expect(unsafe?.tagName).toBe('SPAN');
      expect(unsafe?.textContent).toBe('Небезопасная');
      expect(unsafe?.attributes.size).toBe(0);
    },
  );

  test('тело profile: раздел — строки, кнопки и ссылки вариантов внутри раздела', () => {
    const body: ScreenBody = {
      kind: 'profile',
      userId: 'u1',
      status: 'Активна',
      sections: [
        {
          plug: 'tasksSection',
          lines: ['📋 Мои задачи', '✅ Все — выполнит 2'],
          actions: [
            {
              name: 'tasksSection.completeAll',
              label: '✅ Все',
              enabled: true,
            },
          ],
          forms: [],
          links: LINKS,
        },
      ],
    };

    const [, , section] = bodyDom()
      .build(region(body))
      .map((element) => FakeDocument.of(element));
    const inside =
      section === undefined ? [] : FakeDocument.descendants(section);

    expect(section?.tagName).toBe('SECTION');
    expect(
      inside.filter((e) => e.className === 'line').map((e) => e.textContent),
    ).toEqual(['📋 Мои задачи', '✅ Все — выполнит 2']);
    expect(
      inside.filter((e) => e.tagName === 'BUTTON').map((e) => e.textContent),
    ).toEqual(['✅ Все']);
    expect(
      inside.filter((e) => e.className === 'link').map((e) => e.tagName),
    ).toEqual(['A', 'SPAN']);
  });

  test('тело profile: форма варианта с вводом — внутри раздела, с кнопкой отправки варианта', () => {
    const body: ScreenBody = {
      kind: 'profile',
      userId: 'u1',
      status: 'Активна',
      sections: [
        {
          plug: 'tasksSection',
          lines: ['📋 Мои задачи'],
          actions: [],
          forms: [
            {
              kind: 'action',
              name: 'tasksSection.add',
              label: '➕ Добавить',
              available: true,
              enabled: true,
              primary: false,
              fields: [],
              issues: [],
              shape: 'add',
            },
          ],
          links: [],
        },
      ],
    };
    const dom = new BodyDom({
      name: 'main',
      gestures: {} as Gestures,
      frame: { pageOf: () => undefined } as unknown as RegionFrame,
      drag: {} as DragDom,
      redraw: () => {},
      focus: () => {},
    });

    const [, , section] = dom
      .build(region(body))
      .map((element) => FakeDocument.of(element));
    const inside =
      section === undefined ? [] : FakeDocument.descendants(section);

    expect(inside.filter((e) => e.tagName === 'FORM')).toHaveLength(1);
    expect(
      inside
        .filter((e) => e.tagName === 'BUTTON')
        .map((e) => [e.attributes.get('data-focus-key'), e.textContent]),
    ).toContainEqual(['submit:tasksSection.add', '➕ Добавить']);
  });

  test('приглушённое тело без ревизии — ссылка остаётся <a> с адресом', () => {
    const model = {
      ...region({
        kind: 'menu',
        actions: [],
        forms: [],
        links: LINKS,
        blocks: [],
      }),
      busy: true,
    };
    const { revision: _, ...offline } = model;

    const [safe] = linksOf(bodyDom().build(offline));

    expect(safe?.attributes.get('href')).toBe('https://example.org/help');
  });
});

describe('BodyDom — блок строк', () => {
  const BLOCK: RowBlockModel = {
    list: 'members',
    rows: [
      [
        {
          action: 'exclude',
          label: '🚪 Исключить: Айгерим',
          key: 'a',
          input: { memberId: 'a' },
          enabled: true,
        },
        {
          action: 'keep',
          label: '✅ Оставить',
          key: 'a',
          input: { memberId: 'a' },
          enabled: false,
          reason: 'Нельзя оставить',
        },
      ],
      [
        {
          action: 'exclude',
          label: '🚪 Исключить: Иван',
          key: 'b',
          input: { memberId: 'b' },
          enabled: true,
        },
        {
          action: 'keep',
          label: '✅ Оставить',
          key: 'b',
          input: { memberId: 'b' },
          enabled: false,
          reason: 'Нельзя оставить',
        },
      ],
    ],
  };

  /** Тело меню с одним блоком строк; вызовы `rowAction` — в `calls`. */
  const built = (model: RegionModel = region(menuWith(BLOCK))) => {
    const calls: unknown[][] = [];
    const dom = new BodyDom({
      name: 'main',
      gestures: {
        rowAction: (...args: unknown[]) => {
          calls.push(args);
          return Promise.resolve(undefined);
        },
      } as unknown as Gestures,
      frame: {} as RegionFrame,
      drag: {} as DragDom,
      redraw: () => {},
      focus: () => {},
    });
    const all = dom
      .build(model)
      .flatMap((element) => [
        FakeDocument.of(element),
        ...FakeDocument.descendants(FakeDocument.of(element)),
      ]);
    return { calls, all };
  };

  const menuWith = (block: RowBlockModel): ScreenBody => ({
    kind: 'menu',
    actions: [],
    forms: [],
    links: [],
    blocks: [block],
  });

  test('строка списка — li с кнопками её действий по порядку; ключ фокуса — действие и ключ строки', () => {
    const { all } = built();
    const block = all.find((e) => e.className === 'row-block');

    expect(block?.tagName).toBe('UL');
    expect(block?.attributes.get('data-list')).toBe('members');
    expect(
      block?.children.map((li) =>
        FakeDocument.descendants(li)
          .filter((e) => e.tagName === 'BUTTON')
          .map((e) => [e.attributes.get('data-focus-key'), e.textContent]),
      ),
    ).toEqual([
      [
        ['row:exclude:a', '🚪 Исключить: Айгерим'],
        ['row:keep:a', '✅ Оставить'],
      ],
      [
        ['row:exclude:b', '🚪 Исключить: Иван'],
        ['row:keep:b', '✅ Оставить'],
      ],
    ]);
  });

  test('нажатие — rowAction: область, действие и вход кнопки своей строки, ревизия вида', () => {
    const { all, calls } = built();
    const button = all.find(
      (e) => e.attributes.get('data-focus-key') === 'row:exclude:b',
    );

    button?.listeners.get('click')?.();

    expect(calls).toEqual([
      [
        'main',
        {
          action: 'exclude',
          label: '🚪 Исключить: Иван',
          key: 'b',
          input: { memberId: 'b' },
          enabled: true,
        },
        1,
      ],
    ]);
  });

  test('отключённая видом — aria-disabled, title и скрытая причина своей строки, без click', () => {
    const { all } = built();
    const keep = all.find(
      (e) => e.attributes.get('data-focus-key') === 'row:keep:b',
    );
    const reason = all.find(
      (e) => e.attributes.get('id') === 'reason-main-keep-1',
    );

    expect(keep?.attributes.get('aria-disabled')).toBe('true');
    expect(keep?.attributes.get('title')).toBe('Нельзя оставить');
    expect(keep?.attributes.get('aria-describedby')).toBe('reason-main-keep-1');
    expect(keep?.listeners.has('click')).toBe(false);
    expect(reason?.textContent).toBe('Нельзя оставить');
  });

  test('без ревизии вида — доступная кнопка строки отключена', () => {
    const { revision: _, ...model } = region(menuWith(BLOCK));
    const { all } = built(model);
    const exclude = all.find(
      (e) => e.attributes.get('data-focus-key') === 'row:exclude:a',
    );

    expect(exclude?.attributes.has('disabled')).toBe(true);
  });
});

describe('BodyDom — кнопка строки в строке задачи', () => {
  const ROW = {
    uuid: 'u2',
    title: 'Молоко',
    done: false,
    selected: false,
    selectable: true,
    openable: true,
    buttons: [
      {
        action: 'complete',
        label: '✅ Выполнить',
        key: 'u2',
        input: { taskId: 'u2' },
        enabled: true,
      },
    ],
  };

  // Строка задачи строит галочку: поддельному документу нужен класс поля.
  const globals = globalThis as { HTMLInputElement?: unknown };
  let saved: unknown;
  beforeEach(() => {
    saved = globals.HTMLInputElement;
    globals.HTMLInputElement ??= class {};
  });
  afterEach(() => {
    globals.HTMLInputElement = saved;
  });

  test('ключ фокуса — по ключу строки, не по месту: после сдвига строк фокус и нажатие остаются у своей задачи', () => {
    const calls: unknown[][] = [];
    const dom = new BodyDom({
      name: 'main',
      gestures: {
        rowAction: (...args: unknown[]) => {
          calls.push(args);
          return Promise.resolve(undefined);
        },
      } as unknown as Gestures,
      frame: {} as RegionFrame,
      drag: { source: () => {} } as unknown as DragDom,
      redraw: () => {},
      focus: () => {},
    });
    const first = { ...ROW, uuid: 'u1', title: 'Хлеб', buttons: [] };
    const body: ScreenBody = {
      kind: 'list',
      rows: [first, ROW],
      actions: [],
      forms: [],
      links: [],
      blocks: [],
    };

    const all = dom
      .build(region(body))
      .flatMap((element) => [
        FakeDocument.of(element),
        ...FakeDocument.descendants(FakeDocument.of(element)),
      ]);
    const button = all.find(
      (e) => e.attributes.get('data-focus-key') === 'row:complete:u2',
    );
    button?.listeners.get('click')?.();

    expect(button?.textContent).toBe('✅ Выполнить');
    expect(calls).toEqual([['main', ROW.buttons[0], 1]]);
  });
});
