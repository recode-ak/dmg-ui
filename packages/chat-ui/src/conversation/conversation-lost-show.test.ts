import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  ok,
  type Result,
  Trace,
} from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { CompleteTaskUcDef, ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type AnyScreenDef,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  FORM_TEXTS,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import { EDITING_CAPABILITIES } from '../../testing/messengers/memory-messenger.const';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import type { Delivery } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type {
  ConversationSignal,
  ConversationSnapshot,
} from './conversation.types';
import { ConversationLog } from './conversation-log';
import { ConversationOutput } from './conversation-output';
import type { ConversationReplies } from './conversation-replies';

// Показ не дошёл: прежняя кнопка, номер строки, «Назад»-дело, конец разговора
// и ответ на вопрос сначала присылают нынешний вид или шаг, а дела не
// исполняют. Перед нажатием прежней кнопки тест смотрит, что она жива в чате.

const PEER = 'peer-a';
const {
  stale: STALE,
  unknownRef: UNKNOWN,
  noTextBare: NO_TEXT,
} = CONVERSATION_TEXTS;
const MARK = 'не выполнен';
const VIEW = `Урок: ${MARK}`;
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
/** Слова исхода выхода шага: заголовок и описание. */
const PASSED = 'Готово\n\nШаг пройден.';
/** Отметка впритык: строка исхода над ней уже не помещается. */
const LONG = 'м'.repeat(EDITING_CAPABILITIES.textWithOptions.max - 8);

type World = {
  /** Что делает тест, когда узел просит сохранить снимок перед делом. */
  begun?: (snapshot: ConversationSnapshot) => void;
  mark: string;
  items: readonly string[];
  /** Дела «Назад» — переходы без UC. */
  previous: number;
  /** Чтение шага отвечает этим вместо данных. */
  failure?: DomainError;
};

const HallScreenDef = ScreenDef.define({
  name: 'hall',
  label: 'Список',
  description: 'Список уроков.',
  reads: [],
  data: v.object({ title: v.pipe(v.string(), v.description('Название')) }),
  actions: {
    go: {
      label: 'К уроку',
      description: 'Переход.',
      to: (): readonly AnyScreenDef[] => [LessonScreenDef],
    },
  },
});

const LessonScreenDef = ScreenDef.define({
  name: 'lesson',
  label: 'Урок',
  description: 'Шаг урока.',
  reads: [],
  data: v.object({ mark: v.pipe(v.string(), v.description('Отметка')) }),
  primary: 'remark',
  actions: {
    done: { label: 'Выполнено', description: 'Дело.', uc: CompleteTaskUcDef },
    leave: {
      label: 'К списку',
      description: 'Дело с переходом.',
      uc: CompleteTaskUcDef,
      to: () => [HallScreenDef],
    },
    remark: {
      label: 'Заметка',
      description: 'Дело с полями.',
      uc: CompleteTaskUcDef,
      input: v.object({
        text: v.pipe(v.string(), v.title('Текст')),
        tag: v.pipe(v.string(), v.title('Метка')),
      }),
    },
    announce: {
      label: 'Объявить',
      description: 'Дело с полями и вопросом.',
      uc: CompleteTaskUcDef,
      input: v.object({ text: v.pipe(v.string(), v.title('Текст')) }),
      confirm: { label: 'Объявить всем?', description: 'Уйдёт всем.' },
    },
  },
});

/** Экран-разговор: текст — вопрос, рядом кнопка дела. */
const ChatScreenDef = ScreenDef.define({
  name: 'chat',
  label: 'Разговор',
  description: 'Вопросы и отметка.',
  reads: [],
  data: v.object({ mark: v.pipe(v.string(), v.description('Отметка')) }),
  talk: { end: 'stop' },
  primary: 'ask',
  actions: {
    ask: {
      label: 'Спросить',
      description: 'Вопрос.',
      uc: CompleteTaskUcDef,
      input: v.object({ question: v.pipe(v.string(), v.title('Вопрос')) }),
    },
    mark: { label: 'Отметить', description: 'Дело.', uc: CompleteTaskUcDef },
    stop: {
      label: 'Закончить',
      description: 'Конец разговора.',
      to: () => [HallScreenDef],
    },
    close: {
      label: 'Завершить разговор',
      description: 'Дело с выходом.',
      uc: CompleteTaskUcDef,
    },
  },
  exits: { closed: { label: 'Закрыто', description: 'Закрыт.' } },
});

/** Экран с действием вместо «Назад». */
const StepScreenDef = ScreenDef.define({
  name: 'step',
  label: 'Шаг',
  description: 'Шаг с возвратом делом.',
  reads: [],
  data: v.object({ mark: v.pipe(v.string(), v.description('Отметка')) }),
  exits: { finished: { label: 'Готово', description: 'Шаг пройден.' } },
  actions: {
    finish: {
      label: 'Завершить',
      description: 'Выход.',
      uc: CompleteTaskUcDef,
    },
    previous: {
      label: 'К прошлому',
      description: 'Возврат делом.',
      back: true,
    },
  },
});

/** Экран, где набранный текст — сразу дело: основное действие из одного поля. */
const NoteScreenDef = ScreenDef.define({
  name: 'note',
  label: 'Записки',
  description: 'Записки текстом.',
  reads: [],
  data: v.object({ mark: v.pipe(v.string(), v.description('Отметка')) }),
  primary: 'add',
  notes: {
    added: { label: 'Добавлено.', description: 'Принято.' },
    removed: { label: 'Удалено.', description: 'Убрано.' },
  },
  actions: {
    add: {
      label: 'Добавить',
      description: 'Дело с полем.',
      uc: CompleteTaskUcDef,
      input: v.object({ text: v.pipe(v.string(), v.title('Текст')) }),
    },
    remove: {
      label: 'Удалить',
      description: 'Дело с вопросом.',
      uc: CompleteTaskUcDef,
      confirm: { label: 'Удалить всё?', description: 'Не вернуть.' },
    },
    previous: {
      label: 'К прошлому',
      description: 'Возврат делом.',
      back: true,
    },
  },
});

class NoteCode extends ScreenCode<typeof NoteScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof NoteScreenDef>> = {
    add: {
      command: () => taskOf('c1'),
      done: () => ({
        to: NoteScreenDef.at({}),
        note: NoteScreenDef.notes.added.with(),
      }),
    },
    remove: {
      command: () => taskOf('c2'),
      done: () => ({
        to: NoteScreenDef.at({}),
        note: NoteScreenDef.notes.removed.with(),
      }),
    },
    previous: { done: () => NoteScreenDef.at({}) },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load(): Promise<Result<{ mark: string }, DomainError>> {
    const { failure, mark } = this.world;
    return failure === undefined ? ok({ mark }) : err(failure);
  }
}

/** Экран со строками-делами, строки выбираются номером. */
const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Строки с делом.',
  reads: [],
  primary: 'jot',
  data: v.object({
    items: v.array(
      v.object({
        id: v.pipe(v.string(), v.description('Ключ')),
        title: v.pipe(v.string(), v.description('Подпись')),
      }),
    ),
  }),
  actions: {
    tick: {
      label: 'Отметить строку',
      description: 'Дело строки.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
      uc: CompleteTaskUcDef,
    },
    reload: { label: 'Обновить', description: 'Чтение заново.' },
    jot: {
      label: 'Записать',
      description: 'Дело с полем.',
      uc: CompleteTaskUcDef,
      input: v.object({ text: v.pipe(v.string(), v.title('Текст')) }),
    },
  },
});

