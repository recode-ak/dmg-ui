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
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { VIEW_TEXTS } from '../view/view.const';
import type { ViewOption } from '../view/view.types';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { HELP_CARD_TEXTS, MAX_REFS } from './conversation.const';
import type {
  ConversationSnapshot,
  ConversationTextOverrides,
} from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';
import type { HelpTexts } from './help-deck.types';
import { MessagePreview } from './message-preview';

// Сигнал `help` и кнопка справки (D-UI-233). В главном меню (экран входа home
// без ввода) и без живого экрана — карточки: платформы, затем UI-модулей,
// открытые собеседнику; на другом экране и посреди ввода — справка только
// этого экрана и кнопка к карточке платформы. Справка приходит новым
// сообщением; экземпляр, прежние ссылки, путь, черновик и ядро не
// затрагиваются; сбита только «последнесть» места. Карточка листается правкой
// того же сообщения, «Вернуться» — к делу. Скрытого в справке экрана нет,
// отключённое — с причиной из вида. Мессенджеры: с правкой на месте
// (`editing`, вариантов много) и без неё (`windowed`, три варианта). Экраны —
// локальные Def со сторис: узел с дверью (home), стол с полем и правами,
// документы, длинный экран.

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
  help: {
    docs: {
      label: 'Про документы',
      text: 'Документы лежат отдельно.\nИх можно читать.',
      open: { label: 'К документам', address: () => DocsScreenDef.at({}) },
    },
    admin: {
      label: 'Про управление',
      text: 'Столом управляет администратор.',
      access: Rule.hasRole('admin'),
    },
  },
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
  /** Вход home: по умолчанию — `start`. */
  readonly home?: string;
  /** Чтение субъекта: по умолчанию — субъект сцены. */
  readonly context?: () => Promise<RenderContext>;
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
      contexts: { context: options.context ?? (async () => context) },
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
      home: options.home ?? 'start',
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

const T = HELP_CARD_TEXTS;
const { prev: PREV, next: NEXT } = WIZARD_TEXTS;
const OPEN_DOCS = 'К документам';

/** Кнопки справки экрана. */
const SCREEN_BUTTONS: readonly string[] = [T.label, T.resume];

/** Подписи кнопок последнего сообщения беседы. */
const labels = (s: Scene): string[] =>
  (s.messenger.chat(PEER).at(-1)?.message.options ?? []).map((o) => o.label);

/** Название со счётом открытой карточки — первая строка сообщения. */
const title = (s: Scene): string | undefined => s.lines()[0];

/** Сообщение без ссылок: текст и подписи кнопок — для сверки с превью. */
const bare = (message: Message) => ({
  text: PlainText.of(message.text),
  labels: message.options.map((o) => o.label),
});

describe.each(MESSENGERS)('Conversation — справка (%s)', (_, make) => {
  test('живой экран: ровно одно сообщение справки экрана с кнопками справки; правки и ухода нет; экран и снимок прежние', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('docs');
    const from = s.messenger.journal.length;
    const screen = s.conversation.screen();
    const snapshot = stable(s.conversation.snapshot());

    expect(await s.help()).toBe(true);

    const after = s.since(from);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ op: 'sent', via: 'show' });
    const lines = s.lines();
    expect(lines).toEqual([
      `Справка: ${DocsScreenDef.label}`,
      DocsScreenDef.hint!,
      '',
      'Что можно сделать:',
      `• ${DocsScreenDef.actions.read.label}`,
    ]);
    expect(labels(s)).toEqual([...SCREEN_BUTTONS]);
    expect(s.conversation.screen()).toEqual(screen);
    expect(stable(s.conversation.snapshot())).toEqual(snapshot);
    expect(JSON.stringify(s.logger.records)).not.toContain(DocsScreenDef.hint!);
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
    await s.enter('docs');
    const from = s.messenger.chat(PEER).length;
    s.messenger.failNext('unavailable');

    expect(await s.help()).toBe(true);

    expect(s.messenger.chat(PEER)).toHaveLength(from);
    expect(s.logger.records.some((r) => r.level === 'warn')).toBe(true);
    expect(
      s.conversation.snapshot().refs.filter((e) => e.kind === 'help'),
    ).toEqual([]);
    const logged = JSON.stringify(s.logger.records);
    expect(logged).not.toContain('Справка');
    expect(logged).not.toContain(DocsScreenDef.hint!);

    await s.help();

    expect(s.messenger.chat(PEER)).toHaveLength(from + 1);
    expect(s.lines()).toContain(`Справка: ${DocsScreenDef.label}`);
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

  /** Сколько раз просили правку. */
  updates = 0;

  override async update(peer: string, _handle: string, message: Message) {
    this.updates += 1;
    const shown = await this.show(peer, message);
    if (!shown.ok) return shown;
    return ok({ handle: shown.value, edited: false });
  }
}

