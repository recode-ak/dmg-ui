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
  type StateOf,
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
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';

// Дело отправлено, сервис замолчал: ни исхода, ни чтения. Прежний экран
// остаётся, а его кнопки сначала проверяют и дела второй раз не исполняют.

// Экраны «Урок», «Разговор», «Шаг» и беседа над ними: сервис молчит или отвечает
// по указке теста.

const PEER = 'peer-a';
const TASK = '00000000-0000-4000-8000-0000000000aa';
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({
  service: 'polis',
});
const DENIED = CoreErrors.ACCESS_DENIED.make({
  rule: 'isOwner',
  denyMessage: 'Нет',
});
const {
  unsurePress: UNSURE_PRESS,
  behind: BEHIND,
  checked: CHECKED,
  stale: STALE,
  notReread: NOT_REREAD,
  done: DONE,
} = CONVERSATION_TEXTS;
const UNSURE = 'Получилось ли, пока неизвестно. Проверь, прежде чем повторить.';
const LESSON = (mark: string) => `Урок: ${mark}`;
const KEPT = `${UNSURE_PRESS}\n\n${LESSON('не выполнен')}`;

type World = {
  mark: string;
  loads: number;
  failure?: DomainError;
  /** Чтение ждёт этого. */
  gate?: Promise<void>;
  /** Представление не даёт ни одной кнопки. */
  bare?: boolean;
  /** Чтение списка отвечает этим. */
  hall?: DomainError;
  /** Порт `contexts` бросает. */
  broken?: boolean;
  /** Номер последнего начатого чтения и последнего удачного. */
  reads?: number;
  read?: number;
  readonly calls: string[];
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
    grade: { label: 'Оценить', description: 'Дело со словами об успехе.' },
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
  },
  primary: 'remark',
  notes: { graded: { label: 'Оценка принята.', description: 'Успех.' } },
  locals: { fold: { label: 'Свернуть', description: 'Локальное.' } },
});
type Lesson = typeof LessonScreenDef;

type Hall = typeof HallScreenDef;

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
      description: 'Конец разговора.',
      to: () => [HallScreenDef],
    },
    close: {
      label: 'Завершить разговор',
      description: 'Дело с выходом.',
      uc: CompleteTaskUcDef,
    },
  },
  exits: { closed: { label: 'Закрыто', description: 'Разговор закрыт.' } },
});
type Chat = typeof ChatScreenDef;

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
    done: { label: 'Выполнено', description: 'Дело.', uc: CompleteTaskUcDef },
    previous: {
      label: 'К прошлому',
      description: 'Возврат делом.',
      back: true,
    },
    report: {
      label: 'Доложить',
      description: 'Дело со своим показом отказа.',
      uc: CompleteTaskUcDef,
    },
    finish: {
      label: 'Завершить',
      description: 'Дело с выходом.',
      uc: CompleteTaskUcDef,
    },
    retreat: {
      label: 'Отступить',
      description: 'Дело с уходом и при отказе.',
      uc: CompleteTaskUcDef,
      to: () => [HallScreenDef],
    },
  },
});
type Step = typeof StepScreenDef;

/** Чтение экрана: счёт чтений, задержка и отказ по указке теста. */
const readMark = async (
  world: World,
): Promise<Result<{ mark: string }, DomainError>> => {
  world.loads += 1;
  world.reads = (world.reads ?? 0) + 1;
  const at = world.reads;
  await world.gate;
  const { failure, mark } = world;
  if (failure === undefined) world.read = at;
  return failure === undefined ? ok({ mark }) : err(failure);
};

class ChatCode extends ScreenCode<Chat> {
  override readonly actions: Partial<ActionSteps<Chat>> = {
    ask: {
      command: () => ({ taskId: '00000000-0000-4000-8000-0000000000b1' }),
      done: () => ChatScreenDef.at({}),
    },
    mark: {
      command: () => ({ taskId: '00000000-0000-4000-8000-0000000000b2' }),
      done: () => ChatScreenDef.at({}),
    },
    stop: { done: () => HallScreenDef.at({}) },
    close: {
      command: () => ({ taskId: '00000000-0000-4000-8000-0000000000b3' }),
      done: () => ({ exit: 'closed' as const }),
    },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load(): Promise<Result<{ mark: string }, DomainError>> {
    return readMark(this.world);
  }
}

class StepCode extends ScreenCode<Step> {
  override readonly actions: Partial<ActionSteps<Step>> = {
    report: {
      command: () => ({ taskId: TASK }),
      done: () => StepScreenDef.at({}),
      caught: () => StepScreenDef.at({}),
    },
    retreat: {
      command: () => ({ taskId: TASK }),
      done: () => HallScreenDef.at({}),
      caught: () => HallScreenDef.at({}),
    },
    finish: {
      command: () => ({ taskId: TASK }),
      done: () => ({ exit: 'finished' as const }),
    },
    done: {
      command: () => ({ taskId: TASK }),
      done: () => StepScreenDef.at({}),
    },
    previous: {
      done: () => {
        this.world.calls.push('previous');
        return StepScreenDef.at({});
      },
    },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load(): Promise<Result<{ mark: string }, DomainError>> {
    return readMark(this.world);
  }
}

class HallCode extends ScreenCode<Hall> {
  override readonly actions: Partial<ActionSteps<Hall>> = {
    go: { done: () => LessonScreenDef.at({}) },
  };
  constructor(private readonly world: World) {
    super();
  }
  override async load(): Promise<Result<{ title: string }, DomainError>> {
    const { hall } = this.world;
    return hall === undefined ? ok({ title: 'Список' }) : err(hall);
  }
}

class LessonCode extends ScreenCode<Lesson> {
  override readonly actions: Partial<ActionSteps<Lesson>> = {
    done: {
      command: () => ({ taskId: '00000000-0000-4000-8000-0000000000a1' }),
      done: () => LessonScreenDef.at({}),
    },
    launch: {
      command: () => ({ taskId: '00000000-0000-4000-8000-0000000000a2' }),
      done: () => LessonScreenDef.at({}),
    },
    skip: {
      done: () => {
        this.world.calls.push('skip');
        return LessonScreenDef.at({});
      },
    },
    remark: {
      command: () => ({ taskId: '00000000-0000-4000-8000-0000000000a3' }),
      done: () => LessonScreenDef.at({}),
    },
    grade: {
      done: () => ({
        to: LessonScreenDef.at({}),
        note: LessonScreenDef.notes.graded.with(),
      }),
    },
    leave: {
      command: () => ({ taskId: TASK }),
      done: () => HallScreenDef.at({}),
    },
  };
  override readonly locals = {
    fold: (state: StateOf<Lesson>): StateOf<Lesson> => ({ open: !state.open }),
  };
  constructor(private readonly world: World) {
    super();
  }
  override initialState(): StateOf<Lesson> {
    return { open: true };
  }
  override async load(): Promise<Result<{ mark: string }, DomainError>> {
    return readMark(this.world);
  }
}

const LessonModuleDef = UiModuleDef.define({
  name: 'silentLesson',
  label: 'Урок',
  description: 'Урок под молчанием.',
  screens: [LessonScreenDef, HallScreenDef, ChatScreenDef, StepScreenDef],
  stories: [],
});
const SetDef = UiSetDef.define({
  name: 'silentUi',
  label: 'Набор урока',
  description: 'Урок.',
  app: ExampleAppDef,
  modules: [LessonModuleDef],
});
const AppDef = UiAppDef.define({
  name: 'silentDialog',
  label: 'Урок',
  description: 'Приложение урока.',
  set: SetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Урок',
      description: 'Урок.',
      address: LessonScreenDef.at({}),
    },
    hall: {
      label: 'Список',
      description: 'Список.',
      address: HallScreenDef.at({}),
    },
    chat: {
      label: 'Разговор',
      description: 'Разговор.',
      address: ChatScreenDef.at({}),
    },
    step: {
      label: 'Шаг',
      description: 'Шаг.',
      address: StepScreenDef.at({}),
    },
  },
});
const viewsOf = (world: World, caught: Record<string, string> = {}) =>
  AppChatViews.ofSet(SetDef, [
    ChatViews.of(LessonModuleDef, [
      ScreenPresenter.of(LessonScreenDef, {
        render: (view, kit) => {
          if (view.data?.mark === 'сломан') throw new Error('render-mark');
          const text = LESSON(view.data?.mark ?? '');
          return world.bare ? kit.message(text, []) : kit.message(text);
        },
      }),
      ScreenPresenter.for(HallScreenDef, () => 'Список'),
      ScreenPresenter.of(ChatScreenDef, {
        render: (view, kit) => {
          const text = LESSON(view.data?.mark ?? '');
          return world.bare ? kit.message(text, []) : kit.message(text);
        },
        caught,
      }),
      ScreenPresenter.for(StepScreenDef, ({ data }) =>
        LESSON(data?.mark ?? ''),
      ),
    ]),
  ]);

