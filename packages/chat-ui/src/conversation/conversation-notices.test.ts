import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, ErrorText, ok, Trace } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  ListAssignedTasksUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import { type AppCodeLoaders, FORM_TEXTS, NotificationCode } from 'dmg-ui';
import {
  ExampleDialogUiAppDef,
  exampleCodes,
  exampleDialogViews,
  TASK_A,
  TaskAssignedNotificationDef,
  TodoUiModuleDef,
} from 'dmg-ui/example';
import type { DeliveredNotification } from 'dmg-ui/server';
import { RuntimeKit, T0, testRenderContext } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import { DialogTraces } from '../dialog/dialog-traces';
import type { FormattedText, Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { LimitedMessenger } from '../messenger/limited-messenger';
import type {
  Delivery,
  MessageHandle,
  MessengerCapabilities,
} from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { NotificationPresenter } from '../view/notification-presenter';
import { VIEW_TEXTS } from '../view/view.const';
import type { NotificationRender } from '../view/view.types';
import { Conversation } from './conversation';
import {
  CONVERSATION_TEXTS,
  MAX_NOTIFIED,
  MAX_REFS,
  NOTICE_ACTIONS_ROW,
} from './conversation.const';
import type { ConversationSnapshot, RefEntry } from './conversation.types';

// Входящее уведомление в беседе: сообщение собеседнику по порту `notify`,
// ссылки — записи `open` таблицы, отсев повтора по событию-причине в снимке,
// недошедшее без отсева и без следов в таблице. Беседа — на заглушках портов
// и учебном наборе, порт обёрнут стражем, как в узле бесед. Проверки — по
// журналу подставного мессенджера, снимку и логу.

const A = testUuid(1);
const PEER = 'peer-a';
const DAY_MS = 86_400_000;
const LIST = 'exampleUi/todo/taskList';
const ASSIGNED = 'exampleUi/todo/assignedTasks';
const MORE = VIEW_TEXTS.more;
const TASK_ASSIGNED = 'exampleUi/todo/taskAssigned';
/** Готовый `reply` действия по данным уведомления «Сыр» (D-UI-175). */
const COMPLETE_REPLY = 'Задача «Сыр» выполнена.';
/**
 * Действие `complete` Def `taskAssigned`: вход — `taskId` из payload события,
 * `reply` с подстановкой — заполнен при доставке.
 */
const COMPLETE = {
  name: 'complete',
  input: { taskId: TASK_A },
  reply: COMPLETE_REPLY,
} as const;
const COMPLETE_LABEL = 'Выполнить';
/**
 * Заметка `completed` Def `taskAssigned`: код уведомления выбирает её после
 * выполнения — что ещё изменилось; адрес задачи — из входа UC.
 */
const COMPLETE_NOTE = TaskAssignedNotificationDef.notes.completed.text({
  taskUrl: `https://example.org/tasks/${TASK_A}`,
});
/**
 * Сделанное и что ещё изменилось — двумя строками: текст правки сообщения
 * уведомления, а без правки — ответ новым сообщением.
 */
const COMPLETE_SHOWN = `${COMPLETE_REPLY}\n${COMPLETE_NOTE}`;

/** Код уведомления «назначена задача» без `done`: заметки нет, ответ — `reply`. */
class PlainAssignedCode extends NotificationCode<
  typeof TaskAssignedNotificationDef
> {
  override async load() {
    return ok({ title: 'Сыр' });
  }
}

/** Подставной мессенджер, который помнит сообщения, пришедшие на `notify` (в том числе недошедшие). */
class RecordingMessenger extends MemoryMessenger {
  readonly notified: Message[] = [];
  /** Порт бросает на `notify` (дефект порта). */
  broken: Error | undefined;

  override async notify(
    peer: string,
    message: Message,
  ): Promise<Delivery<MessageHandle>> {
    this.notified.push(message);
    if (this.broken !== undefined) throw this.broken;
    return super.notify(peer, message);
  }
}

const recording = (capabilities: MessengerCapabilities, clock: () => number) =>
  new RecordingMessenger({ capabilities, clock });

const MESSENGERS = [
  [
    'editing',
    (clock: () => number) =>
      recording(MemoryMessenger.editing().capabilities, clock),
  ],
  [
    'windowed',
    (clock: () => number) =>
      recording(MemoryMessenger.windowed(clock).capabilities, clock),
  ],
] as const;

/** Уведомление «назначена задача» для A по событию `eventId`; `over` подменяет поля. */
const assigned = (
  eventId: string,
  over: Partial<DeliveredNotification> = {},
): DeliveredNotification => ({
  notification: TASK_ASSIGNED,
  recipient: A,
  data: { title: 'Сыр' },
  links: [{ screen: ASSIGNED, params: {} }],
  actions: [],
  cause: { event: TaskEvents.assigned.name, eventId },
  trace: Trace.fromEvent({ eventId, correlationId: 'r-assign' }).toJSON(),
  ...over,
});

/** Беседа на заглушках; `clock` — часы окна инициативы подставного мессенджера. */
const sceneOf = (
  make: (clock: () => number) => RecordingMessenger,
  options: {
    readonly snapshot?: ConversationSnapshot;
    /** Сборка кода вместо учебной: подмена кода уведомления. */
    readonly codes?: AppCodeLoaders;
    /** Представления вместо учебных: подмена вида уведомления. */
    readonly views?: AppChatViews;
  } = {},
) => {
  const clock = { now: T0 };
  const messenger = make(() => clock.now);
  const kit = new RuntimeKit(options.codes);
  kit.ucs.answer(ListAssignedTasksUcDef, ok([]));
  const logger = new MemoryLogger();
  let requests = 0;
  let epochs = 0;
  const conversation = new Conversation(
    {
      app: ExampleDialogUiAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      views: options.views ?? exampleDialogViews(ExampleDialogUiAppDef),
      messenger: new LimitedMessenger({ port: messenger, logger }),
      logger,
      peer: PEER,
      person: A,
      home: 'start',
      epochs: () => {
        epochs += 1;
        return `nt${String(epochs).padStart(3, '0')}`;
      },
    },
    options.snapshot,
  );
  let ids = 0;
  const head = () => {
    ids += 1;
    return {
      id: `${options.snapshot === undefined ? 's' : 'r'}-${ids}`,
      peer: PEER,
      sender: 'sender-a',
    };
  };
  const enter = (entry: string) =>
    conversation.receive({ ...head(), kind: 'enter', entry });
  const cancel = () => conversation.receive({ ...head(), kind: 'cancel' });
  const pressRef = (ref: string) =>
    conversation.receive({ ...head(), kind: 'press', ref, press: `p-${ids}` });

  /** Ссылка варианта `label` из самого свежего сообщения беседы, где он есть. */
  const find = (label: string): string | undefined => {
    for (const line of [...messenger.chat(PEER)].reverse()) {
      const option = line.message.options.find((o) => o.label === label);
      if (option !== undefined) return option.ref;
    }
    return undefined;
  };

  /** Нажать вариант `label`; у мессенджера с тремя вариантами — листая «Ещё». */
  const press = async (label: string): Promise<void> => {
    for (let page = 0; page < 8; page += 1) {
      const ref = find(label);
      if (ref !== undefined) {
        await pressRef(ref);
        return;
      }
      const more = find(MORE);
      if (more === undefined) break;
      await pressRef(more);
    }
    throw new Error(`нет варианта «${label}»`);
  };

  /** Живой экран открыт, начат ввод на карточке: есть экран, путь и черновик. */
  const busy = async (): Promise<void> => {
    await enter('start');
    await press('Хлеб');
    await press('Назначить');
  };

  return {
    clock,
    messenger,
    logger,
    kit,
    conversation,
    enter,
    cancel,
    press,
    pressRef,
    busy,
    notify: (n: DeliveredNotification) => conversation.notify(n),
    /** Окно закрыто (контакт давний) или следующая операция не дойдёт. */
    refuse: () => {
      if (messenger.capabilities.edit) messenger.failNext('unavailable');
      else clock.now += DAY_MS + 1;
    },
    /** Недоставка прошла: окно открыто собеседником. */
    reopen: () => messenger.heard(PEER),
  };
};

type Sent = Extract<MessengerEntry, { op: 'sent' }>;

/** Сообщения, дошедшие по `notify`. */
const notices = (messenger: MemoryMessenger): Sent[] =>
  messenger.journal.filter(
    (entry): entry is Sent => entry.op === 'sent' && entry.via === 'notify',
  );

const textOf = (message: Message) => PlainText.of(message.text);

/** Ссылка кнопки-действия из `index`-го дошедшего сообщения уведомления. */
const actionRef = (
  s: { readonly messenger: RecordingMessenger },
  index = 0,
) => {
  const option = s.messenger.notified[index]?.options.find(
    (o) => o.label === COMPLETE_LABEL,
  );
  if (option === undefined)
    throw new Error('у уведомления нет кнопки действия');
  return option.ref;
};

type Edited = Extract<MessengerEntry, { op: 'edited' }>;

/** Правки на месте по журналу. */
const editsOf = (fresh: readonly MessengerEntry[]): Edited[] =>
  fresh.filter((entry): entry is Edited => entry.op === 'edited');

/** Реакции на нажатие по журналу: ответы на нажатие и заметки (новые сообщения). */
const reactions = (fresh: readonly MessengerEntry[]): string[] =>
  fresh.flatMap((entry) => {
    if (entry.op === 'answered' && entry.text !== undefined)
      return [entry.text];
    if (entry.op === 'sent') return [textOf(entry.message)];
    return [];
  });

/** Вызовы `completeTask` порта UC беседы. */
const completions = (s: { readonly kit: RuntimeKit }) =>
  s.kit.ucs.calls.filter((call) => call.uc === 'completeTask');

/** Снимок без частей, которые уведомление меняет: таблица ссылок, отсев, положение места. */
const untouched = (snapshot: ConversationSnapshot) => ({
  ...snapshot,
  refs: undefined,
  notified: undefined,
  screen:
    snapshot.screen === undefined
      ? undefined
      : { ...snapshot.screen, latest: undefined },
});

/** Снимок с явным отсевом: пустой отсев поле может не писать. */
const withNotified = (snapshot: ConversationSnapshot) => ({
  ...snapshot,
  notified: snapshot.notified ?? [],
});

/** Отсев в снимке: поле необязательное. */
const notifiedOf = (conversation: Conversation): readonly string[] =>
  conversation.snapshot().notified ?? [];

describe.each(MESSENGERS)('уведомление беседы (%s)', (name, make) => {
  const editing = name === 'editing';
  /** Ответ на успех: с правкой — всплывающий `reply` (сообщение несёт и заметку), без — `reply` и заметка новым сообщением. */
  const answered = editing ? COMPLETE_REPLY : COMPLETE_SHOWN;

  test('уведомление идёт порту notify: текст — представления, вариант — на экран-цель с подписью экрана', async () => {
    const s = sceneOf(make);
    await s.enter('start');

    const delivered = await s.notify(assigned('e-1'));

    expect(delivered).toBe('delivered');
    const [notice, ...rest] = notices(s.messenger);
    expect(rest).toEqual([]);
    if (notice === undefined) throw new Error('уведомление не дошло');
    expect(notice.peer).toBe(PEER);
    expect(textOf(notice.message)).toBe('Тебе назначена задача: Сыр');
    expect(notice.message.options.map((o) => o.label)).toEqual(['Поручения']);
    const ref = notice.message.options[0]?.ref;
    if (ref === undefined) throw new Error('у уведомления нет ссылки');
    expect(ref).toMatch(/^[a-z0-9]{1,16}$/);
    expect(s.conversation.snapshot().refs).toContainEqual({
      ref,
      kind: 'open',
      address: { screen: ASSIGNED, params: {} },
      label: 'Поручения',
    });
    expect(s.logger.records).toEqual([]);
  });

  test('ссылка на экран вне набора — подпись «Открыть»', async () => {
    const s = sceneOf(make);
    await s.enter('start');

    await s.notify(
      assigned('e-1', {
        links: [{ screen: 'exampleUi/todo/unknown', params: {} }],
      }),
    );

    const [notice] = notices(s.messenger);
    expect(notice?.message.options.map((o) => o.label)).toEqual([
      VIEW_TEXTS.open,
    ]);
  });

  test('своя подпись ссылки из links уведомления (R-32 п. 1) — на варианте и в записи open', async () => {
    const s = sceneOf(make);
    await s.enter('start');

    await s.notify(
      assigned('e-1', {
        notification: 'exampleUi/todo/taskCompleted',
        cause: { event: TaskEvents.completed.name, eventId: 'e-1' },
      }),
    );

    const [notice] = notices(s.messenger);
    expect(notice?.message.options.map((o) => o.label)).toEqual([
      '📋 Остальные мои задачи',
    ]);
    expect(s.conversation.snapshot().refs).toContainEqual(
      expect.objectContaining({
        kind: 'open',
        label: '📋 Остальные мои задачи',
      }),
    );
  });

  test('уведомление не трогает беседу: экран, черновик, путь и номер прежние; меняются таблица ссылок, отсев и положение', async () => {
    const s = sceneOf(make);
    await s.busy();
    const before = s.conversation.snapshot();

    await s.notify(assigned('e-1'));

    const after = s.conversation.snapshot();
    expect(before.screen).toBeDefined();
    expect(before.draft).toBeDefined();
    expect(before.path).toBeDefined();
    expect(before.screen?.latest).toBe(true);
    expect(untouched(after)).toEqual(untouched(before));
    expect(after.screen?.latest).toBeFalsy();
    expect(after.refs).toHaveLength(before.refs.length + 1);
    expect([...after.refs.slice(0, before.refs.length)]).toEqual([
      ...before.refs,
    ]);
    expect(notifiedOf(s.conversation)).toHaveLength(1);
  });

  test('ссылка уведомления: нажатие открывает экран новым сообщением, прежнее место уходит; путь растёт, «Назад» возвращает', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    const place = s.conversation.snapshot().screen?.handles ?? [];
    await s.notify(assigned('e-1'));
    const mark = s.messenger.journal.length;
    const link = s.messenger.notified[0]?.options[0]?.ref;
    if (link === undefined) throw new Error('у уведомления нет ссылки');

    await s.pressRef(link);

    const moved = s.conversation.snapshot();
    const fresh = s.messenger.journal.slice(mark);
    expect(place.length).toBeGreaterThan(0);
    expect(fresh.some((entry) => entry.op === 'edited')).toBe(false);
    expect(
      fresh.some((entry) => entry.op === 'sent' && entry.via !== 'notify'),
    ).toBe(true);
    const retired = fresh.filter((entry) => entry.op === 'retired');
    if (editing) {
      expect(retired.map((entry) => entry.handle)).toEqual([...place]);
      expect(retired.every((entry) => entry.chosen === undefined)).toBe(true);
    } else {
      expect(retired).toEqual([]);
    }
    expect(moved.screen?.instance).toMatchObject({
      address: { screen: ASSIGNED },
    });
    expect(moved.path).toMatchObject([{ address: { screen: LIST } }]);

    await s.press('Назад');

    const back = s.conversation.snapshot();
    expect(back.screen?.instance).toMatchObject({ address: { screen: LIST } });
    expect(back.path).toBeUndefined();
  });

  test('ссылка вытеснена из таблицы — «Эта кнопка устарела.», экран прежний', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    await s.notify(assigned('e-0'));
    const first = s.messenger.notified[0]?.options[0]?.ref;
    if (first === undefined) throw new Error('у уведомления нет ссылки');
    for (let i = 1; i <= MAX_REFS; i += 1) await s.notify(assigned(`e-${i}`));
    const before = s.conversation.snapshot();
    expect(before.refs.some((entry) => entry.ref === first)).toBe(false);
    const mark = s.messenger.journal.length;

    await s.pressRef(first);

    const fresh = s.messenger.journal.slice(mark);
    const reaction = fresh.find(
      (entry) =>
        (entry.op === 'answered' && entry.text !== undefined) ||
        (entry.op === 'sent' && textOf(entry.message).length > 0),
    );
    if (reaction?.op === 'answered') {
      expect(reaction.text).toBe(CONVERSATION_TEXTS.unknownRef);
    } else if (reaction?.op === 'sent') {
      expect(textOf(reaction.message)).toBe(CONVERSATION_TEXTS.unknownRef);
    } else {
      throw new Error('реакции на устаревшую ссылку нет');
    }
    expect(s.conversation.snapshot().screen?.instance).toEqual(
      before.screen?.instance,
    );
  });

  test('уведомление с действием: кнопка-действие с подписью из Def первой, в своём ряду, затем ссылка; запись notice в таблице', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    const before = s.conversation.snapshot();

    await s.notify(assigned('e-1', { actions: [COMPLETE] }));

    const [notice] = notices(s.messenger);
    if (notice === undefined) throw new Error('уведомление не дошло');
    expect(notice.message.options).toHaveLength(2);
    const [action, link] = notice.message.options;
    if (action === undefined || link === undefined) {
      throw new Error('у уведомления нет кнопок');
    }
    expect(action.label).toBe(COMPLETE_LABEL);
    expect(action.row).toBe('actions');
    expect(link.label).toBe('Поручения');
    expect(link.row).toBeUndefined();
    const refs = s.conversation.snapshot().refs;
    expect(refs).toHaveLength(before.refs.length + 2);
    expect(refs).toContainEqual({
      ref: action.ref,
      kind: 'notice',
      notification: TASK_ASSIGNED,
      action: 'complete',
      input: { taskId: TASK_A },
      reply: COMPLETE_REPLY,
      label: COMPLETE_LABEL,
      message: { handle: notice.handle, refs: [action.ref, link.ref] },
    });
    expect(refs).toContainEqual({
      ref: link.ref,
      kind: 'open',
      address: { screen: ASSIGNED, params: {} },
      label: 'Поручения',
    });
  });

  test('нажатие действия: UC вызван со входом записи и причиной-запросом, ответ на нажатие — reply, других сообщений нет; экран, черновик, путь и номер прежние', async () => {
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.busy();
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const before = s.conversation.snapshot();
    expect(before.screen).toBeDefined();
    expect(before.draft).toBeDefined();
    expect(before.path).toBeDefined();
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    const fresh = s.messenger.journal.slice(mark);
    const [call] = completions(s);
    expect(completions(s)).toHaveLength(1);
    expect(call?.module).toBe('todo');
    expect(call?.input).toEqual({ taskId: TASK_A });
    expect(
      call !== undefined && 'requestId' in call ? call.requestId : '',
    ).toMatch(/^r-\d+$/);
    expect(reactions(fresh)).toEqual([answered]);
    // Кроме правки самого уведомления (D-UI-150) — один ответ.
    expect(fresh.filter((entry) => entry.op !== 'edited')).toHaveLength(1);
    expect(
      fresh.every(
        (entry) => entry.op !== 'sent' || entry.message.options.length === 0,
      ),
    ).toBe(true);
    const after = s.conversation.snapshot();
    expect(after.screen?.serial).toBe(before.screen?.serial);
    expect(after.screen?.instance).toEqual(before.screen?.instance);
    expect(after.draft).toEqual(before.draft);
    expect(after.path).toEqual(before.path);
    expect(after.serial).toBe(before.serial);
  });

  test('нажатие действия работает без живого экрана', async () => {
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    s.reopen();
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    expect(s.conversation.snapshot().screen).toBeUndefined();
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    expect(completions(s)).toHaveLength(1);
    expect(reactions(s.messenger.journal.slice(mark))).toEqual([answered]);
    expect(s.conversation.snapshot().screen).toBeUndefined();
  });

  test('отказ UC из catches — ответ на нажатие текстом ошибки', async () => {
    const error = TaskErrors.ALREADY_DONE.make();
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, {
      ok: false,
      error: ErrorDef.serialize(error),
    });
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    expect(completions(s)).toHaveLength(1);
    expect(reactions(s.messenger.journal.slice(mark))).toEqual([
      ErrorText.of(error).summary,
    ]);
  });

  const unavailable = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
  const conflictOf = (reason: 'input' | 'in_progress') =>
    CoreErrors.REQUEST_CONFLICT.make({ requestId: 'r-1', reason });

  test.each([
    [
      'SERVICE_UNAVAILABLE',
      unavailable,
      `${ErrorText.of(unavailable).summary}. ${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`,
    ],
    [
      'REQUEST_CONFLICT in_progress',
      conflictOf('in_progress'),
      `${FORM_TEXTS.stillRunning} ${FORM_TEXTS.check}`,
    ],
    ['REQUEST_CONFLICT input', conflictOf('input'), FORM_TEXTS.superseded],
  ] as const)(
    'отказ UC с неизвестным исходом, %s — ответ с фразой',
    async (_name, error, said) => {
      const s = sceneOf(make);
      s.kit.ucs.answer(CompleteTaskUcDef, {
        ok: false,
        error: ErrorDef.serialize(error),
      });
      await s.enter('start');
      await s.notify(assigned('e-1', { actions: [COMPLETE] }));
      const mark = s.messenger.journal.length;

      await s.pressRef(actionRef(s));

      expect(reactions(s.messenger.journal.slice(mark))).toEqual([said]);
    },
  );

  test('отказ с неизвестным исходом из catches — сообщение уведомления правится тем же текстом с фразой', async () => {
    const s = sceneOf(make);
    s.kit.actions.run = async () => ({
      kind: 'refused',
      refusal: {
        code: CoreErrors.SERVICE_UNAVAILABLE.code,
        text: 'Склад закрыт',
        caught: true,
      },
    });
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    expect(
      editsOf(s.messenger.journal.slice(mark)).map((e) => textOf(e.message)),
    ).toEqual(
      editing ? [`Склад закрыт. ${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`] : [],
    );
  });

  test('нажатие действия, код выбрал заметку: у мессенджера с правкой сообщение уведомления правится на месте — reply и заметка двумя строками, ни вариантов, ни ссылок, ответ на нажатие — reply; без правки сообщение не трогается, ответ — reply и заметка новым сообщением', async () => {
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const [sent] = notices(s.messenger);
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    const fresh = s.messenger.journal.slice(mark);
    const edits = editsOf(fresh);
    expect(reactions(fresh)).toEqual([answered]);
    if (!editing) {
      expect(edits).toEqual([]);
      return;
    }
    expect(edits).toHaveLength(1);
    const [edit] = edits;
    expect(edit?.handle).toBe(sent?.handle);
    expect(edit === undefined ? '' : textOf(edit.message)).toBe(COMPLETE_SHOWN);
    expect(edit?.message.options).toEqual([]);
    expect(edit?.message.links ?? []).toEqual([]);
  });

  test('код уведомления без done — сообщение правится текстом reply, ответ на нажатие — reply', async () => {
    const s = sceneOf(make, {
      codes: exampleCodes({ assignedNote: new PlainAssignedCode() }),
    });
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    const fresh = s.messenger.journal.slice(mark);
    expect(reactions(fresh)).toEqual([COMPLETE_REPLY]);
    expect(editsOf(fresh).map((edit) => textOf(edit.message))).toEqual(
      editing ? [COMPLETE_REPLY] : [],
    );
  });

  test('после правки кнопки уведомления сняты: повторное действие и ссылка — «Эта кнопка устарела.», UC второй раз не вызван', async () => {
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const action = actionRef(s);
    const link = s.messenger.notified[0]?.options.find(
      (o) => o.label !== COMPLETE_LABEL,
    )?.ref;
    expect(link).toBeDefined();
    await s.pressRef(action);
    const mark = s.messenger.journal.length;

    await s.pressRef(action);
    await s.pressRef(link ?? '');

    const fresh = s.messenger.journal.slice(mark);
    if (editing) {
      expect(completions(s)).toHaveLength(1);
      expect(reactions(fresh)).toEqual([
        CONVERSATION_TEXTS.unknownRef,
        CONVERSATION_TEXTS.unknownRef,
      ]);
    } else {
      // Без правки кнопки на месте — и ссылки живы.
      expect(completions(s)).toHaveLength(2);
    }
  });

  test('ожидаемый отказ (catches) — сообщение уведомления правится текстом отказа, кнопки сняты', async () => {
    const error = TaskErrors.ALREADY_DONE.make();
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, {
      ok: false,
      error: ErrorDef.serialize(error),
    });
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    const edits = editsOf(s.messenger.journal.slice(mark));
    if (!editing) {
      expect(edits).toEqual([]);
      return;
    }
    expect(edits.map((edit) => textOf(edit.message))).toEqual([
      ErrorText.of(error).summary,
    ]);
    expect(edits[0]?.message.options).toEqual([]);
  });

  test('прочий отказ (не из catches) — только ответ на нажатие: сообщение и кнопки прежние, повтор возможен', async () => {
    const error = TaskErrors.NOT_FOUND.make({ taskId: TASK_A });
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, {
      ok: false,
      error: ErrorDef.serialize(error),
    });
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));
    await s.pressRef(actionRef(s));

    const fresh = s.messenger.journal.slice(mark);
    expect(editsOf(fresh)).toEqual([]);
    expect(completions(s)).toHaveLength(2);
    // Ошибки нет в errors UC — отказ вне catches, текст общий.
    expect(reactions(fresh)).toHaveLength(2);
  });

  test('правка уведомления не дошла — warn без данных, кнопки живы и дела не зовут: повторяют правку', async () => {
    const s = sceneOf(make);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const action = actionRef(s);
    if (editing) s.messenger.failNext('unavailable');
    const mark = s.messenger.journal.length;

    await s.pressRef(action);
    await s.pressRef(action);

    // Недошедшая правка в журнале не пишется: видна только повторная.
    expect(editsOf(s.messenger.journal.slice(mark))).toHaveLength(
      editing ? 1 : 0,
    );
    expect(completions(s)).toHaveLength(editing ? 1 : 2);
    if (editing) {
      const warns = s.logger.records.filter(
        (record) =>
          record.level === 'warn' && record.meta?.operation === 'update',
      );
      expect(warns).toHaveLength(1);
      expect(JSON.stringify(warns)).not.toContain(TASK_A);
    }
  });

  test('запись notice хранит handle сообщения и его ссылки; снимок переносит их в новую беседу', async () => {
    const first = sceneOf(make);
    await first.enter('start');
    await first.notify(assigned('e-1', { actions: [COMPLETE] }));
    const [sent] = notices(first.messenger);
    const refs = first.messenger.notified[0]?.options.map((o) => o.ref);
    const saved: ConversationSnapshot = JSON.parse(
      JSON.stringify(first.conversation.snapshot()),
    );
    first.conversation.close();

    expect(
      saved.refs.find((entry) => entry.ref === actionRef(first)),
    ).toMatchObject({
      kind: 'notice',
      reply: COMPLETE_REPLY,
      message: { handle: sent?.handle, refs },
    });
    const second = sceneOf(make, { snapshot: saved });
    expect(second.conversation.snapshot().refs).toEqual(saved.refs);
  });

  test('запись notice без сообщения и reply (снимок до D-UI-150) — нажатие работает, без правки; ответ новым сообщением — reply Def с пустыми подстановками и заметка, всплывающий — reply', async () => {
    const first = sceneOf(make);
    await first.enter('start');
    const base = first.conversation.snapshot();
    first.conversation.close();
    const old: RefEntry = {
      ref: 'zz001',
      kind: 'notice',
      notification: TASK_ASSIGNED,
      action: 'complete',
      input: { taskId: TASK_A },
      label: COMPLETE_LABEL,
    };
    const saved: ConversationSnapshot = JSON.parse(
      JSON.stringify({ ...base, refs: [...base.refs, old] }),
    );
    const second = sceneOf(make, { snapshot: saved });
    second.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    second.reopen();
    const mark = second.messenger.journal.length;

    await second.pressRef('zz001');

    const fresh = second.messenger.journal.slice(mark);
    expect(completions(second)).toHaveLength(1);
    expect(editsOf(fresh)).toEqual([]);
    // Правки не было: заметка не теряется — новым сообщением после reply.
    const reply = 'Задача «» выполнена.';
    const shown = `${reply}\n${COMPLETE_NOTE}`;
    expect(reactions(fresh)).toEqual(editing ? [shown, reply] : [shown]);
    expect(
      fresh.filter((entry) => entry.op === 'sent').map((entry) => entry.via),
    ).toEqual(['show']);
  });

  test('запись вытеснена из таблицы — «Эта кнопка устарела.», UC не вызван', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    await s.notify(assigned('e-0', { actions: [COMPLETE] }));
    const first = actionRef(s);
    for (let i = 1; i <= MAX_REFS; i += 1) {
      await s.notify(assigned(`e-${i}`, { actions: [COMPLETE] }));
    }
    expect(
      s.conversation.snapshot().refs.some((entry) => entry.ref === first),
    ).toBe(false);
    const mark = s.messenger.journal.length;

    await s.pressRef(first);

    expect(reactions(s.messenger.journal.slice(mark))).toEqual([
      CONVERSATION_TEXTS.unknownRef,
    ]);
    expect(completions(s)).toEqual([]);
  });

  test('действия нет в наборе — «Эта кнопка устарела.», UC не вызван', async () => {
    const first = sceneOf(make);
    await first.enter('start');
    const base = first.conversation.snapshot();
    first.conversation.close();
    const stale: RefEntry = {
      ref: 'zz001',
      kind: 'notice',
      notification: TASK_ASSIGNED,
      action: 'vanished',
      input: { taskId: TASK_A },
      label: 'Кнопка',
    };
    const saved: ConversationSnapshot = JSON.parse(
      JSON.stringify({ ...base, refs: [...base.refs, stale] }),
    );
    const second = sceneOf(make, { snapshot: saved });
    second.reopen();
    const mark = second.messenger.journal.length;

    await second.pressRef('zz001');

    expect(reactions(second.messenger.journal.slice(mark))).toEqual([
      CONVERSATION_TEXTS.unknownRef,
    ]);
    expect(completions(second)).toEqual([]);
  });

  test('действия нет в наборе и живого экрана нет — вход «в начало» с заметкой «Эта кнопка устарела.», UC не вызван (D-UI-199)', async () => {
    const first = sceneOf(make);
    const base = first.conversation.snapshot();
    expect(base.screen).toBeUndefined();
    first.conversation.close();
    const stale: RefEntry = {
      ref: 'zz002',
      kind: 'notice',
      notification: TASK_ASSIGNED,
      action: 'vanished',
      input: { taskId: TASK_A },
      label: 'Кнопка',
    };
    const saved: ConversationSnapshot = JSON.parse(
      JSON.stringify({ ...base, refs: [...base.refs, stale] }),
    );
    const second = sceneOf(make, { snapshot: saved });
    second.reopen();
    const mark = second.messenger.journal.length;

    await second.pressRef('zz002');

    const [shown] = reactions(second.messenger.journal.slice(mark));
    expect(shown?.startsWith(`${CONVERSATION_TEXTS.unknownRef}\n\n`)).toBe(
      true,
    );
    expect(second.conversation.snapshot().screen).toBeDefined();
    expect(completions(second)).toEqual([]);
  });

  test('запись notice переживает снимок и новую беседу — нажатие старого сообщения работает после перезапуска', async () => {
    const first = sceneOf(make);
    await first.enter('start');
    await first.notify(assigned('e-1', { actions: [COMPLETE] }));
    const ref = actionRef(first);
    const saved: ConversationSnapshot = JSON.parse(
      JSON.stringify(first.conversation.snapshot()),
    );
    first.conversation.close();
    expect(saved.refs).toContainEqual(
      expect.objectContaining({ ref, kind: 'notice', action: 'complete' }),
    );

    const second = sceneOf(make, { snapshot: saved });
    second.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    second.reopen();
    const mark = second.messenger.journal.length;
    await second.pressRef(ref);

    expect(completions(second)).toHaveLength(1);
    expect(completions(second)[0]?.input).toEqual({ taskId: TASK_A });
    // Новый подставной мессенджер не знает handle прежнего: правка уходит
    // новым сообщением (`update`, `edited: false`) — в ответы её не считаем.
    const fresh = second.messenger.journal
      .slice(mark)
      .filter((entry) => !(entry.op === 'sent' && entry.via === 'update'));
    expect(reactions(fresh)).toEqual([answered]);
  });

  test('после уведомления показ экрана — новым сообщением, а не правкой', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    const mark = s.messenger.journal.length;
    await s.press('Отметить задачу');
    const ops = s.messenger.journal.slice(mark).map((entry) => entry.op);
    // Без уведомления нажатие правит сообщение места на месте.
    expect(ops.includes('edited')).toBe(editing);
    expect(ops.includes('sent')).toBe(!editing);
    await s.notify(assigned('e-1'));
    const after = s.messenger.journal.length;

    await s.press('Хлеб');

    const fresh = s.messenger.journal.slice(after);
    expect(fresh.some((entry) => entry.op === 'edited')).toBe(false);
    expect(
      fresh.some((entry) => entry.op === 'sent' && entry.via !== 'notify'),
    ).toBe(true);
  });

  test('повтор по событию-причине отсеян; другое событие — новое сообщение', async () => {
    const s = sceneOf(make);
    await s.enter('start');

    const first = await s.notify(assigned('e-1'));
    const repeat = await s.notify(assigned('e-1'));
    const afterRepeat = notices(s.messenger).length;
    const refs = s.conversation.snapshot().refs.length;
    const other = await s.notify(assigned('e-2'));

    expect([first, repeat, other]).toEqual([
      'delivered',
      'repeat',
      'delivered',
    ]);
    expect(afterRepeat).toBe(1);
    expect(notices(s.messenger)).toHaveLength(2);
    expect(s.conversation.snapshot().refs).toHaveLength(refs + 1);
  });

  test('предел отсева: сверх MAX_NOTIFIED вытесняется старейший (его повтор доходит), свежий отсеян', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    for (let i = 0; i < MAX_NOTIFIED; i += 1) {
      expect(await s.notify(assigned(`e-${i}`))).toBe('delivered');
    }
    expect(notifiedOf(s.conversation)).toHaveLength(MAX_NOTIFIED);

    expect(await s.notify(assigned(`e-${MAX_NOTIFIED}`))).toBe('delivered');
    expect(notifiedOf(s.conversation)).toHaveLength(MAX_NOTIFIED);
    expect(await s.notify(assigned(`e-${MAX_NOTIFIED}`))).toBe('repeat');
    expect(await s.notify(assigned('e-0'))).toBe('delivered');

    expect(notices(s.messenger)).toHaveLength(MAX_NOTIFIED + 2);
  });

  test('отсев переживает снимок и новое воплощение беседы; в снимке — хэш, а не id события', async () => {
    const first = sceneOf(make);
    await first.enter('start');
    await first.notify(assigned('ev-mark-k5-1'));
    const saved: ConversationSnapshot = JSON.parse(
      JSON.stringify(first.conversation.snapshot()),
    );
    first.conversation.close();

    const second = sceneOf(make, { snapshot: saved });
    // Новый мессенджер без контакта: окно открыто собеседником, иначе `false` — не отсев.
    second.reopen();
    const repeat = await second.notify(assigned('ev-mark-k5-1'));
    const fresh = await second.notify(assigned('ev-mark-k5-2'));

    expect(saved.notified).toHaveLength(1);
    expect(saved.notified?.[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(saved)).not.toContain('ev-mark-k5');
    expect([repeat, fresh]).toEqual(['repeat', 'delivered']);
    expect(notices(second.messenger)).toHaveLength(1);
  });

  test('недошедшее — warn без броска, отсев не ставится: повтор после открытия окна доходит; положение места не сбито', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    const before = s.conversation.snapshot();
    s.refuse();

    const delivered = await s.notify(assigned('e-1'));

    expect(delivered).toBe('undelivered');
    expect(s.logger.records).toEqual([
      {
        level: 'warn',
        source: 'chat-ui',
        message: expect.any(String),
        meta: {
          messenger: s.messenger.capabilities.name,
          operation: 'notify',
          reason: editing ? 'unavailable' : 'window',
        },
      },
    ]);
    expect(notices(s.messenger)).toEqual([]);
    expect(notifiedOf(s.conversation)).toEqual([]);
    expect(withNotified(s.conversation.snapshot())).toEqual(
      withNotified(before),
    );
    expect(before.screen?.latest).toBe(true);
    expect(s.conversation.snapshot().screen?.latest).toBe(true);

    s.reopen();
    const again = await s.notify(assigned('e-1'));

    expect(again).toBe('delivered');
    expect(notices(s.messenger)).toHaveLength(1);
  });

  test('недошедшее уведомление не оставляет в таблице ни ссылок, ни действий: refs прежние, счётчик назад не идёт', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    const before = s.conversation.snapshot();
    s.refuse();

    await s.notify(assigned('e-1', { actions: [COMPLETE] }));

    const dropped = actionRef(s, 0);
    expect(s.messenger.notified[0]?.options).toHaveLength(2);
    expect(s.conversation.snapshot().refs).toEqual(before.refs);

    s.reopen();
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));

    const later = actionRef(s, 1);
    expect(later).not.toBe(dropped);
    expect(Number.parseInt(later.slice(5), 36)).toBeGreaterThan(
      Number.parseInt(dropped.slice(5), 36),
    );
  });

  test('бросок порта notify: ссылки сняты, отсев и положение места прежние, бросок идёт наружу', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    const before = s.conversation.snapshot();
    s.messenger.broken = new Error('port-mark-z3');

    await expect(s.notify(assigned('e-1'))).rejects.toThrow('port-mark-z3');

    const after = s.conversation.snapshot();
    expect(s.messenger.notified).toHaveLength(1);
    expect(after.refs).toEqual(before.refs);
    expect(notifiedOf(s.conversation)).toEqual([]);
    expect(after.screen?.latest).toBe(true);
    expect(withNotified(after)).toEqual(withNotified(before));
  });

  test('в лог недошедшего данные не идут', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    s.refuse();

    await s.notify(
      assigned('ev-mark-q7', {
        data: { title: 'title-mark-q7' },
        links: [{ screen: LIST, params: { page: 0 } }],
      }),
    );

    const dropped = s.messenger.notified[0]?.options[0]?.ref ?? 'нет-ссылки';
    const log = JSON.stringify(s.logger.records);
    expect(s.logger.records).toHaveLength(1);
    for (const mark of ['mark-q7', A, PEER, LIST, dropped, 'Мои задачи']) {
      expect(log).not.toContain(mark);
    }
  });

  test('ссылок больше options.max — лишние отрезает страж, запись стража без данных', async () => {
    const s = sceneOf(make);
    await s.enter('start');
    const { max } = s.messenger.capabilities.options;
    const links = [0, 1, 2, 3].map((page) => ({
      screen: LIST,
      params: { page },
    }));

    const delivered = await s.notify(assigned('e-1', { links }));

    const [notice] = notices(s.messenger);
    expect(delivered).toBe('delivered');
    expect(notice?.message.options).toHaveLength(Math.min(links.length, max));
    const cuts = s.logger.records.filter(
      (record) => record.meta?.operation === 'notify',
    );
    expect(cuts).toHaveLength(links.length > max ? 1 : 0);
    expect(cuts.every((record) => record.meta?.limit === 'options')).toBe(true);
  });
});