describe.each(MESSENGERS)('Conversation — карточки справки (%s)', (_, make) => {
  test('главное меню: одно новое сообщение — карточка платформы со счётом, «След.» и «Вернуться»; экран прежний, новые ссылки — только справки', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    const from = s.messenger.journal.length;
    const before = s.conversation.snapshot().refs.map((entry) => entry.ref);
    const screen = s.conversation.screen();

    await s.help();

    expect(s.since(from)).toEqual([
      expect.objectContaining({ op: 'sent', via: 'show' }),
    ]);
    expect(s.lines()).toEqual([
      `${T.label} · 1 из 2`,
      '',
      T.buttons,
      'Прошу что-то ввести — ответь сообщением. «❌ Отмена» — бросить ввод.',
    ]);
    expect(labels(s)).toEqual([NEXT, T.resume]);
    const added = s.conversation
      .snapshot()
      .refs.filter((entry) => !before.includes(entry.ref));
    expect(added.map((entry) => entry.kind)).toEqual(['help', 'help']);
    expect(s.conversation.screen()).toEqual(screen);
    untouched(s);
  });

  test('нет живого экрана — карточки, последняя кнопка — «В начало»: открывает вход home', async () => {
    const s = sceneOf({ messenger: make() });

    await s.help();

    expect(title(s)).toBe(`${T.label} · 1 из 2`);
    expect(labels(s)).toEqual([NEXT, VIEW_TEXTS.home]);
    expect(s.conversation.screen()).toBeUndefined();

    await s.press(VIEW_TEXTS.home);

    expect(s.conversation.screen()?.address.screen).toBe(HUB_ID);
  });

  test('последняя карточка: кнопка к делу, «Пред.», «Вернуться»; «Пред.» — снова первая', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    await s.help();

    await s.press(NEXT);

    expect(s.lines()).toEqual([
      'Про документы · 2 из 2',
      '',
      'Документы лежат отдельно.',
      'Их можно читать.',
    ]);
    expect(labels(s)).toEqual([OPEN_DOCS, PREV, T.resume]);

    await s.press(PREV);

    expect(title(s)).toBe(`${T.label} · 1 из 2`);
    expect(labels(s)).toEqual([NEXT, T.resume]);
  });

  test('карточка с правом: у администратора есть и в счёте, у остальных её нет', async () => {
    const admin = sceneOf({ messenger: make(), subject: user(true) });
    await admin.enter('start');
    await admin.help();
    expect(title(admin)).toBe(`${T.label} · 1 из 3`);
    await admin.press(NEXT);

    // Кнопок больше предела — уступает кнопка к делу.
    const { max } = admin.messenger.capabilities.options;
    expect(labels(admin)).toEqual([
      ...(max < 4 ? [] : [OPEN_DOCS]),
      PREV,
      NEXT,
      T.resume,
    ]);

    await admin.press(NEXT);

    expect(title(admin)).toBe('Про управление · 3 из 3');
    expect(labels(admin)).toEqual([PREV, T.resume]);
  });

  test('право пропало, пока листали, — первая карточка', async () => {
    let admin = true;
    const s = sceneOf({
      messenger: make(),
      context: async () => ({ ...testRenderContext, subject: user(admin) }),
    });
    await s.enter('start');
    await s.help();
    await s.press(NEXT);
    admin = false;

    await s.press(NEXT);

    expect(title(s)).toBe(`${T.label} · 1 из 2`);
  });

  test('субъекта нет — карточек с правом нет; чтение субъекта бросило — карточки приходят, в логе дефект без текста ошибки', async () => {
    const none = sceneOf({
      messenger: make(),
      context: async () => ({ ...testRenderContext, subject: undefined }),
    });
    await none.help();
    const broken = sceneOf({
      messenger: make(),
      context: async () => {
        throw new Error('СЕКРЕТ_ОШИБКИ');
      },
    });
    await broken.help();

    for (const s of [none, broken]) {
      expect(title(s)).toBe(`${T.label} · 1 из 2`);
    }
    expect(none.logger.records).toEqual([]);
    const [record] = broken.logger.records;
    expect(record?.level).toBe('error');
    expect(JSON.stringify(record)).toContain('"operation":"help"');
    expect(JSON.stringify(record)).not.toContain('СЕКРЕТ_ОШИБКИ');
  });

  test('кнопка к делу открывает экран; «Назад» с него — в меню', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('start');
    await s.help();
    await s.press(NEXT);

    await s.press(OPEN_DOCS);

    expect(s.conversation.screen()?.address.screen).toBe('helpUi/help/docs');

    await s.press(VIEW_TEXTS.back);

    expect(s.conversation.screen()?.address.screen).toBe(HUB_ID);
  });

  test('кнопка к делу посреди ввода — ввод отложен, как при любом переходе', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('desk');
    await s.press(DeskScreenDef.actions.fill.label);
    await s.help();
    await s.press(T.label);
    await s.press(NEXT);

    await s.press(OPEN_DOCS);

    expect(s.conversation.screen()?.address.screen).toBe('helpUi/help/docs');
    expect(s.world.calls).toEqual([]);

    await s.enter('desk');
    await s.press(DeskScreenDef.actions.fill.label);

    expect(labels(s)).toContain(WIZARD_TEXTS.resume);
  });

  test('вход home с начатым вводом: /help — справка экрана; кнопка из меню — карточки', async () => {
    const s = sceneOf({
      messenger: make(),
      home: 'desk',
      views: helpButtonViews(),
    });
    await s.enter('desk');
    const button = s.refOf(HELP_BUTTON);
    await s.press(DeskScreenDef.actions.fill.label);

    await s.help();
    expect(title(s)).toBe(`Справка: ${DeskScreenDef.label}`);

    await s.pressRef(button);
    expect(title(s)).toBe(`${T.label} · 1 из 2`);
  });

  test('«Пред.» и «След.» — одним рядом', async () => {
    const s = sceneOf({ messenger: make(), subject: user(true) });
    await s.help();
    await s.press(NEXT);

    const rows = s.messenger
      .chat(PEER)
      .at(-1)!
      .message.options.filter((o) => o.label === PREV || o.label === NEXT)
      .map((o) => o.row);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toBeDefined();
    expect(rows[0]).toBe(rows[1]);
  });

  test('«Вернуться» в меню — вид экрана заново последним сообщением; экран прежний', async () => {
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

  test('посреди ввода — справка экрана; «Как работать с ботом» — карточка; «Вернуться» — вопрос поля заново, черновик прежний', async () => {
    const s = sceneOf({ messenger: make() });
    await s.enter('desk');
    await s.press(DeskScreenDef.actions.fill.label);
    const question = s.lines();
    const draft = s.conversation.snapshot().draft;

    await s.help();

    expect(title(s)).toBe(`Справка: ${DeskScreenDef.label}`);
    expect(labels(s)).toEqual([...SCREEN_BUTTONS]);

    await s.press(T.label);

    expect(title(s)).toBe(`${T.label} · 1 из 2`);

    await s.press(T.resume);

    expect(s.lines()).toEqual(question);
    expect(s.conversation.snapshot().draft).toEqual(draft);

    await s.say('Хлеб');

    expect(s.world.calls).toEqual(['fill:Хлеб']);
  });

  test('тексты продукта вместо текстов пакета: карточка платформы и кнопки', async () => {
    const P = PRODUCT_HELP_TEXTS;
    const s = sceneOf({ messenger: make(), texts: { help: P } });
    await s.enter('docs');

    await s.help();

    expect(labels(s)).toEqual([P.label, P.resume]);

    await s.press(P.label);

    expect(s.lines()).toEqual([
      `${P.label} · 1 из 2`,
      '',
      P.buttons,
      'Когда спрашиваю — пиши ответ. Передумал — «❌ Отмена».',
    ]);
    expect(labels(s)).toEqual([NEXT, P.resume]);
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
    const scene = (snapshot?: ConversationSnapshot) =>
      sceneOf({
        messenger: make(),
        views: helpButtonViews(),
        ...(snapshot === undefined ? {} : { snapshot }),
      });

    test.each(['start', 'docs'])(
      'вход %s: нажатие — то же сообщение, что /help',
      async (entry) => {
        const pressed = scene();
        const signalled = scene();
        await pressed.enter(entry);
        await signalled.enter(entry);
        const screen = pressed.conversation.screen();
        const before = pressed.messenger.chat(PEER).length;

        await pressed.press(HELP_BUTTON);
        await signalled.help();

        expect(pressed.messenger.chat(PEER)).toHaveLength(before + 1);
        expect(bare(pressed.messenger.chat(PEER).at(-1)!.message)).toEqual(
          bare(signalled.messenger.chat(PEER).at(-1)!.message),
        );
        expect(pressed.conversation.screen()).toEqual(screen);
        untouched(pressed);
      },
    );

    test('запись ссылки: в меню — карточка платформы, на другом экране — без карточки', async () => {
      const s = scene();
      const entryOf = () => {
        const ref = s.refOf(HELP_BUTTON);
        return s.conversation.snapshot().refs.find((e) => e.ref === ref);
      };
      await s.enter('start');
      const base = {
        kind: 'help',
        to: 'index',
        label: HELP_BUTTON,
      } as const;
      expect(entryOf()).toEqual({
        ref: expect.any(String),
        ...base,
        card: 'platform',
      });

      await s.enter('docs');

      expect(entryOf()).toEqual({ ref: expect.any(String), ...base });
    });

    test('кнопка меню открывает карточки и позже, с другого экрана; кнопка другого экрана — справку нынешнего', async () => {
      const s = scene();
      await s.enter('start');
      const menu = s.refOf(HELP_BUTTON);
      await s.enter('docs');
      const docs = s.refOf(HELP_BUTTON);

      await s.pressRef(menu);
      expect(title(s)).toBe(`${T.label} · 1 из 2`);

      await s.enter('desk');
      await s.pressRef(docs);
      expect(title(s)).toBe(`Справка: ${DeskScreenDef.label}`);
    });

    test('кнопка экрана посреди ввода — справка экрана; черновик прежний, следующий текст отвечает на поле', async () => {
      const s = scene();
      await s.enter('desk');
      const ref = s.refOf(HELP_BUTTON);
      await s.press(DeskScreenDef.actions.fill.label);

      await s.pressRef(ref);

      expect(title(s)).toBe(`Справка: ${DeskScreenDef.label}`);
      await s.say('Отчёт');
      expect(s.world.calls).toEqual(['fill:Отчёт']);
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

describe('Conversation — карточка правкой того же сообщения', () => {
  test('мессенджер с правкой: листание правит сообщение справки; ссылки прежней карточки сняты', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    const chat = s.messenger.chat(PEER);
    const stale = s.refOf(NEXT);
    const from = s.messenger.journal.length;

    await s.press(NEXT);

    expect(s.messenger.chat(PEER)).toHaveLength(chat.length);
    expect(s.since(from)[0]).toMatchObject({
      op: 'edited',
      handle: chat.at(-1)!.handle,
    });
    expect(title(s)).toBe('Про документы · 2 из 2');

    const mark = s.messenger.journal.length;
    await s.pressRef(stale);

    expect(s.since(mark)).toEqual([
      expect.objectContaining({ op: 'answered', text: 'Эта кнопка устарела.' }),
    ]);
  });

  test('«Как работать с ботом» под справкой экрана правит её же', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('docs');
    await s.help();
    const { length } = s.messenger.chat(PEER);

    await s.press(T.label);

    expect(s.messenger.chat(PEER)).toHaveLength(length);
    expect(title(s)).toBe(`${T.label} · 1 из 2`);
  });

  test('мессенджер без правки: карточка — новым сообщением', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.windowed(() => T0) });
    await s.enter('start');
    await s.help();
    const before = s.messenger.chat(PEER).length;

    await s.press(NEXT);

    expect(s.messenger.chat(PEER)).toHaveLength(before + 1);
    expect(title(s)).toBe('Про документы · 2 из 2');
  });

  test('правка не дошла: карточка — новым сообщением, warn; кнопки прежнего сообщения живы', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    const before = s.messenger.chat(PEER).length;
    const kept = s.refOf(NEXT);
    const from = s.messenger.journal.length;
    s.messenger.failNext('unavailable');

    await s.press(NEXT);

    expect(s.since(from)).toEqual([
      expect.objectContaining({ op: 'undelivered', via: 'update' }),
      expect.objectContaining({ op: 'sent', via: 'show' }),
      expect.objectContaining({ op: 'answered' }),
    ]);
    expect(s.messenger.chat(PEER)).toHaveLength(before + 1);
    expect(s.logger.records.some((r) => r.level === 'warn')).toBe(true);

    await s.pressRef(kept);

    expect(
      PlainText.of(s.messenger.chat(PEER).at(-2)!.message.text),
    ).toStartWith('Про документы · 2 из 2');
  });

  test('правка пришла новым сообщением (edited: false): ссылки прежнего сняты', async () => {
    const s = sceneOf({ messenger: new ResendingMessenger() });
    await s.enter('start');
    await s.help();
    const before = s.messenger.chat(PEER).length;
    const stale = s.refOf(NEXT);

    await s.press(NEXT);

    expect(s.messenger.chat(PEER)).toHaveLength(before + 1);
    const mark = s.messenger.journal.length;
    await s.pressRef(stale);
    expect(s.since(mark)).toEqual([
      expect.objectContaining({ op: 'answered', text: 'Эта кнопка устарела.' }),
    ]);
  });
});

