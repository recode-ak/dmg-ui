import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result } from 'dmg-core';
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
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import type { Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS, MAX_SIGNAL_TEXT } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';

// Вход с текстом (`text: true`): текст после имени входа получает основное
// действие экрана входа, в ответ — одно сообщение; без показа самого экрана.

const PEER = 'peer-a';
const A = testUuid(1);
const QUESTION = 'сколько задач';

/** Данные сцены: доступность действия и поведение исхода меняет тест. */
type World = {
  ask: 'yes' | 'disabled';
  /** Отключить действие после сбора входа — отправка откажет заметкой. */
  lockOnSend: boolean;
  /** Действие уводит на меню, а не остаётся. */
  goes: boolean;
  readonly asked: string[];
};

const worldOf = (): World => ({
  ask: 'yes',
  lockOnSend: false,
  goes: false,
  asked: [],
});

const question = v.object({
  question: v.pipe(v.string(), v.description('Вопрос')),
});

const MenuScreenDef = ScreenDef.define({
  name: 'menu',
  label: 'Меню',
  description: 'Меню с переходом.',
  reads: [],
  data: v.object({}),
  actions: {
    open: {
      label: 'Открыть',
      description: 'Открывает разговор.',
      to: (): readonly AnyScreenDef[] => [AskScreenDef],
    },
  },
});

const AskScreenDef = ScreenDef.define({
  name: 'ask',
  label: 'Вопрос',
  description: 'Принимает вопрос.',
  reads: [],
  data: v.object({
    items: v.array(
      v.object({
        id: v.pipe(v.string(), v.description('Ключ')),
        title: v.pipe(v.string(), v.description('Название')),
      }),
    ),
  }),
  primary: 'ask',
  actions: {
    ask: {
      label: 'Спросить',
      description: 'Задаёт вопрос.',
      input: question,
      to: (): readonly AnyScreenDef[] => [MenuScreenDef],
    },
    pick: {
      label: 'Выбрать',
      description: 'Выбирает строку.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
    },
  },
});

const GateScreenDef = ScreenDef.define({
  name: 'gate',
  label: 'Ворота',
  description: 'Принимает вопрос с подтверждением.',
  reads: [],
  data: v.object({}),
  primary: 'ask',
  actions: {
    ask: {
      label: 'Отправить',
      description: 'Отправляет после подтверждения.',
      input: question,
      confirm: { label: 'Отправить?', description: 'Уйдёт наружу.' },
    },
  },
});

