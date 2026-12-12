import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type {
  RegionModel,
  ScreenBody,
} from '../../../frontend/web-kit/region-model.types';
import { FakeDocument, type FakeElement } from '../testing/fake-document';
import type { ExampleGestures } from '../view/example-gestures';
import type { RegionFrame } from '../view/region-frame';
import { BodyDom } from './body-dom';
import type { DragDom } from './drag-dom';

// Ссылки тела (D-UI-168) на поддельном документе: безопасный адрес —
// `<a href target rel>`, небезопасный (модель без `href`) — `span` с
// подписью. Тела без строк и форм: жесты, перетаскивание и формы в этих
// тестах не нужны — их заглушки пустые.

const LINKS = [
  { label: 'Справка', href: 'https://example.org/help' },
  { label: 'Небезопасная' },
];

const bodyDom = () =>
  new BodyDom({
    name: 'main',
    gestures: {} as ExampleGestures,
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
