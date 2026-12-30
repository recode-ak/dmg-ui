import { describe, expect, spyOn, test } from 'bun:test';
import { CoreErrors, type DomainError, err, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { CompleteTaskUcDef, ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type AnyScreenDef,
  AppCodeLoaders,
  Availability,
  CodeLoader,
  CodeLoaders,
  FORM_TEXTS,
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
import type { Delivery, MessageHandle } from '../messenger/messenger.types';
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

// Дело отмечается в снимке до вызова: процесс упал, не ответив, — после
// подъёма жест проверяет, а не исполняет дело второй раз. Падение — снимок,
// который остался в хранилище, и новая беседа на нём в том же чате.

const PEER = 'peer-a';
const NOT_DONE = 'не выполнен';
const VIEW = `Урок: ${NOT_DONE}`;
const { checked: CHECKED } = CONVERSATION_TEXTS;
const CHECKED_VIEW = `${CHECKED}\n\n${VIEW}`;
/** Слова о записи над шагом живого ввода. */
const UNSURE_STEP = `${FORM_TEXTS.unsure} ${CONVERSATION_TEXTS.checkByCancel(WIZARD_TEXTS.cancel)}`;
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });

type World = {
  /** Дело «Заметка» убирает это действие из вида; `gone` — уже убрало. */
  vanishes?: boolean;
  gone?: boolean;
  failure?: DomainError;
  /** Узел записал снимок перед делом: что он записал. */
  begun?: (snapshot: ConversationSnapshot) => void;
};

/** Экран, с которого пришли: у урока есть «Назад». */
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
  data: v.object({
    mark: v.pipe(v.string(), v.description('Отметка')),
  }),
  state: v.strictObject({
    open: v.pipe(v.boolean(), v.description('Раскрыт')),
  }),
  actions: {
    done: { label: 'Выполнено', description: 'Дело.', uc: CompleteTaskUcDef },
    launch: {
      label: 'Запустить',
      description: 'Дело с вопросом.',
      uc: CompleteTaskUcDef,
      confirm: { label: 'Запустить?', description: 'Уйдёт всем.' },
    },
    skip: { label: 'Пропустить', description: 'Другое дело.' },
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
  primary: 'remark',
  catches: [CoreErrors.SERVICE_UNAVAILABLE],
  locals: { fold: { label: 'Свернуть', description: 'Локальное.' } },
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
  catches: [CoreErrors.SERVICE_UNAVAILABLE],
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
      description: 'Конец разговора делом.',
      uc: CompleteTaskUcDef,
      to: () => [HallScreenDef],
    },
  },
});
/** Экран с действием вместо «Назад». */
const StepScreenDef = ScreenDef.define({
  name: 'step',
  label: 'Шаг',
  description: 'Шаг с возвратом делом.',
  reads: [],
  data: v.object({ mark: v.pipe(v.string(), v.description('Отметка')) }),
  catches: [CoreErrors.SERVICE_UNAVAILABLE],
  exits: { finished: { label: 'Готово', description: 'Шаг пройден.' } },
  actions: {
    finish: {
      label: 'Завершить',
      description: 'Выход.',
      uc: CompleteTaskUcDef,
    },
    retreat: {
      label: 'Вернуть',
      description: 'Дело вместо «Назад».',
      back: true,
      uc: CompleteTaskUcDef,
    },
  },
});
/** Экран со строками-делами, строки выбираются номером. */
const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Строки с делом.',
  reads: [],
  data: v.object({
    items: v.array(
      v.object({
        id: v.pipe(v.string(), v.description('Ключ')),
        title: v.pipe(v.string(), v.description('Подпись')),
      }),
    ),
  }),
  catches: [CoreErrors.SERVICE_UNAVAILABLE],
  actions: {
    tick: {
      label: 'Отметить строку',
      description: 'Дело строки.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
      uc: CompleteTaskUcDef,
    },
  },
});
/** Чтение экрана урока: мир молчит — отказ, иначе отметка. */
const read = (world: World): Result<{ mark: string }, DomainError> =>
  world.failure === undefined ? ok({ mark: NOT_DONE }) : err(world.failure);