const taskOf = (digit: string) => ({
  taskId: `00000000-0000-4000-8000-0000000000${digit}`,
});

class ChatCode extends ScreenCode<typeof ChatScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof ChatScreenDef>> = {
    ask: { command: () => taskOf('b1'), done: () => ChatScreenDef.at({}) },
    mark: { command: () => taskOf('b2'), done: () => ChatScreenDef.at({}) },
    stop: { done: () => HallScreenDef.at({}) },
    close: {
      command: () => taskOf('b7'),
      done: () => ({ exit: 'closed' as const }),
    },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load() {
    return ok({ mark: this.world.mark });
  }
}

class StepCode extends ScreenCode<typeof StepScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof StepScreenDef>> = {
    finish: {
      command: () => taskOf('b4'),
      done: () => ({ exit: 'finished' as const }),
    },
    previous: {
      done: () => {
        this.world.previous += 1;
        return StepScreenDef.at({});
      },
    },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load(): Promise<Result<{ mark: string }, DomainError>> {
    const { failure, mark } = this.world;
    return failure === undefined ? ok({ mark }) : err(failure);
  }
}

class HallCode extends ScreenCode<typeof HallScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof HallScreenDef>> = {
    go: { done: () => LessonScreenDef.at({}) },
  };
  override async load() {
    return ok({ title: 'Список' });
  }
}

class LessonCode extends ScreenCode<typeof LessonScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof LessonScreenDef>> = {
    done: { command: () => taskOf('a1'), done: () => LessonScreenDef.at({}) },
    leave: { command: () => taskOf('a4'), done: () => HallScreenDef.at({}) },
    remark: { command: () => taskOf('a3'), done: () => LessonScreenDef.at({}) },
    announce: {
      command: () => taskOf('a5'),
      done: () => LessonScreenDef.at({}),
    },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load() {
    return ok({ mark: this.world.mark });
  }
}

class BoardCode extends ScreenCode<typeof BoardScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof BoardScreenDef>> = {
    tick: { command: () => taskOf('b5'), done: () => BoardScreenDef.at({}) },
    reload: { done: () => BoardScreenDef.at({}) },
    jot: { command: () => taskOf('b8'), done: () => BoardScreenDef.at({}) },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load() {
    return ok({
      items: this.world.items.map((title) => ({ id: title, title })),
    });
  }
}

const LessonModuleDef = UiModuleDef.define({
  name: 'lostLesson',
  label: 'Урок',
  description: 'Урок с потерянным показом.',
  screens: [
    LessonScreenDef,
    HallScreenDef,
    ChatScreenDef,
    StepScreenDef,
    BoardScreenDef,
    NoteScreenDef,
  ],
  stories: [],
});
const SetDef = UiSetDef.define({
  name: 'lostUi',
  label: 'Набор урока',
  description: 'Урок.',
  app: ExampleAppDef,
  modules: [LessonModuleDef],
});
const entryOf = <A>(label: string, address: A) => ({
  label,
  description: label,
  address,
});
const AppDef = UiAppDef.define({
  name: 'lostDialog',
  label: 'Урок',
  description: 'Приложение урока.',
  set: SetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: entryOf('Урок', LessonScreenDef.at({})),
    hall: entryOf('Список', HallScreenDef.at({})),
    chat: entryOf('Разговор', ChatScreenDef.at({})),
    step: entryOf('Шаг', StepScreenDef.at({})),
    board: entryOf('Доска', BoardScreenDef.at({})),
    note: entryOf('Записки', NoteScreenDef.at({})),
    say: { ...entryOf('Сказать', NoteScreenDef.at({})), text: true },
  },
});

const lessonText = (mark: string | undefined) => `Урок: ${mark ?? ''}`;

const views = AppChatViews.ofSet(SetDef, [
  ChatViews.of(LessonModuleDef, [
    ScreenPresenter.for(LessonScreenDef, ({ data }) => lessonText(data?.mark)),
    ScreenPresenter.for(HallScreenDef, () => 'Список'),
    ScreenPresenter.for(ChatScreenDef, ({ data }) => lessonText(data?.mark)),
    ScreenPresenter.for(StepScreenDef, ({ data }) => lessonText(data?.mark)),
    ScreenPresenter.for(NoteScreenDef, ({ data }) => lessonText(data?.mark)),
    ScreenPresenter.of(BoardScreenDef, {
      choices: { tick: 'numbers' },
      render: (view, kit) =>
        kit.message(
          `Доска: ${(view.data?.items ?? []).map((i) => i.title).join(', ')}`,
        ),
    }),
  ]),
]);

