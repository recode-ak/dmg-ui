import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result, Rule } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  ExampleAppDef,
  type ExampleUser,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type Address,
  type AnyScreenDef,
  AppCodeLoaders,
  Availability,
  CodeLoader,
  CodeLoaders,
  type RenderContext,
  ScreenCode,
  ScreenDef,
  type StateOf,
  StoryDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, T0, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { PRODUCT_HELP_TEXTS } from '../../testing/help-texts.fixture';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import type { Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { LimitedMessenger } from '../messenger/limited-messenger';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { VIEW_TEXTS } from '../view/view.const';
import type { ViewOption } from '../view/view.types';
import { Conversation } from './conversation';
import { HELP_SECTION_TEXTS, MAX_REFS } from './conversation.const';
import type {
  ConversationSnapshot,
  ConversationTextOverrides,
} from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';
import { HelpSections } from './help-sections';
import type { HelpSection, HelpTexts } from './help-sections.types';
import { MessagePreview } from './message-preview';

// Сигнал `help`: справка по живому экрану (без него — общая) приходит
// новым сообщением с кнопками разделов справки о беседе и «Вернуться» (без
// экрана — «В начало»). Экземпляр, прежние ссылки, путь, черновик и ядро не
// затрагиваются; сбита только «последнесть» места. Раздел открывается правкой
// того же сообщения, «К справке» — справка экрана на момент нажатия,
// «Вернуться» — к делу. Скрытого в справке нет, отключённое — с причиной из
// вида. Мессенджеры: с правкой на месте (`editing`, вариантов много) и без
// неё (`windowed`, три варианта). Экраны — локальные Def со сторис: узел с
// дверью, стол с полем и правами, документы, длинный экран.

const PEER = 'peer-a';
const A = testUuid(1);
const MISSING = testUuid(9);
const REASON = 'Приём закрыт до утра';
/** Текст ядра «только чтение»: действия с UC в виде отключены им, не кодом экрана. */
const READ_ONLY_TEXT = 'Только чтение: изменения недоступны';
const HUB_ID = 'helpUi/help/hub';

const LONG_HINT = 'я'.repeat(5000);

type World = {
  mode: 'open' | 'disabled';
  readonly calls: string[];
};

/** Узел: дверь в документы, закрытие с выходом и локальное действие. */
const HubScreenDef = ScreenDef.define({
  name: 'hub',
  label: 'Узел',
  description: 'ОПИСАНИЕ_ЭКРАНА узел с дверью.',
  hint: 'Отсюда начинается работа',
  reads: [],
  data: v.object({}),
  state: v.strictObject({
    ticks: v.pipe(v.number(), v.description('Число отметок')),
  }),
  actions: {
    docs: {
      label: 'Документы',
      description: 'ОПИСАНИЕ_ДВЕРИ.',
      to: (): readonly AnyScreenDef[] => [DocsScreenDef],
    },
    close: { label: 'Закрыть', description: 'ОПИСАНИЕ_ДЕЙСТВИЯ.' },
  },
  locals: {
    tick: { label: 'Отметить', description: 'ОПИСАНИЕ_ЛОКАЛЬНОГО.' },
  },
  exits: {
    closed: { label: 'Работа закончена', description: 'Узел закрыт.' },
  },
});

/** Стол: основное действие с полем, действие для администратора, действие с UC. */
const DeskScreenDef = ScreenDef.define({
  name: 'desk',
  label: 'Стол',
  description: 'ОПИСАНИЕ_ЭКРАНА стол с полем и правами.',
  hint: 'Заполни форму или отправь её',
  reads: [],
  data: v.object({}),
  actions: {
    fill: {
      label: 'Заполнить',
      description: 'ОПИСАНИЕ_ДЕЙСТВИЯ.',
      hint: 'Название и срок',
      input: v.object({
        title: v.pipe(v.string(), v.description('Название')),
      }),
    },
    manage: { label: 'Управлять', description: 'Только администратору.' },
    send: {
      label: 'Отправить',
      description: 'Вызывает UC.',
      uc: CompleteTaskUcDef,
    },
  },
  primary: 'fill',
});

const DocsScreenDef = ScreenDef.define({
  name: 'docs',
  label: 'Документы',
  description: 'ОПИСАНИЕ_ЭКРАНА документы.',
  hint: 'Здесь лежат документы',
  reads: [],
  data: v.object({}),
  actions: {
    read: { label: 'Читать', description: 'Остаётся на экране.' },
  },
});

/** Экран с подсказкой длиннее любого предела текста мессенджера. */
const LongScreenDef = ScreenDef.define({
  name: 'long',
  label: 'Длинный',
  description: 'Экран с огромной подсказкой.',
  hint: LONG_HINT,
  reads: [],
  data: v.object({}),
  actions: {
    stay: { label: 'Остаться', description: 'Остаётся на экране.' },
  },
});

const DocsStoryDef = StoryDef.define({
  name: 'docsStory',
  label: 'Документы приложения',
  description: 'ОПИСАНИЕ_СТОРИС документы.',
  hint: 'Почитай документы',
  callers: ['user'],
  goal: 'ЦЕЛЬ_СТОРИС чтобы почитать',
  start: DocsScreenDef,
  screens: [DocsScreenDef],
  outcomes: {},
});

const WorkStoryDef = StoryDef.define({
  name: 'work',
  label: 'Работа',
  description: 'ОПИСАНИЕ_СТОРИС работа.',
  hint: 'Главная работа',
  callers: ['user'],
  goal: 'ЦЕЛЬ_СТОРИС чтобы работать',
  start: HubScreenDef,
  screens: [HubScreenDef, DeskScreenDef, LongScreenDef],
  outcomes: {
    closed: {
      label: 'Работа закончена',
      description: 'Узел закрыт.',
      exits: [HubScreenDef.exits.closed],
      after: 'home',
    },
  },
  leads: () => [DocsStoryDef],
});

const HelpUiModuleDef = UiModuleDef.define({
  name: 'help',
  label: 'Справка',
  description: 'Узел, стол, документы и длинный экран.',
  screens: [HubScreenDef, DeskScreenDef, DocsScreenDef, LongScreenDef],
  stories: [WorkStoryDef, DocsStoryDef],
});

const HelpSetDef = UiSetDef.define({
  name: 'helpUi',
  label: 'Набор справки',
  description: 'Экраны и сторис справки в беседе.',
  app: ExampleAppDef,
  modules: [HelpUiModuleDef],
});

const entry = (label: string, address: Address) => ({
  label,
  description: `Вход: ${label}.`,
  address,
});

const HelpAppDef = UiAppDef.define({
  name: 'helpDialog',
  label: 'Приложение справки',
  description: 'Приложение UI справки в беседе.',
  set: HelpSetDef,
  channel: DIALOG_CHANNEL,
  stories: [WorkStoryDef, DocsStoryDef],
  entries: {
    start: entry('Узел', HubScreenDef.at({})),
    desk: entry('Стол', DeskScreenDef.at({})),
    docs: entry('Документы', DocsScreenDef.at({})),
    long: entry('Длинный', LongScreenDef.at({})),
  },
});

type Hub = typeof HubScreenDef;
type Desk = typeof DeskScreenDef;

class HubCode extends ScreenCode<Hub> {
  override readonly locals = {
    tick: (state: StateOf<Hub>): StateOf<Hub> => ({ ticks: state.ticks + 1 }),
  };

  override readonly actions: Partial<ActionSteps<Hub>> = {
    docs: { done: () => DocsScreenDef.at({}) },
    close: { done: () => HubScreenDef.exits.closed.with() },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  override initialState(): StateOf<Hub> {
    return { ticks: 0 };
  }
}

class DeskCode extends ScreenCode<Desk, ExampleUser> {
  override readonly actions: Partial<ActionSteps<Desk, ExampleUser>> = {
    fill: {
      done: ({ input }) => {
        this.world.calls.push(`fill:${input.title}`);
        return DeskScreenDef.at({});
      },
    },
    manage: { done: () => DeskScreenDef.at({}) },
    send: {
      command: () => ({ taskId: MISSING }),
      done: () => DeskScreenDef.at({}),
    },
  };

  override readonly availability = {
    fill: () =>
      this.world.mode === 'disabled'
        ? Availability.disabled(REASON)
        : Availability.yes(),
    manage: ({ subject }: { readonly subject?: ExampleUser }) =>
      Availability.policy(Rule.hasRole('admin'), subject, {}),
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class DocsCode extends ScreenCode<typeof DocsScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof DocsScreenDef>> = {
    read: { done: () => DocsScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class LongCode extends ScreenCode<typeof LongScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof LongScreenDef>> = {
    stay: { done: () => LongScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

const views = AppChatViews.ofSet(HelpSetDef, [
  ChatViews.of(HelpUiModuleDef, [
    ScreenPresenter.for(HubScreenDef, () => 'Узел'),
    ScreenPresenter.for(DeskScreenDef, () => 'Стол'),
    ScreenPresenter.for(DocsScreenDef, () => 'Документы'),
    ScreenPresenter.for(LongScreenDef, () => 'Длинный'),
  ]),
]);

const user = (admin = false): ExampleUser => ({
  uuid: A,
  hasRole: () => admin,
});

const MESSENGERS = [
  ['editing', () => MemoryMessenger.editing()],
  ['windowed', () => MemoryMessenger.windowed(() => T0)],
] as const;

let signals = 0;
let requests = 0;
let epochs = 0;

/** Беседа на заглушках портов с приложением справки; параметры сцены — в `options`. */
const sceneOf = (options: {
  readonly messenger: MemoryMessenger;
  readonly subject?: ExampleUser;
  readonly readOnly?: boolean;
  readonly mode?: World['mode'];
  /** Перед портом — страж лимитов, как у узла бесед. */
  readonly limited?: boolean;
  /** Приёмник выходов принимает выход. */
  readonly exits?: boolean;
  readonly snapshot?: ConversationSnapshot;
  readonly texts?: ConversationTextOverrides;
  /** Свои представления вместо `views`. */
  readonly views?: AppChatViews;
}) => {
  const world: World = { mode: options.mode ?? 'open', calls: [] };
  const logger = new MemoryLogger();
  const { messenger } = options;
  const codes = AppCodeLoaders.of(HelpAppDef, [
    CodeLoaders.of(HelpUiModuleDef, [
      CodeLoader.screen(HubScreenDef, async () => new HubCode()),
      CodeLoader.screen(DeskScreenDef, async () => new DeskCode(world)),
      CodeLoader.screen(DocsScreenDef, async () => new DocsCode()),
      CodeLoader.screen(LongScreenDef, async () => new LongCode()),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  const context: RenderContext = {
    ...testRenderContext,
    subject: options.subject ?? user(),
    readOnly: options.readOnly ?? false,
  };
  const conversation = new Conversation(
    {
      app: HelpAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => context },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      views: options.views ?? views,
      messenger:
        options.limited === true
          ? new LimitedMessenger({ port: messenger, logger })
          : messenger,
      logger,
      peer: PEER,
      person: A,
      home: 'start',
      epochs: () => {
        epochs += 1;
        return `ep${String(epochs).padStart(3, '0')}`;
      },
      ...(options.texts === undefined ? {} : { texts: options.texts }),
    },
    options.snapshot,
  );
  const head = (id?: string) => {
    signals += 1;
    return { id: id ?? `s-${signals}`, peer: PEER, sender: 'sender-a' };
  };
  /** Ссылка варианта `label` из самого свежего сообщения беседы, где он есть. */
  const refOf = (label: string): string => {
    for (const line of [...messenger.chat(PEER)].reverse()) {
      const option = line.message.options.find((o) => o.label === label);
      if (option !== undefined) return option.ref;
    }
    throw new Error(`нет варианта «${label}»`);
  };
  const pressRef = async (ref: string) => {
    const at = head();
    await conversation.receive({
      ...at,
      kind: 'press',
      ref,
      press: `p-${at.id}`,
    });
  };
  return {
    kit,
    world,
    logger,
    messenger,
    conversation,
    refOf,
    pressRef,
    enter: (name: string) =>
      conversation.receive({ ...head(), kind: 'enter', entry: name }),
    say: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    press: (label: string) => pressRef(refOf(label)),
    help: (id?: string) => conversation.receive({ ...head(id), kind: 'help' }),
    /** Записи журнала мессенджера после `from`. */
    since: (from: number) => messenger.journal.slice(from),
    /** Текст последнего сообщения беседы, строками. */
    lines: (): string[] => {
      const line = messenger.chat(PEER).at(-1);
      if (line === undefined) throw new Error('сообщений нет');
      return PlainText.of(line.message.text).split('\n');
    },
  };
};

type Scene = ReturnType<typeof sceneOf>;

/** Снимок без отсева повторов, «последнести» места и ссылок справки: их справка меняет по замыслу. */
const stable = (snapshot: ConversationSnapshot) => ({
  ...snapshot,
  refs: snapshot.refs.filter((entry) => entry.kind !== 'help'),
  seen: [],
  screen:
    snapshot.screen === undefined
      ? undefined
      : { ...snapshot.screen, latest: undefined },
});

/** Ничего не вызвано: ни UC исполнителя, ни действий кода экранов. */
const untouched = (s: Scene) => {
  expect(s.kit.ucs.names()).toEqual([]);
  expect(s.world.calls).toEqual([]);
};

const T = HELP_SECTION_TEXTS;

/** Разделы приложения справки по порядку: ввод есть (поле у стола), уведомлений и команд нет. */
const SECTIONS = [T.buttons.label, T.input.label, T.more.label] as const;

/** Посреди ввода «Ввод и отмена» — первым. */
const WIZARD_SECTIONS = [T.input.label, T.buttons.label, T.more.label] as const;

type Where = { readonly wizard?: boolean; readonly live?: boolean };

/** Последняя кнопка справки: живой экран — «Вернуться», без него — «В начало». */
const resumeOf = (where: Where) =>
  where.live === false ? VIEW_TEXTS.home : T.resume;

/** Кнопки оглавления: разделы, сколько помещается рядом с последней кнопкой, и она. */
const index = (s: Scene, where: Where = {}): string[] => {
  const { max } = s.messenger.capabilities.options;
  const order = where.wizard === true ? WIZARD_SECTIONS : SECTIONS;
  return [...order.slice(0, max - 1), resumeOf(where)];
};

/** Кнопки раздела `label`: «К справке», прочие разделы, сколько помещается, последняя. */
const opened = (s: Scene, label: string, where: Where = {}): string[] => {
  const { max } = s.messenger.capabilities.options;
  const order = where.wizard === true ? WIZARD_SECTIONS : SECTIONS;
  const others = order.filter((other) => other !== label);
  return [T.index, ...others.slice(0, max - 2), resumeOf(where)];
};

/** Подписи кнопок последнего сообщения беседы. */
const labels = (s: Scene): string[] =>
  (s.messenger.chat(PEER).at(-1)?.message.options ?? []).map((o) => o.label);

/** Разделы приложения справки с текстами пакета или продукта. */
const sectionsOf = (
  capabilities: MessengerCapabilities,
  texts?: HelpTexts,
): readonly HelpSection[] =>
  HelpSections.of({
    app: HelpAppDef,
    views,
    capabilities,
    links: false,
    ...(texts === undefined ? {} : { texts }),
  });

/** Текст раздела в сообщении: подпись, затем строки. */
const sectionText = (section: HelpSection): string =>
  [section.label, ...section.lines.map((line) => line.text)].join('\n');

/** Сообщение без ссылок: текст и подписи кнопок — для сверки с превью. */
const bare = (message: Message) => ({
  text: PlainText.of(message.text),
  labels: message.options.map((o) => o.label),
});

describe.each(MESSENGERS)('Conversation — справка (%s)', (_, make) => {
  test('живой экран: ровно одно сообщение справки экрана с кнопками справки; правки и ухода нет; экран и снимок прежние', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    const from = s.messenger.journal.length;
    const screen = s.conversation.screen();
    const snapshot = stable(s.conversation.snapshot());

    expect(await s.help()).toBe(true);

    const after = s.since(from);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ op: 'sent', via: 'show' });
    const lines = s.lines();
    expect(lines).toContain(`Справка: ${HubScreenDef.label}`);
    expect(lines).toContain(HubScreenDef.hint!);
    expect(lines).toContain(`• ${HubScreenDef.actions.close.label}`);
    expect(lines).toContain(`• ${HubScreenDef.locals.tick.label}`);
    expect(lines).toContain(
      `• ${HubScreenDef.actions.docs.label} — ${DocsStoryDef.hint}`,
    );
    expect(labels(s)).toEqual(index(s));
    expect(s.conversation.screen()).toEqual(screen);
    expect(stable(s.conversation.snapshot())).toEqual(snapshot);
    expect(JSON.stringify(s.logger.records)).not.toContain(HubScreenDef.hint!);
    untouched(s);
  });

  test('кнопки экрана после справки живы: нажатие старой ссылки исполняется', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    const tick = s.refOf(HubScreenDef.locals.tick.label);
    await s.help();
    untouched(s);

    await s.pressRef(tick);

    expect(s.conversation.screen()?.state).toEqual({ ticks: 1 });
  });

  test('нет живого экрана до первого входа: общая справка — корни приложения; экрана по-прежнему нет', async () => {
    const s = sceneOf({ messenger: make() });
    const from = s.messenger.journal.length;

    await s.help();

    expect(s.since(from)).toHaveLength(1);
    const lines = s.lines();
    expect(lines).toContain(`Справка: ${HelpAppDef.label}`);
    expect(lines).toContain(`• ${WorkStoryDef.label} — ${WorkStoryDef.hint}`);
    expect(lines.join('\n')).not.toContain(DocsStoryDef.label);
    expect(lines.join('\n')).not.toContain(HubScreenDef.hint!);
    expect(labels(s)).toEqual(index(s, { live: false }));
    expect(s.conversation.screen()).toBeUndefined();
    untouched(s);
  });

  test('черновик ввода жив: вопрос поля начат, справка — отдельным сообщением, следующий текст отвечает на поле', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('desk');
    await s.press(DeskScreenDef.actions.fill.label);
    const draft = s.conversation.snapshot().draft;
    expect(draft).toBeDefined();

    await s.help();

    expect(s.lines()).toContain(`Справка: ${DeskScreenDef.label}`);
    expect(s.conversation.snapshot().draft).toEqual(draft);
    expect(s.world.calls).toEqual([]);

    await s.say('Хлеб');

    expect(s.world.calls).toEqual(['fill:Хлеб']);
    expect(s.conversation.snapshot().draft).toBeUndefined();
  });

  test('путь не меняется: «Назад» после справки ведёт на прежний экран', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    await s.press(HubScreenDef.actions.docs.label);
    const path = s.conversation.snapshot().path;
    expect(path).toHaveLength(1);

    await s.help();

    expect(s.lines()).toContain(`Справка: ${DocsScreenDef.label}`);
    expect(s.conversation.snapshot().path).toEqual(path);

    await s.press('Назад');

    expect(s.conversation.screen()?.address.screen).toBe(HUB_ID);
    expect(s.conversation.snapshot().path).toBeUndefined();
  });

  test('заместитель: действие с UC названо отключённым с текстом ядра; скрытое Policy не названо нигде', async () => {
    const s = sceneOf({ messenger: make(), readOnly: true });
    await s.enter('desk');
    const from = s.messenger.journal.length;

    await s.help();

    const lines = s.lines();
    expect(lines).toContain(
      `• ${DeskScreenDef.actions.send.label} (недоступно: ${READ_ONLY_TEXT})`,
    );
    expect(lines).toContain(
      `• ${DeskScreenDef.actions.fill.label} — ${DeskScreenDef.actions.fill.hint}`,
    );
    expect(s.since(from)).toHaveLength(1);
    expect(lines.join('\n')).not.toContain(DeskScreenDef.actions.manage.label);
    untouched(s);
  });

  test('скрыто Policy: у администратора действие названо, у остальных его нет', async () => {
    const owner = sceneOf({ messenger: make() });
    const admin = sceneOf({ messenger: make(), subject: user(true) });
    await owner.enter('desk');
    await admin.enter('desk');

    await owner.help();
    await admin.help();

    expect(admin.lines()).toContain(`• ${DeskScreenDef.actions.manage.label}`);
    expect(owner.lines().join('\n')).not.toContain(
      DeskScreenDef.actions.manage.label,
    );
  });

  test('отключено кодом экрана: справка называет действие с причиной из вида', async () => {
    const s = sceneOf({ messenger: make(), mode: 'disabled' });
    await s.enter('desk');

    await s.help();

    expect(s.lines()).toContain(
      `• ${DeskScreenDef.actions.fill.label} — ${DeskScreenDef.actions.fill.hint} (недоступно: ${REASON})`,
    );
  });

  test('снимок с живым экраном → новая беседа → справка: по восстановленному экрану', async () => {
    const first = sceneOf({ messenger: make() });
    await first.enter('desk');
    const snapshot = first.conversation.snapshot();
    const s = sceneOf({ messenger: make(), snapshot });

    await s.help();

    expect(s.messenger.chat(PEER)).toHaveLength(1);
    expect(s.lines()).toContain(`Справка: ${DeskScreenDef.label}`);
    expect(s.lines()).toContain(`• ${DeskScreenDef.actions.send.label}`);
    expect(s.conversation.screen()?.address.screen).toBe('helpUi/help/desk');
    untouched(s);
  });

  test('текст длиннее предела мессенджера: одно сообщение не длиннее text.max, начало справки сохранено', async () => {
    const s = sceneOf({ messenger: make(), limited: true });
    await s.enter('long');
    const from = s.messenger.chat(PEER).length;
    const { max } = s.messenger.capabilities.text;

    await s.help();

    const sent = s.messenger.chat(PEER).slice(from);
    expect(sent).toHaveLength(1);
    const line = sent[0];
    if (line === undefined) throw new Error('справки нет');
    const text = PlainText.of(line.message.text);
    expect(LONG_HINT.length).toBeGreaterThan(max);
    expect(text.length).toBeLessThanOrEqual(max);
    expect(text.startsWith(`Справка: ${LongScreenDef.label}`)).toBe(true);
  });

  test('справка не дошла: беседа жива, warn без текста справки, следующая справка доходит', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    const from = s.messenger.chat(PEER).length;
    s.messenger.failNext('unavailable');

    expect(await s.help()).toBe(true);

    expect(s.messenger.chat(PEER)).toHaveLength(from);
    expect(s.logger.records.some((r) => r.level === 'warn')).toBe(true);
    const logged = JSON.stringify(s.logger.records);
    expect(logged).not.toContain('Справка');
    expect(logged).not.toContain(HubScreenDef.hint!);
    expect(logged).not.toContain(DocsStoryDef.hint!);

    await s.help();

    expect(s.messenger.chat(PEER)).toHaveLength(from + 1);
    expect(s.lines()).toContain(`Справка: ${HubScreenDef.label}`);
  });

  test('справка дважды подряд — два сообщения справки; повтор сигнала с тем же id отсеян', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    const from = s.messenger.chat(PEER).length;

    expect(await s.help('help-1')).toBe(true);
    expect(await s.help('help-2')).toBe(true);
    expect(await s.help('help-2')).toBe(false);

    expect(s.messenger.chat(PEER)).toHaveLength(from + 2);
    untouched(s);
  });
});

/** Подставной мессенджер с правкой, который вместо правки шлёт новое сообщение (`edited: false`). */
class ResendingMessenger extends MemoryMessenger {
  constructor() {
    super({ capabilities: MemoryMessenger.editing().capabilities });
  }

  override async update(peer: string, _handle: string, message: Message) {
    const shown = await this.show(peer, message);
    if (!shown.ok) return shown;
    return ok({ handle: shown.value, edited: false });
  }
}

describe.each(MESSENGERS)('Conversation — справка кнопками (%s)', (_, make) => {
  test('живой экран: справка экрана, заголовок, кнопки разделов и «Вернуться»; новые ссылки — только справки', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    const before = s.conversation.snapshot().refs.map((entry) => entry.ref);

    await s.help();

    const lines = s.lines();
    expect(lines[0]).toBe(`Справка: ${HubScreenDef.label}`);
    expect(lines.at(-1)).toBe(T.heading);
    expect(labels(s)).toEqual(index(s));
    const added = s.conversation
      .snapshot()
      .refs.filter((entry) => !before.includes(entry.ref));
    expect(added.map((entry) => entry.kind)).toEqual(
      index(s).map(() => 'help'),
    );
  });

  test('«Вернуться» на живом экране — вид экрана заново последним сообщением; экран прежний', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    await s.press(HubScreenDef.locals.tick.label);
    const screen = s.conversation.screen();
    await s.help();
    const before = s.messenger.chat(PEER).length;

    await s.press(T.resume);

    const chat = s.messenger.chat(PEER);
    expect(chat).toHaveLength(before + 1);
    expect(PlainText.of(chat.at(-1)!.message.text)).toBe('Узел');
    expect(s.conversation.screen()).toEqual(screen);
    untouched(s);
  });

  test('«Вернуться» посреди ввода — вопрос поля заново; черновик прежний', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('desk');
    await s.press(DeskScreenDef.actions.fill.label);
    const question = s.lines();
    const draft = s.conversation.snapshot().draft;
    await s.help();

    await s.press(T.resume);

    expect(s.lines()).toEqual(question);
    expect(s.conversation.snapshot().draft).toEqual(draft);

    await s.say('Хлеб');

    expect(s.world.calls).toEqual(['fill:Хлеб']);
  });

  test('без экрана — «В начало»: нажатие открывает вход home', async () => {
    const s = sceneOf({ messenger: make() });
    await s.help();

    await s.press(VIEW_TEXTS.home);

    expect(s.conversation.screen()?.address.screen).toBe(HUB_ID);
  });

  test('посреди ввода — «Ввод и отмена» первым; черновик и шаг не меняются', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('desk');
    await s.press(DeskScreenDef.actions.fill.label);
    const draft = s.conversation.snapshot().draft;

    await s.help();

    expect(labels(s)).toEqual(index(s, { wizard: true }));
    expect(s.conversation.snapshot().draft).toEqual(draft);
    untouched(s);
  });

  test('раздел посреди ввода — «Ввод и отмена» первым среди прочих разделов', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('desk');
    await s.press(DeskScreenDef.actions.fill.label);
    await s.help();

    await s.press(T.buttons.label);

    expect(labels(s)).toEqual(opened(s, T.buttons.label, { wizard: true }));
  });

  test('предел вариантов: «Вернуться» есть всегда, разделы — сколько помещается по порядку', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    const { max } = s.messenger.capabilities.options;

    await s.help();

    expect(labels(s).length).toBeLessThanOrEqual(max);
    expect(labels(s).at(-1)).toBe(T.resume);

    await s.press(T.buttons.label);

    expect(labels(s).length).toBeLessThanOrEqual(max);
    expect(labels(s)[0]).toBe(T.index);
    expect(labels(s).at(-1)).toBe(T.resume);
  });

  test('тексты продукта: ни одной строки и подписи пакета; шаблоны заполнены подписями', async () => {
    const s = sceneOf({
      messenger: make(),
      texts: { help: PRODUCT_HELP_TEXTS },
    });
    const { capabilities } = s.messenger;
    await s.enter('desk');
    await s.help();
    const shown = [bare(s.messenger.chat(PEER).at(-1)!.message)];
    for (const section of sectionsOf(capabilities, PRODUCT_HELP_TEXTS)) {
      const ref = s.messenger
        .chat(PEER)
        .at(-1)!
        .message.options.find((o) => o.label === section.label)?.ref;
      if (ref === undefined) continue;
      await s.pressRef(ref);
      const message = bare(s.messenger.chat(PEER).at(-1)!.message);
      expect(message.text).toBe(sectionText(section));
      shown.push(message);
    }

    const all = shown.flatMap((m) => [m.text, ...m.labels]).join('\n');
    const pkg = sectionsOf(capabilities);
    for (const word of [T.heading, T.index, T.resume]) {
      expect(all).not.toContain(word);
    }
    for (const section of pkg) {
      expect(all).not.toContain(section.label);
      for (const line of section.lines) expect(all).not.toContain(line.text);
    }
    expect(all).toContain(PRODUCT_HELP_TEXTS.heading);
    expect(shown.length).toBeGreaterThan(1);
    expect(all).not.toContain('{');
  });
});