class MenuCode extends ScreenCode<typeof MenuScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof MenuScreenDef>> = {
    open: { done: () => AskScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class AskCode extends ScreenCode<typeof AskScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof AskScreenDef>> = {
    ask: {
      done: ({ input }) => {
        this.world.asked.push(input.question);
        return this.world.goes ? MenuScreenDef.at({}) : AskScreenDef.at({});
      },
    },
    pick: {
      done: ({ input }) => {
        this.world.asked.push(`pick ${input.itemId}`);
        return AskScreenDef.at({});
      },
    },
  };

  override readonly availability = {
    ask: () =>
      this.world.ask === 'disabled'
        ? Availability.disabled('Пока занят')
        : Availability.yes(),
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load() {
    return ok({
      items: [
        { id: 'a', title: 'Первая' },
        { id: 'b', title: 'Вторая' },
      ],
    });
  }
}

class GateCode extends ScreenCode<typeof GateScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof GateScreenDef>> = {
    ask: {
      done: ({ input }) => {
        this.world.asked.push(input.question);
        return GateScreenDef.at({});
      },
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

const AskUiModuleDef = UiModuleDef.define({
  name: 'ask',
  label: 'Вопросы',
  description: 'Меню и приём вопроса.',
  screens: [MenuScreenDef, AskScreenDef, GateScreenDef],
  stories: [],
});

const AskSetDef = UiSetDef.define({
  name: 'askUi',
  label: 'Набор вопросов',
  description: 'Экраны приёма вопроса.',
  app: ExampleAppDef,
  modules: [AskUiModuleDef],
});

const entry = (label: string, address: Address, text?: true) => ({
  label,
  description: `Вход: ${label}.`,
  address,
  ...(text === undefined ? {} : { text }),
});

const AskAppDef = UiAppDef.define({
  name: 'askDialog',
  label: 'Вопросы',
  description: 'Приложение UI приёма вопроса.',
  set: AskSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: entry('Меню', MenuScreenDef.at({})),
    ask: entry('Спросить', AskScreenDef.at({}), true),
    plain: entry('Без текста', AskScreenDef.at({})),
    gate: entry('Ворота', GateScreenDef.at({}), true),
  },
});

const views = AppChatViews.ofSet(AskSetDef, [
  ChatViews.of(AskUiModuleDef, [
    ScreenPresenter.for(MenuScreenDef, () => 'Меню'),
    ScreenPresenter.of(AskScreenDef, {
      choices: { pick: 'numbers' },
      render: (_, kit) => kit.message('Задайте вопрос'),
    }),
    ScreenPresenter.for(GateScreenDef, () => 'Ворота'),
  ]),
]);

let signals = 0;
let epochs = 0;

const textOf = (message: Message) => PlainText.of(message.text);
const labelsOf = (message: Message) => message.options.map((o) => o.label);

const lastMessage = (messenger: MemoryMessenger): Message => {
  const line = messenger.chat(PEER).at(-1);
  if (line === undefined) throw new Error('сообщений нет');
  return line.message;
};

const sceneOf = (
  options: {
    readonly messenger?: MemoryMessenger;
    readonly world?: World;
    readonly snapshot?: ConversationSnapshot;
  } = {},
) => {
  const world = options.world ?? worldOf();
  const messenger = options.messenger ?? MemoryMessenger.editing();
  const codes = AppCodeLoaders.ofSet(AskSetDef, [
    CodeLoaders.of(AskUiModuleDef, [
      CodeLoader.screen(MenuScreenDef, async () => new MenuCode()),
      CodeLoader.screen(AskScreenDef, async () => new AskCode(world)),
      CodeLoader.screen(GateScreenDef, async () => new GateCode(world)),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  let requests = 0;
  const conversation = new Conversation(
    {
      app: AskAppDef,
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
    world,
    messenger,
    conversation,
    count: () => messenger.chat(PEER).length,
    enter: async (name: string, text?: string) => {
      await conversation.receive({
        ...head(),
        kind: 'enter',
        entry: name,
        ...(text === undefined ? {} : { text }),
      });
    },
    text: async (text: string) => {
      await conversation.receive({ ...head(), kind: 'text', text });
    },
    press: async (label: string) => {
      for (const line of [...messenger.chat(PEER)].reverse()) {
        const option = line.message.options.find((o) => o.label === label);
        if (option !== undefined) return pressRef(option.ref);
      }
      throw new Error(`нет варианта «${label}»`);
    },
    screen: () => conversation.screen()?.address.screen,
  };
};

const MENU = 'askUi/ask/menu';
const ASK = 'askUi/ask/ask';

describe('Conversation — вход с текстом', () => {
  test('действие получило текст, в ответ одно сообщение, у прежнего места кнопки сняты', async () => {
    const s = sceneOf();
    await s.enter('start');
    const before = s.count();

    await s.enter('ask', QUESTION);

    expect(s.world.asked).toEqual([QUESTION]);
    expect(s.screen()).toBe(ASK);
    expect(s.count()).toBe(before + 1);
    const [menu] = s.messenger.chat(PEER);
    expect(menu?.retired).toBe(true);
    expect(textOf(lastMessage(s.messenger))).toStartWith('Задайте вопрос');
  });

  test('путь переходов сброшен, как при входе без текста', async () => {
    const s = sceneOf();
    await s.enter('start');
    await s.press('Открыть');
    const walked = s.conversation.snapshot().path;

    await s.enter('ask', QUESTION);

    expect(walked).toHaveLength(1);
    expect(s.conversation.snapshot().path).toBeUndefined();
  });

  test.each<[string, string, string]>([
    ['вход без text: true', 'plain', QUESTION],
    ['пустой после обрезки текст', 'ask', '  '],
  ])('%s — обычный вход', async (_, name, text) => {
    const s = sceneOf();

    await s.enter(name, text);

    expect(s.world.asked).toEqual([]);
    expect(s.screen()).toBe(ASK);
    expect(s.count()).toBe(1);
    expect(textOf(lastMessage(s.messenger))).toStartWith('Задайте вопрос');
  });

  test('число при списке с номерами — действию, не строке', async () => {
    const s = sceneOf();

    await s.enter('ask', '2');

    expect(s.world.asked).toEqual(['2']);
  });

  test('отложенный черновик той же цели — без вопроса о продолжении', async () => {
    const s = sceneOf();
    await s.enter('plain');
    await s.press('Спросить');
    await s.enter('start');
    const before = s.count();

    await s.enter('ask', QUESTION);

    expect(s.world.asked).toEqual([QUESTION]);
    expect(s.count()).toBe(before + 1);
    expect(s.conversation.snapshot().draft).toBeUndefined();
  });

  test('основное отключено — причина с видом, действие не вызвано', async () => {
    const s = sceneOf();
    s.world.ask = 'disabled';

    await s.enter('ask', QUESTION);

    expect(s.world.asked).toEqual([]);
    expect(s.count()).toBe(1);
    expect(textOf(lastMessage(s.messenger))).toStartWith('Пока занят');
  });

  test('основное отключено, в чате прежний экран — причина с видом нового, а не под прежним', async () => {
    const s = sceneOf();
    await s.enter('start');
    s.world.ask = 'disabled';

    await s.enter('ask', QUESTION);

    expect(s.count()).toBe(2);
    expect(textOf(lastMessage(s.messenger))).toStartWith(
      'Пока занят\n\nЗадайте вопрос',
    );
  });

  test('снимок экрана без сообщений — в чате его нет: ответ вместе с видом', async () => {
    const before = sceneOf();
    before.messenger.failNext('unavailable');
    await before.enter('plain');
    const s = sceneOf({
      messenger: before.messenger,
      world: before.world,
      snapshot: before.conversation.snapshot(),
    });

    await s.text('7');

    expect(textOf(lastMessage(s.messenger))).toStartWith(
      `${CONVERSATION_TEXTS.noNumber(7)}\n\nЗадайте вопрос`,
    );
  });

  test('отправка отказала заметкой — заметка и вид', async () => {
    const s = sceneOf();
    s.world.lockOnSend = true;

    await s.enter('ask', QUESTION);

    expect(s.world.asked).toEqual([]);
    expect(s.messenger.chat(PEER).map((l) => textOf(l.message))).toEqual([
      'Действие сейчас недоступно.',
      expect.stringContaining('Задайте вопрос'),
    ]);
  });

  test('действие увело на другой экран — одно сообщение', async () => {
    const s = sceneOf();
    s.world.goes = true;

    await s.enter('ask', QUESTION);

    expect(s.screen()).toBe(MENU);
    expect(s.count()).toBe(1);
  });

  test('основное с confirm: вопрос одним сообщением, после перезапуска «Да» исполняет', async () => {
    const s = sceneOf();
    await s.enter('gate', QUESTION);
    const sent = s.count();
    const asked = lastMessage(s.messenger);
    const after = sceneOf({
      messenger: s.messenger,
      world: s.world,
      snapshot: s.conversation.snapshot(),
    });

    await after.press('Да');

    expect(textOf(asked)).toBe(
      `Отправить?\n\nУйдёт наружу.\n\nВопрос: ${QUESTION}`,
    );
    expect(labelsOf(asked)).toEqual(['Да', 'Нет']);
    expect(sent).toBe(1);
    expect(s.world.asked).toEqual([QUESTION]);
  });

  test('шаг потерял мастера, его кнопки мертвы: следующий ответ — вместе с видом', async () => {
    const s = sceneOf();
    await s.enter('plain');
    await s.press('Спросить');
    s.world.ask = 'disabled';
    await s.text(QUESTION);
    const before = s.count();
    expect(textOf(lastMessage(s.messenger))).toBe(
      CONVERSATION_TEXTS.unavailable,
    );

    await s.text('7');

    expect(s.count()).toBe(before + 1);
    expect(textOf(lastMessage(s.messenger))).toStartWith(
      `${CONVERSATION_TEXTS.noNumber(7)}\n\nЗадайте вопрос`,
    );
    expect(labelsOf(lastMessage(s.messenger))).toContain('1');
  });

  test('мастер сброшен до первого шага, вид стоит в чате: следующий ответ — заметкой', async () => {
    const s = sceneOf();
    await s.enter('plain');
    s.world.lockOnSend = true;
    await s.text(QUESTION);
    const before = s.count();

    await s.text('7');

    expect(s.count()).toBe(before + 1);
    expect(textOf(lastMessage(s.messenger))).toBe(
      CONVERSATION_TEXTS.noNumber(7),
    );
  });

  test('текст длиннее MAX_SIGNAL_TEXT — сигнал отвергнут', () => {
    const at = (length: number) =>
      ({
        id: 's',
        peer: PEER,
        sender: 'sender-a',
        kind: 'enter',
        entry: 'ask',
        text: 'x'.repeat(length),
      }) as const;

    expect(Conversation.rejects(at(MAX_SIGNAL_TEXT))).toBeUndefined();
    expect(Conversation.rejects(at(MAX_SIGNAL_TEXT + 1))).toBe('text');
  });
});