type Home = 'start' | 'hall' | 'chat' | 'step' | 'board' | 'note';
type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Эпохи ссылок не повторяются и после «перезапуска». */
let epochs = 0;

const sceneOf = (
  home: Home = 'start',
  world: World = { mark: MARK, items: ['Хлеб', 'Молоко'], previous: 0 },
  messenger = MemoryMessenger.editing(),
  snapshot?: ConversationSnapshot,
) => {
  // Номера сигналов и форм после подъёма не повторяют прежние.
  let ids = messenger.journal.length * 100;
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(SetDef, [
      CodeLoaders.of(LessonModuleDef, [
        CodeLoader.screen(LessonScreenDef, async () => new LessonCode(world)),
        CodeLoader.screen(HallScreenDef, async () => new HallCode()),
        CodeLoader.screen(ChatScreenDef, async () => new ChatCode(world)),
        CodeLoader.screen(StepScreenDef, async () => new StepCode(world)),
        CodeLoader.screen(BoardScreenDef, async () => new BoardCode(world)),
        CodeLoader.screen(NoteScreenDef, async () => new NoteCode(world)),
      ]),
    ]),
  );
  kit.ucs.answer(CompleteTaskUcDef, ok({}));
  const conversation: Conversation = new Conversation(
    {
      app: AppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => `r-${++ids}`),
      views,
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: testUuid(1),
      home,
      requestIds: () => `form-${++ids}`,
      begun: async () => world.begun?.(conversation.snapshot()),
      epochs: () => `e${String(++epochs).padStart(4, '0')}`,
    },
    snapshot,
  );
  const head = () => ({ id: `s-${++ids}`, peer: PEER, sender: 'sender-a' });
  const shown = () =>
    messenger.journal.filter(
      (item): item is Shown => item.op === 'sent' || item.op === 'edited',
    );
  const last = () => {
    const entry = shown().findLast((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('показа нет');
    return entry.message;
  };
  const refOf = (label: string) => {
    const option = last().options.find((o) => o.label === label);
    if (option === undefined) throw new Error(`нет «${label}»`);
    return option.ref;
  };
  const signal = async (body: object) => {
    await conversation.receive({
      ...head(),
      ...body,
    } as ConversationSignal);
    await conversation.settled();
  };
  const pressRef = (ref: string) =>
    signal({ kind: 'press', ref, press: `p-${ids}` });
  /** Кнопки, которые человек видит. */
  const alive = () =>
    messenger
      .chat(PEER)
      .flatMap((line) => (line.retired ? [] : line.message.options));
  return {
    home,
    world,
    kit,
    messenger,
    conversation,
    signal,
    pressRef,
    refOf,
    alive,
    press: (label: string) => pressRef(refOf(label)),
    enter: () => signal({ kind: 'enter', entry: home }),
    /** Событие по чтению экрана, с повторами ядра до конца. */
    emit: async (eventId: string) => {
      kit.refresh.emit({
        event: 'taskCreated',
        eventId,
        trace: Trace.fromEvent({ eventId, correlationId: eventId }).toJSON(),
      });
      await conversation.settled();
      while (kit.clock.tick()) await conversation.settled();
      await conversation.settled();
    },
    text: (text: string) => signal({ kind: 'text', text }),
    /** Нажать кнопку, которую человек видит: в чате её нет — тест падает. */
    pressAlive: async (ref: string) => {
      expect(alive().map((o) => o.ref)).toContain(ref);
      await pressRef(ref);
    },
    runs: () => kit.ucs.calls.length,
    /** Сколько раз звали дело задачи с таким хвостом. */
    deeds: (digit: string) =>
      kit.ucs.calls.filter((call) =>
        JSON.stringify(call).includes(`0000000000${digit}`),
      ).length,
    body: () => PlainText.of(shown().at(-1)?.message.text ?? []),
    mark: () => messenger.journal.length,
    /** Ответы на нажатия текстом и тексты сообщений после отметки `from`. */
    said: (from: number) =>
      messenger.journal.slice(from).flatMap((item) => {
        if (item.op === 'answered')
          return item.text === undefined ? [] : [item.text];
        if (item.op !== 'sent' && item.op !== 'edited') return [];
        return [PlainText.of(item.message.text)];
      }),
  };
};

type Scene = ReturnType<typeof sceneOf>;

const lost = async (): Promise<Delivery<never>> => ({
  ok: false,
  error: { reason: 'unavailable' },
});

/**
 * Пока идёт `run`, ни один показ места не доходит; снятие кнопок проходит, а с
 * `all` — тоже нет.
 */
const dark = async (s: Scene, run: () => Promise<unknown>, all = false) => {
  const { messenger } = s;
  const { show, update, retire } = messenger;
  messenger.show = lost;
  messenger.update = lost;
  if (all) messenger.retire = lost;
  await run();
  Object.assign(messenger, { show, update, retire });
};

/** Показы доходят, а порт отвечает отказом: ответ не успел в срок. */
const lied = async (s: Scene, run: () => Promise<unknown>) => {
  const { messenger } = s;
  const { show, update } = messenger;
  messenger.show = async (...args) => {
    await show.apply(messenger, args);
    return lost();
  };
  messenger.update = async (...args) => {
    await update.apply(messenger, args);
    return lost();
  };
  await run();
  Object.assign(messenger, { show, update });
};

/** Доходит одно новое сообщение, дальше отказ. */
const oneShow = async (s: Scene, run: () => Promise<unknown>) => {
  const { messenger } = s;
  const { show } = messenger;
  let left = 1;
  messenger.show = (...args) =>
    left-- > 0 ? show.apply(messenger, args) : lost();
  await run();
  messenger.show = show;
};

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Беседа поднята из своего снимка: тот же чат и мир. */
const restarted = (s: Scene) =>
  sceneOf(s.home, s.world, s.messenger, json(s.conversation.snapshot()));

/**
 * Выгрузка беседы из памяти, как её делают `Conversations`: снимок записан,
 * беседа закрыта, следующий сигнал поднимает новую.
 */
const evicted = async (s: Scene) => {
  await s.conversation.settled();
  const snapshot = json(s.conversation.snapshot());
  s.conversation.close();
  return sceneOf(s.home, s.world, s.messenger, snapshot);
};

/** Открыт `home`, дело кнопки `label` прошло, новый экран не дошёл. */
const unseen = async (home: Home, label: string, all = false) => {
  const s = sceneOf(home);
  await s.enter();
  const ref = s.refOf(label);
  await dark(s, () => s.pressAlive(ref), all);
  return { s, ref };
};

describe('Conversation — показ не дошёл: разом вопрос и прежняя кнопка', () => {
  test.each([
    ['одно нажатие', 1],
    ['два нажатия', 2],
  ])('%s: дело одно, вопрос отвечен', async (_, times) => {
    const { s, ref } = await unseen('chat', 'Отметить');
    expect(s.alive().map((o) => o.ref)).toContain(ref);

    await Promise.all([
      s.text('что дальше?'),
      ...Array.from({ length: times }, () => s.pressRef(ref)),
    ]);

    expect(s.deeds('b2')).toBe(1);
    expect(s.deeds('b1')).toBe(1);
  });

  test('порт бросил на показе: затем +1 только вопрос', async () => {
    const s = sceneOf('chat');
    await s.enter();
    const ref = s.refOf('Отметить');
    const { show, update } = s.messenger;
    const thrown = async (): Promise<never> => {
      throw new Error('порт бросил');
    };
    s.messenger.show = thrown;
    s.messenger.update = thrown;
    await expect(s.pressAlive(ref)).rejects.toThrow('порт бросил');
    Object.assign(s.messenger, { show, update });
    expect(s.alive().map((o) => o.ref)).toContain(ref);
    const before = s.runs();

    await Promise.all([s.text('что?'), s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(before + 1);
    expect(s.deeds('b2')).toBe(1);
  });

  test('не дошёл дважды подряд: затем +1 только вопрос', async () => {
    const { s, ref } = await unseen('chat', 'Отметить', true);
    await dark(s, () => s.pressAlive(ref), true);
    expect(s.alive().map((o) => o.ref)).toContain(ref);

    await Promise.all([s.text('что?'), s.pressRef(ref), s.pressRef(ref)]);

    expect(s.deeds('b2')).toBe(1);
    expect(s.deeds('b1')).toBe(1);
  });
});

describe('Conversation — прежняя кнопка после недошедшего показа', () => {
  test.each([
    ['переход', 'start', 'К списку', 'Список'],
    ['выход', 'step', 'Завершить', `${PASSED}\n\n${VIEW}`],
    ['выход разговора', 'chat', 'Завершить разговор', VIEW],
    ['переоткрытие', 'start', 'Выполнено', VIEW],
  ] as const)(
    '%s: присылает нынешний вид, дела нет',
    async (_, home, label, view) => {
      const { s, ref } = await unseen(home, label);

      await s.pressAlive(ref);

      expect(s.runs()).toBe(1);
      expect(s.body()).toEndWith(view);
      expect(s.alive().map((o) => o.ref)).not.toContain(ref);
    },
  );

  test('слова, которые не дошли, стоят над видом', async () => {
    const { s, ref } = await unseen('step', 'Завершить');

    await s.pressAlive(ref);

    expect(s.body()).toBe(`${PASSED}\n\n${VIEW}`);
  });

  test('слов не было — «Экран обновился.»', async () => {
    const { s, ref } = await unseen('start', 'К списку');

    await s.pressAlive(ref);

    expect(s.body()).toBe(`${STALE}\n\nСписок`);
  });

  test('не дошло дважды: третье нажатие присылает', async () => {
    const { s, ref } = await unseen('step', 'Завершить');
    await dark(s, () => s.pressAlive(ref));

    await s.pressAlive(ref);

    expect(s.body()).toBe(`${PASSED}\n\n${VIEW}`);
    expect(s.runs()).toBe(1);
  });
});

describe('Conversation — кнопок в чате не осталось', () => {
  test.each([
    ['текст', { kind: 'text', text: 'где ты?' }],
    ['/start', { kind: 'enter', entry: 'step' }],
  ] as const)('%s приносит нынешний вид', async (_, body) => {
    const s = sceneOf('step');
    await s.enter();
    const ref = s.refOf('Завершить');
    // Человек написал: следующий показ пойдёт новым сообщением.
    await s.text('минутку');
    await dark(s, () => s.pressAlive(ref));
    expect(s.alive().map((o) => o.ref)).not.toContain(ref);

    await s.signal(body);

    expect(s.runs()).toBe(1);
    expect(s.alive().length).toBeGreaterThan(0);
  });
});

describe('Conversation — дошла только часть, показ новыми', () => {
  const partial = async (twice: boolean) => {
    const s = sceneOf('step', { mark: LONG, items: [], previous: 0 });
    await s.enter();
    const ref = s.refOf('Завершить');
    await oneShow(s, () => s.pressAlive(ref));
    if (twice) await oneShow(s, () => s.signal({ kind: 'back' }));
    return s;
  };

  test.each([
    ['текст', { kind: 'text', text: 'где ты?' }, NO_TEXT],
    ['/start', { kind: 'enter', entry: 'step' }, undefined],
    ['«Назад»-дело', { kind: 'back' }, PASSED],
  ])(
    '%s возвращает экран с кнопками и дела не зовёт',
    async (_, body, words) => {
      for (const twice of [false, true]) {
        const s = await partial(twice);
        expect(s.alive()).toEqual([]);
        expect(s.conversation.snapshot().screen?.missed).toBe(true);
        const from = s.mark();

        await s.signal(body);

        expect(s.alive().map((o) => o.label)).toContain('Завершить');
        expect(s.runs()).toBe(1);
        expect(s.world.previous).toBe(0);
        if (words !== undefined) {
          expect(s.said(from).join('\n')).toContain(words);
        }
        expect(s.conversation.snapshot().screen?.missed).toBeUndefined();
      }
    },
  );
});

describe('Conversation — дошла только часть правкой', () => {
  test('прежняя кнопка присылает экран', async () => {
    const s = sceneOf('step', { mark: LONG, items: [], previous: 0 });
    await s.enter();
    // Выход дважды: слова и вид — два сообщения, второй раз правкой обоих.
    await s.press('Завершить');
    const ref = s.refOf('Завершить');
    const { update } = s.messenger;
    let calls = 0;
    s.messenger.update = (...args) =>
      ++calls > 1 ? lost() : update.apply(s.messenger, args);
    await s.pressAlive(ref);
    s.messenger.update = update;
    expect(calls).toBe(2);
    const from = s.mark();

    await s.pressAlive(ref);

    expect(s.runs()).toBe(2);
    expect(s.alive().map((o) => o.ref)).not.toContain(ref);
    expect(s.said(from).join('\n')).toContain(PASSED);
  });
});

describe('Conversation — перезапуск после недоставки', () => {
  test('дошла часть: текст приносит вид', async () => {
    const s = sceneOf('step', { mark: LONG, items: [], previous: 0 });
    await s.enter();
    const ref = s.refOf('Завершить');
    await oneShow(s, () => s.pressAlive(ref));
    const next = restarted(s);
    const from = next.mark();

    await next.text('где ты?');

    expect(next.said(from).join('\n')).toContain(NO_TEXT);
    expect(next.alive().map((o) => o.label)).toContain('Завершить');
  });

  test('не дошло ничего, кнопки сняты: текст приносит вид', async () => {
    const s = sceneOf('step');
    await s.enter();
    const ref = s.refOf('Завершить');
    await s.text('минутку');
    await dark(s, () => s.pressAlive(ref));
    expect(s.alive()).toEqual([]);
    const next = restarted(s);
    const from = next.mark();

    await next.text('где ты?');

    expect(next.said(from).join('\n')).toContain(NO_TEXT);
    expect(next.alive().map((o) => o.label)).toContain('Завершить');
  });

  test('прежняя кнопка — вид, дела нет, после показа ключа нет', async () => {
    const { s, ref } = await unseen('start', 'К списку');
    const next = restarted(s);
    expect(next.conversation.snapshot().screen?.missed).toBe(true);

    await next.pressAlive(ref);

    expect(next.runs()).toBe(0);
    expect(next.body()).toEndWith('Список');
    expect(next.conversation.snapshot().screen?.missed).toBeUndefined();
  });
});

describe('Conversation — жест без ссылки после недошедшего', () => {
  test('«/back», где «Назад» — дело: сначала экран, второй исполняет', async () => {
    const s = sceneOf('step');
    await s.enter();
    await dark(s, () => s.signal({ kind: 'back' }));
    expect(s.world.previous).toBe(1);

    await s.signal({ kind: 'back' });

    expect(s.world.previous).toBe(1);
    expect(s.body()).toBe(`${STALE}\n\n${VIEW}`);

    await s.signal({ kind: 'back' });

    expect(s.world.previous).toBe(2);
  });

  test('конец разговора: сначала экран, повторный жест закрывает', async () => {
    const { s } = await unseen('chat', 'Отметить');

    await s.signal({ kind: 'cancel' });

    expect(s.body()).toBe(`${STALE}\n\n${VIEW}`);

    await s.signal({ kind: 'cancel' });

    expect(s.body()).toBe('Список');
  });

  test('номер строки: дела нет, список нынешний; повторный номер — строка нынешнего', async () => {
    const s = sceneOf('board');
    await s.enter();
    s.world.items = ['Молоко'];
    await dark(s, () => s.press('Обновить'));

    await s.text('1');

    expect(s.runs()).toBe(0);
    expect(s.body()).toStartWith(`${STALE}\n\nДоска: Молоко`);

    await s.text('1');

    expect(s.runs()).toBe(1);
    expect(JSON.stringify(s.kit.ucs.calls[0])).toContain('b5');
  });

  test('ответ на недошедший вопрос ввода в поле не попадает', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await dark(s, () => s.text('Иван'));

    await s.text('Иван');

    expect(s.body()).toContain('Метка');
    expect(s.body()).not.toContain('Иван');

    await s.text('метка');

    expect(s.body()).toContain('Текст: Иван');
    expect(s.body()).toContain('Метка: метка');
  });
});

describe('Conversation — кнопки ввода после недошедшего', () => {
  test('шаг не дошёл: прежняя кнопка шага присылает нынешний', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    const ref = s.refOf(WIZARD_TEXTS.cancel);
    await dark(s, () => s.text('Иван'), true);

    await s.pressAlive(ref);

    expect(s.body()).toContain('Шаг 2/2');
    expect(s.said(0)).not.toContain(WIZARD_TEXTS.passed);
  });

  test('первый шаг не дошёл, неизвестная ссылка: шаг, а не вид поверх него', async () => {
    const s = sceneOf();
    await s.enter();
    await dark(s, () => s.press('Заметка'));

    await s.pressRef('unknown-ref');

    expect(s.body()).toContain('Шаг 1/2');
    expect(s.said(0)).not.toContain(UNKNOWN);
  });

  test('вопрос под новое значение не дошёл: прежнее «Да» не отправляет', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Объявить');
    await s.text('слово');
    const yes = s.refOf(VIEW_TEXTS.yes);
    await dark(s, () => s.text('другое'), true);

    await s.pressAlive(yes);

    expect(s.runs()).toBe(0);
    expect(s.body()).toContain('другое');
  });
});