/** Подпись кнопки справки экрана — подпись продукта, не пакета. */
const HELP_BUTTON = '❓ Помощь';

/**
 * Представления с кнопкой справки экрана первой — `ViewOption` вида `help`
 * (D-UI-196); первой — чтобы у мессенджера с тремя кнопками она была на первой
 * странице.
 */
const helpButtonViews = (row?: string) => {
  const help: ViewOption =
    row === undefined
      ? { kind: 'help', label: HELP_BUTTON }
      : { kind: 'help', label: HELP_BUTTON, row };
  const withHelp =
    <D extends AnyScreenDef>(def: D, text: string) =>
    () =>
      ScreenPresenter.of(def, {
        render: (_view, kit) =>
          kit.message(
            text,
            row === undefined
              ? [help, ...kit.options]
              : [help, ...kit.options.map((o) => ({ ...o, row }))],
          ),
      });
  return AppChatViews.ofSet(HelpSetDef, [
    ChatViews.of(HelpUiModuleDef, [
      withHelp(HubScreenDef, 'Узел')(),
      withHelp(DeskScreenDef, 'Стол')(),
      withHelp(DocsScreenDef, 'Документы')(),
      withHelp(LongScreenDef, 'Длинный')(),
    ]),
  ]);
};

describe.each(MESSENGERS)(
  'Conversation — кнопка справки экрана (%s)',
  (_, make) => {
    test('нажатие — то же сообщение, что /help: новым сообщением, справка экрана и кнопки разделов; экран и путь прежние', async () => {
      const pressed = sceneOf({ messenger: make(), views: helpButtonViews() });
      const signalled = sceneOf({
        messenger: make(),
        views: helpButtonViews(),
      });
      await pressed.enter('start');
      await signalled.enter('start');
      const screen = pressed.conversation.screen();
      const before = pressed.messenger.chat(PEER).length;

      await pressed.press(HELP_BUTTON);
      await signalled.help();

      expect(pressed.messenger.chat(PEER)).toHaveLength(before + 1);
      expect(bare(pressed.messenger.chat(PEER).at(-1)!.message)).toEqual(
        bare(signalled.messenger.chat(PEER).at(-1)!.message),
      );
      expect(pressed.lines()[0]).toBe(`Справка: ${HubScreenDef.label}`);
      expect(labels(pressed)).toEqual(index(pressed));
      expect(pressed.conversation.screen()).toEqual(screen);
      untouched(pressed);
    });

    test('кнопка справки в виде — запись ссылки справки на оглавление', async () => {
      const s = sceneOf({ messenger: make(), views: helpButtonViews() });
      await s.enter('start');
      const ref = s.refOf(HELP_BUTTON);

      const found = s.conversation.snapshot().refs.find((e) => e.ref === ref);

      expect(found).toEqual({
        ref,
        kind: 'help',
        to: 'index',
        label: HELP_BUTTON,
      });
    });

    test('«Вернуться» после кнопки справки — вид экрана заново последним сообщением', async () => {
      const s = sceneOf({ messenger: make(), views: helpButtonViews() });
      await s.enter('start');
      const screen = s.conversation.screen();
      await s.press(HELP_BUTTON);

      await s.press(T.resume);

      expect(PlainText.of(s.messenger.chat(PEER).at(-1)!.message.text)).toBe(
        'Узел',
      );
      expect(s.conversation.screen()).toEqual(screen);
    });

    test('кнопка прежнего экрана — справка нынешнего живого экрана, «кнопка устарела» нет', async () => {
      const s = sceneOf({ messenger: make(), views: helpButtonViews() });
      await s.enter('start');
      const old = s.refOf(HELP_BUTTON);
      await s.press(HubScreenDef.actions.docs.label);

      await s.pressRef(old);

      expect(s.lines()[0]).toBe(`Справка: ${DocsScreenDef.label}`);
    });

    test('кнопка экрана посреди ввода — «Ввод и отмена» первым; черновик прежний, следующий текст отвечает на поле', async () => {
      const s = sceneOf({ messenger: make(), views: helpButtonViews() });
      await s.enter('desk');
      const ref = s.refOf(HELP_BUTTON);
      await s.press(DeskScreenDef.actions.fill.label);

      await s.pressRef(ref);

      expect(labels(s)).toEqual(index(s, { wizard: true }));
      await s.say('Отчёт');
      expect(s.world.calls).toEqual(['fill:Отчёт']);
    });

    test('снимок с записью справки без сообщения — по схеме; после новой беседы кнопка вида открывает справку', async () => {
      const first = sceneOf({ messenger: make(), views: helpButtonViews() });
      await first.enter('start');
      const ref = first.refOf(HELP_BUTTON);
      const snapshot = first.conversation.snapshot();
      expect(v.safeParse(ConversationSnapshotSchema, snapshot).success).toBe(
        true,
      );
      const restored = sceneOf({
        messenger: first.messenger,
        views: helpButtonViews(),
        snapshot,
      });

      await restored.pressRef(ref);

      expect(restored.lines()[0]).toBe(`Справка: ${HubScreenDef.label}`);
    });

    test('ключ ряда кнопки справки доходит до мессенджера', async () => {
      const s = sceneOf({ messenger: make(), views: helpButtonViews('tail') });
      await s.enter('start');

      const help = s.messenger
        .chat(PEER)
        .at(-1)!
        .message.options.find((o) => o.label === HELP_BUTTON);

      expect(help?.row).toBe('tail');
    });
  },
);

