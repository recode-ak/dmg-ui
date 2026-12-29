import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorText,
  err,
  ok,
  type Result,
  Trace,
} from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  Availability,
  CodeLoader,
  CodeLoaders,
  ScreenCode,
  ScreenDef,
  type StateOf,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import type { MessageHandle, SendOptions } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';

// Жест и вопрос на несвежем виде: перед действием экран читается; стоящий
// шаг пометка не затирает; заметка перед видом остаётся.

const PEER = 'peer-a';
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
const DENIED = CoreErrors.ACCESS_DENIED.make({
  rule: 'isOwner',
  denyMessage: 'Нет',
});
const {
  behind: BEHIND,
  stale: STALE,
  unknownRef: UNKNOWN,
} = CONVERSATION_TEXTS;
const SAVED = 'Задача принята.';
/** Тело показа доски: название и строка номером. */
const BOARD = (title: string) => `Доска: ${title}\n\n1. Хлеб`;

/** «Сервер» доски: данные вида, отказ чтения и исполненные действия. */
type World = {
  title: string;
  /** Начальное значение поля ввода: в показ вида не идёт. */
  hidden: string;
  /** Отключает действие «Замок». */
  locked: boolean;
  failure?: DomainError;
  /** Чтение ждёт этого: повтор «идёт». */
  gate?: Promise<void>;
  readonly calls: string[];
};

const RowShape = v.object({
  id: v.pipe(v.string(), v.description('Ключ строки')),
  title: v.pipe(v.string(), v.description('Подпись строки')),
});

const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Действия всех видов на одном экране.',
  reads: [],
  data: v.object({
    title: v.pipe(v.string(), v.description('Название')),
    items: v.array(RowShape),
  }),
  state: v.strictObject({
    on: v.pipe(v.boolean(), v.description('Отметка')),
  }),
  actions: {
    done: { label: 'Выполнить', description: 'Действие без полей.' },
    save: { label: 'Сохранить', description: 'Действие с заметкой.' },
    wipe: {
      label: 'Стереть',
      description: 'Действие с подтверждением.',
      confirm: { label: 'Стереть всё?', description: 'Вернуть нельзя.' },
    },
    rename: {
      label: 'Переименовать',
      description: 'Действие с полем.',
      input: v.object({ title: v.pipe(v.string(), v.title('Название')) }),
    },
    move: {
      label: 'Перенести',
      description: 'Действие с полем и подтверждением.',
      input: v.object({ title: v.pipe(v.string(), v.title('Куда')) }),
      confirm: { label: 'Перенести?', description: 'Вернуть нельзя.' },
    },
    lock: { label: 'Замок', description: 'Бывает отключено.' },
    pick: {
      label: 'Взять',
      description: 'Действие строки.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
    },
  },
  primary: 'rename',
  locals: {
    mark: { label: 'Отметить', description: 'Локальное действие.' },
  },
  notes: {
    saved: { label: SAVED, description: 'Принято.' },
  },
});

type Board = typeof BoardScreenDef;

class BoardCode extends ScreenCode<Board> {
  override readonly actions: Partial<ActionSteps<Board>> = {
    done: { done: () => this.ran('done') },
    save: {
      done: () => ({
        to: this.ran('save'),
        note: BoardScreenDef.notes.saved.with(),
      }),
    },
    wipe: { done: () => this.ran('wipe') },
    rename: { done: ({ input }) => this.ran(`rename:${input.title}`) },
    move: { done: ({ input }) => this.ran(`move:${input.title}`) },
    lock: { done: () => this.ran('lock') },
    pick: { done: ({ input }) => this.ran(`pick:${input.itemId}`) },
  };

  override readonly availability = {
    lock: () =>
      this.world.locked
        ? Availability.disabled('Пока занято')
        : Availability.yes(),
  };

  override defaults(name: string) {
    const { hidden } = this.world;
    return name === 'rename' || name === 'move' ? { title: hidden } : {};
  }