describe('Conversation — отправка под сомнением, шаг проверки не дошёл', () => {
  test('прежняя «Отправить» снова: дела нет, шаг приходит; новая исполняет раз', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('важное');
    const send = s.refOf(WIZARD_TEXTS.send);
    // Снимок, который останется, если процесс упадёт посреди дела.
    let saved = json(s.conversation.snapshot());
    s.world.begun = (snapshot) => {
      saved = json(snapshot);
    };
    await dark(s, () => s.pressAlive(send), true);
    s.world.begun = undefined;
    const next = sceneOf(s.home, s.world, s.messenger, saved);
    await dark(next, () => next.pressAlive(send), true);
    const from = next.mark();

    await next.pressAlive(send);

    expect(next.runs()).toBe(0);
    expect(next.said(from).join('\n')).toContain(
      `${FORM_TEXTS.unsure} ${CONVERSATION_TEXTS.checkByCancel(WIZARD_TEXTS.cancel)}`,
    );

    await next.press(WIZARD_TEXTS.send);

    expect(next.runs()).toBe(1);
  });
});

describe('Conversation — итог после отказа отправки не дошёл', () => {
  test('прежняя «Отправить»: дела нет, шаг со словами о записи приходит', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('важное');
    const send = s.refOf(WIZARD_TEXTS.send);
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(ErrorDef.serialize(CoreErrors.SERVER_INTERNAL.make())),
    );
    await dark(s, () => s.pressAlive(send), true);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    const from = s.mark();

    await s.pressAlive(send);

    expect(s.runs()).toBe(1);
    expect(s.said(from).join('\n')).toContain(FORM_TEXTS.unsure);

    await s.press(WIZARD_TEXTS.send);

    expect(s.runs()).toBe(2);
  });
});