describe('Conversation — раздел справки правкой того же сообщения', () => {
  test('мессенджер с правкой: раздел правит сообщение справки на месте; ссылки прежнего сообщения сняты', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    const chat = s.messenger.chat(PEER);
    const help = chat.at(-1)!;
    const stale = s.refOf(T.input.label);
    const from = s.messenger.journal.length;

    await s.press(T.buttons.label);

    const after = s.messenger.chat(PEER);
    expect(after).toHaveLength(chat.length);
    expect(s.since(from)[0]).toMatchObject({
      op: 'edited',
      handle: help.handle,
    });
    const buttons = sectionsOf(s.messenger.capabilities)[0]!;
    expect(PlainText.of(after.at(-1)!.message.text)).toBe(sectionText(buttons));
    expect(labels(s)).toEqual(opened(s, T.buttons.label));

    const mark = s.messenger.journal.length;
    await s.pressRef(stale);

    expect(s.since(mark)).toEqual([
      expect.objectContaining({ op: 'answered', text: 'Эта кнопка устарела.' }),
    ]);
    expect(s.messenger.chat(PEER)).toHaveLength(chat.length);
  });

  test('«К справке» — справка живого экрана на момент нажатия', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    await s.press(T.buttons.label);
    const back = s.refOf(T.index);
    await s.enter('docs');

    await s.pressRef(back);

    const help = s.messenger
      .chat(PEER)
      .find((line) =>
        line.message.options.some(
          (o) => o.label === T.heading || o.label === T.buttons.label,
        ),
      );
    expect(help).toBeDefined();
    const lines = PlainText.of(help!.message.text).split('\n');
    expect(lines[0]).toBe(`Справка: ${DocsScreenDef.label}`);
    expect(lines.at(-1)).toBe(T.heading);
    expect(s.conversation.screen()?.address.screen).toBe('helpUi/help/docs');
  });

  test('мессенджер без правки: раздел — новым сообщением', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.windowed(() => T0) });
    await s.enter('start');
    await s.help();
    const before = s.messenger.chat(PEER).length;
    const from = s.messenger.journal.length;

    await s.press(T.buttons.label);

    expect(s.messenger.chat(PEER)).toHaveLength(before + 1);
    expect(s.since(from)[0]).toMatchObject({ op: 'sent', via: 'show' });
    expect(labels(s)).toEqual(opened(s, T.buttons.label));
  });

  test('правка раздела не дошла: раздел — новым сообщением, warn; кнопки прежнего сообщения живы', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    const before = s.messenger.chat(PEER).length;
    const kept = s.refOf(T.input.label);
    const from = s.messenger.journal.length;
    s.messenger.failNext('unavailable');

    await s.press(T.buttons.label);

    expect(s.since(from)).toEqual([
      expect.objectContaining({ op: 'undelivered', via: 'update' }),
      expect.objectContaining({ op: 'sent', via: 'show' }),
      expect.objectContaining({ op: 'answered' }),
    ]);
    expect(s.messenger.chat(PEER)).toHaveLength(before + 1);
    const buttons = sectionsOf(s.messenger.capabilities)[0]!;
    expect(PlainText.of(s.messenger.chat(PEER).at(-1)!.message.text)).toBe(
      sectionText(buttons),
    );
    expect(labels(s)).toEqual(opened(s, T.buttons.label));
    expect(s.logger.records.some((r) => r.level === 'warn')).toBe(true);

    await s.pressRef(kept);

    const input = sectionsOf(s.messenger.capabilities).find(
      (section) => section.key === 'input',
    )!;
    expect(PlainText.of(s.messenger.chat(PEER).at(-2)!.message.text)).toBe(
      sectionText(input),
    );
  });

  test('правка пришла новым сообщением (edited: false): раздел — новым, ссылки прежнего сняты', async () => {
    const s = sceneOf({ messenger: new ResendingMessenger() });
    await s.enter('start');
    await s.help();
    const before = s.messenger.chat(PEER).length;
    const stale = s.refOf(T.input.label);

    await s.press(T.buttons.label);

    expect(s.messenger.chat(PEER)).toHaveLength(before + 1);
    expect(labels(s)).toEqual(opened(s, T.buttons.label));

    const mark = s.messenger.journal.length;
    await s.pressRef(stale);

    expect(s.since(mark)).toEqual([
      expect.objectContaining({ op: 'answered', text: 'Эта кнопка устарела.' }),
    ]);
  });
});

