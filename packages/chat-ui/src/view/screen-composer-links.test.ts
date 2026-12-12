import { describe, expect, test } from 'bun:test';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionView,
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
import { ScreenFingerprint } from '../conversation/screen-fingerprint';
import type { FormattedText, MessageLink } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { AppChatViews } from './app-chat-views';
import { ChatViews } from './chat-views';
import { ScreenComposer } from './screen-composer';
import { ScreenPresenter } from './screen-presenter';
import type { ScreenRender, ViewOption } from './view.types';

// Кнопка-ссылка в показе (D-UI-168): действие-ссылка экрана из Def — в
// виде у него адрес (`ActionView.link`). Составитель ставит ссылки на
// последнее сообщение вида в порядке вида, подпись — из Def; в варианты по
// умолчанию ссылка не идёт. Мессенджер с `capabilities.links` получает ссылки
// в `ComposedMessage.links`; без него — ссылка фрагментом `TextBuilder.link` в
// конце последнего сообщения (текстовый запас), поля `links` в таком показе
// нет. Ключа `links` нет у сообщения без ссылок. Вид — литерал `InstanceView`.

const DATA = v.object({
  title: v.pipe(v.string(), v.description('Название')),
  joinUrl: v.pipe(v.string(), v.description('Адрес входа')),
});

const PanelScreenDef = ScreenDef.define({
  name: 'panel',
  label: 'Панель',
  description: 'Два действия и ссылки во внешний мир.',
  params: v.strictObject({
    panelId: v.pipe(v.string(), v.description('Панель')),
  }),
  reads: [],
  data: DATA,
  actions: {
    join: {
      label: 'Войти в группу',
      description: 'Ссылка на вход в группу.',
      link: 'joinUrl',
    },
    save: { label: 'Сохранить', description: 'Остаётся на экране.' },
    leave: { label: 'Дальше', description: 'Остаётся на экране.' },
    help: {
      label: 'Справка',
      description: 'Ссылка на справку.',
      link: 'helpUrl',
    },
  },
});

/** Тот же экран без ссылок — мерило «как раньше». */
const PlainScreenDef = ScreenDef.define({
  name: 'plain',
  label: 'Панель',
  description: 'Два действия без ссылок.',
  params: v.strictObject({
    panelId: v.pipe(v.string(), v.description('Панель')),
  }),
  reads: [],
  data: DATA,
  actions: {
    save: { label: 'Сохранить', description: 'Остаётся на экране.' },
    leave: { label: 'Дальше', description: 'Остаётся на экране.' },
  },
});

type Panel = typeof PanelScreenDef;

const DeskUiModuleDef = UiModuleDef.define({
  name: 'desk',
  label: 'Стол',
  description: 'Экраны панели.',
  screens: [PanelScreenDef, PlainScreenDef],
  stories: [],
});

const LinksSetDef = UiSetDef.define({
  name: 'linksUi',
  label: 'Набор показа',
  description: 'Экраны для сборщика показа.',
  app: ExampleAppDef,
  modules: [DeskUiModuleDef],
});

const IDS = new UiIds(LinksSetDef);
const PANEL = IDS.screen(PanelScreenDef);
const PLAIN = IDS.screen(PlainScreenDef);

/** Данные вида: в тексте броска их быть не должно. */
const TITLE = 'Тайная панель';
const PANEL_ID = 'panel-9c1e';
const JOIN_URL = 'https://example.org/join/zq-secret';
const HELP_URL = 'https://example.org/help';

const EDITING = MemoryMessenger.editing().capabilities;
/** Мессенджер без кнопок-ссылок: у `windowed` поля `links` нет. */
const WINDOWED = MemoryMessenger.windowed(() => 0).capabilities;

const SAVE: ViewOption = { kind: 'action', name: 'save', label: 'Сохранить' };
const LEAVE: ViewOption = { kind: 'action', name: 'leave', label: 'Дальше' };
const DEFAULTS: readonly ViewOption[] = [SAVE, LEAVE];

const AVAILABLE = { kind: 'available' } as const;

