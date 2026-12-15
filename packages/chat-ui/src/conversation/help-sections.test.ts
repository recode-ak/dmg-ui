import { describe, expect, test } from 'bun:test';
import type { AnyNotificationDef, AnyScreenDef, EntrySpec } from 'dmg-ui';
import { UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import type {
  MessengerCapabilities,
  MessengerCommands,
} from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { NotificationPresenter } from '../view/notification-presenter';
import { ScreenPresenter } from '../view/screen-presenter';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { HELP_SECTION_TEXTS } from './conversation.const';
import { HelpSections } from './help-sections';
import type { HelpSection, HelpSectionsSpec } from './help-sections.types';

// Разделы справки о беседе: раздел и строка есть, только если это есть у
// приложения (ввод, уведомления, вход «в начало»), представлений (выбор
// номерами), мессенджера (правка, слова команд) и спеки бесед (ссылки).
// Порядок разделов — buttons, input, more, notices, commands; подписи кнопок
// в тексте — из констант пакета.

const EDITING = MemoryMessenger.editing().capabilities;
const WINDOWED = MemoryMessenger.windowed(() => 0).capabilities;

const COMMANDS: MessengerCommands = {
  help: '/help',
  cancel: '/cancel',
  back: '/back',
  link: '/link',
  entry: '/',
};

const Items = v.array(v.object({ id: v.string(), title: v.string() }));

/** Экран без ввода: одно действие без полей. */
const plain = () =>
  UiScene.screen('hub', {
    actions: { close: { label: 'Закрыть', description: 'Без полей.' } },
  });

/** Экран с полем действия: ввод мастером. */
const withField = () =>
  UiScene.screen('desk', {
    actions: {
      fill: {
        label: 'Заполнить',
        description: 'С полем.',
        input: v.object({ title: v.string() }),
      },
    },
  });

/** Экран с полем локального действия: тоже ввод мастером. */
const withLocalField = () =>
  UiScene.screen('note', {
    locals: {
      jot: {
        label: 'Записать',
        description: 'С полем.',
        input: v.object({ text: v.string() }),
      },
    },
  });

/** Экран с действием выбора строки: поле есть, но ввода мастером нет. */
const withRows = (name = 'zone') =>
  UiScene.screen(name, {
    data: v.object({ items: Items }),
    actions: {
      pick: {
        label: 'Выбрать',
        description: 'Выбор строки.',
        input: v.object({ id: v.string() }),
        row: { list: 'items', key: 'id', label: 'title' },
      },
    },
  });

type World = {
  readonly screens: readonly AnyScreenDef[];
  readonly notifications?: readonly AnyNotificationDef[];
  /** Действия, показанные номерами, — по имени экрана. */
  readonly numbers?: Readonly<Record<string, readonly string[]>>;
  readonly entries?: Readonly<Record<string, EntrySpec>>;
  readonly capabilities?: MessengerCapabilities;
  readonly home?: string;
  readonly links?: boolean;
};

/** Разделы по сцене: одна сторис со всеми экранами, представления — текстом. */
const sectionsOf = (world: World): readonly HelpSection[] => {
  const story = UiScene.story('work', world.screens);
  const notifications = world.notifications ?? [];
  const scene = new UiScene({
    screens: world.screens,
    stories: [story],
    notifications,
    ...(world.entries === undefined ? {} : { entries: world.entries }),
  });
  const numbers = world.numbers ?? {};
  const views = AppChatViews.of(scene.app, [
    ChatViews.of(scene.module, [
      ...world.screens.map((screen) =>
        ScreenPresenter.of(screen, {
          render: (_, kit) => kit.message(screen.name),
          choices: Object.fromEntries(
            (numbers[screen.name] ?? []).map((name) => [name, 'numbers']),
          ),
        }),
      ),
      ...notifications.map((n) => NotificationPresenter.for(n, () => n.name)),
    ]),
  ]);
  const spec: HelpSectionsSpec = {
    app: scene.app,
    views,
    capabilities: world.capabilities ?? EDITING,
    links: world.links ?? false,
    ...(world.home === undefined ? {} : { home: world.home }),
  };
  return HelpSections.of(spec);
};

const keys = (sections: readonly HelpSection[]) => sections.map((s) => s.key);

const section = (sections: readonly HelpSection[], key: string) => {
  const found = sections.find((s) => s.key === key);
  if (found === undefined) throw new Error(`нет раздела ${key}`);
  return found;
};

const lineKeys = (sections: readonly HelpSection[], key: string) =>
  section(sections, key).lines.map((line) => line.key);

const text = (sections: readonly HelpSection[], key: string, line: string) =>
  section(sections, key).lines.find((l) => l.key === line)?.text;

describe('HelpSections: голое приложение', () => {
  test('без ввода, уведомлений и команд — ровно «Кнопки» и «Ещё и номера» без номеров', () => {
    const sections = sectionsOf({
      screens: [plain()],
      capabilities: WINDOWED,
    });

    expect(sections).toEqual([
      {
        key: 'buttons',
        label: HELP_SECTION_TEXTS.buttons.label,
        lines: [
          { key: 'last', text: HELP_SECTION_TEXTS.buttons.last },
          {
            key: 'back',
            text: HELP_SECTION_TEXTS.buttons.back(VIEW_TEXTS.back),
          },
          { key: 'stale', text: HELP_SECTION_TEXTS.buttons.stale },
        ],
      },
      {
        key: 'more',
        label: HELP_SECTION_TEXTS.more.label,
        lines: [
          { key: 'more', text: HELP_SECTION_TEXTS.more.more(VIEW_TEXTS.more) },
        ],
      },
    ]);
  });

  test('подписи «Назад» и «Ещё» в тексте — из VIEW_TEXTS', () => {
    const sections = sectionsOf({ screens: [plain()] });

    expect(text(sections, 'buttons', 'back')).toContain(`«${VIEW_TEXTS.back}»`);
    expect(text(sections, 'more', 'more')).toContain(`«${VIEW_TEXTS.more}»`);
  });
});

describe('HelpSections: ввод', () => {
  test('поле действия — «Ввод и отмена» со всеми строками по порядку', () => {
    const sections = sectionsOf({ screens: [plain(), withField()] });
    const input = section(sections, 'input');

    expect(input.label).toBe(HELP_SECTION_TEXTS.input.label);
    expect(lineKeys(sections, 'input')).toEqual([
      'answer',
      'steps',
      'cancel',
      'resume',
    ]);
  });

  test('подписи кнопок мастера в тексте — из WIZARD_TEXTS', () => {
    const sections = sectionsOf({ screens: [withField()] });

    expect(text(sections, 'input', 'steps')).toBe(
      HELP_SECTION_TEXTS.input.steps(WIZARD_TEXTS.next, WIZARD_TEXTS.prev),
    );
    expect(text(sections, 'input', 'steps')).toContain(
      `«${WIZARD_TEXTS.next}»`,
    );
    expect(text(sections, 'input', 'steps')).toContain(
      `«${WIZARD_TEXTS.prev}»`,
    );
    expect(text(sections, 'input', 'cancel')).toContain(
      `«${WIZARD_TEXTS.cancel}»`,
    );
    expect(text(sections, 'input', 'resume')).toContain(
      `«${WIZARD_TEXTS.resume}»`,
    );
    expect(text(sections, 'input', 'resume')).toContain(
      `«${WIZARD_TEXTS.restart}»`,
    );
    expect(text(sections, 'input', 'answer')).toBe(
      HELP_SECTION_TEXTS.input.answer,
    );
  });

  test('поле локального действия — тоже ввод', () => {
    expect(keys(sectionsOf({ screens: [withLocalField()] }))).toContain(
      'input',
    );
  });

  test('поле только у действия выбора строки — не ввод: строку выбирают кнопкой', () => {
    expect(keys(sectionsOf({ screens: [withRows()] }))).not.toContain('input');
  });
});

describe('HelpSections: номера', () => {
  test('представление показывает выбор номерами — строка numbers после more', () => {
    const sections = sectionsOf({
      screens: [plain(), withRows()],
      numbers: { zone: ['pick'] },
    });

    expect(section(sections, 'more').lines).toEqual([
      { key: 'more', text: HELP_SECTION_TEXTS.more.more(VIEW_TEXTS.more) },
      { key: 'numbers', text: HELP_SECTION_TEXTS.more.numbers },
    ]);
  });

  test('выбор кнопками — строки numbers нет', () => {
    const sections = sectionsOf({ screens: [plain(), withRows()] });

    expect(lineKeys(sections, 'more')).toEqual(['more']);
  });
});

describe('HelpSections: сообщения от меня', () => {
  const notice = UiScene.notification('assigned');

  test('уведомления и правка сообщений — «Сообщения от меня» с press', () => {
    const sections = sectionsOf({
      screens: [plain()],
      notifications: [notice],
      capabilities: EDITING,
    });

    expect(section(sections, 'notices')).toEqual({
      key: 'notices',
      label: HELP_SECTION_TEXTS.notices.label,
      lines: [
        { key: 'first', text: HELP_SECTION_TEXTS.notices.first },
        { key: 'press', text: HELP_SECTION_TEXTS.notices.press },
      ],
    });
  });

  test('мессенджер не правит сообщения — без press', () => {
    const sections = sectionsOf({
      screens: [plain()],
      notifications: [notice],
      capabilities: WINDOWED,
    });

    expect(lineKeys(sections, 'notices')).toEqual(['first']);
  });

  test('без уведомлений — раздела нет', () => {
    expect(keys(sectionsOf({ screens: [plain()] }))).not.toContain('notices');
  });
});

describe('HelpSections: команды', () => {
  const withCommands = { ...EDITING, commands: COMMANDS };

  test('у мессенджера нет commands — раздела нет', () => {
    expect(keys(sectionsOf({ screens: [plain()] }))).not.toContain('commands');
  });

  test('вход start и ссылки — все строки по порядку, слова — из возможностей', () => {
    const hub = plain();
    const sections = sectionsOf({
      screens: [hub],
      entries: { start: { ...UiScene.entry(hub), label: 'Главное' } },
      capabilities: withCommands,
      links: true,
    });

    expect(section(sections, 'commands')).toEqual({
      key: 'commands',
      label: HELP_SECTION_TEXTS.commands.label,
      lines: [
        { key: 'help', text: HELP_SECTION_TEXTS.commands.help('/help') },
        { key: 'cancel', text: HELP_SECTION_TEXTS.commands.cancel('/cancel') },
        { key: 'back', text: HELP_SECTION_TEXTS.commands.back('/back') },
        {
          key: 'start',
          text: HELP_SECTION_TEXTS.commands.start('/start', 'Главное'),
        },
        { key: 'link', text: HELP_SECTION_TEXTS.commands.link('/link') },
      ],
    });
  });

  test('входа «в начало» нет — строки start нет', () => {
    const hub = plain();
    const sections = sectionsOf({
      screens: [hub],
      entries: { menu: UiScene.entry(hub) },
      capabilities: withCommands,
    });

    expect(lineKeys(sections, 'commands')).toEqual(['help', 'cancel', 'back']);
  });

  test('вход «в начало» — home спеки: команда — начало входа и его имя', () => {
    const hub = plain();
    const sections = sectionsOf({
      screens: [hub],
      entries: { menu: { ...UiScene.entry(hub), label: 'Меню' } },
      capabilities: withCommands,
      home: 'menu',
    });

    expect(text(sections, 'commands', 'start')).toBe(
      HELP_SECTION_TEXTS.commands.start('/menu', 'Меню'),
    );
  });

  test('ссылки не выдаются — строки link нет', () => {
    const sections = sectionsOf({
      screens: [plain()],
      capabilities: withCommands,
      links: false,
    });

    expect(lineKeys(sections, 'commands')).not.toContain('link');
  });
});

describe('HelpSections: порядок', () => {
  test('всё есть — разделы buttons, input, more, notices, commands', () => {
    const sections = sectionsOf({
      screens: [plain(), withField(), withRows()],
      notifications: [UiScene.notification('assigned')],
      numbers: { zone: ['pick'] },
      capabilities: { ...EDITING, commands: COMMANDS },
      links: true,
    });

    expect(keys(sections)).toEqual([
      'buttons',
      'input',
      'more',
      'notices',
      'commands',
    ]);
    expect(lineKeys(sections, 'buttons')).toEqual(['last', 'back', 'stale']);
    expect(lineKeys(sections, 'more')).toEqual(['more', 'numbers']);
    expect(lineKeys(sections, 'notices')).toEqual(['first', 'press']);
    expect(lineKeys(sections, 'commands')).toEqual([
      'help',
      'cancel',
      'back',
      'start',
      'link',
    ]);
  });
});