/** Ссылка `details` Def `taskAssigned` (D-UI-168): подпись — из Def, адрес — из доставки. */
const DETAILS_LABEL = 'Открыть задачу';
const TASK_LINK = `https://example.org/tasks/${TASK_A}`;
const UNSAFE_LINK = 'javascript:alert(1)';
const details = (link = TASK_LINK) => ({ name: 'details', link });

describe('уведомление беседы — правка после действия не дошла (editing)', () => {
  test('правка уведомления с заметкой не дошла — ответ новым сообщением: reply и заметка, всплывающий — reply; кнопки живы', async () => {
    const s = sceneOf(MESSENGERS[0][1]);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    const action = actionRef(s);
    s.messenger.failNext('unavailable');
    const mark = s.messenger.journal.length;

    await s.pressRef(action);

    const fresh = s.messenger.journal.slice(mark);
    expect(editsOf(fresh)).toEqual([]);
    expect(fresh.map((entry) => entry.op)).toEqual([
      'undelivered',
      'sent',
      'answered',
    ]);
    expect(reactions(fresh)).toEqual([COMPLETE_SHOWN, COMPLETE_REPLY]);
    const [sent] = fresh.filter((entry): entry is Sent => entry.op === 'sent');
    expect(sent?.message.options).toEqual([]);
    // Кнопки уведомления живы: повтор правит сообщение, UC не зовёт.
    await s.pressRef(action);
    expect(completions(s)).toHaveLength(1);
  });

  test('правка уведомления без заметки не дошла — только ответ reply, как раньше', async () => {
    const s = sceneOf(MESSENGERS[0][1], {
      codes: exampleCodes({ assignedNote: new PlainAssignedCode() }),
    });
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.enter('start');
    await s.notify(assigned('e-1', { actions: [COMPLETE] }));
    s.messenger.failNext('unavailable');
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    const fresh = s.messenger.journal.slice(mark);
    expect(fresh.map((entry) => entry.op)).toEqual(['undelivered', 'answered']);
    expect(reactions(fresh)).toEqual([COMPLETE_REPLY]);
  });
});

