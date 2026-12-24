import { describe, expect, test } from 'bun:test';
import {
  type AnyNotificationDef,
  type AnyScreenDef,
  DefText,
  type EntrySpec,
} from 'dmg-ui';
import { UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { PRODUCT_HELP_TEXTS } from '../../testing/help-texts.fixture';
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
import {
  HELP_SECTION_KEYS,
  HELP_SECTION_REVISIONS,
} from './help-sections.const';
import type {
  ConversationStart,
  HelpSection,
  HelpSectionsSpec,
  HelpTexts,
} from './help-sections.types';

// Разделы справки о беседе: раздел и строка есть, только если это есть у
// приложения (ввод, уведомления), представлений (выбор номерами),
// мессенджера (правка, слова команд) и спеки бесед (ссылки, команда входа).
// Порядок разделов — buttons, input, more, notices, commands; строки —
// шаблоны текстов справки, слоты — подписи кнопок из констант пакета и
// слова команд; тексты продукта заменяют тексты пакета целиком.

const EDITING = MemoryMessenger.editing().capabilities;
const WINDOWED = MemoryMessenger.windowed(() => 0).capabilities;

const COMMANDS: MessengerCommands = {
  help: '/help',
  cancel: '/cancel',
  back: '/back',
  link: '/link',
};

/** Команда входа «в начало» оболочки мессенджера. */
const START: ConversationStart = { command: '/start', entry: 'start' };

const T = HELP_SECTION_TEXTS;

/** Шаблон, заполненный слотами, — как его заполняет беседа. */
const fill = (template: string, slots: Readonly<Record<string, string>>) =>
  DefText.fill(template, slots);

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
  readonly start?: ConversationStart;
  readonly links?: boolean;
  readonly texts?: HelpTexts;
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
    ...(world.start === undefined ? {} : { start: world.start }),
    ...(world.texts === undefined ? {} : { texts: world.texts }),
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
  test('без ввода, строк, лишних кнопок, уведомлений и команд — ровно «Кнопки»', () => {
    const sections = sectionsOf({
      screens: [plain()],
      capabilities: WINDOWED,
    });

    expect(sections).toEqual([
      {
        key: 'buttons',
        label: T.buttons.label,
        lines: [
          { key: 'last', text: T.buttons.last },
          {
            key: 'back',
            text: fill(T.buttons.back, { back: VIEW_TEXTS.back }),
          },
          {
            key: 'stale',
            text: fill(T.buttons.stale, {
              home: VIEW_TEXTS.home,
              retry: VIEW_TEXTS.retry,
            }),
          },
        ],
      },
    ]);
  });

  test('подписи «Назад», «В начало», «Повторить» и «Ещё» в тексте — из VIEW_TEXTS, слотов не осталось', () => {
    const sections = sectionsOf({ screens: [plain(), withRows()] });

    expect(text(sections, 'buttons', 'back')).toContain(`«${VIEW_TEXTS.back}»`);
    expect(text(sections, 'buttons', 'stale')).toContain(
      `«${VIEW_TEXTS.home}»`,
    );
    expect(text(sections, 'buttons', 'stale')).toContain(
      `«${VIEW_TEXTS.retry}»`,
    );
    expect(text(sections, 'more', 'more')).toContain(`«${VIEW_TEXTS.more}»`);
    for (const s of sections) {
      for (const line of s.lines) expect(DefText.slots(line.text)).toEqual([]);
    }
  });
});