const JOIN_VIEW: ActionView = {
  name: 'join',
  availability: AVAILABLE,
  fields: [],
  link: JOIN_URL,
};
const HELP_VIEW: ActionView = {
  name: 'help',
  availability: AVAILABLE,
  fields: [],
  link: HELP_URL,
};
const SAVE_VIEW: ActionView = {
  name: 'save',
  availability: AVAILABLE,
  fields: [],
};
const LEAVE_VIEW: ActionView = {
  name: 'leave',
  availability: AVAILABLE,
  fields: [],
};

/** Вид панели; `actions` — как их дал бы исполнитель (ссылки — с адресом). */
const ready = (
  actions: readonly ActionView[] = [JOIN_VIEW, SAVE_VIEW, LEAVE_VIEW],
  context: RenderContext = testRenderContext,
  screen = PANEL,
): InstanceView => ({
  screen,
  address: { screen, params: { panelId: PANEL_ID } },
  revision: 1,
  status: 'ready',
  data: { title: TITLE, joinUrl: JOIN_URL },
  context,
  actions,
  locals: [],
});

const JOIN: MessageLink = { label: 'Войти в группу', url: JOIN_URL };
const HELP: MessageLink = { label: 'Справка', url: HELP_URL };
/** Ссылка, которую представление подставило бы само, в обход Def. */
const FORGED: MessageLink = { label: 'Чужая', url: 'https://example.org/x' };

const rendering = (
  render: ScreenRender<Panel>,
  capabilities = EDITING,
): ScreenComposer =>
  new ScreenComposer(
    AppChatViews.ofSet(LinksSetDef, [
      ChatViews.of(DeskUiModuleDef, [
        ScreenPresenter.of(PanelScreenDef, { render }),
        ScreenPresenter.of(PlainScreenDef, {
          render: (view, kit) => render(view, kit),
        }),
      ]),
    ]),
    capabilities,
  );