const taskOf = (digit: string) => ({
  taskId: `00000000-0000-4000-8000-0000000000${digit}`,
});

class ChatCode extends ScreenCode<typeof ChatScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof ChatScreenDef>> = {
    ask: { command: () => taskOf('b1'), done: () => ChatScreenDef.at({}) },
    mark: { command: () => taskOf('b2'), done: () => ChatScreenDef.at({}) },
    stop: {
      command: () => taskOf('b3'),
      done: () => HallScreenDef.at({}),
    },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load() {
    return read(this.world);
  }
}

class StepCode extends ScreenCode<typeof StepScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof StepScreenDef>> = {
    finish: {
      command: () => taskOf('b4'),
      done: () => ({ exit: 'finished' as const }),
    },
    retreat: {
      command: () => taskOf('b6'),
      done: () => StepScreenDef.at({}),
    },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load() {
    return read(this.world);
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
    done: {
      command: () => taskOf('a1'),
      done: () => LessonScreenDef.at({}),
    },
    launch: {
      command: () => taskOf('a2'),
      done: () => LessonScreenDef.at({}),
    },
    skip: { done: () => LessonScreenDef.at({}) },
    remark: {
      command: () => {
        if (this.world.vanishes) this.world.gone = true;
        return taskOf('a3');
      },
      done: () => LessonScreenDef.at({}),
    },
    leave: { command: () => taskOf('a4'), done: () => HallScreenDef.at({}) },
    announce: {
      command: () => taskOf('a5'),
      done: () => LessonScreenDef.at({}),
    },
  };
  override readonly availability = {
    remark: () =>
      this.world.gone ? Availability.hidden() : Availability.yes(),
  };
  override readonly locals = {
    fold: (state: StateOf<typeof LessonScreenDef>) => ({ open: !state.open }),
  };
  constructor(private readonly world: World) {
    super();
  }
  override initialState() {
    return { open: true };
  }
  override async load() {
    return read(this.world);
  }
}

class BoardCode extends ScreenCode<typeof BoardScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof BoardScreenDef>> = {
    tick: {
      command: () => taskOf('b5'),
      done: () => BoardScreenDef.at({}),
    },
  };
  override async load() {
    return ok({ items: [{ id: 'one', title: 'Первая' }] });
  }
}

const LessonModuleDef = UiModuleDef.define({
  name: 'markedLesson',
  label: 'Урок',
  description: 'Урок с отметкой дела.',
  screens: [
    LessonScreenDef,
    HallScreenDef,
    ChatScreenDef,
    StepScreenDef,
    BoardScreenDef,
  ],
  stories: [],
});
const SetDef = UiSetDef.define({
  name: 'markedUi',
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
  name: 'markedDialog',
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
    asked: { ...entryOf('Вопрос', ChatScreenDef.at({})), text: true },
  },
});

const lessonText = (mark: string | undefined) => `Урок: ${mark ?? ''}`;

const views = AppChatViews.ofSet(SetDef, [
  ChatViews.of(LessonModuleDef, [
    ScreenPresenter.for(LessonScreenDef, ({ data }) => lessonText(data?.mark)),
    ScreenPresenter.for(HallScreenDef, () => 'Список'),
    ScreenPresenter.for(ChatScreenDef, ({ data }) => lessonText(data?.mark)),
    ScreenPresenter.for(StepScreenDef, ({ data }) => lessonText(data?.mark)),
    ScreenPresenter.of(BoardScreenDef, {
      choices: { tick: 'numbers' },
      render: (_, kit) => kit.message('Доска'),
    }),
  ]),
]);

type Home = 'start' | 'hall' | 'chat' | 'step' | 'board';
type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Эпохи ссылок не повторяются и после «перезапуска». */
let epochs = 0;

