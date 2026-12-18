import { describe, expect, it } from 'bun:test';

// Составы входов диалогового пакета и вход его общих помощников тестов
// (D-UI-32): диалог, сообщение, помощники лимита, страж и схема возможностей
// мессенджера, поставщик графа, узел бесед, хранилища бесед и ссылок в
// памяти, формат кода ссылки, схема снимка, предпросмотр сообщений мастера и
// исполнитель сообщества, прямой вызов тем и доставка уведомлений в место — в
// `dmg-ui/chat-ui`; подставной
// мессенджер, примеры набора и проверка лимитов примеров (CH-01) — в
// `dmg-ui/chat-ui/testing`; девять помощников ядра — в
// `dmg-ui/testing/fixtures`; мессенджер Telegram — в `dmg-ui/tg-bot`,
// подставной порт Bot API и построитель апдейтов — в `dmg-ui/tg-bot/testing`,
// dev-режим живого бота (персоны и часы) — в `dmg-ui/tg-bot/dev`.
// Привязки учебного проекта к каналам — вход `dmg-ui/example`.

const CHAT_UI = [
  'AppChatViews',
  'CHAT_EDGE_KINDS',
  'CHAT_NODE_KINDS',
  'CHAT_PROVIDER',
  'ChatGraphProvider',
  'ChatViews',
  'Communities',
  'CommunityNotices',
  'CommunityTopics',
  'ConversationSnapshotSchema',
  'Conversations',
  'DIALOG_CHANNEL',
  'DialogRenderer',
  'HELP_SECTION_TEXTS',
  'LINK_CODE',
  'LimitedMessenger',
  'MemoryConversationStore',
  'MemoryLinkStore',
  'MessageFit',
  'MessagePreview',
  'MessageRows',
  'MessengerCapabilitiesSchema',
  'NotificationPresenter',
  'PlainText',
  'PlugLines',
  'ScreenComposer',
  'ScreenPresenter',
  'TextBuilder',
  'TextLength',
  'TextSplitter',
  'TextTrimmer',
  'ViewRows',
  'WizardPreview',
];

describe('вход dmg-ui/chat-ui', () => {
  it('состав — канал, представления, их ряды кнопок и реестр с перекрытием, наблюдатели, поставщик графа и его имя, рендерер, имя канала, сообщение, помощники лимита, страж и схема возможностей, узел бесед, хранилище бесед и ссылок в памяти, формат кода ссылки, схема снимка, тексты справки о беседе, предпросмотр мастера, показ «вид → сообщение» и справки без беседы, исполнитель сообщества, прямой вызов тем и доставка уведомлений в место', async () => {
    expect(Object.keys(await import('dmg-ui/chat-ui')).sort()).toEqual(CHAT_UI);
  });

  it('имя канала прежнее', async () => {
    const { DIALOG_CHANNEL } = await import('dmg-ui/chat-ui');

    expect(DIALOG_CHANNEL).toBe('dmg-ui-dialog');
  });

  it('имя поставщика графа — dmg-ui-chat, отдельно от имени канала', async () => {
    const { CHAT_PROVIDER } = await import('dmg-ui/chat-ui');

    expect(CHAT_PROVIDER).toBe('dmg-ui-chat');
  });
});

describe('вход dmg-ui/chat-ui/testing', () => {
  it('состав — подставной мессенджер, примеры набора и проверка лимитов примеров', async () => {
    expect(Object.keys(await import('dmg-ui/chat-ui/testing')).sort()).toEqual([
      'ChatExamples',
      'ExampleLimits',
      'MemoryMessenger',
    ]);
  });
});

describe('вход dmg-ui/testing/fixtures', () => {
  it('состав — ровно девять помощников тестов', async () => {
    expect(Object.keys(await import('dmg-ui/testing/fixtures')).sort()).toEqual(
      [
        'ArchReport',
        'ExampleStubUiAppDef',
        'RuntimeKit',
        'T0',
        'UiScene',
        'exampleUser',
        'oplogRecords',
        'requestTrace',
        'testRenderContext',
      ],
    );
  });
});

describe('вход dmg-ui/tg-bot', () => {
  it('состав — виды апдейтов и способы точек входа, таблица точек входа (команда входа справки), возможности Telegram, поставщик графа, меню команд, формат ссылки на экран, мессенджер на порту Bot API и приём апдейтов', async () => {
    expect(Object.keys(await import('dmg-ui/tg-bot')).sort()).toEqual([
      'TELEGRAM_ALLOWED_UPDATES',
      'TELEGRAM_CAPABILITIES',
      'TELEGRAM_VIA',
      'TelegramEntryTable',
      'TelegramGraphProvider',
      'TelegramLinks',
      'TelegramMenu',
      'TelegramMessenger',
      'TelegramUpdates',
    ]);
  });
});

describe('вход dmg-ui/tg-bot/dev', () => {
  it('состав — подмена личности персонами и часы dev-режима', async () => {
    expect(Object.keys(await import('dmg-ui/tg-bot/dev')).sort()).toEqual([
      'DevClock',
      'DevPersonas',
    ]);
  });
});

describe('вход dmg-ui/tg-bot/testing', () => {
  it('состав — подставной порт Bot API, построитель апдейтов, мир бота и его человек, сверка покрытия уведомлений', async () => {
    expect(Object.keys(await import('dmg-ui/tg-bot/testing')).sort()).toEqual([
      'MemoryBotApi',
      'TelegramWorld',
      'TestUpdates',
      'notificationCoverage',
    ]);
  });
});