describe('Conversation — показ дошёл', () => {
  test('кнопка прежнего экрана устарела, экран не присылается', async () => {
    const s = sceneOf();
    await s.enter();
    const ref = s.refOf('К списку');
    await s.pressAlive(ref);
    const from = s.mark();

    await s.pressRef(ref);

    expect(s.said(from)).toEqual([UNKNOWN]);
  });

  test('и сразу после присланного заново — тоже', async () => {
    const { s, ref } = await unseen('start', 'К списку');
    await s.pressAlive(ref);
    const from = s.mark();

    await s.pressRef(ref);

    expect(s.said(from)).toEqual([UNKNOWN]);
  });
});

/** Мастер «Заметка» доведён до итога. */
const summary = async () => {
  const s = sceneOf();
  await s.enter();
  await s.press('Заметка');
  await s.text('слово');
  await s.text('важное');
  return { s, send: s.refOf(WIZARD_TEXTS.send) };
};

describe('Conversation — «Продолжить ввод» после недошедшего шага', () => {
  test.each([WIZARD_TEXTS.resume, WIZARD_TEXTS.restart])(
    '«%s»: та же кнопка присылает шаг',
    async (label) => {
      const s = sceneOf();
      await s.enter();
      await s.press('Заметка');
      await s.text('Иван');
      await s.enter();
      await s.press('Заметка');
      const ref = s.refOf(label);
      await dark(s, () => s.pressAlive(ref));
      const from = s.mark();

      await s.pressAlive(ref);

      expect(s.said(from)).not.toContain(CONVERSATION_TEXTS.unavailable);
      expect(s.body()).toContain('Шаг ');
      expect(s.conversation.snapshot().screen?.missed).toBeUndefined();
    },
  );
});