describe('уведомление беседы — кнопка-ссылка (D-UI-168)', () => {
  test('мессенджер с кнопками-ссылками: links — подпись из Def и адрес; ряд действия и ссылки на экраны прежние, записи у ссылки нет', async () => {
    const s = sceneOf(MESSENGERS[0][1]);
    await s.enter('start');
    const before = s.conversation.snapshot().refs.length;

    await s.notify(
      assigned('e-1', { actions: [COMPLETE], outlinks: [details()] }),
    );

    const [notice] = notices(s.messenger);
    expect(notice?.message.links).toEqual([
      { label: DETAILS_LABEL, url: TASK_LINK },
    ]);
    expect(
      notice?.message.options.map(({ label, row }) => ({ label, row })),
    ).toEqual([
      { label: COMPLETE_LABEL, row: NOTICE_ACTIONS_ROW },
      { label: 'Поручения', row: undefined },
    ]);
    expect(
      textOf(notice?.message ?? { kind: 'text', text: [], options: [] }),
    ).toBe('Тебе назначена задача: Сыр');
    // Записи — только у вариантов: действие и ссылка на экран.
    expect(s.conversation.snapshot().refs).toHaveLength(before + 2);
    expect(JSON.stringify(s.conversation.snapshot())).not.toContain(TASK_LINK);
  });

  test('ссылки в порядке доставки', async () => {
    const s = sceneOf(MESSENGERS[0][1]);
    await s.enter('start');
    const other = 'https://example.org/tasks/other';

    await s.notify(
      assigned('e-1', {
        outlinks: [details(other), details()],
      }),
    );

    expect(notices(s.messenger)[0]?.message.links?.map((l) => l.url)).toEqual([
      other,
      TASK_LINK,
    ]);
  });

  test('без outlinks — ключа links в сообщении нет (как раньше)', async () => {
    const s = sceneOf(MESSENGERS[0][1]);
    await s.enter('start');

    await s.notify(assigned('e-1', { actions: [COMPLETE] }));

    expect(notices(s.messenger)[0]?.message).not.toHaveProperty('links');
  });

  test.each([
    ['нет действия в Def', 'missing'],
    ['действие с UC, а не ссылка', 'complete'],
  ])('%s — бросок наружу, сообщения нет', async (_, name) => {
    const s = sceneOf(MESSENGERS[0][1]);
    await s.enter('start');

    await expect(
      s.notify(assigned('e-1', { outlinks: [{ name, link: TASK_LINK }] })),
    ).rejects.toThrow(`у уведомления ${TASK_ASSIGNED} нет ссылки ${name}`);
    expect(notices(s.messenger)).toEqual([]);
  });

  test('ссылки нет в Def рядом с действием — бросок, таблица ссылок прежняя', async () => {
    const s = sceneOf(MESSENGERS[0][1]);
    await s.enter('start');
    const before = s.conversation.snapshot();

    await expect(
      s.notify(
        assigned('e-1', {
          actions: [COMPLETE],
          outlinks: [{ name: 'missing', link: TASK_LINK }],
        }),
      ),
    ).rejects.toThrow(`у уведомления ${TASK_ASSIGNED} нет ссылки missing`);
    expect(s.conversation.snapshot().refs).toEqual(before.refs);
  });

  test('мессенджер без кнопок-ссылок: ссылка — в конце текста через пустую строку, ключа links нет', async () => {
    const s = sceneOf(MESSENGERS[1][1]);
    await s.enter('start');

    await s.notify(
      assigned('e-1', { actions: [COMPLETE], outlinks: [details()] }),
    );

    const [notice] = notices(s.messenger);
    if (notice === undefined) throw new Error('уведомление не дошло');
    expect(notice.message).not.toHaveProperty('links');
    expect(textOf(notice.message)).toBe(
      `Тебе назначена задача: Сыр\n\n${DETAILS_LABEL}`,
    );
    expect(notice.message.text.at(-1)).toEqual({
      text: DETAILS_LABEL,
      styles: [],
      link: TASK_LINK,
    });
    expect(notice.message.options.map((o) => o.label)).toEqual([
      COMPLETE_LABEL,
      'Поручения',
    ]);
  });

  test('мессенджер без кнопок-ссылок: небезопасный адрес — одна подпись, без ссылки', async () => {
    const s = sceneOf(MESSENGERS[1][1]);
    await s.enter('start');

    await s.notify(assigned('e-1', { outlinks: [details(UNSAFE_LINK)] }));

    const [notice] = notices(s.messenger);
    expect(notice?.message.text.at(-1)).toEqual({
      text: DETAILS_LABEL,
      styles: [],
    });
    expect(JSON.stringify(notice?.message)).not.toContain(UNSAFE_LINK);
  });

  test('небезопасный адрес кнопкой — мессенджер отверг (rejected): записи вариантов сняты, отсева нет', async () => {
    const s = sceneOf(MESSENGERS[0][1]);
    await s.enter('start');
    const before = s.conversation.snapshot();

    const delivered = await s.notify(
      assigned('e-1', {
        actions: [COMPLETE],
        outlinks: [details(UNSAFE_LINK)],
      }),
    );

    expect(delivered).toBe('undelivered');
    expect(notices(s.messenger)).toEqual([]);
    expect(s.logger.records).toMatchObject([
      { level: 'warn', meta: { operation: 'notify', reason: 'rejected' } },
    ]);
    expect(JSON.stringify(s.logger.records)).not.toContain(UNSAFE_LINK);
    expect(s.conversation.snapshot().refs).toEqual(before.refs);
    expect(notifiedOf(s.conversation)).toEqual([]);
  });

  test('нажатие действия рядом со ссылкой — правка на месте текстом reply и заметки без кнопок и ссылок', async () => {
    const s = sceneOf(MESSENGERS[0][1]);
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.enter('start');
    await s.notify(
      assigned('e-1', { actions: [COMPLETE], outlinks: [details()] }),
    );
    const mark = s.messenger.journal.length;

    await s.pressRef(actionRef(s));

    const [edit, ...rest] = editsOf(s.messenger.journal.slice(mark));
    expect(rest).toEqual([]);
    expect(edit === undefined ? '' : textOf(edit.message)).toBe(COMPLETE_SHOWN);
    expect(edit?.message.options).toEqual([]);
    expect(edit?.message).not.toHaveProperty('links');
  });
});