describe('HelpSections: ввод', () => {
  test('поле действия — «Ввод и отмена» со всеми строками по порядку', () => {
    const sections = sectionsOf({ screens: [plain(), withField()] });
    const input = section(sections, 'input');

    expect(input.label).toBe(T.input.label);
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
      fill(T.input.steps, { next: WIZARD_TEXTS.next, prev: WIZARD_TEXTS.prev }),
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
    expect(text(sections, 'input', 'answer')).toBe(T.input.answer);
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

describe('HelpSections: чего в приложении быть не может', () => {
  const withCommands = { ...EDITING, commands: COMMANDS };
  /** Предел вариантов мессенджера — `max`. */
  const limited = (max: number): MessengerCapabilities => ({
    ...withCommands,
    options: { ...EDITING.options, max },
  });
  /** Экран с двумя действиями без входа и одним локальным без входа. */
  const threeButtons = () =>
    UiScene.screen('panel', {
      actions: {
        open: { label: 'Открыть', description: 'Без полей.' },
        close: { label: 'Закрыть', description: 'Без полей.' },
      },
      locals: { tick: { label: 'Отметить', description: 'Без полей.' } },
    });

  test('без ввода, строк и лишних кнопок — нет «Ещё» и /cancel, и с текстами продукта', () => {
    for (const texts of [undefined, PRODUCT_HELP_TEXTS]) {
      const sections = sectionsOf({
        screens: [plain()],
        capabilities: withCommands,
        ...(texts === undefined ? {} : { texts }),
      });

      expect(keys(sections)).toEqual(['buttons', 'commands']);
      expect(lineKeys(sections, 'commands')).toEqual(['help', 'back']);
    }
  });

  test('только ввод действия или локального действия — есть «Ещё» и /cancel', () => {
    for (const screen of [withField(), withLocalField()]) {
      const sections = sectionsOf({
        screens: [screen],
        capabilities: withCommands,
      });

      expect(keys(sections)).toContain('more');
      expect(lineKeys(sections, 'commands')).toContain('cancel');
    }
  });

  test('только строки — «Ещё» есть, /cancel нет', () => {
    const sections = sectionsOf({
      screens: [withRows()],
      capabilities: withCommands,
    });

    expect(keys(sections)).toContain('more');
    expect(lineKeys(sections, 'commands')).not.toContain('cancel');
  });

  test('действий и локальных ровно max − 2 — «Ещё» нет; на одно больше — есть', () => {
    const fits = sectionsOf({
      screens: [threeButtons()],
      capabilities: limited(5),
    });
    const over = sectionsOf({
      screens: [threeButtons()],
      capabilities: limited(4),
    });

    expect(keys(fits)).not.toContain('more');
    expect(keys(over)).toContain('more');
  });
});

describe('HelpSections: номера', () => {
  test('представление показывает выбор номерами — строка numbers после more', () => {
    const sections = sectionsOf({
      screens: [plain(), withRows()],
      numbers: { zone: ['pick'] },
    });

    expect(section(sections, 'more').lines).toEqual([
      { key: 'more', text: fill(T.more.more, { more: VIEW_TEXTS.more }) },
      { key: 'numbers', text: T.more.numbers },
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
      label: T.notices.label,
      lines: [
        { key: 'first', text: T.notices.first },
        { key: 'press', text: T.notices.press },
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

  test('у мессенджера нет commands — раздела нет, и с командой входа', () => {
    const hub = plain();
    const sections = sectionsOf({
      screens: [hub],
      entries: { start: UiScene.entry(hub) },
      start: START,
    });

    expect(keys(sections)).not.toContain('commands');
  });

  test('команда входа и ссылки — все строки по порядку, слова — из возможностей и спеки', () => {
    const hub = plain();
    const label = 'Главное';
    const sections = sectionsOf({
      screens: [hub, withField()],
      entries: { [START.entry]: { ...UiScene.entry(hub), label } },
      capabilities: withCommands,
      start: START,
      links: true,
    });

    expect(section(sections, 'commands')).toEqual({
      key: 'commands',
      label: T.commands.label,
      lines: [
        {
          key: 'help',
          text: fill(T.commands.help, { command: COMMANDS.help }),
        },
        {
          key: 'cancel',
          text: fill(T.commands.cancel, { command: COMMANDS.cancel }),
        },
        {
          key: 'back',
          text: fill(T.commands.back, { command: COMMANDS.back }),
        },
        {
          key: 'start',
          text: fill(T.commands.start, {
            command: START.command,
            entry: label,
          }),
        },
        {
          key: 'link',
          text: fill(T.commands.link, { command: COMMANDS.link }),
        },
      ],
    });
  });

  test('команды входа в спеке нет — строки start нет, и при входе start у приложения', () => {
    const hub = plain();
    const sections = sectionsOf({
      screens: [hub, withField()],
      entries: { [START.entry]: UiScene.entry(hub) },
      capabilities: withCommands,
    });

    expect(lineKeys(sections, 'commands')).toEqual(['help', 'cancel', 'back']);
  });

  test('команда ведёт на другой вход — подпись того входа', () => {
    const hub = plain();
    const menu = { ...UiScene.entry(hub), label: 'Меню' };
    const sections = sectionsOf({
      screens: [hub],
      entries: { [START.entry]: UiScene.entry(hub), menu },
      capabilities: withCommands,
      start: { command: START.command, entry: 'menu' },
    });

    expect(text(sections, 'commands', 'start')).toBe(
      fill(T.commands.start, { command: START.command, entry: menu.label }),
    );
  });

  test('вход команды не у приложения — строки start нет', () => {
    const hub = plain();
    const sections = sectionsOf({
      screens: [hub],
      entries: { menu: UiScene.entry(hub) },
      capabilities: withCommands,
      start: START,
    });

    expect(lineKeys(sections, 'commands')).not.toContain('start');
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
    const hub = plain();
    const sections = sectionsOf({
      screens: [hub, withField(), withRows()],
      notifications: [UiScene.notification('assigned')],
      numbers: { zone: ['pick'] },
      entries: { [START.entry]: UiScene.entry(hub) },
      capabilities: { ...EDITING, commands: COMMANDS },
      start: START,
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

describe('HelpSections: тексты продукта', () => {
  /** Всё есть: каждый раздел и каждая строка, и условные. */
  const full = (texts?: HelpTexts) => {
    const hub = plain();
    return sectionsOf({
      screens: [hub, withField(), withRows()],
      notifications: [UiScene.notification('assigned')],
      numbers: { zone: ['pick'] },
      entries: { [START.entry]: { ...UiScene.entry(hub), label: 'Главное' } },
      capabilities: { ...EDITING, commands: COMMANDS },
      start: START,
      links: true,
      ...(texts === undefined ? {} : { texts }),
    });
  };

  test('подписи и строки — из текстов продукта; ключи и порядок — прежние', () => {
    const own = full(PRODUCT_HELP_TEXTS);
    const pkg = full();
    const P = PRODUCT_HELP_TEXTS;

    expect(own.map((s) => s.label)).toEqual([
      P.buttons.label,
      P.input.label,
      P.more.label,
      P.notices.label,
      P.commands.label,
    ]);
    expect(own.map((s) => s.lines.map((l) => l.key))).toEqual(
      pkg.map((s) => s.lines.map((l) => l.key)),
    );
    expect(text(own, 'input', 'steps')).toBe(
      fill(P.input.steps, { next: WIZARD_TEXTS.next, prev: WIZARD_TEXTS.prev }),
    );
    expect(text(own, 'commands', 'start')).toBe(
      fill(P.commands.start, { command: START.command, entry: 'Главное' }),
    );
  });

  test('ни одна строка и подпись пакета не попала в разделы продукта', () => {
    const own = full(PRODUCT_HELP_TEXTS);
    const pkg = full();
    const ownTexts = new Set(
      own.flatMap((s) => [s.label, ...s.lines.map((l) => l.text)]),
    );

    for (const s of pkg) {
      expect(ownTexts.has(s.label)).toBe(false);
      for (const line of s.lines) expect(ownTexts.has(line.text)).toBe(false);
    }
  });
});

describe('HelpTexts: tsc ловит расхождение с пакетом', () => {
  test('полный набор продукта собирается; каждое расхождение — ошибка типа', () => {
    const { buttons, input, commands } = PRODUCT_HELP_TEXTS;
    const { stale: _stale, ...noStale } = buttons;
    const { input: _input, ...noInput } = PRODUCT_HELP_TEXTS;

    const good: HelpTexts = PRODUCT_HELP_TEXTS;
    // @ts-expect-error нет раздела
    const noSection: HelpTexts = noInput;
    // @ts-expect-error нет строки
    const noLine: HelpTexts = { ...PRODUCT_HELP_TEXTS, buttons: noStale };
    const foreign: HelpTexts = {
      ...PRODUCT_HELP_TEXTS,
      // @ts-expect-error чужая ревизия раздела
      input: { ...input, revision: 2 },
    };
    const extra: HelpTexts = {
      ...PRODUCT_HELP_TEXTS,
      // @ts-expect-error лишняя строка: её нет в разделе пакета
      buttons: { ...buttons, gone: 'Строка, снятая пакетом.' },
    };
    const noSlot: HelpTexts = {
      ...PRODUCT_HELP_TEXTS,
      // @ts-expect-error шаблон без слота {entry}
      commands: { ...commands, start: 'С начала: {command}' },
    };

    expect([good, noSection, noLine, foreign, extra, noSlot]).toHaveLength(6);
  });

  test('тексты пакета без ревизий: разворот раздела пакета требует ревизию литералом продукта', () => {
    const revised: HelpTexts = {
      ...PRODUCT_HELP_TEXTS,
      buttons: { ...T.buttons, revision: 1, last: 'Жми нижние кнопки.' },
    };
    const spread: HelpTexts = {
      ...PRODUCT_HELP_TEXTS,
      // @ts-expect-error разворот раздела пакета не приносит ревизию
      buttons: { ...T.buttons, last: 'Жми нижние кнопки.' },
    };
    // @ts-expect-error тексты пакета целиком — без ревизий разделов
    const whole: HelpTexts = T;
    const section = {
      ...PRODUCT_HELP_TEXTS.buttons,
      // @ts-expect-error раздел литералом с satisfies: лишняя строка
      gone: 'Строка, снятая пакетом.',
    } as const satisfies HelpTexts['buttons'];

    expect([revised, spread, whole, section]).toHaveLength(4);
    for (const key of HELP_SECTION_KEYS) {
      expect(Object.hasOwn(T[key], 'revision')).toBe(false);
      expect(HELP_SECTION_REVISIONS[key]).toBe(1);
    }
  });
});