describe('Conversation — набранное под экраном, которого человек не видел', () => {
  test.each([
    ['в том же процессе', (s: Scene) => s],
    ['после перезапуска', restarted],
  ])('%s: дела нет, приходит экран', async (_, resume) => {
    const s = sceneOf('note');
    await s.enter();
    await dark(s, () => s.text('Молоко'));
    expect(s.runs()).toBe(1);
    const next = resume(s);
    const before = next.runs();
    const from = next.mark();

    await next.text('Молоко');

    expect(next.runs()).toBe(before);
    expect(next.said(from).join('\n')).toContain(VIEW);

    await next.text('Молоко');

    expect(next.runs()).toBe(before + 1);
  });
});

describe('Conversation — слова прежнего дела и недошедший шаг', () => {
  test.each([
    ['«/back»', { kind: 'back' }],
    ['неизвестная кнопка', { kind: 'press', ref: 'unknown-ref', press: 'p' }],
  ])('%s: прочитанного «Добавлено.» над видом нет', async (_, body) => {
    const s = sceneOf('note');
    await s.enter();
    await s.text('Молоко');
    expect(s.body()).toStartWith('Добавлено.');
    await dark(s, () => s.press('Удалить'));

    await s.signal(body);

    expect(s.body()).toBe(`${STALE}\n\n${VIEW}`);
  });

  test('«Нет» на вопросе дела после недошедших слов: слова над видом', async () => {
    const s = sceneOf('note');
    await s.enter();
    await s.press('Удалить');
    const no = s.refOf(VIEW_TEXTS.no);
    await dark(s, () => s.press(VIEW_TEXTS.yes), true);

    await s.pressAlive(no);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`Удалено.\n\n${VIEW}`);
  });
});

describe('Conversation — событие после недошедшего', () => {
  test('шаг не дошёл: приходит шаг, а не вид', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await dark(s, () => s.text('Иван'));
    s.world.mark = 'другой';

    await s.emit('e-1');

    expect(s.body()).toContain('Шаг 2/2');
  });

  test.each([
    ['вид тот же', MARK],
    ['вид другой', 'другой'],
  ])('%s: недошедшие слова стоят над ним', async (_, mark) => {
    const { s } = await unseen('step', 'Завершить');
    s.world.mark = mark;

    await s.emit('e-1');

    expect(s.body()).toBe(`${PASSED}\n\nУрок: ${mark}`);
  });

  test('показ события тоже не дошёл: слова приходят следующим жестом', async () => {
    const { s } = await unseen('step', 'Завершить');
    s.world.mark = 'другой';
    await dark(s, () => s.emit('e-1'));

    await s.signal({ kind: 'back' });

    expect(s.body()).toBe(`${PASSED}\n\nУрок: другой`);
  });

  test('чтение по событию молчит: слова остаются над пометкой', async () => {
    const s = sceneOf('step');
    await s.enter();
    const ref = s.refOf('Завершить');
    // Человек написал: пометка пойдёт новым сообщением, а не правкой.
    await s.text('минутку');
    await dark(s, () => s.pressAlive(ref));
    s.world.failure = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });

    await s.emit('e-1');

    expect(s.body()).toStartWith(PASSED);
  });
});