describe('Conversation — карточка пришла новым сообщением', () => {
  test('место сбито: следующий вид экрана — новым сообщением, а не правкой прежнего', async () => {
    const messenger = new ResendingMessenger();
    const s = sceneOf({ messenger });
    await s.enter('start');
    await s.help();
    const next = s.refOf(NEXT);
    await s.press(T.resume);
    const tick = s.refOf(HubScreenDef.locals.tick.label);
    await s.pressRef(next);
    const { updates } = messenger;

    await s.pressRef(tick);

    expect(messenger.updates).toBe(updates);
  });
});

describe('Conversation — справка в снимке', () => {
  /** Снимок после справки на экране `entry`, кнопки справки в нём — `change`. */
  const reopened = async (
    entry: string,
    change: (raw: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const messenger = MemoryMessenger.editing();
    const first = sceneOf({ messenger, views: helpButtonViews() });
    await first.enter(entry);
    await first.help();
    const raw = JSON.parse(JSON.stringify(first.conversation.snapshot()));
    raw.refs = raw.refs.map((e: Record<string, unknown>) =>
      e.kind === 'help' ? change(e) : e,
    );
    const snapshot = v.parse(ConversationSnapshotSchema, raw);
    return sceneOf({ messenger, views: helpButtonViews(), snapshot });
  };

  test('после перезапуска листание правит то же сообщение', async () => {
    const s = await reopened('start', (e) => e);
    const { handle } = s.messenger.chat(PEER).at(-1)!;

    await s.press(NEXT);

    const line = s.messenger.chat(PEER).at(-1)!;
    expect(line.handle).toBe(handle);
    expect(line.edits).toBe(1);
    expect(title(s)).toBe('Про документы · 2 из 2');
  });

  test.each(['buttons', 'input', 'more', 'notices', 'commands', 'index'])(
    'снимок прежней версии: кнопка «%s» в сообщении справки — первая карточка на его месте',
    async (to) => {
      const s = await reopened('docs', ({ card: _, ...e }) =>
        e.message !== undefined && e.to === 'index' ? { ...e, to } : e,
      );
      const { length } = s.messenger.chat(PEER);

      await s.press(T.label);

      expect(s.messenger.chat(PEER)).toHaveLength(length);
      expect(title(s)).toBe(`${T.label} · 1 из 2`);
    },
  );

  test('снимок прежней версии: кнопка вида без карточки — по месту: в меню карточки, на другом экране — о нём', async () => {
    const strip = ({ card: _, ...e }: Record<string, unknown>) => e;
    const menu = await reopened('start', strip);
    await menu.press(HELP_BUTTON);
    expect(title(menu)).toBe(`${T.label} · 1 из 2`);

    const docs = await reopened('docs', strip);
    await docs.press(HELP_BUTTON);
    expect(title(docs)).toBe(`Справка: ${DocsScreenDef.label}`);
  });

  test('откат: каждая кнопка справки — с целью, которую знает прежняя версия', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    await s.press(NEXT);

    const targets = s.conversation
      .snapshot()
      .refs.flatMap((e) => (e.kind === 'help' ? [e.to] : []));

    expect(targets).toEqual(['index', 'resume']);
  });

  test('карточки больше нет — первая', async () => {
    const s = await reopened('start', (e) =>
      e.message !== undefined && e.to === 'index'
        ? { ...e, card: 'gone.card' }
        : e,
    );

    await s.press(NEXT);

    expect(title(s)).toBe(`${T.label} · 1 из 2`);
  });

  test('вытесненная ссылка справки — «кнопка устарела»', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.editing() });
    await s.enter('start');
    await s.help();
    const first = s.refOf(NEXT);
    for (let i = 0; i < MAX_REFS; i += 1) await s.help();
    const mark = s.messenger.journal.length;

    await s.pressRef(first);

    expect(s.since(mark)).toEqual([
      expect.objectContaining({ op: 'answered', text: 'Эта кнопка устарела.' }),
    ]);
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
    'справка экрана и все карточки совпадают с беседой администратора (%s)',
    async (_, make) => {
      const s = sceneOf({ messenger: make(), subject: user(true) });
      const last = () => bare(s.messenger.chat(PEER).at(-1)!.message);
      await s.enter('docs');
      await s.help();
      const screen = last();
      await s.press(T.label);
      const cards = [last()];
      await s.press(NEXT);
      cards.push(last());
      await s.press(NEXT);
      cards.push(last());
      const instance = await s.kit.runtime.open(DocsScreenDef.at({}), {
        ...RuntimeKit.options(),
        context,
      });

      const preview = new MessagePreview(views, s.messenger.capabilities).help({
        app: HelpAppDef,
        view: instance.view(),
      });

      expect(bare(preview.screen!)).toEqual(screen);
      expect(preview.cards.map((c) => c.key)).toEqual([
        'platform',
        'help.docs',
        'help.admin',
      ]);
      expect(preview.cards.map((c) => bare(c.message))).toEqual(cards);
    },
  );

  const preview = new MessagePreview(
    views,
    MemoryMessenger.editing().capabilities,
  );

  test('без вида — только карточки, с «В начало»; тексты продукта — в превью тоже', () => {
    const help = preview.help({ app: HelpAppDef, texts: PRODUCT_HELP_TEXTS });

    expect(help).not.toHaveProperty('screen');
    const [first] = help.cards.map((c) => bare(c.message));
    expect(first?.text).toStartWith(PRODUCT_HELP_TEXTS.label);
    expect(first?.labels).toEqual([NEXT, VIEW_TEXTS.home]);
  });

  test('слот не своей строки, карточка длиннее сообщения — бросок, как у сборки бесед', () => {
    const texts: HelpTexts = {
      ...PRODUCT_HELP_TEXTS,
      input: '«{cancle}» — {cancel}',
    };
    const small = new MessagePreview(views, {
      ...MemoryMessenger.editing().capabilities,
      textWithOptions: { max: 60, unit: 'utf16' },
    });

    expect(() => preview.help({ app: HelpAppDef, texts })).toThrow(
      /^MessagePreview: в текстах справки слоты не своей строки — input: \{cancle\}/,
    );
    expect(() => small.help({ app: HelpAppDef })).toThrow(
      /^MessagePreview: карточки справки длиннее 60 .*platform, help\.docs/,
    );
  });
});
