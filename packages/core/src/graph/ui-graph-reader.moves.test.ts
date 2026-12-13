import { describe, expect, test } from 'bun:test';
import { AppGraph } from 'dmg-core/graph';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import { UiGraphSketch } from '../../testing/ui-docs.fixture';
import type { VariantSpec } from '../manifest/plug-def';
import { PlugShow } from '../manifest/plug-show';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import type { AnyStoryDef } from '../manifest/story-def.types';
import { UiGraphProvider } from './ui-graph-provider';
import { UiStoryMoves } from './ui-story-moves';

// Варианты вклада в правилах переходов: цель — ребро `leadsTo` от узла
// варианта; допустимая цель — старт сторис модуля вклада (связь варианта
// объявляет потребитель, сервису `leads` не нужен, US-2). UI-03 (цель — старт
// сторис модуля вклада), UI-05 (цель в сторис приложения, отрезанная ветка —
// сторис модуля вклада вне приложения; источник — экран места, ребро
// `hosts`), UI-07 (достижимость), UI-24 (связь подтверждена переходом);
// UI-43 — путь ссылки в данных вклада.

const socket = UiScene.socket();
const a = UiScene.screen('a', {
  data: v.object({ parts: v.array(PlugShow.schema(socket)) }),
  sockets: [{ socket, at: 'parts' }],
});
const b = UiScene.screen('b');
const VARIANT = 'miniUi/todo/probe/open';

/** Сцена: экран места `a`, цель `b`, вклад с вариантами `variants`. */
const scene = (
  stories: readonly AnyStoryDef[],
  variants: Readonly<Record<string, VariantSpec>> = { open: UiScene.go(b) },
  over: { readonly appStories?: readonly AnyStoryDef[] } = {},
) =>
  new UiScene({
    screens: [a, b],
    stories,
    sockets: [socket],
    plugs: [
      UiScene.plug(socket, {
        data: v.object({ invite: v.string(), open: v.number() }),
        variants,
      }),
    ],
    entries: { start: UiScene.entry(a) },
    ...over,
  }).report();

describe('Вариант-переход в графе', () => {
  test('вариант → экран цели (leadsTo); в переходах сторис — с экрана места, подписью варианта', () => {
    const story = UiScene.story('s1', [a, b]);
    const { set } = new UiScene({
      screens: [a, b],
      stories: [story],
      sockets: [socket],
      plugs: [UiScene.plug(socket, { variants: { open: UiScene.go(b) } })],
    });
    const graph = new AppGraph({
      def: set.app,
      providers: [new UiGraphProvider({ set, apps: [], channels: [] })],
    }).build();

    expect(graph.outgoing(VARIANT, 'leadsTo').map((e) => e.to)).toEqual([
      'miniUi/todo/b',
    ]);
    expect(
      new UiStoryMoves(UiGraphSketch.context(graph)).lines('miniUi/todo/s1'),
    ).toEqual(['- «miniUi/todo/a» → «miniUi/todo/b» (Открыть)']);
  });
});

describe('Вариант-переход в правилах переходов', () => {
  // Сцена двух модулей: место — на экране `a` модуля `todo` (сервис), вклад
  // и его сторис — в модуле `users` (потребитель). Связей (`leads`) нет:
  // допустимая цель варианта — старт сторис модуля вклада, сервис о
  // потребителе не знает (US-2).
  const extra = UiScene.screen('extra');
  const card = UiScene.screen('card', {
    actions: { next: UiScene.jump(extra) },
  });
  const service = UiScene.story('s1', [a]);
  const own = UiScene.story('view', [card, extra]);
  const CONSUMER_VARIANT = 'miniUi/users/probe/open';

  /** Сцена потребителя: вариант `open` ведёт на `to`; сторис сервиса — `stories`. */
  const consumerScene = (
    to: AnyScreenDef,
    over: {
      readonly stories?: readonly AnyStoryDef[];
      readonly appStories?: readonly AnyStoryDef[];
    } = {},
  ) =>
    new UiScene({
      screens: [a, b],
      stories: over.stories ?? [service],
      sockets: [socket],
      consumer: {
        screens: [card, extra],
        stories: [own],
        plugs: [UiScene.plug(socket, { variants: { open: UiScene.go(to) } })],
      },
      entries: { start: UiScene.entry(a) },
      ...(over.appStories === undefined ? {} : { appStories: over.appStories }),
    }).report();

  test('цель — старт сторис модуля вклада без связей сторис: UI-03, UI-05, UI-07, UI-24 чисто', () => {
    const report = consumerScene(card);

    expect(report.rule('UI-03')).toEqual([]);
    expect(report.rule('UI-05')).toEqual([]);
    expect(report.rule('UI-07')).toEqual([]);
    expect(report.rule('UI-24')).toEqual([]);
  });

  test('UI-03: цель — не старт сторис модуля вклада — нарушение', () => {
    expect(consumerScene(extra).rule('UI-03')).toEqual([
      `UI-03: вариант ${CONSUMER_VARIANT} ведёт на экран miniUi/users/extra, который не старт сторис модуля вклада miniUi/users`,
    ]);
  });

  test('UI-03: цель — старт сторис чужого модуля (сервиса), даже общей с экраном места — нарушение', () => {
    const lines = consumerScene(b, {
      stories: [UiScene.story('s1', [a, b]), UiScene.story('s2', [b])],
    }).rule('UI-03');

    expect(lines).toEqual([
      `UI-03: вариант ${CONSUMER_VARIANT} ведёт на экран miniUi/todo/b, который не старт сторис модуля вклада miniUi/users`,
    ]);
  });

  test('UI-05: сторис модуля вклада нет в приложении — ветка отрезана, не нарушение; цель — не старт — нарушение', () => {
    expect(
      consumerScene(card, { appStories: [service] }).rule('UI-05'),
    ).toEqual([]);
    expect(
      consumerScene(extra, { appStories: [service] }).rule('UI-05'),
    ).toEqual([
      'UI-05: приложение miniConsole: экран miniUi/todo/a ведёт на miniUi/users/extra, которого нет в его сторис и не заявлен в связях сторис',
    ]);
  });

  test('UI-07: цель достижима вариантом с экрана места; без вклада — нет', () => {
    const s2 = UiScene.story('s2', [b]);
    const stories = [UiScene.story('s1', [a]), s2];

    expect(scene(stories).rule('UI-07')).toEqual([]);
    expect(scene(stories, {}).rule('UI-07')).toEqual([
      'UI-07: приложение miniConsole: экран miniUi/todo/b недостижим от входов',
    ]);
  });

  test('UI-24: связь сторис сервиса подтверждена вариантом вклада его места', () => {
    const s2 = UiScene.story('s2', [b]);
    const report = scene([UiScene.story('s1', [a], { leads: () => [s2] }), s2]);

    expect(report.rule('UI-24')).toEqual([]);
  });
});

describe('UI-43: вариант-ссылка — путь в данных вклада', () => {
  const stories = [UiScene.story('s1', [a, b])];

  test('путь к строке данных вклада — нарушений нет', () => {
    expect(
      scene(stories, { site: UiScene.link('invite') }).rule('UI-43'),
    ).toEqual([]);
  });

  test('пути нет в данных вклада; путь не к строке — нарушения', () => {
    expect(
      scene(stories, {
        lost: UiScene.link('nope'),
        num: UiScene.link('open'),
      }).rule('UI-43'),
    ).toEqual([
      'UI-43: вариант miniUi/todo/probe/lost: пути nope нет в данных вклада',
      'UI-43: вариант miniUi/todo/probe/num: путь open ведёт не к строке',
    ]);
  });
});