const sceneOf = (
  home: Home = 'start',
  world: World = {},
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
        CodeLoader.screen(BoardScreenDef, async () => new BoardCode()),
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
  return {
    home,
    world,
    kit,
    messenger,
    conversation,
    signal,
    pressRef,
    refOf,
    press: (label: string) => pressRef(refOf(label)),
    enter: () => signal({ kind: 'enter', entry: home }),
    text: (text: string) => signal({ kind: 'text', text }),
    runs: () => kit.ucs.calls.length,
    body: () => PlainText.of(shown().at(-1)?.message.text ?? []),
    labels: () => last().options.map((o) => o.label),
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

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Снимок, который останется в хранилище, если процесс упадёт во время `run`. */
const crash = async (s: Scene, run: () => Promise<unknown>) => {
  let saved = json(s.conversation.snapshot());
  s.world.begun = (snapshot) => {
    saved = json(snapshot);
  };
  await run();
  s.world.begun = undefined;
  return saved;
};

/** Пока идёт `run`, ни один показ места не доходит. */
const dark = async (s: Scene, run: () => Promise<unknown>) => {
  const { messenger } = s;
  const { show, update } = messenger;
  const lost = async (): Promise<Delivery<MessageHandle>> => ({
    ok: false,
    error: { reason: 'unavailable' },
  });
  messenger.show = lost;
  messenger.update = lost as unknown as typeof update;
  await run();
  messenger.show = show;
  messenger.update = update;
};

/** Поднятая беседа: тот же чат и мир, снимок из хранилища. */
const up = (s: Scene, snapshot: ConversationSnapshot) =>
  sceneOf(s.home, s.world, s.messenger, snapshot);

/** Процесс упал посреди дела кнопки `label`, ответ человеку не дошёл. */
const fallen = async (home: Home, label: string) => {
  const s = sceneOf(home);
  await s.enter();
  const ref = s.refOf(label);
  const saved = await crash(s, () => dark(s, () => s.pressRef(ref)));
  return { s, ref, next: up(s, saved) };
};

/** Ввод заполнен до итога. */
const filled = async () => {
  const s = sceneOf();
  await s.enter();
  await s.press('Заметка');
  await s.text('слово');
  await s.text('важное');
  return { s, send: s.refOf(WIZARD_TEXTS.send) };
};

/** Вход объявления заполнен, вопрос задан. */
const asked = async () => {
  const s = sceneOf();
  await s.enter();
  await s.press('Объявить');
  await s.text('слово');
  return { s, send: s.refOf(VIEW_TEXTS.yes) };
};

/** Упавшее нажатие и кнопки нового показа от шага до дела. */
const SENDS = [
  ['«Отправить»', filled, [WIZARD_TEXTS.send]],
  ['«Да» вопроса ввода', asked, ['След. ▶️', VIEW_TEXTS.yes]],
] as const;

const DELIVERIES = [
  ['показ дошёл', false],
  ['показ потерян', true],
] as const;

/** Упал посреди отправки `ref`; первый из двух повторов апдейта прошёл. */
const resent = async (scene: typeof filled, lost: boolean) => {
  const { s, send } = await scene();
  const run = () => s.pressRef(send);
  const saved = await crash(s, lost ? () => dark(s, run) : run);
  const { requestId } = s.kit.ucs.calls[0] as { readonly requestId?: string };
  const next = up(s, saved);
  const again = (id: string) =>
    next.signal({ id, kind: 'press', ref: send, press: `p-${id}` });
  await again('a');
  return { next, requestId, again, send };
};

const DEEDS = [
  ['экран', 'start', 'Выполнено'],
  ['разговор', 'chat', 'Отметить'],
  ['шаг с выходом', 'step', 'Завершить'],
] as const;

describe('Conversation — упал посреди дела', () => {
  test.each(DEEDS)('%s: прежняя кнопка проверяет', async (_, home, label) => {
    const { ref, next } = await fallen(home, label);

    await next.pressRef(ref);

    expect(next.runs()).toBe(0);
    expect(next.body()).toBe(CHECKED_VIEW);
  });

  test.each(DEEDS)(
    '%s: кнопка нового показа исполняет один раз',
    async (_, home, label) => {
      const { ref, next } = await fallen(home, label);
      await next.pressRef(ref);

      await next.press(label);

      expect(next.runs()).toBe(1);
    },
  );

  test.each([
    ['«Назад»', { kind: 'back' }],
    ['отмена', { kind: 'cancel' }],
    ['текст', { kind: 'text', text: 'слово' }],
    ['номер', { kind: 'text', text: '1' }],
  ])('%s дела не исполняет, прежняя кнопка следом — тоже', async (_, body) => {
    const { ref, next } = await fallen('start', 'Выполнено');

    await next.signal(body);
    expect(next.runs()).toBe(0);
    await next.pressRef(ref);

    expect(next.runs()).toBe(0);
  });

  test('текст в разговоре: вопрос не задан, слова проверки', async () => {
    const { next } = await fallen('chat', 'Отметить');
    const from = next.mark();

    await next.text('что дальше?');

    expect(next.runs()).toBe(0);
    expect(next.said(from).join('\n')).toContain(CHECKED);
  });

  test('сервис молчит: отказ с «Повторить»; ожил — кнопка исполняет один раз', async () => {
    const { ref, next } = await fallen('start', 'Выполнено');
    next.world.failure = SILENCE;

    await next.pressRef(ref);
    expect(next.runs()).toBe(0);
    expect(next.labels()).toContain('Повторить');

    next.world.failure = undefined;
    await next.press('Повторить');
    await next.press('Выполнено');

    expect(next.runs()).toBe(1);
  });

  test('прежняя «Отправить»: дела нет, слова о записи, шаг и введённое целы; новая — с тем же ключом', async () => {
    const { s, send } = await filled();
    const step = s.body();
    const saved = await crash(s, () => dark(s, () => s.pressRef(send)));
    const next = up(s, saved);
    const from = next.mark();

    await next.pressRef(send);

    expect(next.runs()).toBe(0);
    expect(next.said(from)).toContain(UNSURE_STEP);
    expect(next.body()).toBe(step);

    await next.press(WIZARD_TEXTS.send);

    expect(next.runs()).toBe(1);
    const key = (scene: Scene) =>
      (scene.kit.ucs.calls[0] as { readonly requestId?: string }).requestId;
    expect(key(next)).toBeDefined();
    expect(key(next)).toBe(key(s));
  });
});

describe('Conversation — отправку ввода нажали дважды до падения', () => {
  describe.each(SENDS)('%s', (_, scene, buttons) => {
    test.each(DELIVERIES)(
      '%s: второй повтор не исполняет, шаг и введённое целы',
      async (_delivery, lost) => {
        const { next, again } = await resent(scene, lost);
        const step = next.labels();

        await again('b');

        expect(next.runs()).toBe(0);
        expect(next.body()).toContain(UNSURE_STEP);
        expect(next.body()).toContain('слово');
        expect(next.labels()).toEqual(step);
      },
    );

    test.each(DELIVERIES)(
      '%s: перезапуск между повторами — дела нет, шаг и введённое целы',
      async (_delivery, lost) => {
        const { next, requestId, send } = await resent(scene, lost);
        const step = next.labels();
        const third = up(next, json(next.conversation.snapshot()));

        await third.signal({ id: 'b', kind: 'press', ref: send, press: 'p-b' });

        expect(third.runs()).toBe(0);
        expect(third.body()).toContain(UNSURE_STEP);
        expect(third.body()).toContain('слово');
        expect(third.labels()).toEqual(step);

        for (const button of buttons) await third.press(button);

        expect(third.runs()).toBe(1);
        expect(third.kit.ucs.calls[0]).toMatchObject({ requestId });
      },
    );

    test.each(DELIVERIES)(
      '%s: кнопка нового показа исполняет раз с тем же ключом',
      async (_delivery, lost) => {
        const { next, requestId, again } = await resent(scene, lost);
        await again('b');

        for (const button of buttons) await next.press(button);

        expect(next.runs()).toBe(1);
        expect(next.kit.ucs.calls[0]).toMatchObject({ requestId });
      },
    );
  });
});

describe('Conversation — дело само убрало действие из вида', () => {
  test('повтор «Отправить»: дела нет, слова о записи и шаг', async () => {
    const { s, send } = await filled();
    s.world.vanishes = true;
    const saved = await crash(s, () => dark(s, () => s.pressRef(send)));
    const next = up(s, saved);
    const from = next.mark();

    await next.pressRef(send);

    expect(next.runs()).toBe(0);
    expect(next.said(from)).toContain(UNSURE_STEP);
    expect(next.body()).toContain('слово');
  });
});

describe('Conversation — упал посреди дела не кнопки', () => {
  test.each([
    ['номер строки', 'board', { kind: 'text', text: '1' }],
    ['дело вместо «Назад»', 'step', { kind: 'back' }],
    ['конец разговора делом', 'chat', { kind: 'cancel' }],
  ] as const)(
    '%s: тот же жест после подъёма проверяет',
    async (_, home, body) => {
      const s = sceneOf(home);
      await s.enter();
      const saved = await crash(s, () => dark(s, () => s.signal(body)));
      expect(s.runs()).toBe(1);
      const next = up(s, saved);

      await next.signal(body);

      expect(next.runs()).toBe(0);
      expect(next.body()).toStartWith(CHECKED);
    },
  );

  test('ядро бросило после дела: кнопка проверяет, а не исполняет', async () => {
    const s = sceneOf();
    const open = s.kit.runtime.open.bind(s.kit.runtime);
    spyOn(s.kit.runtime, 'open').mockImplementation(async (...args) => {
      const instance = await open(...args);
      const act = instance.act.bind(instance);
      spyOn(instance, 'act').mockImplementationOnce(async (request) => {
        await act(request);
        throw new Error('ядро бросило');
      });
      return instance;
    });
    await s.enter();
    const ref = s.refOf('Выполнено');
    await expect(s.pressRef(ref)).rejects.toThrow('ядро бросило');

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(CHECKED_VIEW);
  });
});

describe('Conversation — упал после показа нового экрана', () => {
  test.each([
    ['экран', 'start', 'Выполнено', 'Выполнено', VIEW],
    ['переход', 'start', 'К списку', 'К уроку', VIEW],
    ['разговор', 'chat', 'Отметить', 'Отметить', VIEW],
    ['шаг', 'step', 'Завершить', 'Завершить', VIEW],
  ] as const)(
    '%s: кнопка нового экрана проверяет, следующая исполняет',
    async (_, home, label, shown, view) => {
      const s = sceneOf(home);
      await s.enter();
      const saved = await crash(s, () => s.press(label));
      const ref = s.refOf(shown);
      const next = up(s, saved);

      const from = next.mark();
      await next.pressRef(ref);

      expect(next.said(from)).toEqual([`${CHECKED}\n\n${view}`]);
      expect(next.runs()).toBe(0);
      await next.press(label);
      expect(next.runs()).toBe(1);
    },
  );

  test('в снимке ввод: слова о записи и шаг «Итог», введённое цело', async () => {
    const { s, send } = await filled();
    const step = s.body();
    const saved = await crash(s, () => s.pressRef(send));
    const ref = s.refOf('Выполнено');
    const next = up(s, saved);
    const from = next.mark();

    await next.pressRef(ref);

    expect(next.runs()).toBe(0);
    expect(next.said(from)).toContain(UNSURE_STEP);
    expect(next.body()).toBe(step);
  });
});

/** Сигнал с делом: снять его с готовой сцены. */
type Replayed = {
  readonly home: Home;
  readonly prepare: (s: Scene) => Promise<object>;
  /** Вместо слов проверки — слова о записи и шаг. */
  readonly step?: boolean;
};

const button = (home: Home, label: string): Replayed => ({
  home,
  prepare: async (s) => ({ kind: 'press', ref: s.refOf(label), press: 'p-1' }),
});

const REPLAYED: readonly (readonly [string, Replayed])[] = [
  ['экран', button('start', 'Выполнено')],
  ['переход', button('start', 'К списку')],
  ['разговор кнопкой', button('chat', 'Отметить')],
  [
    'разговор текстом',
    { home: 'chat', prepare: async () => ({ kind: 'text', text: 'что?' }) },
  ],
  ['шаг', button('step', 'Завершить')],
  [
    '«Да» подтверждения',
    {
      home: 'start',
      prepare: async (s) => {
        await s.press('Запустить');
        const ref = s.refOf(s.labels()[0] as string);
        return { kind: 'press', ref, press: 'p-1' };
      },
    },
  ],
  [
    '«Отправить»',
    {
      home: 'start',
      step: true,
      prepare: async (s) => {
        await s.press('Заметка');
        await s.text('слово');
        await s.text('важное');
        return { kind: 'press', ref: s.refOf(WIZARD_TEXTS.send), press: 'p-1' };
      },
    },
  ],
  [
    'вход с текстом',
    {
      home: 'start',
      prepare: async () => ({ kind: 'enter', entry: 'asked', text: 'что?' }),
    },
  ],
];

describe('Conversation — повтор апдейта после падения', () => {
  test.each(
    REPLAYED.flatMap(([name, replayed]) => [
      [name, 'показ потерян', replayed, true] as const,
      [name, 'показ дошёл', replayed, false] as const,
    ]),
  )(
    '%s, %s: тот же апдейт показывает проверку',
    async (_, __, replayed, lost) => {
      const s = sceneOf(replayed.home);
      await s.enter();
      const signal = { id: 'same', ...(await replayed.prepare(s)) };
      const run = () => s.signal(signal);
      const saved = await crash(s, lost ? () => dark(s, run) : run);
      const next = up(s, saved);
      const from = next.mark();

      await next.signal(signal);

      expect(next.runs()).toBe(0);
      const said = next.said(from).join('\n');
      expect(said).toContain(replayed.step === true ? UNSURE_STEP : CHECKED);
    },
  );
});

describe('Conversation — отметка дела', () => {
  test('ждущий сигнал в отметку не попал', async () => {
    const s = sceneOf();
    await s.enter();
    const press = {
      id: 'deed',
      peer: PEER,
      sender: 'sender-a',
      kind: 'press',
      ref: s.refOf('Выполнено'),
      press: 'p-1',
    } as const;
    const waiting = {
      id: 'next',
      peer: PEER,
      sender: 'sender-a',
      kind: 'text',
      text: 'слово',
    } as const;
    let marked: ConversationSnapshot | undefined;
    s.world.begun = (snapshot) => {
      marked ??= json(snapshot);
    };

    await Promise.all([
      s.conversation.receive(press),
      s.conversation.receive(waiting),
    ]);
    await s.conversation.settled();

    expect(marked?.screen?.doubt).toEqual({ unsure: true });
    expect(marked?.seen).not.toContain('deed');
    expect(marked?.seen).not.toContain('next');
    expect(s.conversation.snapshot().seen).toContain('deed');
    expect(s.conversation.snapshot().seen).toContain('next');
  });

  // Уведомление поднятой беседе приходит раньше жеста — и пишет снимок.
  test('снимок до подъёма экрана отметку не теряет', async () => {
    const { next } = await fallen('start', 'Выполнено');

    expect(next.conversation.snapshot().screen?.doubt).toEqual({
      unsure: true,
    });
  });

  test('дело ответило — отметка снята, следующее нажатие исполняет', async () => {
    const s = sceneOf();
    await s.enter();

    await s.press('Выполнено');
    expect(s.conversation.snapshot().screen?.doubt).toBeUndefined();
    await s.press('Выполнено');

    expect(s.runs()).toBe(2);
  });

  test('локальное, без UC, вопрос и прежняя ревизия не отмечаются; «Да» — отмечается', async () => {
    const s = sceneOf();
    await s.enter();
    const old = s.refOf('Выполнено');
    let marks = 0;
    s.world.begun = () => {
      marks += 1;
    };
    const counted: number[] = [];

    await s.press('Свернуть');
    counted.push(marks);
    await s.press('Пропустить');
    counted.push(marks);
    await s.pressRef(old);
    counted.push(marks);
    await s.press('Запустить');
    counted.push(marks);
    await s.press(s.labels()[0] as string);
    counted.push(marks);

    expect(counted).toEqual([0, 0, 0, 0, 1]);
  });
});
