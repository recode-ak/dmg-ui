import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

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
// dev-режим живого бота (персоны и часы) — в `dmg-ui/tg-bot/dev`, панель
// живого прогона — в `dmg-ui/tg-bot/live`.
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

/**
 * Модули, которые исполнит импорт входа: обход импортов после снятия типов
 * (импорт только типов не исполняется); не относительные — пакетами.
 */
const runtimeImports = (entry: string) => {
  const transpiler = new Bun.Transpiler({ loader: 'ts' });
  const modules = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string): void => {
    if (modules.has(file)) return;
    modules.add(file);
    for (const { path } of transpiler.scanImports(readFileSync(file, 'utf8'))) {
      if (path.startsWith('.')) visit(Bun.resolveSync(path, dirname(file)));
      else packages.add(path);
    }
  };
  visit(entry);
  return { modules, packages };
};

describe('вход dmg-ui/tg-bot/dev', () => {
  it('состав — подмена личности персонами и часы dev-режима', async () => {
    expect(Object.keys(await import('dmg-ui/tg-bot/dev')).sort()).toEqual([
      'DevClock',
      'DevPersonas',
    ]);
  });

  it('модули при исполнении — свои и два помощника testing/: ни мира, ни подставного порта; пакеты — только прод-входы', () => {
    const root = join(import.meta.dir, '..');
    const { modules, packages } = runtimeImports(
      join(root, 'packages/tg-bot/dev/index.ts'),
    );
    const paths = [...modules].map((path) => relative(root, path));

    expect(
      paths.filter(
        (path) =>
          !path.startsWith('packages/tg-bot/dev/') &&
          path !== 'packages/tg-bot/testing/case/clock-shift.ts' &&
          path !== 'packages/tg-bot/testing/world/check-telegram-persons.ts',
      ),
    ).toEqual([]);
    expect(paths).toContain('packages/tg-bot/dev/dev-personas.ts');
    expect(
      [...packages].filter(
        (name) =>
          !['valibot', 'dmg-core', 'dmg-core/app', 'dmg-ui/tg-bot'].includes(
            name,
          ),
      ),
    ).toEqual([]);
  });
});

describe('вход dmg-ui/tg-bot/live', () => {
  it('состав — скрипт панели живого прогона', async () => {
    expect(Object.keys(await import('dmg-ui/tg-bot/live')).sort()).toEqual([
      'liveWalk',
    ]);
  });

  it('модули при исполнении — сборка скрипта, схема кейса и тексты dev-режима: ни мира, ни покрытия (node:fs мира), ни кода вкладки', () => {
    const root = join(import.meta.dir, '..');
    const { modules, packages } = runtimeImports(
      join(root, 'packages/tg-bot/live/index.ts'),
    );
    const paths = [...modules].map((path) => relative(root, path));

    expect(
      paths.filter((path) => path.startsWith('packages/tg-bot/live/')),
    ).toEqual([
      'packages/tg-bot/live/index.ts',
      'packages/tg-bot/live/live-walk.ts',
    ]);
    expect(
      paths.filter(
        (path) =>
          path.includes('/testing/world/telegram-world') ||
          path.includes('/testing/coverage/') ||
          path.includes('/testing/index'),
      ),
    ).toEqual([]);
    expect(paths).toContain('packages/tg-bot/testing/case/chat-case-schema.ts');
    expect(
      [...packages].filter(
        (name) =>
          ![
            'node:fs',
            'valibot',
            'dmg-core',
            'dmg-core/app',
            'dmg-ui/tg-bot',
          ].includes(name),
      ),
    ).toEqual([]);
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
