import { describe, expect, test } from 'bun:test';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type InstanceView,
  type RenderContext,
  ScreenDef,
  UiIds,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import type { FormattedText, MessageLink } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { AppChatViews } from './app-chat-views';
import { ChatViews } from './chat-views';
import { ScreenComposer } from './screen-composer';
import { ScreenPresenter } from './screen-presenter';
import type { ScreenRender, ViewOption } from './view.types';

// Кнопка-ссылка в показе (D-UI-142): `kit.link(label, url)`, ссылки —
// третьим аргументом `kit.message`, только у последнего сообщения, не в
// вариантах по умолчанию. Мессенджер с `capabilities.links` получает ссылки в
// `ViewMessage.links`; без него — ссылка фрагментом `TextBuilder.link` в конце
// последнего сообщения (текстовый запас), поля `links` в таком показе нет.
// Ключа `links` нет у сообщения без ссылок. Вид — литерал `InstanceView`.

const PanelScreenDef = ScreenDef.define({
  name: 'panel',
  label: 'Панель',
  description: 'Два действия и ссылка во внешний мир.',
  params: v.strictObject({
    panelId: v.pipe(v.string(), v.description('Панель')),
  }),
  reads: [],
  data: v.object({
    title: v.pipe(v.string(), v.description('Название')),
    joinUrl: v.pipe(v.string(), v.description('Адрес входа')),
  }),
  actions: {
    save: { label: 'Сохранить', description: 'Остаётся на экране.' },
    leave: { label: 'Дальше', description: 'Остаётся на экране.' },
  },
});

type Panel = typeof PanelScreenDef;

const DeskUiModuleDef = UiModuleDef.define({
  name: 'desk',
  label: 'Стол',
  description: 'Экран панели.',
  screens: [PanelScreenDef],
  stories: [],
});

const LinksSetDef = UiSetDef.define({
  name: 'linksUi',
  label: 'Набор показа',
  description: 'Один экран для сборщика показа.',
  app: ExampleAppDef,
  modules: [DeskUiModuleDef],
});

const PANEL = new UiIds(LinksSetDef).screen(PanelScreenDef);

/** Данные вида: в тексте броска их быть не должно. */
const TITLE = 'Тайная панель';
const PANEL_ID = 'panel-9c1e';
const JOIN_URL = 'https://example.org/join/zq-secret';

const EDITING = MemoryMessenger.editing().capabilities;
/** Мессенджер без кнопок-ссылок: у `windowed` поля `links` нет. */
const WINDOWED = MemoryMessenger.windowed(() => 0).capabilities;

const SAVE: ViewOption = { kind: 'action', name: 'save', label: 'Сохранить' };
const LEAVE: ViewOption = { kind: 'action', name: 'leave', label: 'Дальше' };
const DEFAULTS: readonly ViewOption[] = [SAVE, LEAVE];

const AVAILABLE = { kind: 'available' } as const;

const ready = (context: RenderContext = testRenderContext): InstanceView => ({
  screen: PANEL,
  address: { screen: PANEL, params: { panelId: PANEL_ID } },
  revision: 1,
  status: 'ready',
  data: { title: TITLE, joinUrl: JOIN_URL },
  context,
  actions: [
    { name: 'save', availability: AVAILABLE, fields: [] },
    { name: 'leave', availability: AVAILABLE, fields: [] },
  ],
  locals: [],
});

const JOIN: MessageLink = { label: 'Войти в группу', url: JOIN_URL };
const HELP: MessageLink = { label: 'Справка', url: 'https://example.org/help' };

const rendering = (
  render: ScreenRender<Panel>,
  capabilities = EDITING,
): ScreenComposer =>
  new ScreenComposer(
    AppChatViews.ofSet(LinksSetDef, [
      ChatViews.of(DeskUiModuleDef, [
        ScreenPresenter.of(PanelScreenDef, { render }),
      ]),
    ]),
    capabilities,
  );

/** Текст броска; не бросило — тест падает. */
const thrown = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('ожидался бросок');
};

