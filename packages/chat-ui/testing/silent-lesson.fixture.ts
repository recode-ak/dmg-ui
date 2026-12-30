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
  ScreenCode,
  ScreenDef,
  type StateOf,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { Conversation } from '../src/conversation/conversation';
import { CONVERSATION_TEXTS } from '../src/conversation/conversation.const';
import type { ConversationSnapshot } from '../src/conversation/conversation.types';
import { DIALOG_CHANNEL } from '../src/dialog/dialog-channel.const';
import { DialogTraces } from '../src/dialog/dialog-traces';
import { PlainText } from '../src/message/plain-text';
import { AppChatViews } from '../src/view/app-chat-views';
import { ChatViews } from '../src/view/chat-views';
import { ScreenPresenter } from '../src/view/screen-presenter';
import { MemoryMessenger, type MessengerEntry } from '.';

// Дело отправлено, сервис замолчал: ни исхода, ни чтения. Прежний экран
// остаётся, а его кнопки сначала проверяют и дела второй раз не исполняют.

// Экраны «Урок», «Разговор», «Шаг» и беседа над ними: сервис молчит или отвечает
// по указке теста.

export const PEER = 'peer-a';
export { CompleteTaskUcDef };

export const TASK = '00000000-0000-4000-8000-0000000000aa';
export const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({
  service: 'polis',
});
export const DENIED = CoreErrors.ACCESS_DENIED.make({
  rule: 'isOwner',
  denyMessage: 'Нет',
});
export const {
  press: PRESS,
  checked: CHECKED,
  stale: STALE,
  notReread: NOT_REREAD,
  done: DONE,
} = CONVERSATION_TEXTS;
export const UNSURE =
  'Сервис недоступен. Записалось ли, неизвестно. Проверь, прежде чем повторить.';
export const LESSON = (mark: string) => `Урок: ${mark}`;
export const KEPT = `${UNSURE}\n\n${PRESS}\n\n${LESSON('не выполнен')}`;

export type World = {
  mark: string;
  loads: number;
  failure?: DomainError;
  /** Чтение ждёт этого. */
  gate?: Promise<void>;
  /** Представление не даёт ни одной кнопки. */
  bare?: boolean;
  /** Порт `contexts` бросает. */
  broken?: boolean;
  /** Номер последнего начатого чтения и последнего удачного. */
  reads?: number;
  read?: number;
  readonly calls: string[];
};

/** Экран, с которого пришли: у урока есть «Назад». */
export const HallScreenDef = ScreenDef.define({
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
  },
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
  override async load() {
    return ok({ title: 'Список' });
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

export const sceneOf = (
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
        CodeLoader.screen(HallScreenDef, async () => new HallCode()),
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
export type Scene = ReturnType<typeof sceneOf>;
