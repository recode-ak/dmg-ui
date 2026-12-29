import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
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
import type { SendOptions } from '../messenger/messenger.types';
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
    pick: { done: ({ input }) => this.ran(`pick:${input.itemId}`) },
  };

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

const BehindUiModuleDef = UiModuleDef.define({
  name: 'behindBoard',
  label: 'Доска',
  description: 'Доска несвежего экрана.',
  screens: [BoardScreenDef],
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
  },
});

const views = AppChatViews.ofSet(BehindSetDef, [
  ChatViews.of(BehindUiModuleDef, [
    ScreenPresenter.of(BoardScreenDef, {
      choices: { pick: 'numbers' },
      render: (view, kit) => kit.message(`Доска: ${view.data?.title}`),
    }),
  ]),
]);

const loaders = (world: World) =>
  AppCodeLoaders.ofSet(BehindSetDef, [
    CodeLoaders.of(BehindUiModuleDef, [
      CodeLoader.screen(BoardScreenDef, async () => new BoardCode(world)),
    ]),
  ]);

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const sceneOf = async (messenger = MemoryMessenger.editing()) => {
  let ids = 0;
  const world: World = { title: 'Старое', calls: [] };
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
  await conversation.receive({ ...head(), kind: 'enter', entry: 'start' });
  return {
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