describe('ViewKit.link и kit.message со ссылками', () => {
  test('kit.link отдаёт подпись и адрес как есть, без проверки адреса', () => {
    let made: unknown;
    rendering((_, kit) => {
      made = [
        kit.link('Войти в группу', JOIN_URL),
        kit.link('Нечто', 'javascript:alert(1)'),
      ];
      return kit.message('Панель');
    }).compose(ready(), false);

    expect(made).toStrictEqual([
      { label: 'Войти в группу', url: JOIN_URL },
      { label: 'Нечто', url: 'javascript:alert(1)' },
    ]);
  });

  test('сообщение со ссылкой: ссылки в ViewMessage.links, варианты по умолчанию на месте', () => {
    const composer = rendering(({ data }, kit) =>
      kit.message(`Панель: ${data?.title}`, kit.options, [
        kit.link('Войти в группу', data?.joinUrl ?? ''),
      ]),
    );

    expect(composer.compose(ready(), false).messages).toStrictEqual([
      {
        kind: 'text',
        text: TextBuilder.of(`Панель: ${TITLE}`),
        options: DEFAULTS,
        links: [JOIN],
      },
    ]);
  });

  test('второй аргумент не задан — варианты по умолчанию, ссылки третьим', () => {
    const composer = rendering((_, kit) =>
      kit.message('Панель', undefined, [JOIN]),
    );

    const [message] = composer.compose(ready(), false).messages;

    expect(message?.options).toEqual(DEFAULTS);
    expect(message?.links).toEqual([JOIN]);
  });

  test('ссылка не входит в варианты по умолчанию', () => {
    let seen: readonly ViewOption[] = [];
    rendering((_, kit) => {
      seen = kit.options;
      return kit.message('Панель', kit.options, [JOIN]);
    }).compose(ready(), false);

    expect(seen).toEqual(DEFAULTS);
  });

  test('несколько ссылок — порядок сохранён', () => {
    const composer = rendering((_, kit) =>
      kit.message('Панель', kit.options, [JOIN, HELP]),
    );

    expect(composer.compose(ready(), false).messages[0]?.links).toEqual([
      JOIN,
      HELP,
    ]);
  });

  test('сообщение без ссылок — ключа links нет; пустой список — тоже', () => {
    const none = rendering((_, kit) => kit.message('Панель'));
    const empty = rendering((_, kit) => kit.message('Панель', kit.options, []));

    for (const composer of [none, empty]) {
      const [message] = composer.compose(ready(), false).messages;
      expect(message).toStrictEqual({
        kind: 'text',
        text: TextBuilder.of('Панель'),
        options: DEFAULTS,
      });
    }
  });

  test('ссылки у последнего из нескольких сообщений — на своём месте, у первых ключа links нет', () => {
    const composer = rendering((_, kit) => [
      kit.message('Первое', []),
      kit.message('Второе', kit.options, [JOIN]),
    ]);

    const { messages } = composer.compose(ready(), false);

    expect(messages[0]).toStrictEqual({
      kind: 'text',
      text: TextBuilder.of('Первое'),
      options: [],
    });
    expect(messages[1]?.links).toEqual([JOIN]);
  });

  test('шапка заместителя — первым абзацем, ссылки сообщения остаются', () => {
    const composer = rendering((_, kit) =>
      kit.message('Панель', kit.options, [JOIN]),
    );

    const [message] = composer.compose(
      ready({ ...testRenderContext, delegate: true }),
      false,
    ).messages;

    expect(PlainText.of(message?.text ?? [])).not.toBe('Панель');
    expect(PlainText.of(message?.text ?? [])).toEndWith('Панель');
    expect(message?.links).toEqual([JOIN]);
  });
});

describe('текстовый запас: мессенджер без capabilities.links', () => {
  /** Конец текста: абзац с подписью, ссылкой на `url`. */
  const tail = (text: FormattedText, count: number) => text.slice(-count);

  test('ссылка — фрагментом TextBuilder.link в конце последнего сообщения, поля links нет', () => {
    const composer = rendering(
      (_, kit) => kit.message('Привет', kit.options, [JOIN]),
      WINDOWED,
    );

    const [message] = composer.compose(ready(), false).messages;

    expect(message).toStrictEqual({
      kind: 'text',
      text: [
        { text: 'Привет\n\n', styles: [] },
        { text: JOIN.label, styles: [], link: JOIN.url },
      ],
      options: DEFAULTS,
    });
  });

  test('несколько ссылок — каждая своей строкой, по порядку', () => {
    const composer = rendering(
      (_, kit) => kit.message('Привет', kit.options, [JOIN, HELP]),
      WINDOWED,
    );

    const [message] = composer.compose(ready(), false).messages;

    expect(message?.text).toEqual([
      { text: 'Привет\n\n', styles: [] },
      { text: JOIN.label, styles: [], link: JOIN.url },
      { text: '\n', styles: [] },
      { text: HELP.label, styles: [], link: HELP.url },
    ]);
    expect(message).not.toHaveProperty('links');
  });

  test('из нескольких сообщений ссылка уходит в текст последнего, первое не меняется', () => {
    const composer = rendering(
      (_, kit) => [
        kit.message('Первое', []),
        kit.message('Второе', kit.options, [JOIN]),
      ],
      WINDOWED,
    );

    const { messages } = composer.compose(ready(), false);

    expect(messages[0]?.text).toEqual(TextBuilder.of('Первое'));
    expect(tail(messages[1]?.text ?? [], 1)).toEqual([
      { text: JOIN.label, styles: [], link: JOIN.url },
    ]);
  });

  test('сообщение без ссылок на том же мессенджере — как раньше', () => {
    const composer = rendering((_, kit) => kit.message('Привет'), WINDOWED);

    expect(composer.compose(ready(), false).messages).toStrictEqual([
      { kind: 'text', text: TextBuilder.of('Привет'), options: DEFAULTS },
    ]);
  });

  test('адрес в запасном тексте не проверяется сборщиком: проверка на краю мессенджера', () => {
    const odd: MessageLink = { label: 'Нечто', url: 'javascript:alert(1)' };
    const composer = rendering(
      (_, kit) => kit.message('Привет', kit.options, [odd]),
      WINDOWED,
    );

    const [message] = composer.compose(ready(), false).messages;

    expect(message?.text.at(-1)).toEqual({
      text: 'Нечто',
      styles: [],
      link: 'javascript:alert(1)',
    });
  });
});

describe('дефект представления со ссылками — бросок с id экрана без данных вида', () => {
  test.each<[string, ScreenRender<Panel>]>([
    [
      'ссылки не у последнего сообщения',
      (_, kit) => [
        kit.message('Первое', [], [JOIN]),
        kit.message('Второе', kit.options),
      ],
    ],
    [
      'пустая подпись ссылки',
      (_, kit) =>
        kit.message('Панель', kit.options, [{ label: '', url: JOIN_URL }]),
    ],
    [
      'пустая подпись второй ссылки',
      (_, kit) =>
        kit.message('Панель', kit.options, [
          JOIN,
          { label: '', url: HELP.url },
        ]),
    ],
  ])('%s', (_, render) => {
    for (const capabilities of [EDITING, WINDOWED]) {
      const message = thrown(() =>
        rendering(render, capabilities).compose(ready(), false),
      );

      expect(message).toContain(PANEL);
      expect(message).not.toContain(TITLE);
      expect(message).not.toContain(PANEL_ID);
      expect(message).not.toContain(JOIN_URL);
    }
  });
});
