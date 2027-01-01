import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, ErrorText, err, ok, Trace } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  ExampleAppDef,
  ListTasksUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  FORM_TEXTS,
  NotificationDef,
  ScreenCode,
  ScreenDef,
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
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { NotificationPresenter } from '../view/notification-presenter';
import { ScreenPresenter } from '../view/screen-presenter';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type {
  ConversationSignal,
  ConversationSnapshot,
} from './conversation.types';

// Повтор безвреден (D-UI-293): сервис молчит — одна строка «можно повторить»,
// и следующее нажатие исполняет дело; без `repeat` — проверка, как прежде.

const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
const VIEW = 'Урок: не выполнен';
const AGAIN_VIEW = `${FORM_TEXTS.again}\n\n${VIEW}`;
const TASK = '00000000-0000-4000-8000-0000000000a1';

type World = {
  /** Сервис молчит: и чтение, и дело. */
  down?: boolean;
  /** Молчит только чтение: дело проходит. */
  unreadable?: boolean;
  /** Отметка на экране: чужая правка. */
  mark?: string;
  /** Мастеров «Заметка» и «Пометка» на свежем экране нет. */
  hidden?: boolean;
  /** Чтение по сигналу не догнало: повторы ядра — по команде теста. */
  timers?: (() => void)[];
  /** Узел записал снимок перед делом. */
  begun?: (snapshot: ConversationSnapshot) => void;
};

const deed = { uc: CompleteTaskUcDef, description: 'Дело.' };
/** У «Сдать» пойманных нет: удача с молчащим чтением — без неизвестного. */
const catches = [CoreErrors.SERVICE_UNAVAILABLE];
const fields = v.object({
  text: v.pipe(v.string(), v.title('Текст')),
  tag: v.pipe(v.string(), v.title('Метка')),
});

const LessonScreenDef = ScreenDef.define({
  name: 'lesson',
  label: 'Урок',
  description: 'Шаг урока.',
  reads: [],
  data: v.object({ mark: v.pipe(v.string(), v.description('Отметка')) }),
  actions: {
    done: { ...deed, catches, label: 'Выполнено', repeat: true },
    plain: { ...deed, label: 'Сдать' },
    remark: { ...deed, catches, label: 'Заметка', input: fields, repeat: true },
    strict: { ...deed, catches, label: 'Списать' },
  },
  locals: {
    tune: { label: 'Пометка', description: 'Только на экране.', input: fields },
  },
});

class LessonCode extends ScreenCode<typeof LessonScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof LessonScreenDef>> = {
    done: {
      command: () => ({ taskId: TASK }),
      done: () => LessonScreenDef.at({}),
    },
    plain: {
      command: () => ({ taskId: TASK }),
      done: () => LessonScreenDef.at({}),
    },
    remark: {
      command: () => ({ taskId: TASK }),
      done: () => LessonScreenDef.at({}),
    },
    strict: {
      command: () => ({ taskId: TASK }),
      done: () => LessonScreenDef.at({}),
    },
  };
  override readonly locals = { tune: () => undefined };
  override readonly availability = {
    remark: () => this.shown(),
    tune: () => this.shown(),
  };
  constructor(private readonly world: World) {
    super();
  }
  private shown() {
    return this.world.hidden
      ? ({ kind: 'hidden' } as const)
      : ({ kind: 'available' } as const);
  }
  override async load() {
    return this.world.down || this.world.unreadable
      ? err(SILENCE)
      : ok({ mark: this.world.mark ?? 'не выполнен' });
  }
}

const ReadyNotificationDef = NotificationDef.define({
  name: 'ready',
  label: 'Задача готова',
  description: 'Задачу можно закрыть.',
  event: TaskEvents.assigned,
  recipients: { from: 'payload', fields: ['assigneeId'] },
  reads: [ListTasksUcDef],
  data: v.object({}),
  actions: {
    finish: {
      label: 'Закрыть задачу',
      description: 'Дело.',
      uc: CompleteTaskUcDef,
      input: { taskId: 'taskId' },
      reply: 'Готово',
      repeat: true,
      catches: [CoreErrors.SERVICE_UNAVAILABLE],
    },
  },
});

const ModuleDef = UiModuleDef.define({
  name: 'repeatLesson',
  label: 'Урок',
  description: 'Урок с повтором.',
  screens: [LessonScreenDef],
  notifications: [ReadyNotificationDef],
  stories: [],
});
const SetDef = UiSetDef.define({
  name: 'repeatUi',
  label: 'Набор урока',
  description: 'Урок.',
  app: ExampleAppDef,
  modules: [ModuleDef],
});
const AppDef = UiAppDef.define({
  name: 'repeatDialog',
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
  },
});
const views = AppChatViews.ofSet(SetDef, [
  ChatViews.of(ModuleDef, [
    ScreenPresenter.for(
      LessonScreenDef,
      ({ data }) => `Урок: ${data?.mark ?? ''}`,
    ),
    NotificationPresenter.for(ReadyNotificationDef, () => 'Задача готова'),
  ]),
]);

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Эпохи ссылок не повторяются и после «перезапуска». */
let epochs = 0;