  override readonly locals = {
    mark: (state: StateOf<Board>): StateOf<Board> => {
      this.world.calls.push('mark');
      return { on: !state.on };
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override initialState(): StateOf<Board> {
    return { on: false };
  }

  override async load(): Promise<
    Result<v.InferOutput<Board['data']>, DomainError>
  > {
    await this.world.gate;
    const { failure, title } = this.world;
    if (failure !== undefined) return err(failure);
    return ok({ title, items: [{ id: 'm1', title: 'Хлеб' }] });
  }

  private ran(call: string) {
    this.world.calls.push(call);
    return BoardScreenDef.at({});
  }
}

/** Разговор: текст — вопрос основному действию. */
const TalkScreenDef = ScreenDef.define({
  name: 'talk',
  label: 'Разговор',
  description: 'Разговор на несвежем виде.',
  reads: [],
  data: v.object({
    title: v.pipe(v.string(), v.description('Название')),
  }),
  talk: { end: 'stop' },
  primary: 'ask',
  actions: {
    ask: {
      label: 'Спросить',
      description: 'Задаёт вопрос.',
      input: v.object({ question: v.pipe(v.string(), v.title('Вопрос')) }),
    },
    stop: { label: 'Закончить', description: 'Заканчивает разговор.' },
  },
});

class TalkCode extends ScreenCode<typeof TalkScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof TalkScreenDef>> = {
    ask: {
      done: ({ input }) => {
        this.world.calls.push(`ask:${input.question}`);
        return TalkScreenDef.at({});
      },
    },
    stop: {
      done: () => {
        this.world.calls.push('stop');
        return TalkScreenDef.at({});
      },
    },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<{ title: string }, DomainError>> {
    await this.world.gate;
    const { failure, title } = this.world;
    return failure === undefined ? ok({ title }) : err(failure);
  }
}

const BehindUiModuleDef = UiModuleDef.define({
  name: 'behindBoard',
  label: 'Доска',
  description: 'Доска несвежего экрана.',
  screens: [BoardScreenDef, TalkScreenDef],
  stories: [],
});

const BehindSetDef = UiSetDef.define({
  name: 'behindUi',
  label: 'Набор доски',
  description: 'Локальный экран несвежего вида.',
  app: ExampleAppDef,
  modules: [BehindUiModuleDef],
});

const BehindAppDef = UiAppDef.define({
  name: 'behindDialog',
  label: 'Доска',
  description: 'Приложение UI несвежего экрана.',
  set: BehindSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Доска',
      description: 'Доска.',
      address: BoardScreenDef.at({}),
    },
    talk: {
      label: 'Разговор',
      description: 'Разговор.',
      address: TalkScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(BehindSetDef, [
  ChatViews.of(BehindUiModuleDef, [
    ScreenPresenter.of(BoardScreenDef, {
      choices: { pick: 'numbers' },
      render: (view, kit) => kit.message(`Доска: ${view.data?.title}`),
    }),
    ScreenPresenter.of(TalkScreenDef, {
      render: (view, kit) => kit.message(`Разговор: ${view.data?.title}`),
    }),
  ]),
]);

const loaders = (world: World) =>
  AppCodeLoaders.ofSet(BehindSetDef, [
    CodeLoaders.of(BehindUiModuleDef, [
      CodeLoader.screen(BoardScreenDef, async () => new BoardCode(world)),
      CodeLoader.screen(TalkScreenDef, async () => new TalkCode(world)),
    ]),
  ]);

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const sceneOf = async (
  messenger = MemoryMessenger.editing(),
  entry: 'start' | 'talk' = 'start',
) => {
  let ids = 0;
  const world: World = {
    title: 'Старое',
    hidden: '',
    locked: false,
    calls: [],
  };
  const kit = new RuntimeKit(loaders(world));
  const sends: (SendOptions | undefined)[] = [];
  const show = messenger.show.bind(messenger);
  const update = messenger.update.bind(messenger);
  messenger.show = (peer, message, send) => {
    sends.push(send);
    return show(peer, message, send);
  };
  messenger.update = (peer, handle, message, send) => {
    sends.push(send);
    return update(peer, handle, message, send);
  };
  const conversation = new Conversation({
    app: BehindAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => `r-${++ids}`),
    views,
    messenger,
    logger: new MemoryLogger(),
    peer: PEER,
    person: testUuid(1),
    home: 'start',
    requestIds: () => `form-${++ids}`,
    epochs: () => `ep${String(++ids).padStart(3, '0')}`,
  });
  const head = () => ({ id: `s-${++ids}`, peer: PEER, sender: 'sender-a' });
  const shown = () =>
    messenger.journal.filter(
      (item): item is Shown => item.op === 'sent' || item.op === 'edited',
    );
  const withOptions = () => {
    const entry = shown().findLast((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('показа нет');
    return entry.message;
  };
  const refOf = (label: string) => {
    const option = withOptions().options.find((o) => o.label === label);
    if (option === undefined) throw new Error(`нет «${label}»`);
    return option.ref;
  };
  const pressRef = async (ref: string) => {
    await conversation.receive({
      ...head(),
      kind: 'press',
      ref,
      press: `p-${ids}`,
    });
    await conversation.settled();
  };
  const emit = async (eventId: string) => {
    kit.refresh.emit({
      event: 'taskCreated',
      eventId,
      trace: Trace.fromEvent({ eventId, correlationId: eventId }).toJSON(),
    });
    await conversation.settled();
  };
  const exhaust = async () => {
    while (kit.clock.tick()) await conversation.settled();
    await conversation.settled();
  };
  const enter = async (name: 'start' | 'talk' = 'start') => {
    await conversation.receive({ ...head(), kind: 'enter', entry: name });
    await conversation.settled();
  };
  await enter(entry);
  return {
    conversation,
    enter,
    cancel: async () => {
      await conversation.receive({ ...head(), kind: 'cancel' });
      await conversation.settled();
    },
    /** Текст с цитатой вне разговора: только заметка, место остаётся выше неё. */
    aside: async () => {
      await conversation.receive({
        ...head(),
        kind: 'text',
        text: 'к слову',
        replyTo: 'чужое' as MessageHandle,
      });
      await conversation.settled();
    },
    world,
    kit,
    messenger,
    sends,
    refOf,
    pressRef,
    emit,
    exhaust,
    press: (label: string) => pressRef(refOf(label)),
    text: async (text: string) => {
      await conversation.receive({ ...head(), kind: 'text', text });
      await conversation.settled();
    },
    body: () =>
      PlainText.of(shown().at(-1)?.message.text ?? withOptions().text),
    sent: () => shown().length,
    /** Всё показанное и сказанное после отметки `from`. */
    since: (from: number) =>
      shown()
        .slice(from)
        .map((item) => PlainText.of(item.message.text)),
    /** Чтение молчит, сигнал пришёл: вид несвежий. */
    silence: async (eventId = 'e-1') => {
      world.failure = SILENCE;
      await emit(eventId);
    },
    recover: (title = world.title) => {
      world.title = title;
      world.failure = undefined;
    },
  };
};

type Scene = Awaited<ReturnType<typeof sceneOf>>;

/** Каждый жест, исполняющий действие: чем нажать и что должно исполниться. */
const GESTURES: readonly [string, (s: Scene) => () => Promise<void>, string][] =
  [
    [
      'кнопка действия',
      (s) => {
        const ref = s.refOf('Выполнить');
        return () => s.pressRef(ref);
      },
      'done',
    ],
    [
      'локальное действие',
      (s) => {
        const ref = s.refOf('Отметить');
        return () => s.pressRef(ref);
      },
      'mark',
    ],
    ['номер строки текстом', (s) => () => s.text('1'), 'pick:m1'],
  ];

describe('Жест на несвежем виде', () => {
  test.each(GESTURES)(
    '%s: данные другие — не исполняет, «Экран обновился.» и свежий вид',
    async (_name, prepare) => {
      const s = await sceneOf();
      const gesture = prepare(s);
      await s.silence();
      s.recover('Новое');

      await gesture();

      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${STALE}\n\n${BOARD('Новое')}`);
    },
  );

  test.each(GESTURES)(
    '%s: вид тот же — исполняет один раз, хотя ревизия выросла',
    async (_name, prepare, call) => {
      const s = await sceneOf();
      const gesture = prepare(s);
      await s.silence();
      s.recover();

      await gesture();

      expect(s.world.calls).toEqual([call]);
      expect(s.body()).toBe(BOARD('Старое'));
    },
  );

  test.each(GESTURES)(
    '%s: не ответило — исполняет по прежнему виду',
    async (_name, prepare, call) => {
      const s = await sceneOf();
      const gesture = prepare(s);
      await s.silence();

      await gesture();

      expect(s.world.calls).toEqual([call]);
    },
  );

  test('определённый отказ: не исполняет, отказ вместо экрана', async () => {
    const s = await sceneOf();
    const ref = s.refOf('Выполнить');
    await s.silence();
    s.world.failure = DENIED;
    const from = s.sent();

    await s.pressRef(ref);

    expect(s.world.calls).toEqual([]);
    expect(s.since(from).at(-1)).toContain(ErrorText.of(DENIED).summary);
  });

  test('«Да»: данные другие — не исполняет', async () => {
    const s = await sceneOf();
    await s.press('Стереть');
    const yes = s.refOf('Да');
    await s.silence();
    s.recover('Новое');

    await s.pressRef(yes);

    expect(s.world.calls).toEqual([]);
    expect(s.body()).toBe(`${STALE}\n\n${BOARD('Новое')}`);
  });

  test('«Да»: вид тот же — исполняет', async () => {
    const s = await sceneOf();
    await s.press('Стереть');
    const yes = s.refOf('Да');
    await s.silence();
    s.recover();

    await s.pressRef(yes);

    expect(s.world.calls).toEqual(['wipe']);
  });

  test('действие с полями: данные другие — мастер не открыт', async () => {
    const s = await sceneOf();
    await s.silence();
    s.recover('Новое');

    await s.press('Переименовать');

    expect(s.body()).toBe(`${STALE}\n\n${BOARD('Новое')}`);
  });

  test('действие с полями: вид тот же — мастер открыт, ввод исполняется', async () => {
    const s = await sceneOf();
    await s.silence();
    s.recover();

    await s.press('Переименовать');
    expect(s.body()).not.toContain('Доска');
    await s.text('Своё');

    expect(s.world.calls).toEqual(['rename:Своё']);
  });

  test('действие с подтверждением: вид тот же — вопрос стоит после чтения', async () => {
    const s = await sceneOf();
    await s.silence();
    s.recover();

    await s.press('Стереть');
    expect(s.body()).not.toContain('Доска');
    await s.press('Да');

    expect(s.world.calls).toEqual(['wipe']);
  });

  test.each([
    ['Старое', ['done']],
    ['Новое', []],
  ])('жест, пока идёт повтор, ждёт его ответа (%s)', async (title, calls) => {
    const s = await sceneOf();
    const ref = s.refOf('Выполнить');
    await s.silence();
    s.recover(title);
    const gate = Promise.withResolvers<void>();
    s.world.gate = gate.promise;
    s.kit.clock.tick();

    const pressed = s.pressRef(ref);
    await Bun.sleep(0);
    expect(s.world.calls).toEqual([]);
    gate.resolve();
    await pressed;

    expect(s.world.calls).toEqual(calls);
  });

  test('текст основному действию: данные другие — не исполняет', async () => {
    const s = await sceneOf();
    await s.silence();
    s.recover('Новое');

    await s.text('Своё');

    expect(s.world.calls).toEqual([]);
    expect(s.body()).toBe(`${STALE}\n\n${BOARD('Новое')}`);
  });

  test('прежняя кнопка остаётся прежней', async () => {
    const s = await sceneOf();
    const old = s.refOf('Отметить');
    await s.press('Выполнить');
    await s.silence();
    s.recover();

    await s.pressRef(old);

    expect(s.world.calls).toEqual(['done']);
    expect(s.body()).toBe(`${STALE}\n\n${BOARD('Старое')}`);
  });

  test('прежняя кнопка на несвежем виде: не «Экран обновился.», а «кнопка устарела»', async () => {
    const s = await sceneOf();
    const old = s.refOf('Отметить');
    await s.press('Выполнить');
    await s.silence();

    await s.pressRef(old);

    expect(s.world.calls).toEqual(['done']);
    expect(s.body()).toBe(`${UNKNOWN}\n\n${BEHIND}\n\n${BOARD('Старое')}`);
  });
});

describe('Пометка и стоящий вопрос', () => {
  test('вопрос стоит: пометки поверх нет, приходит со следующим показом', async () => {
    const s = await sceneOf();
    await s.press('Стереть');
    const question = s.body();
    const from = s.sent();

    await s.silence();
    await s.exhaust();
    expect(s.since(from)).toEqual([]);
    expect(s.body()).toBe(question);

    await s.press('Нет');
    expect(s.body()).toBe(`${BEHIND}\n\n${BOARD('Старое')}`);
  });

  test('спрошено после пометки, сервис поднялся с прежними данными — вопрос цел, «Да» исполняет', async () => {
    const s = await sceneOf();
    await s.silence();
    await s.exhaust();
    await s.press('Стереть');
    const question = s.body();
    const from = s.sent();
    s.recover();

    await s.emit('e-2');

    expect(s.since(from)).toEqual([]);
    expect(s.body()).toBe(question);
    await s.press('Да');
    expect(s.world.calls).toEqual(['wipe']);
  });

  test('шаг мастера стоит, повторы кончились — пометки нет', async () => {
    const s = await sceneOf();
    await s.press('Переименовать');
    const from = s.sent();

    await s.silence();
    await s.exhaust();

    expect(s.since(from)).toEqual([]);
  });
});

describe('Пометка и прежняя заметка', () => {
  const saved = async () => {
    const s = await sceneOf();
    await s.press('Сохранить');
    expect(s.body()).toBe(`${SAVED}\n\n${BOARD('Старое')}`);
    await s.silence();
    await s.exhaust();
    return s;
  };

  test('порядок: прежняя заметка, пометка, вид', async () => {
    const s = await saved();

    expect(s.body()).toBe(`${SAVED}\n\n${BEHIND}\n\n${BOARD('Старое')}`);
  });

  test('повторный показ пометку не удваивает', async () => {
    const s = await saved();

    await s.emit('e-2');
    await s.exhaust();

    expect(s.body().split(BEHIND)).toHaveLength(2);
  });

  test('свежий вид с прежними данными снимает пометку, заметка остаётся', async () => {
    const s = await saved();
    s.recover();

    await s.emit('e-2');

    expect(s.body()).toBe(`${SAVED}\n\n${BOARD('Старое')}`);
  });
});

describe('Пометка без звука', () => {
  test.each([
    ['правкой', () => MemoryMessenger.editing()],
    ['новым сообщением', () => MemoryMessenger.windowed(() => 0)],
  ])('показ пометки по инициативе — тихий (%s)', async (_name, make) => {
    const s = await sceneOf(make());
    await s.silence();
    const from = s.sends.length;

    await s.exhaust();

    expect(s.sends.slice(from)).toEqual([{ initiative: true, silent: true }]);
  });

  test('свежие данные по инициативе — со звуком', async () => {
    const s = await sceneOf();
    s.world.title = 'Новое';
    const from = s.sends.length;

    await s.emit('e-1');

    expect(s.sends.slice(from)).toEqual([{ initiative: true }]);
  });

  test('жест на несвежем виде — без признаков инициативы', async () => {
    const s = await sceneOf();
    await s.silence();
    const from = s.sends.length;

    await s.press('Отметить');

    expect(s.sends.slice(from).at(-1)).toBeUndefined();
  });
});

describe('Вопрос на несвежем экране-разговоре', () => {
  const talk = () => sceneOf(MemoryMessenger.editing(), 'talk');

  test('данные другие — вопрос уходит на свежем виде', async () => {
    const s = await talk();
    await s.silence();
    s.recover('Новое');

    await s.text('Сколько задач');

    expect(s.world.calls).toEqual(['ask:Сколько задач']);
  });

  test('определённый отказ — вопрос не уходит, отказ вместо экрана', async () => {
    const s = await talk();
    await s.silence();
    s.world.failure = DENIED;
    const from = s.sent();

    await s.text('Сколько задач');

    expect(s.world.calls).toEqual([]);
    expect(s.since(from)).toHaveLength(1);
    expect(s.body()).toStartWith(`${STALE}\n\n`);
    expect(s.body()).toContain(ErrorText.of(DENIED).summary);
  });

  test.each([
    ['данные другие — не заканчивает', 'Новое', []],
    ['данные те же — заканчивает', 'Старое', ['stop']],
  ])('конец разговора сигналом: %s', async (_name, title, calls) => {
    const s = await talk();
    await s.silence();
    s.recover(title);

    await s.cancel();

    expect(s.world.calls).toEqual(calls);
  });
});

describe('Шаг мастера и свежий вид', () => {
  const step = async () => {
    const s = await sceneOf();
    await s.press('Переименовать');
    await s.silence();
    return s;
  };

  test.each([
    [
      'повтором',
      async (s: Scene) => {
        s.recover();
        s.kit.clock.tick();
        await s.conversation.settled();
      },
    ],
    [
      'после конца повторов — событием',
      async (s: Scene) => {
        await s.exhaust();
        s.recover();
        await s.emit('e-2');
      },
    ],
  ])(
    'показ и начальные значения те же (%s) — шаг стоит, ввод исполняется',
    async (_name, answer) => {
      const s = await step();
      const from = s.sent();

      await answer(s);

      expect(s.since(from)).toEqual([]);
      await s.text('Своё');
      expect(s.world.calls).toEqual(['rename:Своё']);
    },
  );

  test('начальное значение поля другое — вид показан', async () => {
    const s = await step();
    const from = s.sent();
    s.world.hidden = 'иное';
    s.recover();

    await s.emit('e-2');

    expect(s.since(from)).toEqual([BOARD('Старое')]);
  });
});

describe('Отправка ввода с несвежего вида', () => {
  const typing = async (action: 'Переименовать' | 'Перенести') => {
    const s = await sceneOf();
    await s.press(action);
    return s;
  };

  test('данные другие — не отправлено, ввод цел', async () => {
    const s = await typing('Переименовать');
    await s.silence();
    s.recover('Новое');

    await s.text('Своё');

    expect(s.world.calls).toEqual([]);
    expect(s.conversation.snapshot().draft).toMatchObject({
      form: { values: { title: 'Своё' } },
    });
  });

  test.each([
    ['отвечает тем же', (s: Scene) => s.recover()],
    ['не отвечает', () => {}],
  ])('чтение %s — отправлено один раз', async (_name, answer) => {
    const s = await typing('Переименовать');
    await s.silence();
    answer(s);

    await s.text('Своё');

    expect(s.world.calls).toEqual(['rename:Своё']);
    expect(s.conversation.snapshot().draft).toBeUndefined();
  });

  test.each([
    ['показ другой', (s: Scene) => s.recover('Новое'), []],
    [
      'другое начальное значение поля',
      (s: Scene) => {
        s.world.hidden = 'иное';
        s.recover();
      },
      [],
    ],
    ['всё прежнее', (s: Scene) => s.recover(), ['move:Туда']],
  ])('«Да» после полей: %s', async (_name, answer, calls) => {
    const s = await typing('Перенести');
    await s.text('Туда');
    const yes = s.refOf('Да');
    await s.silence();
    answer(s);

    await s.pressRef(yes);

    expect(s.world.calls).toEqual(calls);
  });

  test('«Да» после полей, показ другой — конфликт, ввод цел', async () => {
    const s = await typing('Перенести');
    await s.text('Туда');
    const yes = s.refOf('Да');
    await s.silence();
    s.recover('Новое');
    const from = s.sent();

    await s.pressRef(yes);

    expect(s.since(from).join()).not.toContain(STALE);
    expect(s.conversation.snapshot().draft).toMatchObject({
      form: { values: { title: 'Туда' } },
    });
  });
});

describe('Не жест действия и чужой жест', () => {
  test('«Нет» на несвежем виде — свежий вид без «Экран обновился.»', async () => {
    const s = await sceneOf();
    await s.press('Стереть');
    const no = s.refOf('Нет');
    await s.silence();
    s.recover('Новое');

    await s.pressRef(no);

    expect(s.body()).toBe(BOARD('Новое'));
  });

  test('кнопка прежнего экрана нынешний не догоняет', async () => {
    const s = await sceneOf();
    const old = s.refOf('Выполнить');
    await s.enter();
    await s.silence();
    s.recover('Новое');
    const from = s.sent();

    await s.pressRef(old);

    expect(s.world.calls).toEqual([]);
    expect(s.since(from)).toEqual([]);
  });

  test('кнопка строки — жест: данные другие — не исполняет', async () => {
    const s = await sceneOf();
    const row = s.conversation
      .snapshot()
      .refs.find((entry) => entry.kind === 'row');
    if (row === undefined) throw new Error('ссылки строки нет');
    await s.silence();
    s.recover('Новое');

    await s.pressRef(row.ref);

    expect(s.world.calls).toEqual([]);
    expect(s.body()).toBe(`${STALE}\n\n${BOARD('Новое')}`);
  });

  test('реакция без показа оставляет прежние кнопки живыми', async () => {
    const s = await sceneOf();
    s.world.locked = true;
    await s.emit('e-0');
    const done = s.refOf('Выполнить');
    const lock = s.refOf('🚫 Замок');
    await s.silence();
    s.recover();

    await s.pressRef(lock);
    await s.pressRef(done);

    expect(s.world.calls).toEqual(['done']);
  });

  test('пометка снята свежим видом — следующее молчание называет её снова', async () => {
    const s = await sceneOf();
    await s.silence();
    await s.exhaust();
    s.recover('Новое');
    await s.emit('e-2');
    const from = s.sent();

    await s.silence('e-3');
    await s.exhaust();

    expect(s.since(from)).toEqual([`${BEHIND}\n\n${BOARD('Новое')}`]);
  });
});

describe('Сигнал во время догоняющего чтения', () => {
  test.each([
    ['тот же ответ', false],
    ['чтение по нему молчит', true],
  ])('данные те же (%s) — нажатие исполняется', async (_name, silent) => {
    const s = await sceneOf();
    const ref = s.refOf('Выполнить');
    await s.silence();
    s.recover();
    const gate = Promise.withResolvers<void>();
    s.world.gate = gate.promise;

    const pressed = s.pressRef(ref);
    await Bun.sleep(0);
    s.kit.refresh.emit({
      event: 'taskCreated',
      eventId: 'e-2',
      trace: Trace.fromEvent({
        eventId: 'e-2',
        correlationId: 'e-2',
      }).toJSON(),
    });
    if (silent) {
      // Первое чтение ответило, следующее — нет.
      s.world.gate = gate.promise.then(() => {
        queueMicrotask(() => {
          s.world.failure = SILENCE;
        });
      });
    }
    gate.resolve();
    await pressed;

    expect(s.world.calls).toEqual(['done']);
  });
});

describe('Отключённая кнопка на несвежем виде', () => {
  const locked = async () => {
    const s = await sceneOf();
    s.world.locked = true;
    await s.emit('e-0');
    const ref = s.refOf('🚫 Замок');
    await s.silence();
    return { s, ref };
  };

  test('за это время стала доступна — не прежняя причина, а свежий вид', async () => {
    const { s, ref } = await locked();
    s.world.locked = false;
    s.recover();

    await s.pressRef(ref);

    expect(s.body()).toBe(`${STALE}\n\n${BOARD('Старое')}`);
  });
});

describe('Что не переносится в показ по инициативе', () => {
  test('новым сообщением — без прежней заметки', async () => {
    const s = await sceneOf();
    await s.press('Сохранить');
    await s.aside();
    await s.silence();

    await s.exhaust();

    expect(s.body()).toBe(`${BEHIND}\n\n${BOARD('Старое')}`);
  });

  test('«Эта кнопка устарела.» после свежего вида не остаётся', async () => {
    const s = await sceneOf();
    const old = s.refOf('Отметить');
    await s.press('Выполнить');
    await s.silence();
    await s.pressRef(old);
    s.recover();

    await s.emit('e-2');

    expect(s.body()).toBe(BOARD('Старое'));
  });
});

describe('Чужой вопрос подтверждения', () => {
  test('вопрос прежнего экрана пометку нового не держит', async () => {
    const s = await sceneOf();
    await s.press('Стереть');
    const { show, update } = s.messenger;
    const lost = async () => err({ reason: 'unavailable' as const });
    s.messenger.show = lost;
    s.messenger.update = lost;
    await s.enter();
    s.messenger.show = show;
    s.messenger.update = update;
    const from = s.sent();

    await s.silence();
    await s.exhaust();

    expect(s.since(from).at(-1)).toContain(BEHIND);
  });
});

describe('Жест без черновика сверяет только показ', () => {
  test.each(['Выполнить', 'Переименовать'] as const)(
    'скрытое значение поля другое — «%s» не теряется',
    async (label) => {
      const s = await sceneOf();
      const ref = s.refOf(label);
      await s.silence();
      s.world.hidden = 'иное';
      s.recover();

      await s.pressRef(ref);

      expect(s.body()).not.toContain(STALE);
      expect(s.world.calls).toEqual(label === 'Выполнить' ? ['done'] : []);
    },
  );

  test('значение, разное при каждом чтении, — кнопка исполняется', async () => {
    const s = await sceneOf();
    let reads = 0;
    Object.defineProperty(s.world, 'hidden', { get: () => `${++reads}` });
    await s.emit('e-0');
    const ref = s.refOf('Выполнить');
    await s.silence();
    s.recover();

    await s.pressRef(ref);

    expect(s.world.calls).toEqual(['done']);
  });

  test('ввод, начатый нажатием, — со свежими значениями, и они же сверяются при отправке', async () => {
    const s = await sceneOf();
    const ref = s.refOf('Переименовать');
    await s.silence();
    s.world.hidden = 'свежее';
    s.recover();

    await s.pressRef(ref);
    expect(s.body()).toContain('свежее');

    await s.silence('e-2');
    s.recover();
    await s.text('Своё');

    expect(s.world.calls).toEqual(['rename:Своё']);
  });
});

describe('«Экран обновился.» — только в ответ на нажатие', () => {
  test('пометка по инициативе после него — без этой строки и без «кнопка устарела»', async () => {
    const s = await sceneOf();
    const ref = s.refOf('Выполнить');
    await s.silence();
    s.recover('Новое');
    await s.pressRef(ref);
    expect(s.body()).toBe(`${STALE}\n\n${BOARD('Новое')}`);
    const from = s.sent();

    await s.silence('e-2');
    await s.exhaust();

    expect(s.since(from)).toEqual([`${BEHIND}\n\n${BOARD('Новое')}`]);
  });
});

describe('Шаг мастера и удачный повтор — признаки', () => {
  test('следующее обычное событие снова показывает вид поверх шага', async () => {
    const s = await sceneOf();
    await s.press('Переименовать');
    await s.silence();
    s.recover();
    s.kit.clock.tick();
    await s.conversation.settled();
    const from = s.sent();

    await s.emit('e-2');

    expect(s.since(from)).toEqual([BOARD('Старое')]);
  });

  test('шаг открыт с вида с пометкой — удачное чтение его не затирает', async () => {
    const s = await sceneOf();
    await s.silence();
    await s.exhaust();
    await s.press('Переименовать');
    const from = s.sent();
    s.recover();

    await s.emit('e-2');

    expect(s.since(from)).toEqual([]);
    await s.text('Своё');
    expect(s.world.calls).toEqual(['rename:Своё']);
  });
});

test('черновик под видом с пометкой: удачное чтение снимает её и переводит черновик', async () => {
  const s = await sceneOf();
  const old = s.refOf('Выполнить');
  // Данные сменились — прежняя кнопка устарела.
  s.world.locked = true;
  await s.emit('e-0');
  await s.silence();
  await s.exhaust();
  await s.press('Переименовать');
  // Вид поверх шага: пометка стоит, ввод жив.
  await s.pressRef(old);
  const from = s.sent();
  s.recover();

  await s.emit('e-2');

  expect(s.since(from)).toEqual([BOARD('Старое')]);
  await s.text('Своё');
  expect(s.world.calls).toEqual(['rename:Своё']);
});
