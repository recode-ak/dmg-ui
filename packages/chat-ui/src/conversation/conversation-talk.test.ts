import { describe, expect, spyOn, test } from 'bun:test';
import { type DomainError, err, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type Address,
  type AnyScreenDef,
  AppCodeLoaders,
  Availability,
  CodeLoader,
  CodeLoaders,
  FORM_TEXTS,
  ScreenCode,
  ScreenDef,
  type ScreenInstance,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { EDITING_CAPABILITIES } from '../../testing/messengers/memory-messenger.const';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import type { Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';
import { MessagePreview } from './message-preview';

// Экран-разговор (`talk`): `/cancel` без мастера исполняет действие конца,
// чужая цитата — обычный текст, вопрос и ответ не идут в снимок беседы.

const PEER = 'peer-a';
const A = testUuid(1);
const QUESTION = 'сколько задач';
const ANSWER = 'ответ сорок два';

type World = {
  stop: 'yes' | 'disabled';
  /** Что случится с вопросом: остаться, уйти в меню, дефект действия. */
  outcome: 'stay' | 'menu' | 'fail' | 'note' | 'exit';
  /** Отключить действие после сбора входа — оно окажется недоступно. */
  lockOnSend: boolean;
  /** Показать на экране-разговоре кнопку места. */
  place: boolean;
  /** Кнопка места оставляет на экране разговора. */
  stay: boolean;
  ask: 'yes' | 'disabled';
  /** Сразу после действия: например, доставка перестаёт работать. */
  after: () => void;
  answer: string;
  readonly calls: string[];
};

const worldOf = (): World => ({
  stop: 'yes',
  outcome: 'stay',
  lockOnSend: false,
  place: false,
  stay: false,
  ask: 'yes',
  after: () => {},
  answer: 'пока пусто',
  calls: [],
});

const input = v.object({
  question: v.pipe(v.string(), v.description('Вопрос')),
});

const MenuScreenDef = ScreenDef.define({
  name: 'menu',
  label: 'Меню',
  description: 'Меню с переходом в разговор.',
  reads: [],
  data: v.object({}),
  actions: {
    open: {
      label: 'Открыть',
      description: 'Открывает разговор.',
      to: (): readonly AnyScreenDef[] => [TalkScreenDef],
    },
  },
});

const data = v.object({
  answer: v.pipe(v.string(), v.description('Ответ')),
});

const TalkScreenDef = ScreenDef.define({
  name: 'talk',
  label: 'Разговор',
  description: 'Разговор с ответами.',
  reads: [],
  data,
  talk: { end: 'stop' },
  primary: 'ask',
  exits: {
    finished: {
      label: 'Итог: {answer}',
      data: v.object({ answer: v.pipe(v.string(), v.description('Ответ')) }),
    },
  },
  notes: {
    heard: {
      label: 'Записал: {question}',
      description: 'Вопрос принят.',
      data: v.object({
        question: v.pipe(v.string(), v.description('Вопрос')),
      }),
    },
  },
  actions: {
    ask: {
      label: 'Спросить',
      description: 'Задаёт вопрос.',
      input,
      to: (): readonly AnyScreenDef[] => [MenuScreenDef],
    },
    stop: {
      label: 'Закончить разговор',
      description: 'Заканчивает разговор.',
      to: (): readonly AnyScreenDef[] => [MenuScreenDef],
    },
    place: {
      label: 'К месту',
      description: 'Открывает место из ответа.',
      to: (): readonly AnyScreenDef[] => [MenuScreenDef],
    },
  },
});

const AskedScreenDef = ScreenDef.define({
  name: 'asked',
  label: 'Разговор с переспросом',
  description: 'Конец разговора переспрашивают.',
  reads: [],
  data,
  talk: { end: 'stop' },
  actions: {
    stop: {
      label: 'Закончить разговор',
      description: 'Заканчивает разговор.',
      to: (): readonly AnyScreenDef[] => [MenuScreenDef],
      confirm: { label: 'Закончить?', description: 'Разговор пропадёт.' },
    },
    two: {
      label: 'Два поля',
      description: 'Вопрос из двух полей.',
      input: v.object({
        question: v.pipe(v.string(), v.description('Вопрос')),
        note: v.pipe(v.string(), v.description('Пометка')),
      }),
    },
  },
});

const PlainScreenDef = ScreenDef.define({
  name: 'plain',
  label: 'Без разговора',
  description: 'Принимает вопрос, разговором не объявлен.',
  reads: [],
  data,
  primary: 'ask',
  notes: {
    heard: {
      label: 'Записал без разговора',
      description: 'Вопрос принят.',
      data: v.object({}),
    },
  },
  actions: {
    ask: {
      label: 'Спросить',
      description: 'Задаёт вопрос.',
      input,
      to: (): readonly AnyScreenDef[] => [MenuScreenDef],
    },
  },
});

class MenuCode extends ScreenCode<typeof MenuScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof MenuScreenDef>> = {
    open: { done: () => TalkScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class TalkCode extends ScreenCode<typeof TalkScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof TalkScreenDef>> = {
    ask: {
      done: ({ input }) => {
        this.world.calls.push(`ask ${input.question}`);
        this.world.answer = ANSWER;
        this.world.after();
        if (this.world.outcome === 'fail') throw new Error('сбой действия');
        if (this.world.outcome === 'exit') {
          return TalkScreenDef.exits.finished.with({ answer: ANSWER });
        }
        if (this.world.outcome === 'note') {
          return {
            to: MenuScreenDef.at({}),
            note: TalkScreenDef.notes.heard.with({ question: input.question }),
          };
        }
        return this.world.outcome === 'menu'
          ? MenuScreenDef.at({})
          : TalkScreenDef.at({});
      },
    },
    stop: {
      done: () => {
        this.world.calls.push('stop');
        return MenuScreenDef.at({});
      },
    },
    place: {
      done: () => {
        this.world.calls.push('place');
        return this.world.stay ? TalkScreenDef.at({}) : MenuScreenDef.at({});
      },
    },
  };

  override readonly availability = {
    place: () =>
      this.world.place ? Availability.yes() : Availability.hidden(),
    ask: () =>
      this.world.ask === 'disabled'
        ? Availability.disabled('Пока занят')
        : Availability.yes(),
    stop: () =>
      this.world.stop === 'disabled'
        ? Availability.disabled('Ещё рано')
        : Availability.yes(),
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load() {
    return ok({ answer: this.world.answer });
  }
}

class AskedCode extends ScreenCode<typeof AskedScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof AskedScreenDef>> = {
    two: {
      done: () => {
        throw new Error('сбой действия');
      },
    },
    stop: {
      done: () => {
        this.world.calls.push('stop');
        return MenuScreenDef.at({});
      },
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load() {
    return ok({ answer: this.world.answer });
  }
}

class PlainCode extends ScreenCode<typeof PlainScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof PlainScreenDef>> = {
    ask: {
      done: ({ input }) => {
        this.world.calls.push(`ask ${input.question}`);
        if (this.world.outcome === 'fail') throw new Error('сбой действия');
        if (this.world.outcome === 'note') {
          return {
            to: MenuScreenDef.at({}),
            note: PlainScreenDef.notes.heard.with({}),
          };
        }
        return PlainScreenDef.at({});
      },
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load() {
    return ok({ answer: this.world.answer });
  }
}

const TalkUiModuleDef = UiModuleDef.define({
  name: 'talk',
  label: 'Разговоры',
  description: 'Меню и разговоры.',
  screens: [MenuScreenDef, TalkScreenDef, AskedScreenDef, PlainScreenDef],
  stories: [],
});

const TalkSetDef = UiSetDef.define({
  name: 'talkUi',
  label: 'Набор разговоров',
  description: 'Экраны разговора.',
  app: ExampleAppDef,
  modules: [TalkUiModuleDef],
});

const entry = (label: string, address: Address, text?: true) => ({
  label,
  description: `Вход: ${label}.`,
  address,
  ...(text === undefined ? {} : { text }),
});

const TalkAppDef = UiAppDef.define({
  name: 'talkDialog',
  label: 'Разговоры',
  description: 'Приложение UI разговоров.',
  set: TalkSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: entry('Меню', MenuScreenDef.at({})),
    talk: entry('Разговор', TalkScreenDef.at({}), true),
    asked: entry('Переспрос', AskedScreenDef.at({})),
    plain: entry('Без разговора', PlainScreenDef.at({})),
  },
});

const views = AppChatViews.ofSet(TalkSetDef, [
  ChatViews.of(TalkUiModuleDef, [
    ScreenPresenter.for(MenuScreenDef, () => 'Меню'),
    ScreenPresenter.for(
      TalkScreenDef,
      ({ data }) => `Разговор: ${data?.answer}`,
    ),
    ScreenPresenter.for(
      AskedScreenDef,
      ({ data }) => `Переспрос: ${data?.answer}`,
    ),
    ScreenPresenter.for(
      PlainScreenDef,
      ({ data }) => `Без разговора: ${data?.answer}`,
    ),
  ]),
]);

let signals = 0;
let epochs = 0;

const textOf = (message: Message) => PlainText.of(message.text);
const labelsOf = (message: Message) => message.options.map((o) => o.label);

const sceneOf = (
  options: {
    readonly messenger?: MemoryMessenger;
    readonly world?: World;
    readonly snapshot?: ConversationSnapshot;
  } = {},
) => {
  const world = options.world ?? worldOf();
  const messenger = options.messenger ?? MemoryMessenger.editing();
  const codes = AppCodeLoaders.ofSet(TalkSetDef, [
    CodeLoaders.of(TalkUiModuleDef, [
      CodeLoader.screen(MenuScreenDef, async () => new MenuCode()),
      CodeLoader.screen(TalkScreenDef, async () => new TalkCode(world)),
      CodeLoader.screen(AskedScreenDef, async () => new AskedCode(world)),
      CodeLoader.screen(PlainScreenDef, async () => new PlainCode(world)),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  let requests = 0;
  const conversation = new Conversation(
    {
      app: TalkAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      requestIds: () => {
        // Ключ повтора берётся при сборе входа — прямо перед отправкой.
        if (world.lockOnSend) world.ask = 'disabled';
        signals += 1;
        return testUuid(100 + signals);
      },
      views,
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: A,
      home: 'start',
      epochs: () => {
        epochs += 1;
        return `ep${String(epochs).padStart(3, '0')}`;
      },
    },
    options.snapshot,
  );
  const head = () => {
    signals += 1;
    return { id: `s-${signals}`, peer: PEER, sender: 'sender-a' };
  };
  const last = (): Message => {
    const line = messenger.chat(PEER).at(-1);
    if (line === undefined) throw new Error('сообщений нет');
    return line.message;
  };
  const restored = async () => {
    const json = conversation.screen();
    const instance = await kit.runtime.restore(json, {
      context: testRenderContext,
      trace: new DialogTraces(() => 'r-view').next().toJSON(),
    });
    if (!instance.ok) throw new Error('экран не восстановлен');
    return instance.value;
  };
  return {
    world,
    messenger,
    conversation,
    last,
    lastText: () => textOf(last()),
    enter: async (name: string, text?: string) => {
      await conversation.receive({
        ...head(),
        kind: 'enter',
        entry: name,
        ...(text === undefined ? {} : { text }),
      });
    },
    help: async () => {
      await conversation.receive({ ...head(), kind: 'help' });
    },
    /** Вид живого экрана — как у беседы, из того же исполнителя. */
    view: async () => (await restored()).view(),
    /** Прототип экземпляра: сам класс пакет отдаёт только типом. */
    instances: async (): Promise<ScreenInstance> =>
      Object.getPrototypeOf(await restored()),
    text: async (text: string, replyTo?: string) => {
      await conversation.receive({
        ...head(),
        kind: 'text',
        text,
        ...(replyTo === undefined ? {} : { replyTo }),
      });
    },
    pressRef: async (ref: string) => {
      const at = head();
      await conversation.receive({
        ...at,
        kind: 'press',
        ref,
        press: `p-${at.id}`,
      });
    },
    cancel: async () => {
      await conversation.receive({ ...head(), kind: 'cancel' });
    },
    press: async (label: string) => {
      for (const line of [...messenger.chat(PEER)].reverse()) {
        const option = line.message.options.find((o) => o.label === label);
        if (option === undefined) continue;
        const at = head();
        await conversation.receive({
          ...at,
          kind: 'press',
          ref: option.ref,
          press: `p-${at.id}`,
        });
        return;
      }
      throw new Error(`нет варианта «${label}»`);
    },
    screen: () => conversation.screen()?.address.screen,
    snapshotText: () => JSON.stringify(conversation.snapshot()),
  };
};

const MENU = 'talkUi/talk/menu';
const TALK = 'talkUi/talk/talk';
const ASKED = 'talkUi/talk/asked';
const PLAIN = 'talkUi/talk/plain';

describe('Conversation — /cancel на экране-разговоре', () => {
  test('конец исполнен', async () => {
    const s = sceneOf();
    await s.enter('talk');

    await s.cancel();

    expect(s.world.calls).toEqual(['stop']);
    expect(s.screen()).toBe(MENU);
  });

  test('конец с confirm — вопрос', async () => {
    const s = sceneOf();
    await s.enter('asked');

    await s.cancel();

    expect(labelsOf(s.last())).toEqual(['Да', 'Нет']);
    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(ASKED);
  });

  test('конец отключён — вид заново', async () => {
    const s = sceneOf();
    s.world.stop = 'disabled';
    await s.enter('talk');

    await s.cancel();

    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(TALK);
    expect(s.lastText()).toStartWith('Разговор');
  });

  test('нетронутый мастер — «Ввод отменён.», ещё раз — конец', async () => {
    const s = sceneOf();
    await s.enter('talk');
    await s.press('Спросить');

    await s.cancel();
    const cancelled = s.lastText();
    const calls = [...s.world.calls];
    await s.cancel();

    expect(cancelled).toStartWith(CONVERSATION_TEXTS.cancelled);
    expect(calls).toEqual([]);
    expect(s.world.calls).toEqual(['stop']);
  });

  test('экран без talk — вид заново', async () => {
    const s = sceneOf();
    await s.enter('plain');

    await s.cancel();

    expect(s.world.calls).toEqual([]);
    expect(s.screen()).toBe(PLAIN);
    expect(s.lastText()).toStartWith('Без разговора');
  });
});

describe('Conversation — цитата чужого сообщения', () => {
  test('на экране-разговоре — текст получает действие', async () => {
    const s = sceneOf();
    await s.enter('talk');

    await s.text(QUESTION, 'чужое');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`]);
  });

  test('без talk — отказ', async () => {
    const s = sceneOf();
    await s.enter('plain');

    await s.text(QUESTION, 'чужое');

    expect(s.world.calls).toEqual([]);
    expect(s.lastText()).toBe(CONVERSATION_TEXTS.foreignQuote);
  });
});

/** Ни вопроса, ни ответа в снимке. */
const expectNoTalk = (s: ReturnType<typeof sceneOf>) => {
  const text = s.snapshotText();
  expect(text).not.toContain(QUESTION);
  expect(text).not.toContain(ANSWER);
};

describe('Conversation — снимок не хранит разговор', () => {
  test('после ответа; handles и путь — на месте', async () => {
    const s = sceneOf();

    await s.enter('talk', QUESTION);

    expect(s.lastText()).toContain(ANSWER);
    expectNoTalk(s);
    expect(s.conversation.snapshot().screen?.handles).toHaveLength(1);
  });

  /** Черновик экрана-разговора с набранным вопросом: два поля, первое введено. */
  const drafting = async (s: ReturnType<typeof sceneOf>) => {
    await s.enter('asked');
    await s.press('Два поля');
    await s.text(QUESTION);
  };

  test('перезапуск на шаге мастера: шаг в чате мёртв — текст приносит вид с ответом', async () => {
    const before = sceneOf();
    await drafting(before);
    const s = sceneOf({
      messenger: before.messenger,
      world: before.world,
      snapshot: before.conversation.snapshot(),
    });

    await s.text('Привет');

    expect(s.lastText()).toStartWith(`${CONVERSATION_TEXTS.noTextBare}\n\n`);
    expect(labelsOf(s.last())).toContain('Два поля');
  });

  test('черновик с вопросом не пишется', async () => {
    const s = sceneOf();

    await drafting(s);

    expect(s.lastText()).toContain('Шаг 2/2');
    expectNoTalk(s);
    expect(s.conversation.snapshot().draft).toBeUndefined();
  });

  test('черновик отложен, живой — меню: меню в снимке, вопроса нет', async () => {
    const s = sceneOf();
    await drafting(s);

    await s.enter('start');

    expectNoTalk(s);
    expect(s.conversation.snapshot().draft).toBeUndefined();
    expect(s.conversation.snapshot().screen?.message).toBeDefined();
  });

  test('действие увело в меню — сообщение меню в снимке', async () => {
    const s = sceneOf();
    s.world.outcome = 'menu';

    await s.enter('talk', QUESTION);

    expectNoTalk(s);
    expect(s.conversation.snapshot().screen?.message).toBeDefined();
  });

  test('следующий экран не доставлен — сообщение разговора не пишется', async () => {
    const s = sceneOf();
    await s.enter('talk', QUESTION);
    s.world.outcome = 'menu';
    s.world.after = () => {
      s.messenger.show = async () => err({ reason: 'rejected' });
    };

    await s.text(QUESTION);

    expect(s.screen()).toBe(MENU);
    expectNoTalk(s);
  });

  test.each<['note' | 'exit', string]>([
    ['note', QUESTION],
    ['exit', ANSWER],
  ])(
    '%s: текст разговора перед видом меню — сообщение не пишется',
    async (outcome, said) => {
      const s = sceneOf();
      s.world.outcome = outcome;

      await s.enter('talk', QUESTION);

      expect(s.screen()).toBe(MENU);
      expect(s.lastText()).toContain(said);
      expectNoTalk(s);
    },
  );

  test('заметка экрана без talk — сообщение в снимке', async () => {
    const s = sceneOf();
    s.world.outcome = 'note';
    await s.enter('plain');

    await s.text(QUESTION);

    expect(s.lastText()).toContain('Записал без разговора');
    expect(s.conversation.snapshot().screen?.message).toBeDefined();
  });

  test('следующий показ того же экрана без текста разговора — в снимке', async () => {
    const s = sceneOf();
    s.world.outcome = 'note';
    await s.enter('talk', QUESTION);

    await s.cancel();

    expect(s.screen()).toBe(MENU);
    expectNoTalk(s);
    expect(s.conversation.snapshot().screen?.message).toBeDefined();
  });

  test('talk дали экрану позже — сообщение уходит со следующим показом', async () => {
    const before = sceneOf();
    await before.enter('talk');
    const snapshot = before.conversation.snapshot();
    const { screen } = snapshot;
    if (screen === undefined) throw new Error('экрана в снимке нет');
    // Снимок, записанный до `talk`: сообщение места в нём есть.
    const s = sceneOf({
      messenger: before.messenger,
      world: before.world,
      snapshot: {
        ...snapshot,
        screen: { ...screen, message: before.last() },
      },
    });

    await s.text(QUESTION);

    expect(s.conversation.snapshot().screen?.message).toBeUndefined();
    expectNoTalk(s);
  });

  test('заметка действия не доставлена — вид без неё следом не уходит', async () => {
    const s = sceneOf();
    s.world.outcome = 'note';
    s.messenger.failNext('rejected');

    await s.enter('talk', QUESTION);

    expect(s.screen()).toBe(MENU);
    expect(s.messenger.chat(PEER)).toEqual([]);
  });

  test('снимок без сообщения восстановлен: следующий текст исполнен', async () => {
    const s = sceneOf();
    await s.enter('talk', QUESTION);
    const snapshot = s.conversation.snapshot();
    const after = sceneOf({
      messenger: s.messenger,
      world: s.world,
      snapshot,
    });

    await after.text('ещё');

    expect(snapshot.screen?.message).toBeUndefined();
    expect(s.world.calls).toEqual([`ask ${QUESTION}`, 'ask ещё']);
    expect(after.lastText()).toContain(ANSWER);
  });
});

const COMMANDS = {
  help: '/help',
  cancel: '/cancel',
  back: '/back',
  link: '/link',
};
const COMMANDED: MessengerCapabilities = {
  ...EDITING_CAPABILITIES,
  commands: COMMANDS,
};
const LINE = '• /cancel — Закончить разговор';

describe('Справка живого экрана-разговора', () => {
  const commanded = () =>
    sceneOf({ messenger: new MemoryMessenger({ capabilities: COMMANDED }) });

  test('строка /cancel — последней в «Что можно сделать»', async () => {
    const s = commanded();
    await s.enter('talk');

    await s.help();

    const section = s
      .lastText()
      .split('\n\n')
      .find((part) => part.startsWith('Что можно сделать'));
    expect(section?.split('\n').at(-1)).toBe(LINE);
  });

  test('превью — та же строка; при мастере — нет', async () => {
    const s = commanded();
    await s.enter('talk');
    const view = await s.view();
    const preview = new MessagePreview(views, COMMANDED);

    const help = preview.help({ app: TalkAppDef, view });
    const wizard = preview.help({ app: TalkAppDef, view, wizard: true });

    expect(textOf(help.screen!)).toContain(LINE);
    expect(textOf(wizard.screen!)).not.toContain(LINE);
  });

  test('при мастере строки нет', async () => {
    const s = commanded();
    await s.enter('talk');
    await s.press('Спросить');

    await s.help();

    expect(s.lastText()).not.toContain('/cancel');
  });

  test('конец отключён — строки нет', async () => {
    const s = commanded();
    s.world.stop = 'disabled';
    await s.enter('talk');

    await s.help();

    expect(s.lastText()).not.toContain('/cancel');
  });

  test('мессенджер без команд — строки нет', async () => {
    const s = sceneOf();
    await s.enter('talk');

    await s.help();

    expect(s.lastText()).not.toContain('/cancel');
  });

  test('экран без talk — строки нет', async () => {
    const s = commanded();
    await s.enter('plain');

    await s.help();

    expect(s.lastText()).not.toContain('/cancel');
  });
});

describe('Conversation — отказ действия на экране-разговоре', () => {
  /** Отказ действия с одним полем: вид с причиной, ввода не осталось. */
  const refusals: [string, (world: World) => void, string][] = [
    [
      'дефект действия',
      (w) => {
        w.outcome = 'fail';
      },
      FORM_TEXTS.unsure,
    ],
    [
      'действие недоступно',
      (w) => {
        w.lockOnSend = true;
      },
      'Действие сейчас недоступно.',
    ],
  ];
  const heal = (world: World) => {
    world.outcome = 'stay';
    world.lockOnSend = false;
    world.ask = 'yes';
  };

  test.each(refusals)(
    '%s — вид с причиной, следующий текст — новый вопрос',
    async (_, broke, reason) => {
      const s = sceneOf();
      broke(s.world);
      await s.enter('talk', QUESTION);
      const shown = s.lastText();
      const count = s.messenger.chat(PEER).length;
      heal(s.world);

      await s.text('ещё');

      expect(shown).toStartWith(reason);
      expect(shown).toContain('Разговор:');
      expect(count).toBe(1);
      expect(s.world.calls.at(-1)).toBe('ask ещё');
    },
  );

  test.each(refusals)('%s — /cancel заканчивает разговор', async (_, broke) => {
    const s = sceneOf();
    broke(s.world);
    await s.enter('talk', QUESTION);
    heal(s.world);

    await s.cancel();

    expect(s.world.calls.at(-1)).toBe('stop');
  });

  test('меню и снова вход с текстом — исполнено без «Незаконченный ввод»', async () => {
    const s = sceneOf();
    s.world.outcome = 'fail';
    await s.enter('talk', QUESTION);
    heal(s.world);
    await s.enter('start');
    await s.press('Открыть');

    await s.text('ещё');

    expect(s.world.calls.at(-1)).toBe('ask ещё');
    expect(
      s.messenger
        .chat(PEER)
        .map((l) => textOf(l.message))
        .join(),
    ).not.toContain('Незаконченный ввод');
  });

  test('несколько полей — ввод остаётся на итоге', async () => {
    const s = sceneOf();
    await s.enter('asked');
    await s.press('Два поля');
    await s.text(QUESTION);
    await s.text('пометка');

    await s.press('✅ Отправить');

    expect(s.lastText()).toContain('🔵 Итог');
  });

  test('экран без talk — ввод остаётся на итоге', async () => {
    const s = sceneOf();
    await s.enter('plain');
    s.world.outcome = 'fail';

    await s.text('упади');

    expect(s.lastText()).toStartWith('Итог');
  });
});

describe('Conversation — устаревание и замечание без поля на экране-разговоре', () => {
  type Act = ScreenInstance['act'];

  /** Прототип экземпляра — с отдельной беседы: у этой экрана может не быть. */
  const prototype = async (): Promise<ScreenInstance> => {
    const other = sceneOf();
    await other.enter('talk');
    return other.instances();
  };

  /** Исход действия подменён первые `times` раз; `calls` — сколько раз звали. */
  const forced = async (
    outcome: Awaited<ReturnType<Act>>,
    times: number,
    run: () => Promise<void>,
  ): Promise<number> => {
    let calls = 0;
    const instances = await prototype();
    const real = instances.act;
    const spy = spyOn(instances, 'act').mockImplementation(function (
      this: ScreenInstance,
      input,
    ) {
      calls += 1;
      return calls <= times ? Promise.resolve(outcome) : real.call(this, input);
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return calls;
  };

  const lines = (s: ReturnType<typeof sceneOf>) =>
    s.messenger
      .chat(PEER)
      .map((line) => textOf(line.message))
      .join('\n');

  test('перечитывание во время вопроса: действие повторено, операция вызвана один раз', async () => {
    const s = sceneOf();
    await s.enter('talk');
    let calls = 0;
    const instances = await prototype();
    const real = instances.act;
    const spy = spyOn(instances, 'act').mockImplementation(async function (
      this: ScreenInstance,
      input,
    ) {
      calls += 1;
      // Ревизия растёт, пока вопрос в пути: исполнитель отвечает `stale`.
      if (calls === 1) {
        await this.refresh({
          event: 'e',
          eventId: 'e-1',
          trace: input.trace,
        });
      }
      return real.call(this, input);
    });
    try {
      await s.text(QUESTION);
      await s.conversation.settled();
    } finally {
      spy.mockRestore();
    }

    expect(calls).toBe(2);
    expect(s.world.calls).toEqual([`ask ${QUESTION}`]);
    expect(lines(s)).not.toContain('Здесь уже что-то изменилось');
    expect(lines(s)).not.toContain('Введи');
  });

  test('снова stale — вид с причиной, ввод сброшен, операция не вызвана', async () => {
    const s = sceneOf();
    await s.enter('talk');

    const calls = await forced({ kind: 'stale', revision: 1 }, 2, () =>
      s.text(QUESTION),
    );
    const shown = s.lastText();
    const asked = [...s.world.calls];
    await s.text('второй');

    expect(calls).toBe(2);
    expect(asked).toEqual([]);
    expect(shown).toStartWith('Экран обновился.');
    expect(shown).toContain('Разговор:');
    expect(s.world.calls).toEqual(['ask второй']);
  });

  const general = {
    kind: 'rejected',
    issues: [{ text: 'Так не спрашивают' }],
  } as const;

  test('замечание без поля — вид с ним, следующий текст — новый вопрос', async () => {
    const s = sceneOf();
    await s.enter('talk');

    await forced(general, 1, () => s.text(QUESTION));
    const shown = s.lastText();
    await s.text('второй');

    expect(shown).toStartWith('Так не спрашивают');
    expect(shown).toContain('Разговор:');
    expect(s.world.calls).toEqual(['ask второй']);
  });

  test('замечание без поля — /cancel заканчивает разговор', async () => {
    const s = sceneOf();
    await s.enter('talk');
    await forced(general, 1, () => s.text(QUESTION));

    await s.cancel();

    expect(s.world.calls).toEqual(['stop']);
  });

  test('замечание полю — ввод ждёт это поле', async () => {
    const s = sceneOf();
    await s.enter('talk');

    await forced(
      {
        kind: 'rejected',
        issues: [{ field: 'question', text: 'Коротко' }],
      },
      1,
      () => s.text(QUESTION),
    );

    expect(s.lastText()).toContain('Коротко');
    expect(s.conversation.snapshot().draft).toBeUndefined();
    expect(s.lastText()).not.toContain('Разговор:');
  });

  /** Действие с двумя полями: ввод собран и отправлен. */
  const sendTwo = async (s: ReturnType<typeof sceneOf>) => {
    await s.enter('asked');
    await s.press('Два поля');
    await s.text(QUESTION);
    await s.text('пометка');
    await s.press('✅ Отправить');
  };

  test('два поля, stale — как было: заметка о данных и ввод на месте', async () => {
    const s = sceneOf();

    const calls = await forced({ kind: 'stale', revision: 1 }, 1, () =>
      sendTwo(s),
    );

    expect(calls).toBe(1);
    expect(lines(s)).toContain('Здесь уже что-то изменилось');
    expect(s.lastText()).toContain('🔵 Итог');
  });

  test('два поля, замечание без поля — как было: итог с ним', async () => {
    const s = sceneOf();

    await forced(general, 1, () => sendTwo(s));

    expect(s.lastText()).toContain('🔵 Итог');
    expect(s.lastText()).toContain('Так не спрашивают');
  });
});

describe('Conversation — нажатие, пока готовится ответ', () => {
  /** Отправка сообщений придержана до `release`: беседа занята ответом. */
  const holding = (s: ReturnType<typeof sceneOf>) => {
    const show = s.messenger.show.bind(s.messenger);
    const gate = Promise.withResolvers<void>();
    s.messenger.show = async (...args) => {
      await gate.promise;
      return show(...args);
    };
    return () => {
      s.messenger.show = show;
      gate.resolve();
    };
  };

  /** Вопрос задан и не отвечен, следом `presses`; затем ответ и всё. */
  const during = async (
    s: ReturnType<typeof sceneOf>,
    ...presses: string[]
  ) => {
    const release = holding(s);
    const asked = s.text(QUESTION);
    const pressed = presses.map((label) => s.press(label));
    release();
    await Promise.all([asked, ...pressed]);
  };

  const talking = async (place = false) => {
    const s = sceneOf();
    s.world.place = place;
    await s.enter('talk');
    return s;
  };

  const lastLabels = (s: ReturnType<typeof sceneOf>) =>
    s.last().options.map((option) => option.label);

  test('конец разговора дожидается ответа и исполняется', async () => {
    const s = await talking();

    await during(s, 'Закончить разговор');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`, 'stop']);
    expect(s.screen()).toBe(MENU);
  });

  test('кнопка места есть в новом виде — исполнена', async () => {
    const s = await talking(true);

    await during(s, 'К месту');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`, 'place']);
  });

  test('кнопки нет в новом виде — «Экран обновился.» и вид', async () => {
    const s = await talking(true);
    s.world.after = () => {
      s.world.place = false;
    };

    await during(s, 'К месту');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`]);
    expect(s.lastText()).toStartWith('Экран обновился.');
    expect(s.screen()).toBe(TALK);
    expect(lastLabels(s)).toContain('Закончить разговор');
  });

  test('двойное нажатие исполняет действие один раз', async () => {
    const s = await talking(true);
    s.world.stay = true;

    await during(s, 'К месту', 'К месту');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`, 'place']);
  });

  test('второе нажатие после первого уже вне разговора — устарело', async () => {
    const s = await talking();

    await during(s, 'Закончить разговор', 'Закончить разговор');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`, 'stop']);
    expect(s.screen()).toBe(MENU);
  });

  test('ответ увёл из разговора — нажатие устарело', async () => {
    const s = await talking();
    s.world.outcome = 'menu';

    await during(s, 'Закончить разговор');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`]);
    expect(s.screen()).toBe(MENU);
    expect(s.lastText()).not.toContain('Экран обновился.');
  });

  test('после ответа два нажатия подряд: второе — по прежнему виду, устарело', async () => {
    const s = await talking(true);
    s.world.stay = true;
    await s.text(QUESTION);

    await Promise.all([s.press('К месту'), s.press('Закончить разговор')]);

    expect(s.world.calls).toEqual([`ask ${QUESTION}`, 'place']);
  });

  test('«Назад», нажатое пока отвечала, дожидается ответа', async () => {
    const s = sceneOf();
    await s.enter('start');
    await s.press('Открыть');

    await during(s, 'Назад');

    expect(s.screen()).toBe(MENU);
  });

  test('отключённая кнопка, нажатая пока отвечала, — своя причина', async () => {
    const s = sceneOf();
    s.world.ask = 'disabled';
    s.world.stop = 'disabled';
    await s.enter('talk');

    await during(s, '🚫 Закончить разговор');

    const answered = s.messenger.journal.filter((e) => e.op === 'answered');
    expect(JSON.stringify(answered)).toContain('Ещё рано');
  });

  test('кнопка прежнего вида устарела и во время ответа', async () => {
    const s = await talking();
    const old = s.last().options.find((o) => o.label === 'Закончить разговор');
    await s.text('раньше');
    const release = holding(s);
    const asked = s.text(QUESTION);
    const pressed = s.pressRef(old?.ref ?? '');
    release();
    await Promise.all([asked, pressed]);

    expect(s.world.calls).toEqual(['ask раньше', `ask ${QUESTION}`]);
  });

  test('ответ отдан — прежняя кнопка снова устарела', async () => {
    const s = await talking();
    const old = s.last().options.find((o) => o.label === 'Закончить разговор');
    await s.text(QUESTION);

    await s.pressRef(old?.ref ?? '');

    expect(s.world.calls).toEqual([`ask ${QUESTION}`]);
  });

  test('вопрос командой: кнопка показанного разговора дожидается ответа', async () => {
    const s = await talking();
    const release = holding(s);
    const asked = s.enter('talk', QUESTION);
    const pressed = s.press('Закончить разговор');
    release();
    await Promise.all([asked, pressed]);

    expect(s.world.calls).toEqual([`ask ${QUESTION}`, 'stop']);
  });

  test('пока отвечала, показано меню — его кнопка как обычно', async () => {
    const s = sceneOf();
    await s.enter('start');
    const release = holding(s);
    const asked = s.enter('talk', QUESTION);
    const pressed = s.press('Открыть');
    release();
    await Promise.all([asked, pressed]);

    expect(s.screen()).toBe(TALK);
    expect(s.lastText()).not.toStartWith('Экран обновился.');
    expect(s.messenger.chat(PEER).at(-1)?.message.options).not.toEqual([]);
    expect(s.world.calls).toEqual([`ask ${QUESTION}`]);
  });
});