const sceneOf = (
  world: World = {},
  messenger = MemoryMessenger.editing(),
  snapshot?: ConversationSnapshot,
) => {
  let ids = messenger.journal.length * 100;
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(SetDef, [
      CodeLoaders.of(ModuleDef, [
        CodeLoader.screen(LessonScreenDef, async () => new LessonCode(world)),
        CodeLoader.notification(ReadyNotificationDef, async () => ({
          load: async () => ok({}),
        })),
      ]),
    ]),
  );
  kit.ucs.answer(CompleteTaskUcDef, () =>
    world.down ? err(ErrorDef.serialize(SILENCE)) : ok({}),
  );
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
      peer: 'peer-a',
      person: testUuid(1),
      home: 'start',
      requestIds: () => `form-${++ids}`,
      begun: async () => world.begun?.(conversation.snapshot()),
      epochs: () => `a${String(++epochs).padStart(4, '0')}`,
    },
    snapshot,
  );
  const signal = async (body: object) => {
    const sent = {
      id: `s-${++ids}`,
      peer: 'peer-a',
      sender: 'sender-a',
      ...body,
    } as ConversationSignal;
    await conversation.receive(sent);
    await conversation.settled();
    return sent;
  };
  const last = () => {
    const entry = messenger.journal
      .filter(
        (item): item is Shown => item.op === 'sent' || item.op === 'edited',
      )
      .findLast((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('показа нет');
    return entry.message;
  };
  const refOf = (label: string) => {
    const option = last().options.find((o) => o.label === label);
    if (option === undefined) throw new Error(`нет «${label}»`);
    return option.ref;
  };
  return {
    world,
    kit,
    messenger,
    conversation,
    signal,
    refOf,
    press: (label: string) =>
      signal({ kind: 'press', ref: refOf(label), press: `p-${ids}` }),
    enter: () => signal({ kind: 'enter', entry: 'start' }),
    text: (text: string) => signal({ kind: 'text', text }),
    runs: () => kit.ucs.calls.length,
    body: () => PlainText.of(last().text),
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

/** Мастер «Заметка» до итога. */
const summary = async (s: Scene) => {
  await s.enter();
  await s.press('Заметка');
  await s.text('хлеб');
  await s.text('дом');
};

/** Снимок, записанный перед делом, — то, что осталось после падения. */
const crashing = async (
  prepare: (s: Scene) => Promise<unknown>,
  label: string,
) => {
  let stored: ConversationSnapshot | undefined;
  const world: World = {};
  const s = sceneOf(world);
  await prepare(s);
  world.begun = (snapshot) => {
    stored = json(snapshot);
  };
  const ref = s.refOf(label);
  const sent = await s.signal({ kind: 'press', ref, press: 'p-crash' });
  if (stored === undefined) throw new Error('снимка нет');
  return { sent, ref, after: sceneOf({}, s.messenger, stored) };
};

describe('Беседа — повтор безвреден', () => {
  test('сервис молчит — одна строка; ответил — следующее нажатие исполняет', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.down = true;
    const from = s.mark();

    await s.press('Выполнено');

    expect(s.said(from)).toEqual([AGAIN_VIEW]);
    expect(s.runs()).toBe(1);

    await s.press('Выполнено');

    expect(s.runs()).toBe(2);
    expect(s.body()).toBe(AGAIN_VIEW);

    s.world.down = false;
    await s.press('Выполнено');

    expect(s.runs()).toBe(3);
    expect(s.body()).toBe(VIEW);
  });

  test('без repeat — прежнее: исход неизвестен, нажатие проверяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.down = true;
    const from = s.mark();

    await s.press('Сдать');

    expect(s.said(from)).toEqual([
      `${ErrorText.of(SILENCE).summary}. ${FORM_TEXTS.unsure} ${FORM_TEXTS.check}\n\n${CONVERSATION_TEXTS.press}\n\n${VIEW}`,
    ]);

    s.world.down = false;
    await s.press('Сдать');

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CONVERSATION_TEXTS.checked}\n\n${VIEW}`);
  });

  test('вид уже несвежий — без чтения и без строки о нём', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.down = true;
    s.kit.refresh.emit({
      event: 'taskCreated',
      eventId: 'e-1',
      trace: Trace.fromEvent({
        eventId: 'e-1',
        correlationId: 'r-e-1',
      }).toJSON(),
    });
    await s.conversation.settled();
    while (s.kit.clock.tick()) await s.conversation.settled();
    await s.conversation.settled();
    expect(s.body()).toBe(`${CONVERSATION_TEXTS.behind}\n\n${VIEW}`);
    const from = s.mark();

    await s.press('Выполнено');

    expect(s.said(from)).toEqual([AGAIN_VIEW]);
    expect(s.runs()).toBe(1);
  });

  test('тот же сигнал дважды — дело одно', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.down = true;
    const sent = await s.press('Выполнено');

    await s.conversation.receive(sent);
    await s.conversation.settled();

    expect(s.runs()).toBe(1);
  });

  test('мастер: введённое и ключ на месте, повторная отправка исполняет', async () => {
    const s = sceneOf();
    await summary(s);
    s.world.down = true;
    const from = s.mark();

    await s.press(WIZARD_TEXTS.send);

    const said = s.said(from).join('\n');
    expect(said).toContain(FORM_TEXTS.again);
    expect(said).not.toContain(FORM_TEXTS.unsure);
    expect(s.body()).toContain('хлеб');
    expect(s.body()).toContain('дом');

    s.world.down = false;
    await s.press(WIZARD_TEXTS.send);

    expect(s.runs()).toBe(2);
    const [first, second] = s.kit.ucs.calls.map((call) =>
      'requestId' in call ? call.requestId : undefined,
    );
    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(s.body()).toBe(VIEW);
  });

  test('уведомление: одна строка, кнопка жива и исполняет', async () => {
    const s = sceneOf();
    await s.enter();
    await s.conversation.notify({
      notification: 'repeatUi/repeatLesson/ready',
      recipient: testUuid(1),
      data: {},
      links: [],
      actions: [{ name: 'finish', input: { taskId: TASK } }],
      cause: { event: TaskEvents.assigned.name, eventId: 'e-1' },
      trace: Trace.fromEvent({
        eventId: 'e-1',
        correlationId: 'r-n',
      }).toJSON(),
    });
    const ref = s.refOf('Закрыть задачу');
    const press = () => s.signal({ kind: 'press', ref, press: 'p-n' });
    s.world.down = true;
    const from = s.mark();

    await press();

    expect(s.said(from)).toEqual([FORM_TEXTS.again]);

    s.world.down = false;
    await press();

    expect(s.runs()).toBe(2);
  });
});

describe('Беседа — повтор безвреден: падение посреди дела', () => {
  test('повтор того же сигнала после подъёма проверяет, а не исполняет', async () => {
    const { sent, after } = await crashing((s) => s.enter(), 'Выполнено');
    const from = after.mark();

    await after.conversation.receive(sent);
    await after.conversation.settled();

    expect(after.runs()).toBe(0);
    // Исход безвреден: «Проверь…» не говорится.
    expect(after.said(from)).toEqual([
      `${CONVERSATION_TEXTS.stale}\n\n${VIEW}`,
    ]);

    await after.press('Выполнено');

    expect(after.runs()).toBe(1);
  });

  test('без repeat после подъёма — «Проверь…», как прежде', async () => {
    const { sent, after } = await crashing((s) => s.enter(), 'Сдать');
    const from = after.mark();

    await after.conversation.receive(sent);
    await after.conversation.settled();

    expect(after.said(from)).toEqual([
      `${CONVERSATION_TEXTS.checked}\n\n${VIEW}`,
    ]);
  });

  test('мастер: повтор отправки не исполняет, слов о записи и о чужой правке нет', async () => {
    const { sent, ref, after } = await crashing(summary, WIZARD_TEXTS.send);
    const from = after.mark();

    await after.conversation.receive(sent);
    await after.conversation.settled();
    await after.signal({ kind: 'press', ref, press: 'p-second' });

    expect(after.runs()).toBe(0);
    const said = after.said(from).join('\n');
    expect(said).toContain(CONVERSATION_TEXTS.stale);
    expect(said).not.toContain(FORM_TEXTS.unsure);
    expect(said).not.toContain(FORM_TEXTS.conflict);

    await after.press(WIZARD_TEXTS.send);

    expect(after.runs()).toBe(1);
  });
});

/** Ссылка кнопки из любого показа: и та, что уже выше мастера. */
const earlier = (s: Scene, label: string) => {
  const ref = s.messenger.journal
    .flatMap((item) =>
      item.op === 'sent' || item.op === 'edited' ? item.message.options : [],
    )
    .findLast((option) => option.label === label)?.ref;
  if (ref === undefined) throw new Error(`нет «${label}»`);
  return ref;
};

/** «Отправить» под итогом — итог уже не последнее сообщение. */
const send = (s: Scene) =>
  s.signal({
    kind: 'press',
    ref: earlier(s, WIZARD_TEXTS.send),
    press: 'p-send',
  });

/**
 * Итог мастера `label`, а прежней кнопкой «Сдать» дело прошло, но чтение
 * после него молчит: экран под сомнением без неизвестного исхода.
 */
const unreadAfterDeed = async (label: string) => {
  const s = sceneOf();
  await s.enter();
  const plain = earlier(s, 'Сдать');
  await s.press(label);
  await s.text('хлеб');
  await s.text('дом');
  s.world.unreadable = true;
  await s.signal({ kind: 'press', ref: plain, press: 'p-plain' });
  s.world.unreadable = false;
  s.world.mark = 'выполнен';
  return s;
};

describe('Беседа — конфликт версий под сомнением без repeat', () => {
  test('удача с молчащим чтением, затем отправка мастера: слова конфликта', async () => {
    const s = await unreadAfterDeed('Заметка');
    const from = s.mark();

    await send(s);

    const said = s.said(from).join('\n');
    expect(said).toContain(FORM_TEXTS.conflict);
    expect(said).not.toContain(CONVERSATION_TEXTS.stale);
  });

  test.each(['Заметка', 'Пометка'])(
    '«%s» на свежем экране нет — лишней заметки тоже нет',
    async (label) => {
      const s = await unreadAfterDeed(label);
      s.world.hidden = true;
      const from = s.mark();

      await send(s);

      const said = s.said(from).join('\n');
      expect(said).not.toContain(FORM_TEXTS.conflict);
      expect(said).not.toContain(CONVERSATION_TEXTS.stale);
    },
  );
});

describe('Беседа — повтор безвреден: отметка переживает падение', () => {
  // «Пометка» — локальная: под отметкой её мастер оказывается прежней
  // кнопкой дела.
  test.each([
    ['Заметка', undefined],
    ['Пометка', 'Выполнено'],
  ])(
    'после подъёма мастера «%s» нет: «Экран обновился.»',
    async (label, deedLabel) => {
      let stored: ConversationSnapshot | undefined;
      const world: World = {};
      const s = sceneOf(world);
      await s.enter();
      const done = earlier(s, 'Выполнено');
      await s.press(label);
      await s.text('хлеб');
      await s.text('дом');
      world.begun = (snapshot) => {
        stored = json(snapshot);
      };
      await s.signal({
        kind: 'press',
        ref: deedLabel === undefined ? earlier(s, WIZARD_TEXTS.send) : done,
        press: 'p-crash',
      });
      expect(stored).toBeDefined();
      const after = sceneOf({ hidden: true }, s.messenger, stored);
      const from = after.mark();

      await send(after);

      expect(after.said(from).join('\n')).toContain(CONVERSATION_TEXTS.stale);
    },
  );
});

describe('Беседа — повтор безвреден: прежнее неизвестное', () => {
  test('отправка повторимого поверх сомнения и падение: исход неизвестен', async () => {
    let stored: ConversationSnapshot | undefined;
    const world: World = {};
    const s = sceneOf(world);
    await s.enter();
    const strict = earlier(s, 'Списать');
    await s.press('Заметка');
    await s.text('хлеб');
    await s.text('дом');
    world.down = true;
    await s.signal({ kind: 'press', ref: strict, press: 'p-strict' });
    world.begun = (snapshot) => {
      stored = json(snapshot);
    };

    await send(s);

    expect(s.runs()).toBe(2);
    expect(stored?.screen?.doubt?.unsure).toBe(true);
  });
});

describe('Беседа — отказ again при несвежих данных', () => {
  const emit = (s: Scene) =>
    s.kit.refresh.emit({
      event: 'taskCreated',
      eventId: 'e-1',
      trace: Trace.fromEvent({
        eventId: 'e-1',
        correlationId: 'r-e-1',
      }).toJSON(),
    });
  const retries = async (s: Scene) => {
    while (s.kit.clock.tick()) await s.conversation.settled();
    await s.conversation.settled();
  };

  test.each(['до нажатия', 'после отказа'])(
    'сигнал %s, повторы кончились: строки о несвежих данных нет',
    async (order) => {
      const s = sceneOf();
      await s.enter();
      s.world.down = true;
      if (order === 'до нажатия') emit(s);
      await s.conversation.settled();
      await s.press('Выполнено');
      if (order === 'после отказа') emit(s);
      await s.conversation.settled();
      const from = s.mark();

      await retries(s);

      expect(s.said(from).join('\n')).not.toContain(CONVERSATION_TEXTS.behind);
    },
  );

  test('следующий показ — обычный: строка о несвежих данных есть', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.down = true;
    await s.press('Выполнено');
    const from = s.mark();
    await s.press('Заметка');
    await s.press(WIZARD_TEXTS.cancel);

    emit(s);
    await s.conversation.settled();
    await retries(s);

    expect(s.said(from).join('\n')).toContain(CONVERSATION_TEXTS.behind);
  });
});