/** Эпохи не повторяются и после «перезапуска» на том же мессенджере. */
let epoch = 0;

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const sceneOf = (
  world: World = { mark: 'не выполнен', loads: 0, calls: [] },
  messenger = MemoryMessenger.editing(),
  snapshot?: ConversationSnapshot,
  caught?: Record<string, string>,
  home: 'start' | 'hall' | 'chat' | 'step' = 'start',
) => {
  let ids = messenger.journal.length * 100;
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(SetDef, [
      CodeLoaders.of(LessonModuleDef, [
        CodeLoader.screen(LessonScreenDef, async () => new LessonCode(world)),
        CodeLoader.screen(HallScreenDef, async () => new HallCode(world)),
        CodeLoader.screen(ChatScreenDef, async () => new ChatCode(world)),
        CodeLoader.screen(StepScreenDef, async () => new StepCode(world)),
      ]),
    ]),
  );
  const conversation = new Conversation(
    {
      app: AppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: {
        context: async () => {
          if (world.broken) throw new Error('ctx-mark');
          return testRenderContext;
        },
      },
      traces: new DialogTraces(() => `r-${++ids}`),
      views: viewsOf(world, caught),
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: testUuid(1),
      home,
      requestIds: () => `form-${++ids}`,
      epochs: () => {
        epoch += 1;
        return `e${epoch.toString(36).padStart(4, '0')}`;
      },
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
  const send = async (signal: object) => {
    await conversation.receive({ ...head(), ...signal } as never);
    await conversation.settled();
  };
  const pressRef = (ref: string) =>
    send({ kind: 'press', ref, press: `p-${ids}` });
  /** Сервис молчит: дело отвечает «недоступен», чтение тоже. */
  const silence = () => {
    world.failure = SILENCE;
    kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
  };
  return {
    world,
    kit,
    messenger,
    conversation,
    refOf,
    pressRef,
    silence,
    enter: (entry = 'start') => send({ kind: 'enter', entry }),
    press: (label: string) => pressRef(refOf(label)),
    signal: send,
    text: (text: string) => send({ kind: 'text', text }),
    /** Сервис ожил. */
    recover: (mark = world.mark) => {
      world.mark = mark;
      world.failure = undefined;
      kit.ucs.answer(CompleteTaskUcDef, ok({}));
    },
    refuseReads: (error: DomainError) => {
      world.failure = error;
    },
    tick: async () => {
      const more = kit.clock.tick();
      await conversation.settled();
      return more;
    },
    emit: async (eventId: string) => {
      kit.refresh.emit({
        event: 'taskCreated',
        eventId,
        trace: Trace.fromEvent({ eventId, correlationId: eventId }).toJSON(),
      });
      await conversation.settled();
    },
    runs: () => kit.ucs.calls.length,
    body: () => PlainText.of(last().text),
    labels: () => last().options.map((o) => o.label),
    shows: () => shown().length,
    /** Ответы на нажатия текстом и заметки без кнопок после отметки. */
    said: (from: number) =>
      messenger.journal.slice(from).flatMap((item) => {
        if (item.op === 'answered')
          return item.text === undefined ? [] : [item.text];
        if (item.op !== 'sent' && item.op !== 'edited') return [];
        return [PlainText.of(item.message.text)];
      }),
    mark: () => messenger.journal.length,
  };
};
type Scene = ReturnType<typeof sceneOf>;

/** Вид отказа чтения, когда сервис молчит, — без слов беседы. */
const SILENCE_SHOWN = 'Сейчас не получилось';

/** «Выполнено», сервис молчит, экран перечитать не вышло. */
const silent = async (label = 'Выполнено') => {
  const s = sceneOf();
  await s.enter();
  const before = s.labels();
  s.silence();
  await s.press(label);
  if (label === 'Запустить') await s.press('Да');
  return { s, before };
};

const PRESSES: readonly [string, (s: Scene) => Promise<void>][] = [
  ['та же кнопка', (s) => s.press('Выполнено')],
  ['другое дело', (s) => s.press('Пропустить')],
  ['дело с вопросом', (s) => s.press('Запустить')],
  ['дело с полями', (s) => s.press('Заметка')],
  ['локальное', (s) => s.press('Свернуть')],
  ['текст основному', (s) => s.text('слово')],
];

describe('Дело без ответа и чтение без ответа — прежний экран', () => {
  test.each(['Выполнено', 'Запустить'])(
    '«%s»: вид и кнопки прежние, слова об исходе один раз',
    async (label) => {
      const { s, before } = await silent(label);

      expect(s.body()).toBe(KEPT);
      expect(s.labels()).toEqual(before);
      expect(s.world.loads).toBe(2);
      expect(s.runs()).toBe(1);
    },
  );

  test.each(PRESSES)(
    'сервис молчит, %s: дело не ушло, экран на месте',
    async (_n, press) => {
      const { s } = await silent();
      const from = s.mark();

      await press(s);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.said(from)).toEqual([NOT_REREAD]);
      expect(s.body()).toBe(KEPT);
      expect(s.world.loads).toBe(3);
    },
  );

  test.each(PRESSES)(
    'сервис ответил, %s: свежий экран, дело не ушло',
    async (_n, press) => {
      const { s } = await silent();
      s.recover('выполнен');

      await press(s);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('выполнен')}`);
    },
  );

  test('дело исполнилось, а вид прежний: первое нажатие проверяет, второе — уже решение человека', async () => {
    const { s } = await silent();
    s.recover();

    await s.press('Выполнено');
    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);

    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('второй тап, посланный до ответа, дела не повторяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.silence();
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('сервис ожил сам, вид тот же: пометка снята, слова об исходе остались, нажатие исполняет', async () => {
    const { s } = await silent();
    s.recover();

    await s.tick();

    expect(s.body()).toBe(`${UNSURE}\n\n${LESSON('не выполнен')}`);
    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('сервис ожил сам, вид другой: свежий экран без прежних слов', async () => {
    const { s } = await silent();
    s.recover('выполнен');

    await s.emit('e-1');

    expect(s.body()).toBe(LESSON('выполнен'));
  });

  test('повторы кончились — ничего нового не прислано, нажатие проверяет', async () => {
    const { s } = await silent();
    const shows = s.shows();
    while (await s.tick()) {}

    expect(s.shows()).toBe(shows);
    await s.press('Выполнено');
    expect(s.runs()).toBe(1);
  });

  test('определённый отказ чтения встаёт вместо вида', async () => {
    const { s } = await silent();
    s.refuseReads(DENIED);

    await s.press('Выполнено');

    expect(s.runs()).toBe(1);
    expect(s.body()).not.toContain('Урок');
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });

  test('перезапуск бота, вид тот же: нажатие проверяет, а не исполняет', async () => {
    const { s } = await silent();
    s.recover();
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
    expect(next.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
    await next.press('Выполнено');
    expect(next.runs()).toBe(1);
  });

  test('перезапуск бота, сервис всё ещё молчит: дело не ушло', async () => {
    const { s } = await silent();
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());
    const from = next.mark();

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
  });

  test('перезапуск, сервис всё ещё молчит: над отказом «Экран обновился.» не стоит', async () => {
    const { s } = await silent();
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
    expect(next.labels()).toEqual(['Повторить', 'В начало']);
    expect(next.body()).toBe(SILENCE_SHOWN);

    next.recover();
    await next.press('Повторить');
    await next.press('Выполнено');

    expect(next.runs()).toBe(1);
  });

  test('перезапуск, доступ отобран: это ответ, слова беседы над отказом как были', async () => {
    const { s } = await silent();
    s.refuseReads(DENIED);
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
    expect(next.body().startsWith(`${CHECKED}\n\n`)).toBe(true);
  });

  test('мастер: «Закрыть ввод» при молчании — прежний экран, дело с полями заново не открыто', async () => {
    const s = sceneOf();
    await s.enter();
    const before = s.labels();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.silence();
    await s.press(WIZARD_TEXTS.send);
    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.closeYes);

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.inputUnsure}\n\n${BEHIND}\n\n${LESSON('не выполнен')}`,
    );
    expect(s.labels()).toEqual(before);
    await s.press('Заметка');
    expect(s.runs()).toBe(1);
    expect(s.labels()).toEqual(before);
  });

  test('мастер жив под сомнением: повтор отправки прежним ключом', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.silence();
    await s.press(WIZARD_TEXTS.send);
    await s.emit('e-1');
    await s.press(WIZARD_TEXTS.send);

    const ids = s.kit.ucs.calls.map(
      (call) => JSON.stringify(call).match(/form-\d+/)?.[0],
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
  });

  test('второй тап до ответа, чтение удалось сразу: дела не повторяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('мессенджер не правит: оживший экран — новым сообщением, пометки нет', async () => {
    const s = sceneOf(
      { mark: 'не выполнен', loads: 0, calls: [] },
      MemoryMessenger.windowed(() => 0),
    );
    await s.enter();
    s.silence();
    await s.press('Выполнено');
    const shows = s.shows();
    s.recover();

    await s.tick();

    expect(s.shows()).toBe(shows + 1);
    expect(s.body()).toBe(`${UNSURE}\n\n${LESSON('не выполнен')}`);
    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('нажатие, пока ядро повторяет чтение, ждёт его, а не читает следом', async () => {
    const { s } = await silent();
    const ref = s.refOf('Выполнено');
    let open = () => {};
    s.world.gate = new Promise((resolve) => {
      open = resolve;
    });
    s.kit.clock.tick();
    const pressed = s.pressRef(ref);
    await Bun.sleep(5);
    open();
    await pressed;

    expect(s.world.loads).toBe(3);
    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(KEPT);
  });

  test('представление упало на свежих данных — выход «Повторить», причина сказана', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, () => {
      s.world.mark = 'сломан';
      return err(ErrorDef.serialize(SILENCE));
    });

    await expect(s.press('Выполнено')).rejects.toThrow('render-mark');

    expect(s.body()).toBe(`${UNSURE}\n\nЭкран не открылся`);
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });
});

