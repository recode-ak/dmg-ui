import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type {
  RegionModel,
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
    ['menu', { kind: 'menu', actions: [], forms: [], links: LINKS }],
    ['assigned', { kind: 'assigned', rows: [], actions: [], links: LINKS }],
    ['list', { kind: 'list', rows: [], actions: [], forms: [], links: LINKS }],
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
      ...region({ kind: 'menu', actions: [], forms: [], links: LINKS }),
      busy: true,
    };
    const { revision: _, ...offline } = model;

    const [safe] = linksOf(bodyDom().build(offline));

    expect(safe?.attributes.get('href')).toBe('https://example.org/help');
  });
});