describe('Conversation — порт сказал «не дошло», а показ дошёл', () => {
  test('«Отправить» под таким итогом исполняется с первого раза', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await lied(s, () => s.text('важное'));

    await s.pressAlive(s.refOf(WIZARD_TEXTS.send));

    expect(s.runs()).toBe(1);
  });

  test('кнопка нового вида исполняет, повтор прежней — нет', async () => {
    const s = sceneOf('step');
    await s.enter();
    const old = s.refOf('Завершить');
    await lied(s, () => s.pressAlive(old));

    await s.pressRef(old);

    expect(s.runs()).toBe(1);

    await s.pressAlive(s.refOf('Завершить'));

    expect(s.runs()).toBe(2);
  });
});

describe('Conversation — отговорки о кнопке после недошедшего', () => {
  test('порт бросил на показе: признак стоит', async () => {
    const s = sceneOf('step');
    await s.enter();
    const { show, update } = s.messenger;
    const thrown = async (): Promise<never> => {
      throw new Error('порт бросил');
    };
    Object.assign(s.messenger, { show: thrown, update: thrown });
    await expect(s.signal({ kind: 'back' })).rejects.toThrow('порт бросил');
    Object.assign(s.messenger, { show, update });

    await s.signal({ kind: 'back' });

    expect(s.world.previous).toBe(1);
  });

  test('«Да» исполненного вопроса ввода: вид, а не «недоступно»', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Объявить');
    await s.text('слово');
    const yes = s.refOf(VIEW_TEXTS.yes);
    await dark(s, () => s.pressAlive(yes), true);
    const from = s.mark();

    await s.pressAlive(yes);

    expect(s.runs()).toBe(1);
    expect(s.said(from).join('\n')).toContain(VIEW);
    expect(s.said(from)).not.toContain(CONVERSATION_TEXTS.unavailable);
  });

  test('«Отправить» исполненного ввода: вид, а не «недоступно»', async () => {
    const { s, send } = await summary();
    await dark(s, () => s.pressAlive(send), true);
    const from = s.mark();

    await s.pressAlive(send);

    expect(s.runs()).toBe(1);
    expect(s.said(from).join('\n')).toContain(VIEW);
    expect(s.said(from)).not.toContain(CONVERSATION_TEXTS.unavailable);
  });

  test('«Ещё» прежнего экрана: нынешний, а не «устарела»', async () => {
    const messenger = new MemoryMessenger({
      capabilities: {
        ...EDITING_CAPABILITIES,
        options: { ...EDITING_CAPABILITIES.options, max: 3 },
      },
    });
    const s = sceneOf('start', undefined, messenger);
    await s.enter();
    const more = s.refOf(VIEW_TEXTS.more);
    await dark(s, () => s.signal({ kind: 'enter', entry: 'hall' }), true);
    const from = s.mark();

    await s.pressAlive(more);

    expect(s.said(from).join('\n')).toContain('Список');
    expect(s.said(from)).not.toContain(CONVERSATION_TEXTS.closed);
  });

  test('исход дела неизвестен: над присланным «Проверь, прежде чем повторить.»', async () => {
    const s = sceneOf('step');
    await s.enter();
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(ErrorDef.serialize(CoreErrors.SERVER_INTERNAL.make())),
    );
    // Экран после дела не прочитан: он под сомнением, исход неизвестен.
    s.world.begun = () => {
      s.world.failure = CoreErrors.SERVICE_UNAVAILABLE.make({
        service: 'tasks',
      });
    };
    await dark(s, () => s.press('Завершить'), true);
    s.world.failure = undefined;

    await s.pressRef('unknown-ref');

    expect(s.body()).toStartWith(CONVERSATION_TEXTS.checked);
  });
});

describe('Conversation — признак недошедшего вида', () => {
  test('вход с текстом после недоставки исполняется сразу', async () => {
    const s = sceneOf('note');
    await s.enter();
    await dark(s, () => s.text('Молоко'));
    expect(s.runs()).toBe(1);

    await s.signal({ kind: 'enter', entry: 'say', text: 'Хлеб' });

    expect(s.runs()).toBe(2);
  });

  test('нажата кнопка «недошедшего» вида: «Ещё» его слов не повторяет', async () => {
    const messenger = new MemoryMessenger({
      capabilities: {
        ...EDITING_CAPABILITIES,
        options: { ...EDITING_CAPABILITIES.options, max: 3 },
      },
    });
    const s = sceneOf('start', undefined, messenger);
    await s.enter();
    const refusal = CoreErrors.ACCESS_DENIED.make({
      rule: 'isOwner',
      denyMessage: 'Нельзя.',
    });
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(refusal)));
    await lied(s, () => s.press('Выполнено'));
    const words = s.body().split('\n\n')[0] ?? '';
    expect(words).not.toBe(VIEW);
    const from = s.mark();

    await s.pressAlive(s.refOf(VIEW_TEXTS.more));

    expect(s.said(from).join('\n')).not.toContain(words);
  });

  // Пути к такому порядку через беседу нет — случай на самом выводе.
  test('не дошёл вид, за ним шаг: слова вида всё ещё не прочитаны', async () => {
    const messenger = MemoryMessenger.editing();
    const output = new ConversationOutput({
      messenger,
      peer: PEER,
      replies: {} as ConversationReplies,
      log: new ConversationLog(new MemoryLogger(), 'memory'),
      talking: () => undefined,
    });
    messenger.show = lost;
    const message = {
      kind: 'text' as const,
      text: [{ text: VIEW, styles: [] }],
      options: [],
    };

    await output.view(1 as never, [message], undefined);
    await output.step(message);

    expect(output.unseenView()).toBe(true);
  });
});

// Ошибка на месте: тесты `failing` описывают нужное поведение, разбор —
// `work/archive/2027-01-02-bot-errors/spec.md`. Починена — `failing` снимается.
describe('Conversation — обычный отказ, показ которого не дошёл (D-UI-268)', () => {
  const denied = (s: Scene) =>
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(
        ErrorDef.serialize(
          CoreErrors.ACCESS_DENIED.make({
            rule: 'isOwner',
            denyMessage: 'Нет',
          }),
        ),
      ),
    );
  const refused = async () => {
    const s = sceneOf('start');
    await s.enter();
    denied(s);
    const ref = s.refOf('Выполнено');
    await dark(s, () => s.pressAlive(ref));
    expect(s.runs()).toBe(1);
    return { s, ref };
  };

  test('прежняя кнопка присылает отказ, дела не зовёт', async () => {
    const { s, ref } = await refused();

    await s.pressAlive(ref);

    expect(s.runs()).toBe(1);
  });

  test('то же после перезапуска', async () => {
    const { s, ref } = await refused();
    const next = restarted(s);
    denied(next);

    await next.pressAlive(ref);

    expect(next.runs()).toBe(0);
  });
});