describe('Conversation — справка в снимке', () => {
  test('снимок с записями справки по схеме; после перезапуска раздел правит то же сообщение', async () => {
    const messenger = MemoryMessenger.editing();
    const first = sceneOf({ messenger });
    await first.enter('start');
    await first.help();
    const help = messenger.chat(PEER).at(-1)!;
    const section = first.refOf(T.more.label);
    const snapshot = first.conversation.snapshot();
    expect(v.safeParse(ConversationSnapshotSchema, snapshot).success).toBe(
      true,
    );
    expect(snapshot.refs.some((entry) => entry.kind === 'help')).toBe(true);

    const s = sceneOf({ messenger, snapshot });
    await s.pressRef(section);

    const line = messenger.chat(PEER).find((l) => l.handle === help.handle)!;
    expect(line.edits).toBe(1);
    const more = sectionsOf(messenger.capabilities)[2]!;
    expect(PlainText.of(line.message.text)).toBe(sectionText(more));
  });

  test('вытесненная ссылка справки — «кнопка устарела»', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    const first = s.refOf(T.buttons.label);
    for (let i = 0; i < MAX_REFS; i += 1) await s.help();
    expect(s.conversation.snapshot().refs.some((e) => e.ref === first)).toBe(
      false,
    );
    const mark = s.messenger.journal.length;

    await s.pressRef(first);

    expect(s.since(mark)).toEqual([
      expect.objectContaining({ op: 'answered', text: 'Эта кнопка устарела.' }),
    ]);
  });

  test('снимок без справки — по схеме, как прежде: беседа поднимается с прежним экраном', async () => {
    const messenger = MemoryMessenger.editing();
    const first = sceneOf({ messenger });
    await first.enter('desk');
    const snapshot = JSON.parse(JSON.stringify(first.conversation.snapshot()));
    expect(v.safeParse(ConversationSnapshotSchema, snapshot).success).toBe(
      true,
    );

    const s = sceneOf({ messenger, snapshot });
    await s.help();

    expect(s.lines()[0]).toBe(`Справка: ${DeskScreenDef.label}`);
  });

  test('запись справки с неизвестной целью — снимок не по схеме', () => {
    const entry = { ref: 'ep0011', kind: 'help', to: 'later', label: 'Позже' };
    const raw = { version: 2, person: A, serial: 0, refs: [entry], seen: [] };

    expect(v.safeParse(ConversationSnapshotSchema, raw).success).toBe(false);
  });
});

