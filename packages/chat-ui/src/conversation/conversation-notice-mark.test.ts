import { describe, expect, test } from 'bun:test';
import { CoreErrors, type DomainError, ErrorDef, ok, Trace } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTaskUcDef,
  TaskErrors,
  TaskEvents,
} from 'dmg-core/testing/example';
import { FORM_TEXTS } from 'dmg-ui';
import {
  ExampleDialogUiAppDef,
  exampleDialogViews,
  TASK_A,
} from 'dmg-ui/example';
import type { DeliveredNotification } from 'dmg-ui/server';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger } from '../../testing';
import { DialogTraces } from '../dialog/dialog-traces';
import { Conversation } from './conversation';
import type {
  ConversationSignal,
  ConversationSnapshot,
} from './conversation.types';

// Дело кнопки уведомления отмечается в его записи до вызова: процесс упал, не
// ответив, — нажатие после подъёма говорит, что исход неизвестен, и дела не
// зовёт, следующее — исполняет.

const PEER = 'peer-a';
const UNSURE = `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`;

const assigned: DeliveredNotification = {
  notification: 'exampleUi/todo/taskAssigned',
  recipient: testUuid(1),
  data: { title: 'Сыр' },
  links: [],
  actions: [
    {
      name: 'complete',
      input: { taskId: TASK_A },
      reply: 'Задача «Сыр» выполнена.',
    },
  ],
  cause: { event: TaskEvents.assigned.name, eventId: 'e-1' },
  trace: Trace.fromEvent({
    eventId: 'e-1',
    correlationId: 'r-assign',
  }).toJSON(),
};

/** Узел записал снимок перед делом: что он записал. */
type Marks = { begun?: (snapshot: ConversationSnapshot) => void };

const sceneOf = (
  messenger = MemoryMessenger.editing(),
  marks: Marks = {},
  snapshot?: ConversationSnapshot,
) => {
  const kit = new RuntimeKit();
  kit.ucs.answer(CompleteTaskUcDef, ok({}));
  // Номера сигналов после подъёма не повторяют прежние.
  let ids = messenger.journal.length * 100;
  let epochs = messenger.journal.length;
  const conversation: Conversation = new Conversation(
    {
      app: ExampleDialogUiAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => `r-${++ids}`),
      views: exampleDialogViews(ExampleDialogUiAppDef),
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: testUuid(1),
      home: 'start',
      begun: async () => marks.begun?.(conversation.snapshot()),
      epochs: () => `nt${String(++epochs).padStart(3, '0')}`,
    },
    snapshot,
  );
  const signal = async (body: object) => {
    ids += 1;
    await conversation.receive({
      id: `s-${ids}`,
      peer: PEER,
      sender: 'sender-a',
      ...body,
    } as ConversationSignal);
    await conversation.settled();
  };
  return {
    messenger,
    marks,
    kit,
    conversation,
    signal,
    press: (ref: string) => signal({ kind: 'press', ref, press: `p-${ids}` }),
    runs: () =>
      kit.ucs.calls.filter((call) => call.uc === 'completeTask').length,
    /** Ответы на нажатия и новые сообщения после отметки `from`. */
    said: (from: number) =>
      messenger.journal.slice(from).flatMap((item) => {
        if (item.op === 'answered')
          return item.text === undefined ? [] : [item.text];
        return item.op === 'sent' ? [JSON.stringify(item.message.text)] : [];
      }),
  };
};

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Беседа с доставленным уведомлением и ссылкой его кнопки «Выполнить». */
const notified = async () => {
  const s = sceneOf();
  await s.signal({ kind: 'enter', entry: 'start' });
  await s.conversation.notify(assigned);
  const ref = s.messenger
    .chat(PEER)
    .flatMap((line) => line.message.options)
    .find((option) => option.label === 'Выполнить')?.ref;
  if (ref === undefined) throw new Error('у уведомления нет кнопки действия');
  return { s, ref };
};

/** Процесс упал посреди дела кнопки: в хранилище — снимок до вызова. */
const fallen = async () => {
  const { s, ref } = await notified();
  const press = { id: 'same', kind: 'press', ref, press: 'p-1' };
  let saved = json(s.conversation.snapshot());
  s.marks.begun = (snapshot) => {
    saved = json(snapshot);
  };
  await s.signal(press);
  return { ref, press, next: sceneOf(s.messenger, {}, saved) };
};

const begunRefs = (snapshot: ConversationSnapshot) =>
  snapshot.refs.filter((entry) => 'begun' in entry);

describe('Conversation — упал посреди дела уведомления', () => {
  test.each([
    ['новое нажатие', false],
    ['повтор того же апдейта', true],
  ])('%s: кнопка говорит, а не исполняет', async (_, repeated) => {
    const { ref, press, next } = await fallen();
    const from = next.messenger.journal.length;

    await (repeated ? next.signal(press) : next.press(ref));

    expect(next.runs()).toBe(0);
    expect(next.said(from)).toEqual([UNSURE]);
  });

  // Остаток, названный в D-UI-267: повтор от нового нажатия кнопка не отличает.
  test('нажата дважды до падения: первый повтор говорит, второй исполняет', async () => {
    const { press, next } = await fallen();

    await next.signal(press);
    expect(next.runs()).toBe(0);
    await next.signal({ ...press, id: 'twice', press: 'p-2' });

    expect(next.runs()).toBe(1);
  });

  test('следующее нажатие исполняет, отметки в снимке нет', async () => {
    const { ref, next } = await fallen();

    await next.press(ref);
    expect(next.runs()).toBe(0);
    await next.press(ref);

    expect(next.runs()).toBe(1);
    expect(begunRefs(next.conversation.snapshot())).toEqual([]);
  });
});

describe('Conversation — отметка дела уведомления', () => {
  const failed = (error: DomainError) => ({
    ok: false as const,
    error: ErrorDef.serialize(error),
  });

  test.each([
    ['успех', ok({})],
    ['отказ catches', failed(TaskErrors.ALREADY_DONE.make())],
    [
      'прочий отказ',
      failed(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' })),
    ],
  ])('%s: после ответа отметки нет', async (_, answer) => {
    const { s, ref } = await notified();
    s.kit.ucs.answer(CompleteTaskUcDef, answer);

    await s.press(ref);

    expect(s.runs()).toBe(1);
    expect(begunRefs(s.conversation.snapshot())).toEqual([]);
  });

  test('правка не дошла, падения нет: кнопка исполняет, как прежде', async () => {
    const { s, ref } = await notified();

    s.messenger.failNext('unavailable');
    await s.press(ref);
    await s.press(ref);

    expect(s.runs()).toBe(2);
  });
});

// Ошибка на месте: тесты `failing` описывают нужное поведение, разбор —
// `work/works/2027-01-02-bot-errors/spec.md`. С починкой уйдёт и тест выше
// «правка не дошла, падения нет: кнопка исполняет, как прежде» (D-UI-150).
describe('Conversation — дело уведомления сделано, правка не дошла (DISC-UI-124)', () => {
  test.failing('второе нажатие дела не зовёт', async () => {
    const { s, ref } = await notified();
    s.messenger.failNext('unavailable');
    await s.press(ref);

    await s.press(ref);

    expect(s.runs()).toBe(1);
  });

  test.failing('то же после перезапуска', async () => {
    const { s, ref } = await notified();
    s.messenger.failNext('unavailable');
    await s.press(ref);
    const next = sceneOf(s.messenger, {}, json(s.conversation.snapshot()));

    await next.press(ref);

    expect(next.runs()).toBe(0);
  });
});