describe('Conversation — номер строки после перезапуска (DISC-UI-127)', () => {
  /** Человек видит «Хлеб, Молоко», а список за время простоя сменился. */
  const changed = async () => {
    const s = sceneOf('board');
    await s.enter();
    expect(s.body()).toContain('1. Хлеб');
    s.world.items = ['Молоко', 'Сыр'];
    return restarted(s);
  };

  test('список сменился: номер присылает нынешний, дела не зовёт', async () => {
    const next = await changed();

    await next.text('1');

    expect(next.runs()).toBe(0);
  });

  test('после выгрузки из памяти — то же: номер присылает нынешний вид', async () => {
    const s = sceneOf('board');
    await s.enter();
    const next = await evicted(s);
    next.world.items = ['Молоко', 'Сыр'];

    await next.text('1');

    expect(next.runs()).toBe(0);
    expect(next.body()).toContain(CONVERSATION_TEXTS.stale);
    await next.text('1');
    expect(next.runs()).toBe(1);
  });

  test('список прежний: номер исполняет', async () => {
    const s = sceneOf('board');
    await s.enter();
    const next = restarted(s);

    await next.text('1');

    expect(next.runs()).toBe(1);
  });
});

describe('Conversation — жест по виду, разошедшемуся после подъёма (DISC-UI-127)', () => {
  const OTHER = 'иной';
  /** Человек видит `home`, а после простоя вид другой. */
  const changed = async (home: Home) => {
    const s = sceneOf(home);
    await s.enter();
    const next = restarted(s);
    next.world.mark = OTHER;
    next.world.items = [];
    return next;
  };
  const stayed = (next: Scene) => {
    expect(next.runs()).toBe(0);
    expect(next.body()).toContain(CONVERSATION_TEXTS.stale);
  };

  test.each([
    ['список опустел: «1»', 'board', '1'],
    ['экран с одним полем: текст', 'note', 'привет'],
  ] as const)('%s — сначала вид, повтор исполняет', async (_, home, text) => {
    const next = await changed(home);

    await next.text(text);

    stayed(next);
    await next.text(text);
    expect(next.runs()).toBe(1);
  });

  test('был «Сервис недоступен», сервис ожил: текст сначала приносит вид', async () => {
    const s = sceneOf('note');
    s.world.failure = SILENCE;
    await s.enter();
    delete s.world.failure;
    const next = restarted(s);

    await next.text('привет');

    stayed(next);
  });

  test('«Назад»-дело — сначала вид', async () => {
    const next = await changed('step');

    await next.signal({ kind: 'back' });

    stayed(next);
    expect(next.world.previous).toBe(0);
    await next.signal({ kind: 'back' });
    expect(next.world.previous).toBe(1);
  });

  test('конец разговора — сначала вид', async () => {
    const next = await changed('chat');

    await next.signal({ kind: 'cancel' });

    stayed(next);
    expect(next.body()).toContain(OTHER);
    await next.signal({ kind: 'cancel' });
    expect(next.body()).toContain('Список');
  });

  test('при живом вводе номер строки приносит его шаг, а строку не исполняет', async () => {
    const s = sceneOf('board');
    await s.enter();
    await s.press('Записать');
    const next = restarted(s);
    next.world.items = ['Сыр', 'Мёд'];
    const from = next.mark();

    await next.text('1');
    await next.text('1');

    expect(next.runs()).toBe(0);
    expect(next.said(from).join('\n')).toContain('Введи: Текст');
    expect(next.body()).not.toContain('Доска');
  });
});

describe('Conversation — шаг ввода разговора после перезапуска (DISC-UI-120)', () => {
  /** Шаг «Спросить» стоит в чате, его черновика в снимке нет. */
  const stepLeft = async () => {
    const s = sceneOf('chat');
    await s.enter();
    await s.press('Спросить');
    const ref = s.refOf(WIZARD_TEXTS.cancel);
    return { next: restarted(s), ref };
  };

  test('«Отмена» приносит вид экрана', async () => {
    const { next, ref } = await stepLeft();

    await next.pressAlive(ref);

    expect(next.body()).toEndWith(VIEW);
  });

  test('и не отвечает одним и тем же на каждое нажатие', async () => {
    const { next, ref } = await stepLeft();
    await next.pressAlive(ref);
    const from = next.mark();

    await next.pressRef(ref);

    expect(next.said(from)).not.toContain(CONVERSATION_TEXTS.unavailable);
  });

  test('после выгрузки из памяти — то же: беседа закрыта и поднята из снимка', async () => {
    const s = sceneOf('chat');
    await s.enter();
    await s.press('Спросить');
    const ref = s.refOf(WIZARD_TEXTS.cancel);
    const next = await evicted(s);

    await next.pressAlive(ref);

    expect(next.body()).toEndWith(VIEW);
    expect(next.runs()).toBe(0);
  });

  test('«Да» вопроса ввода, черновика которого нет: вид, а не «недоступно»', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Объявить');
    await s.text('слово');
    const yes = s.refOf(VIEW_TEXTS.yes);
    const { draft: _, ...snapshot } = s.conversation.snapshot();
    const next = sceneOf(s.home, s.world, s.messenger, json(snapshot));

    await next.pressAlive(yes);

    expect(next.runs()).toBe(0);
    expect(next.body()).toEndWith(VIEW);
    expect(next.body()).toContain(CONVERSATION_TEXTS.stale);
  });

  test('обход: набранный текст приносит вид', async () => {
    const { next } = await stepLeft();

    await next.text('что дальше?');

    expect(next.body()).toEndWith(VIEW);
  });
});