describe('MessagePreview.help — как сообщение беседы', () => {
  const context: RenderContext = { ...testRenderContext, subject: user() };

  test.each(MESSENGERS)(
    'оглавление и каждый раздел: превью совпадает с беседой (%s)',
    async (_, make) => {
      const s = sceneOf({ messenger: make() });
      await s.enter('start');
      await s.help();
      const conversation = [bare(s.messenger.chat(PEER).at(-1)!.message)];
      const listed = labels(s);
      const reachable = sectionsOf(s.messenger.capabilities).filter((section) =>
        listed.includes(section.label),
      );
      for (const section of reachable) {
        await s.help();
        await s.press(section.label);
        conversation.push(bare(s.messenger.chat(PEER).at(-1)!.message));
      }
      const instance = await s.kit.runtime.open(HubScreenDef.at({}), {
        ...RuntimeKit.options(),
        context,
      });

      const preview = new MessagePreview(views, s.messenger.capabilities).help({
        app: HelpAppDef,
        view: instance.view(),
      });

      const sectionOf = (key: string) =>
        preview.sections.find((p) => p.key === key)?.message;
      expect(reachable.length).toBeGreaterThan(1);
      expect([
        bare(preview.index),
        ...reachable.map((section) => bare(sectionOf(section.key)!)),
      ]).toEqual(conversation);
    },
  );

  test('без экрана — общая справка и «В начало»; посреди ввода — «Ввод и отмена» первым', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.help();
    const general = bare(s.messenger.chat(PEER).at(-1)!.message);
    const preview = new MessagePreview(views, s.messenger.capabilities);

    expect(bare(preview.help({ app: HelpAppDef }).index)).toEqual(general);
    expect(
      bare(preview.help({ app: HelpAppDef, wizard: true }).index).labels,
    ).toEqual(index(s, { wizard: true, live: false }));
    expect(
      preview.help({ app: HelpAppDef }).sections.map((p) => p.key),
    ).toEqual(['buttons', 'input', 'more']);
  });

  test('тексты продукта — в превью тоже', () => {
    const preview = new MessagePreview(
      views,
      MemoryMessenger.editing().capabilities,
    );

    const { index: shown } = preview.help({
      app: HelpAppDef,
      texts: PRODUCT_HELP_TEXTS,
    });

    expect(PlainText.of(shown.text)).toEndWith(PRODUCT_HELP_TEXTS.heading);
    expect(shown.options.map((o) => o.label)).toContain(
      PRODUCT_HELP_TEXTS.buttons.label,
    );
  });

  test('в текстах продукта слот не своей строки — бросок, как у сборки бесед', () => {
    const preview = new MessagePreview(
      views,
      MemoryMessenger.editing().capabilities,
    );
    const P = PRODUCT_HELP_TEXTS;
    const texts: HelpTexts = {
      ...P,
      buttons: { ...P.buttons, back: '«{bakc}» — {back}' },
    };

    expect(() => preview.help({ app: HelpAppDef, texts })).toThrow(
      /^MessagePreview: в текстах справки слоты не своей строки — buttons\.back: \{bakc\}/,
    );
    expect(() => preview.help({ app: HelpAppDef, texts: P })).not.toThrow();
  });
});