/** Учебная сборка бесед с другим представлением уведомления «назначена задача». */
const assignedViews = (
  render: NotificationRender<typeof TaskAssignedNotificationDef>,
): AppChatViews =>
  AppChatViews.of(
    ExampleDialogUiAppDef,
    exampleDialogViews(ExampleDialogUiAppDef)
      .registries()
      .map((views) =>
        views.module === TodoUiModuleDef
          ? views.over([
              NotificationPresenter.for(TaskAssignedNotificationDef, render),
            ])
          : views,
      ),
  );

/** Вид с жирным значением последним: за ним дописывается ссылка. */
const boldTail = assignedViews(({ title }) =>
  new TextBuilder().text('Задача: ').bold(title).build(),
);
const BOLD_TAIL: FormattedText = [
  { text: 'Задача: ', styles: [] },
  { text: 'Сыр', styles: ['bold'] },
];

describe.each(MESSENGERS)(
  'уведомление беседы с оформлением (%s)',
  (_, make) => {
    test('оформление вида доходит фрагментами; разметка из данных — знаками', async () => {
      const title = '**x** <b>y</b> [z](https://example.org)';
      const s = sceneOf(make, {
        views: assignedViews((data) =>
          new TextBuilder().bold('Задача:').text(' ').text(data.title).build(),
        ),
      });
      await s.enter('start');

      await s.notify(assigned('e-1', { data: { title } }));

      expect(notices(s.messenger)[0]?.message.text).toStrictEqual([
        { text: 'Задача:', styles: ['bold'] },
        { text: ` ${title}`, styles: [] },
      ]);
    });

    test('вид строкой — один фрагмент без стилей', async () => {
      const s = sceneOf(make);
      await s.enter('start');

      await s.notify(assigned('e-1'));

      expect(notices(s.messenger)[0]?.message.text).toStrictEqual(
        TextBuilder.of('Тебе назначена задача: Сыр'),
      );
    });

    test('ссылка после жирного хвоста — кнопкой, а без кнопок-ссылок абзацем без стиля хвоста', async () => {
      const s = sceneOf(make, { views: boldTail });
      await s.enter('start');

      await s.notify(assigned('e-1', { outlinks: [details()] }));

      const message = notices(s.messenger)[0]?.message;
      if (s.messenger.capabilities.links === undefined) {
        expect(message?.text).toStrictEqual([
          ...BOLD_TAIL,
          { text: '\n\n', styles: [] },
          { text: DETAILS_LABEL, styles: [], link: TASK_LINK },
        ]);
        expect(message).not.toHaveProperty('links');
      } else {
        expect(message?.text).toStrictEqual(BOLD_TAIL);
        expect(message?.links).toEqual([
          { label: DETAILS_LABEL, url: TASK_LINK },
        ]);
      }
    });

    test('длиннее лимита — обрезано по видимым словам, «…» в стиле обрезанного, один warn', async () => {
      const s = sceneOf(make, {
        views: assignedViews(({ title }) =>
          new TextBuilder().bold(title).build(),
        ),
      });
      await s.enter('start');
      const { max } = s.messenger.capabilities.textWithOptions;

      await s.notify(
        assigned('e-1', { data: { title: 'я'.repeat(max + 100) } }),
      );

      expect(notices(s.messenger)[0]?.message.text).toStrictEqual([
        { text: `${'я'.repeat(max - 1)}…`, styles: ['bold'] },
      ]);
      expect(s.logger.records).toMatchObject([
        {
          level: 'warn',
          meta: { operation: 'notify', limit: 'textWithOptions' },
        },
      ]);
    });

    test('после действия сообщение заменяет текст исхода — без стилей', async () => {
      const s = sceneOf(make, { views: boldTail });
      s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
      await s.enter('start');
      await s.notify(assigned('e-1', { actions: [COMPLETE] }));
      const mark = s.messenger.journal.length;

      await s.pressRef(actionRef(s));

      const said = s.messenger.journal
        .slice(mark)
        .flatMap((entry) =>
          entry.op === 'edited' || entry.op === 'sent' ? [entry.message] : [],
        );
      expect(said.map((message) => message.text)).toStrictEqual([
        TextBuilder.of(COMPLETE_SHOWN),
      ]);
    });
  },
);