describe('ScreenComposer — ссылки из вида', () => {
  test('ссылка вида — в links последнего сообщения с подписью из Def, варианты по умолчанию на месте', () => {
    const composer = rendering(({ data }, kit) =>
      kit.message(`Панель: ${data?.title}`),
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

  test('ссылка не входит в варианты по умолчанию', () => {
    let seen: readonly ViewOption[] = [];
    rendering((_, kit) => {
      seen = kit.options;
      return kit.message('Панель');
    }).compose(ready(), false);

    expect(seen).toEqual(DEFAULTS);
  });

  test('представление без вариантов — ссылка всё равно на сообщении', () => {
    const composer = rendering((_, kit) => kit.message('Панель', []));

    const [message] = composer.compose(ready(), false).messages;

    expect(message?.options).toEqual([]);
    expect(message?.links).toEqual([JOIN]);
  });

  test('несколько ссылок — в порядке вида', () => {
    const composer = rendering((_, kit) => kit.message('Панель'));

    const views = [HELP_VIEW, SAVE_VIEW, JOIN_VIEW, LEAVE_VIEW];

    expect(composer.compose(ready(views), false).messages[0]?.links).toEqual([
      HELP,
      JOIN,
    ]);
  });

  test('ссылки в виде нет — ключа links нет, сообщения и отпечаток как у экрана без ссылок', async () => {
    const composer = rendering((_, kit) => kit.message('Панель'));

    const linked = composer.compose(ready([SAVE_VIEW, LEAVE_VIEW]), false);
    const plain = composer.compose(
      ready([SAVE_VIEW, LEAVE_VIEW], testRenderContext, PLAIN),
      false,
    );

    expect(linked.messages).toStrictEqual([
      { kind: 'text', text: TextBuilder.of('Панель'), options: DEFAULTS },
    ]);
    expect(linked.messages).toStrictEqual(plain.messages);
    expect(await ScreenFingerprint.of(linked.messages)).toBe(
      await ScreenFingerprint.of(plain.messages),
    );
  });

  test('ссылки у последнего из нескольких сообщений, у первых ключа links нет', () => {
    const composer = rendering((_, kit) => [
      kit.message('Первое', []),
      kit.message('Второе'),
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
    const composer = rendering((_, kit) => kit.message('Панель'));

    const [message] = composer.compose(
      ready(undefined, { ...testRenderContext, delegate: true }),
      false,
    ).messages;

    expect(PlainText.of(message?.text ?? [])).not.toBe('Панель');
    expect(PlainText.of(message?.text ?? [])).toEndWith('Панель');
    expect(message?.links).toEqual([JOIN]);
  });

  test('свои links представления в обход Def в показ не идут: вид без действий-ссылок', () => {
    const composer = rendering((_, kit) => ({
      ...kit.message('Панель'),
      links: [FORGED],
    }));

    const { messages } = composer.compose(
      ready([SAVE_VIEW, LEAVE_VIEW]),
      false,
    );

    expect(messages).toStrictEqual([
      { kind: 'text', text: TextBuilder.of('Панель'), options: DEFAULTS },
    ]);
  });

  test('свои links представления в обход Def в показ не идут: вид с действием-ссылкой', () => {
    const composer = rendering((_, kit) => [
      { ...kit.message('Первое', []), links: [FORGED] },
      { ...kit.message('Второе'), links: [FORGED] },
    ]);

    const { messages } = composer.compose(ready(), false);

    expect(messages).toStrictEqual([
      { kind: 'text', text: TextBuilder.of('Первое'), options: [] },
      {
        kind: 'text',
        text: TextBuilder.of('Второе'),
        options: DEFAULTS,
        links: [JOIN],
      },
    ]);
  });

  test('вид в отказе — ссылок нет', () => {
    const composer = rendering((_, kit) => kit.message('Панель'));
    const refused: InstanceView = {
      ...ready(),
      status: 'refused',
      refusal: { code: 'X', text: 'Отказ', caught: false },
      actions: [],
    };

    const [message] = composer.compose(refused, false).messages;

    expect(message).not.toHaveProperty('links');
  });
});

describe('текстовый запас: мессенджер без capabilities.links', () => {
  /** Конец текста: абзац с подписью, ссылкой на `url`. */
  const tail = (text: FormattedText, count: number) => text.slice(-count);

  test('ссылка — фрагментом TextBuilder.link в конце последнего сообщения, поля links нет', () => {
    const composer = rendering((_, kit) => kit.message('Привет'), WINDOWED);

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

  test('несколько ссылок — каждая своей строкой, по порядку вида', () => {
    const composer = rendering((_, kit) => kit.message('Привет'), WINDOWED);

    const [message] = composer.compose(
      ready([JOIN_VIEW, SAVE_VIEW, LEAVE_VIEW, HELP_VIEW]),
      false,
    ).messages;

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
      (_, kit) => [kit.message('Первое', []), kit.message('Второе')],
      WINDOWED,
    );

    const { messages } = composer.compose(ready(), false);

    expect(messages[0]?.text).toEqual(TextBuilder.of('Первое'));
    expect(tail(messages[1]?.text ?? [], 1)).toEqual([
      { text: JOIN.label, styles: [], link: JOIN.url },
    ]);
  });

  test('вид без ссылки на том же мессенджере — как раньше', () => {
    const composer = rendering((_, kit) => kit.message('Привет'), WINDOWED);

    expect(
      composer.compose(ready([SAVE_VIEW, LEAVE_VIEW]), false).messages,
    ).toStrictEqual([
      { kind: 'text', text: TextBuilder.of('Привет'), options: DEFAULTS },
    ]);
  });

  test('небезопасный адрес в запасном тексте — только подпись, фрагмента ссылки нет', () => {
    const composer = rendering((_, kit) => kit.message('Привет'), WINDOWED);
    const odd: ActionView = { ...JOIN_VIEW, link: 'javascript:alert(1)' };

    const [message] = composer.compose(
      ready([odd, SAVE_VIEW, LEAVE_VIEW]),
      false,
    ).messages;

    expect(message?.text.at(-1)).toEqual({
      text: JOIN.label,
      styles: [],
    });
  });
});