/** Дело исполнено, экран перечитать не вышло. */
const succeeded = async (label = 'Выполнено') => {
  const s = sceneOf();
  await s.enter();
  const before = s.labels();
  s.world.failure = SILENCE;
  s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
  await s.press(label);
  if (label === 'Запустить') await s.press('Да');
  return { s, before };
};
const HINTED = (lead: string) =>
  `${lead}\n\n${BEHIND}\n\n${LESSON('не выполнен')}`;

describe('Дело удалось, экран не прочитан', () => {
  test.each([
    ['Выполнено', DONE, 1],
    ['Запустить', DONE, 1],
    ['Оценить', 'Оценка принята.', 0],
  ] as const)(
    '«%s»: слова об успехе, прежний вид, одно чтение',
    async (label, lead, runs) => {
      const { s, before } = await succeeded(label);

      expect(s.body()).toBe(HINTED(lead));
      expect(s.labels()).toEqual(before);
      expect(s.world.loads).toBe(2);
      expect(s.runs()).toBe(runs);
    },
  );

  test.each(PRESSES)('сервис молчит, %s: дело не ушло', async (_n, press) => {
    const { s } = await succeeded();
    const from = s.mark();

    await press(s);

    expect(s.runs()).toBe(1);
    expect(s.world.calls).toEqual([]);
    expect(s.said(from)).toEqual([NOT_REREAD]);
    expect(s.body()).toBe(HINTED(DONE));
  });

  test.each(PRESSES)(
    'сервис ответил, %s: свежий экран без «Проверь»',
    async (_n, press) => {
      const { s } = await succeeded();
      s.recover('выполнен');

      await press(s);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${STALE}\n\n${LESSON('выполнен')}`);
    },
  );

  test('сервис ожил сам, вид тот же: слова об успехе остались, строка о нажатии ушла', async () => {
    const { s } = await succeeded();
    s.recover();

    await s.tick();

    expect(s.body()).toBe(`${DONE}\n\n${LESSON('не выполнен')}`);
  });

  test('второй тап до ответа дела не повторяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('чтение удалось — слов «Готово.» нет', async () => {
    const s = sceneOf();
    await s.enter();
    s.recover('выполнен');

    await s.press('Выполнено');

    expect(s.body()).toBe(LESSON('выполнен'));
  });

  test('доступ отобран делом — отказ вместо вида, как был', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    s.refuseReads(DENIED);

    await s.press('Выполнено');

    expect(s.body()).not.toContain('Урок');
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });

  test('мастер снят: прежний вид, кнопка дела с полями проверяет', async () => {
    const s = sceneOf();
    await s.enter();
    const before = s.labels();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));

    await s.press(WIZARD_TEXTS.send);

    expect(s.body()).toBe(HINTED(DONE));
    expect(s.conversation.snapshot().draft).toBeUndefined();
    await s.press('Заметка');
    expect(s.labels()).toEqual(before);
    expect(s.runs()).toBe(1);
  });

  test('перезапуск бота: нажатие показывает, а не исполняет', async () => {
    const { s } = await succeeded();
    s.recover();
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
    expect(next.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
  });
});

const CONFLICT = CoreErrors.VERSION_CONFLICT.make({
  aggregate: 'Task',
  uuid: TASK,
});

describe('Своя заметка экрана, экран не прочитан (R-188)', () => {
  test('совет один — свой; ниже факт, а нажатие после ответа сервиса показывает экран и не исполняет', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.press('Оценить');

    expect(s.body()).toBe(HINTED('Оценка принята.'));
    delete s.world.failure;
    await s.press('Выполнено');

    expect(s.runs()).toBe(0);
    expect(s.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
  });
});

describe('Конфликт версий, экран не прочитан', () => {
  test('без мастера: прежний вид, нажатие проверяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));

    await s.press('Выполнено');
    expect(s.body()).toBe(HINTED('Здесь уже что-то изменилось'));
    await s.press('Выполнено');

    expect(s.runs()).toBe(1);
  });

  test('с мастером: ввод и шаг на месте, после ответа отправка уходит', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));
    const from = s.mark();
    await s.press(WIZARD_TEXTS.send);
    expect(s.said(from)[0]).toBe(NOT_REREAD);
    expect(s.labels()).toContain(WIZARD_TEXTS.send);

    s.recover();
    await s.press(WIZARD_TEXTS.send);

    expect(s.runs()).toBe(2);
    expect(s.body()).toBe(LESSON('не выполнен'));
  });
});

const OLD_BUTTONS = [
  'Выполнено',
  'Пропустить',
  'Запустить',
  'Заметка',
  'Свернуть',
];

describe('Слова и гонка', () => {
  test.each(OLD_BUTTONS)(
    'ожил сам, вид тот же, прежняя кнопка «%s»: показ, а не дело',
    async (label) => {
      const { s, before } = await silent();
      const ref = s.refOf(label);
      s.recover();
      await s.tick();

      await s.pressRef(ref);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
      expect(s.labels()).toEqual(before);
    },
  );

  test.each(OLD_BUTTONS)(
    'нажатие «%s» одновременно с оживлением: показ, а не дело',
    async (label) => {
      const { s } = await silent();
      const ref = s.refOf(label);
      s.recover();

      await Promise.all([s.tick(), s.pressRef(ref)]);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
    },
  );

  test('ожил и снова замолчал, прежняя кнопка: «обновился» над пометкой не сказано', async () => {
    const { s } = await silent();
    const ref = s.refOf('Выполнено');
    s.recover();
    await s.tick();
    s.world.failure = SILENCE;
    await s.emit('e-1');

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(
      `Эта кнопка устарела.\n\n${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('ожил сам после удачного дела, прежняя кнопка: показ, а не дело', async () => {
    const { s } = await succeeded();
    const ref = s.refOf('Выполнено');
    s.recover();
    await s.tick();

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
  });

  test('ожил и ещё раз перечитан по событию: прежняя кнопка всё ещё показывает', async () => {
    const { s } = await silent();
    const ref = s.refOf('Выполнено');
    s.recover();
    await s.tick();
    await s.emit('e-1');
    await s.emit('e-2');

    await s.pressRef(ref);
    expect(s.runs()).toBe(1);

    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('ожил сам, кнопка нового показа исполняет', async () => {
    const { s } = await silent();
    s.recover();
    await s.tick();

    await s.press('Выполнено');

    expect(s.runs()).toBe(2);
  });

  test('второй тап до ответа: слова об исходе не потеряны', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('«Экран обновился. Проверь…» в следующие показы не переезжает', async () => {
    const { s } = await silent();
    s.recover();
    await s.press('Выполнено');
    expect(s.body()).toContain(CHECKED);
    s.world.failure = SILENCE;
    await s.emit('e-1');
    while (await s.tick()) {}

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('обычный несвежий вид: прежняя пометка, о нажатии ни слова', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = SILENCE;
    await s.emit('e-1');
    while (await s.tick()) {}

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('свой текст экрана остаётся как есть, под ним — строка о нажатии', async () => {
    const own = 'Полис не отвечает.';
    const s = sceneOf(
      undefined,
      undefined,
      undefined,
      { SERVICE_UNAVAILABLE: own },
      'chat',
    );
    await s.enter('chat');
    s.silence();

    await s.press('Отметить');

    expect(s.body()).toBe(HINTED(own));
  });

  test('«Ещё» под сомнением: читает заново, слова о деле на месте', async () => {
    const s = sceneOf(
      undefined,
      MemoryMessenger.windowed(() => 0),
    );
    await s.enter();
    s.silence();
    await s.press('Выполнено');
    const loads = s.world.loads;

    await s.press('Ещё');

    expect(s.world.loads).toBe(loads + 1);
    expect(s.body()).toBe(KEPT);
  });

  test('действие с переходом под сомнением проверяет, а не уводит', async () => {
    const { s } = await silent();

    await s.press('К списку');

    expect(s.body()).toBe(KEPT);
    s.recover();
    await s.press('К списку');
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('«Назад» и команда справки под сомнением не проверяют', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'hall');
    await s.enter('hall');
    await s.press('К уроку');
    s.silence();
    await s.press('Выполнено');
    const { loads } = s.world;
    const back = s.refOf('Назад');
    await s.signal({ kind: 'help' });
    expect(s.world.loads).toBe(loads);

    await s.pressRef(back);

    expect(s.world.loads).toBe(loads);
    expect(s.body()).toBe('Список');
  });

  test('«Закрыть ввод», когда экран уже ожил: о неизвестном исходе сказано', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    await s.press(WIZARD_TEXTS.send);

    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.closeYes);

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.inputUnsure}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('ввод без отправки: «Ввод отменён.»', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.cancelYes);

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.cancelled}\n\n${LESSON('не выполнен')}`,
    );
  });
});

/** Разговор: «Отметить», сервис молчит, экран перечитать не вышло. */
const silentTalk = async () => {
  const s = sceneOf(undefined, undefined, undefined, undefined, 'chat');
  await s.enter('chat');
  s.silence();
  await s.press('Отметить');
  return s;
};

describe('Разговор под сомнением', () => {
  test('вопрос текстом при молчании не уходит', async () => {
    const s = await silentTalk();

    await s.text('вопрос');

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(KEPT);
  });

  test('вопрос текстом при ответившем сервисе показывает экран и не уходит', async () => {
    const s = await silentTalk();
    s.recover();

    await s.text('вопрос');

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('позднее нажатие, пока проверяется вопрос: дело не ушло', async () => {
    const s = await silentTalk();
    const ref = s.refOf('Отметить');
    s.recover();

    await Promise.all([s.text('вопрос'), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('позднее нажатие, а вопрос кончился неизвестным исходом: дело не ушло', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'chat');
    await s.enter('chat');
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    const ref = s.refOf('Отметить');

    await Promise.all([s.text('вопрос'), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('позднее нажатие без сомнения повторяется на новом виде, как было', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'chat');
    await s.enter('chat');
    s.recover();
    const ref = s.refOf('Отметить');

    await Promise.all([s.text('вопрос'), s.pressRef(ref)]);

    expect(s.runs()).toBe(2);
  });
});

describe('Действие вместо «Назад» под сомнением', () => {
  const stepped = async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.silence();
    await s.press('Выполнено');
    return s;
  };
  const WAYS: readonly [string, (s: Scene) => Promise<void>][] = [
    ['кнопкой', (s) => s.press('К прошлому')],
    ['сигналом «назад»', (s) => s.signal({ kind: 'back' })],
  ];

  test.each(WAYS)('%s: сначала проверка, дело — следующим', async (_n, go) => {
    const s = await stepped();

    await go(s);
    s.recover();
    await go(s);

    expect(s.world.calls).toEqual([]);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
    await go(s);
    expect(s.world.calls).toEqual(['previous']);
  });
});

describe('Под сомнением: прочие виды и мессенджеры', () => {
  test('конфликт на повторе отправки: прежние кнопки экрана показывают, а не исполняют', async () => {
    const s = sceneOf();
    await s.enter();
    const ref = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.silence();
    await s.press(WIZARD_TEXTS.send);
    s.recover();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));
    await s.press(WIZARD_TEXTS.send);

    await s.pressRef(ref);

    expect(s.runs()).toBe(2);
  });

  test('мессенджер без ответа на нажатие: о неудачной проверке — сообщением', async () => {
    const { pressAnswer: _, ...capabilities } = EDITING_CAPABILITIES;
    const s = sceneOf(undefined, new MemoryMessenger({ capabilities }));
    await s.enter();
    s.silence();
    await s.press('Выполнено');
    const ref = s.refOf('Выполнено');
    const from = s.mark();

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.said(from)).toEqual([NOT_REREAD]);
    s.recover();
    await s.pressRef(ref);
    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('экран без кнопок действия: прежняя пометка, о нажатии ни слова', async () => {
    const s = sceneOf(
      { mark: 'не выполнен', loads: 0, calls: [], bare: true },
      undefined,
      undefined,
      undefined,
      'chat',
    );
    await s.enter('chat');
    s.silence();

    await s.text('вопрос');

    expect(s.messenger.chat(PEER).at(-1)?.message.options).toEqual([]);
    expect(
      PlainText.of(s.messenger.chat(PEER).at(-1)?.message.text ?? []),
    ).toBe(
      `${UNSURE}\n\n${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('проверка показала вид, на котором представление падает, — выход «Повторить»', async () => {
    const { s } = await silent();
    s.recover('сломан');

    await expect(s.press('Выполнено')).rejects.toThrow('render-mark');

    expect(s.runs()).toBe(1);
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });
});

test('слова сомнения — дословно', () => {
  expect([
    UNSURE_PRESS,
    BEHIND,
    NOT_REREAD,
    CHECKED,
    DONE,
    CONVERSATION_TEXTS.inputUnsure,
  ]).toEqual([
    'Получилось ли, пока неизвестно. Нажми кнопку действия — покажу, как сейчас.',
    'Обновить не получилось — показано то, что было.',
    'Пока не получается. Попробуй позже.',
    'Вот как сейчас. Проверь, прежде чем повторить.',
    'Готово.',
    'Ввод закрыт. Получилось ли, неизвестно.',
  ]);
});

/** Последняя по времени кнопка с подписью `label`, где бы она ни была показана. */
const latest = (messenger: MemoryMessenger, label: string): string => {
  const ref = messenger.journal
    .flatMap((item) =>
      item.op === 'sent' || item.op === 'edited' ? item.message.options : [],
    )
    .findLast((option) => option.label === label)?.ref;
  if (ref === undefined) throw new Error(`нет «${label}»`);
  return ref;
};

/** Перезапуск бота из снимка; сервис отвечает. */
const reborn = (s: Scene, home: 'start' | 'step' = 'start') => {
  const next = sceneOf(
    s.world,
    s.messenger,
    JSON.parse(JSON.stringify(s.conversation.snapshot())),
    undefined,
    home,
  );
  next.recover();
  return next;
};

describe('Перезапуск на шаге мастера под сомнением', () => {
  test.each([
    ['исход неизвестен', false],
    ['дело удалось, чтение молчит', true],
  ] as const)('%s: прежние кнопки дела не повторяют', async (_n, succeeded) => {
    const s = sceneOf();
    await s.enter();
    const first = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    s.silence();
    if (succeeded) s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.pressRef(first);
    const doubted = latest(s.messenger, 'Выполнено');
    // Шаг мастера снова перед человеком.
    await s.text('метка');
    expect(s.runs()).toBe(1);
    s.recover();

    for (const ref of [first, doubted]) {
      const next = reborn(s);
      await next.pressRef(ref);
      expect(next.runs()).toBe(0);
    }

    // Ввод цел: «Отправить» сначала показывает шаг заново, потом отправляет.
    const send = latest(s.messenger, WIZARD_TEXTS.send);
    const next = reborn(s);
    await next.pressRef(send);
    expect(next.runs()).toBe(0);
    await next.press(WIZARD_TEXTS.send);
    expect(next.runs()).toBe(1);
  });
});

describe('«Готово.» — только когда дело точно сделано', () => {
  const unread = async (home: 'start' | 'chat' | 'step', label: string) => {
    const s = sceneOf(undefined, undefined, undefined, undefined, home);
    await s.enter(home);
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.press(label);
    return s;
  };
  const DATA = `${BEHIND}\n\n${LESSON('не выполнен')}`;

  test('пойманный неизвестный исход — не «Готово.», а «проверь»', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.silence();

    await s.press('Доложить');

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${UNSURE_PRESS}\n\n${LESSON('не выполнен')}`);
  });

  test('у экрана есть `catches`, отказа не было — «Готово.»', async () => {
    const s = await unread('chat', 'Отметить');

    expect(s.body()).toBe(`${CONVERSATION_TEXTS.done}\n\n${DATA}`);
  });

  test('действие без вызова: дела не было', async () => {
    const s = await unread('start', 'Пропустить');

    expect(s.world.calls).toEqual(['skip']);
    expect(s.body()).toBe(DATA);
  });
});

describe('Дело с переходом удалось, а контекст не собрался', () => {
  /** Дело прошло, порт `contexts` бросил на пути к новому экрану. */
  const thrown = async (
    home: 'start' | 'chat' | 'step',
    label: string,
    s = sceneOf(undefined, undefined, undefined, undefined, home),
  ) => {
    await s.enter(home);
    s.recover();
    s.world.broken = true;
    const ref = s.refOf(label);
    await expect(s.pressRef(ref)).rejects.toThrow('ctx-mark');
    return { s, ref };
  };
  const SHOWN = (lead: string) => `${lead}\n\n${LESSON('не выполнен')}`;

  test('переход: прежняя кнопка сначала проверяет', async () => {
    const { s, ref } = await thrown('start', 'К списку');

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(SHOWN(STALE));
  });

  test('выход: пока порт бросает, дело не уходит; ожил — сначала показ, потом дело', async () => {
    const { s, ref } = await thrown('step', 'Завершить');
    await expect(s.pressRef(ref)).rejects.toThrow('ctx-mark');
    s.world.broken = false;
    const { loads } = s.world;

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.world.loads).toBeGreaterThan(loads);
    expect(s.body()).toBe(SHOWN(STALE));

    await s.press('Завершить');

    expect(s.runs()).toBe(2);
  });

  test('выход: показ вида заново сомнения не снимает', async () => {
    const { s, ref } = await thrown('step', 'Завершить');
    s.world.broken = false;
    await s.signal({ kind: 'cancel' });
    const { loads } = s.world;

    await s.pressRef(ref);

    expect(s.world.loads).toBeGreaterThan(loads);
    expect(s.body()).toBe(SHOWN(STALE));
    expect(s.runs()).toBe(1);
  });

  test('выход, чтение молчит: прежний вид и ответ о неудачной проверке', async () => {
    const { s, ref } = await thrown('step', 'Завершить');
    s.world.broken = false;
    s.world.failure = SILENCE;
    const before = s.body();
    const from = s.mark();

    await s.pressRef(ref);

    expect(s.said(from)).toEqual([NOT_REREAD]);
    expect(s.body()).toBe(before);
    expect(s.runs()).toBe(1);

    s.recover();
    await s.pressRef(ref);

    expect(s.body()).toBe(SHOWN(STALE));
    expect(s.runs()).toBe(1);
  });

  test('выход, доступ отобран: отказ встаёт вместо вида', async () => {
    const { s, ref } = await thrown('step', 'Завершить');
    s.world.broken = false;
    s.refuseReads(DENIED);

    await s.pressRef(ref);

    expect(s.labels()).toEqual(['Повторить', 'В начало']);
    expect(s.runs()).toBe(1);
  });

  test('выход с разговора: позднее нажатие на открытый заново экран не переносится', async () => {
    const { s } = await thrown('chat', 'Завершить разговор');
    s.world.broken = false;
    const ref = s.refOf('Отметить');

    await Promise.all([s.text('вопрос'), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('уход кодом экрана (`caught`): проверка предупреждает о повторе', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.silence();
    s.world.failure = undefined;
    s.world.broken = true;
    const ref = s.refOf('Отступить');
    await expect(s.pressRef(ref)).rejects.toThrow('ctx-mark');
    s.world.broken = false;

    await s.pressRef(ref);

    expect(s.body()).toBe(SHOWN(CHECKED));
    expect(s.runs()).toBe(1);
  });
});

describe('Проверка предупреждает о повторе только после неизвестного исхода', () => {
  test.each([
    ['удача без чтения', false, STALE],
    ['отказ, показанный кодом экрана', true, CHECKED],
  ] as const)('%s', async (_n, silentUc, lead) => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.silence();
    if (!silentUc) s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.press('Доложить');
    s.recover();

    await s.press('Доложить');

    expect(s.body()).toBe(`${lead}\n\n${LESSON('не выполнен')}`);
  });

  test('чтение живо: удача без слов о проверке', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.recover();

    await s.press('Доложить');

    expect(s.body()).toBe(LESSON('не выполнен'));
    await s.press('Доложить');
    expect(s.runs()).toBe(2);
  });
});

describe('Защиты от второго вызова', () => {
  const launched = (s: Scene) =>
    s.kit.ucs.calls.map(
      (call) => /0000000000(a\d)/.exec(JSON.stringify(call))?.[1],
    );

  test('конфликт версий на мастере после неизвестного исхода: старая кнопка не исполняет', async () => {
    const s = sceneOf();
    await s.enter();
    const first = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    s.silence();
    await s.pressRef(first);
    await s.text('метка');
    s.recover();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));
    await s.press(WIZARD_TEXTS.send);
    s.recover();

    await s.pressRef(first);

    expect(launched(s)).toEqual(['a1', 'a3']);
  });

  test('проверка переводит черновик: «Отправить» срабатывает с первого раза', async () => {
    const s = sceneOf();
    await s.enter();
    const first = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    const send = s.refOf(WIZARD_TEXTS.send);
    s.silence();
    await s.pressRef(first);
    s.recover();
    await s.pressRef(first);

    await s.pressRef(send);

    expect(launched(s)).toEqual(['a1', 'a3']);
  });
});

// Все короткие последовательности жестов и сбоев — с одним утверждением:
// кнопка, чей показ опирается на чтение не позже прошлого вызова того же
// дела, этого дела не вызывает.

const LETTERS = [
  'старая',
  'текущая',
  'молчит',
  'удача без чтения',
  'дело молчит',
  'ожил',
  'срок',
  'текст',
  'ожил и перезапуск',
  'контекст бросает',
] as const;
type Letter = (typeof LETTERS)[number];
const isPress = (letter: Letter) => letter === 'старая' || letter === 'текущая';
/** Смена состояния сервиса: две подряд ничего не добавляют. */
const isMode = (letter: Letter) =>
  letter === 'молчит' ||
  letter === 'удача без чтения' ||
  letter === 'дело молчит' ||
  letter === 'ожил';

type Explored = {
  readonly name: string;
  readonly home: 'start' | 'chat' | 'step';
  /** Подпись кнопки, которую жмут. */
  readonly label: string;
  readonly open: (s: Scene) => Promise<void>;
  readonly depth: number;
  /**
   * Жмут кнопку с переходом или выходом: среди жестов — «контекст бросает».
   * Прочим состояниям он только растит перебор: новый экран они не открывают.
   */
  readonly leaves?: true;
};

const EXPLORED: readonly Explored[] = [
  {
    name: 'экран',
    home: 'start',
    label: 'Выполнено',
    open: async () => {},
    depth: 4,
  },
  {
    name: 'ввод мастера',
    home: 'start',
    label: 'Выполнено',
    open: async (s) => {
      await s.press('Заметка');
      await s.text('слово');
    },
    // Глубже прочих: до двойного дела после перезапуска пять жестов.
    depth: 5,
  },
  {
    name: 'стоит подтверждение',
    home: 'start',
    label: 'Выполнено',
    open: (s) => s.press('Запустить'),
    depth: 4,
  },
  {
    name: '«Да»',
    home: 'start',
    label: 'Да',
    open: (s) => s.press('Запустить'),
    depth: 4,
  },
  {
    name: 'разговор',
    home: 'chat',
    label: 'Отметить',
    open: async () => {},
    depth: 4,
  },
  {
    name: 'переход',
    home: 'start',
    label: 'К списку',
    open: async () => {},
    depth: 4,
    leaves: true,
  },
  {
    name: 'выход',
    home: 'step',
    label: 'Завершить',
    open: async () => {},
    depth: 4,
    leaves: true,
  },
];

/** Бросок порта `contexts` — часть сценария, прочее — дефект. */
const portThrew = (error: unknown) => {
  if (!String(error).includes('ctx-mark')) throw error;
};

/** Прогон слова; `true` — дело вызвано кнопкой, показанной до прошлого вызова. */
const violates = async (state: Explored, word: readonly Letter[]) => {
  const world: World = { mark: 'м', loads: 0, calls: [] };
  const messenger = MemoryMessenger.editing();
  const runs: { readonly uc: string; readonly read: number }[] = [];
  /** Последнее удачное чтение к первому показу кнопки. */
  const basis = new Map<string, number>();
  let pressed: number | undefined;
  let answers = true;
  let violated = false;
  let seen = 0;
  const arm = (s: Scene) =>
    s.kit.ucs.answer(CompleteTaskUcDef, (input: unknown) => {
      const uc = /0000000000([ab]\d)/.exec(JSON.stringify(input))?.[1] ?? '';
      const prior = runs.findLast((run) => run.uc === uc);
      if (pressed !== undefined && prior !== undefined) {
        violated ||= pressed <= prior.read;
      }
      runs.push({ uc, read: world.reads ?? 0 });
      return answers ? ok({}) : err(ErrorDef.serialize(SILENCE));
    });
  const note = () => {
    for (; seen < messenger.journal.length; seen += 1) {
      const item = messenger.journal[seen];
      if (item?.op !== 'sent' && item?.op !== 'edited') continue;
      for (const { ref } of item.message.options) {
        if (!basis.has(ref)) basis.set(ref, world.read ?? 0);
      }
    }
  };
  const find = (first: boolean) => {
    const found = messenger.journal
      .flatMap((item) =>
        item.op === 'sent' || item.op === 'edited' ? item.message.options : [],
      )
      .filter((option) => option.label === state.label);
    return (first ? found[0] : found.at(-1))?.ref;
  };
  const boot = (snapshot?: ReturnType<Scene['conversation']['snapshot']>) => {
    const s = sceneOf(world, messenger, snapshot, undefined, state.home);
    arm(s);
    return s;
  };
  const serve = (reads: boolean, deeds: boolean) => {
    world.failure = reads ? undefined : SILENCE;
    answers = deeds;
  };

  let s = boot();
  await s.enter(state.home);
  note();
  await state.open(s);
  note();
  for (const letter of word) {
    pressed = undefined;
    switch (letter) {
      case 'старая':
      case 'текущая': {
        const ref = find(letter === 'старая');
        if (ref !== undefined) {
          pressed = basis.get(ref);
          await s.pressRef(ref).catch(portThrew);
        }
        break;
      }
      case 'молчит':
        serve(false, false);
        break;
      case 'удача без чтения':
        serve(false, true);
        break;
      case 'дело молчит':
        serve(true, false);
        break;
      case 'ожил':
        world.broken = false;
        serve(true, true);
        break;
      case 'срок':
        await s.tick().catch(portThrew);
        break;
      case 'текст':
        await s.text('с').catch(portThrew);
        break;
      case 'контекст бросает':
        world.broken = true;
        break;
      case 'ожил и перезапуск':
        world.broken = false;
        serve(true, true);
        s = boot(JSON.parse(JSON.stringify(s.conversation.snapshot())));
        break;
    }
    note();
    if (violated) return true;
  }
  return false;
};

/** Слова до глубины состояния, кончающиеся нажатием: только оно и проверяется. */
const wordsOf = ({ depth, leaves }: Explored): Letter[][] => {
  const letters = LETTERS.filter(
    (letter) => leaves === true || letter !== 'контекст бросает',
  );
  const words: Letter[][] = [];
  const grow = (word: Letter[]) => {
    const last = word.at(-1);
    if (last !== undefined && isPress(last)) words.push(word);
    if (word.length === depth) return;
    for (const letter of letters) {
      if (word.length === depth - 1 && !isPress(letter)) continue;
      if (last !== undefined && isMode(last) && isMode(letter)) continue;
      // Оживать нечему, пока сервис не молчал.
      if (letter === 'ожил' && !word.some(isMode)) continue;
      grow([...word, letter]);
    }
  };
  grow([]);
  return words;
};

describe('Перебор жестов под сомнением: дело не вызывает кнопка старше прошлого вызова', () => {
  test.each(EXPLORED.map((state) => [state.name, state] as const))(
    '%s',
    async (_name, state) => {
      const violations: string[] = [];
      for (const word of wordsOf(state)) {
        if (await violates(state, word)) violations.push(word.join(' → '));
      }
      expect(violations.slice(0, 5)).toEqual([]);
    },
    60_000,
  );
});

// Ошибки, закрытые работой `work/archive/2027-01-02-bot-errors`: разбор — в её
// `spec.md`.
describe('Дело удалось и увело на экран, который не прочитан (DISC-UI-117)', () => {
  test('над отказом нового экрана — «Готово.»', async () => {
    const s = sceneOf();
    await s.enter();
    s.recover();
    s.world.hall = SILENCE;

    await s.press('К списку');

    expect(s.runs()).toBe(1);
    expect(s.body()).toContain('Экран не открылся');
    expect(s.body()).toStartWith(DONE);
  });

  test.each([
    ['удача — «Готово.»', true, DONE],
    ['пойман неизвестный исход — «проверь»', false, FORM_TEXTS.unsure],
  ] as const)('экран с `catches`: %s', async (_, succeeded, lead) => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.recover();
    s.world.hall = SILENCE;
    if (succeeded) s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    else s.silence();

    await s.press('Отступить');

    expect(s.runs()).toBe(1);
    expect(s.body()).toStartWith(lead);
  });
});

describe('Экран с `catches`: удача и пойманный отказ (DISC-UI-118)', () => {
  /** «Доложить» ответило `answer`, чтение после него молчит. */
  const reported = async (succeeded: boolean) => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.silence();
    if (succeeded) s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.press('Доложить');
    expect(s.runs()).toBe(1);
    return s;
  };

  test('удача: «Готово.» над прежним видом', async () => {
    const s = await reported(true);

    expect(s.body()).toStartWith(DONE);
  });

  test('удача, сервис ожил: проверка о повторе не предупреждает', async () => {
    const s = await reported(true);
    s.recover();

    await s.press('Доложить');

    expect(s.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
  });

  test('пойман неизвестный исход: сразу сказано проверить', async () => {
    const s = await reported(false);

    expect(s.body()).toStartWith(CONVERSATION_TEXTS.unsurePress);
  });
});

describe('Предложение продолжить ввод после перезапуска при молчании (DISC-UI-120)', () => {
  test.each([WIZARD_TEXTS.resume, WIZARD_TEXTS.restart])(
    '«%s»: сервис ожил — кнопка снова ведёт дальше',
    async (label) => {
      const s = sceneOf();
      await s.enter();
      await s.press('Заметка');
      await s.text('слово');
      await s.enter();
      await s.press('Заметка');
      const ref = s.refOf(label);
      const next = reborn(s);
      next.silence();
      await next.pressRef(ref);
      next.recover();
      const from = next.mark();

      await next.pressRef(ref);

      expect(next.said(from)).toEqual([`${STALE}\n\n${LESSON('не выполнен')}`]);
    },
  );
});
