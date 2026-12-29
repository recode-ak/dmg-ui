import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorText, Trace } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { CompleteTaskUcDef } from 'dmg-core/testing/example';
import type { RefreshSignal } from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import {
  recordAnswer,
  recordWorld,
  WizardAppDef,
  wizardCalls,
  wizardLoaders,
  wizardViews,
} from '../../testing/wizard-screen.fixture';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';

// Сигнал перечитывания, а чтение не ответило: показанное стоит, пока ядро
// повторяет; не догнало — вид с предупреждением; перед показом по жесту
// человека экран читается ещё раз.

const PEER = 'peer-a';
const SILENCE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
const DENIED = CoreErrors.ACCESS_DENIED.make({
  rule: 'isOwner',
  denyMessage: 'Нет',
});
const BEHIND: string = CONVERSATION_TEXTS.behind;
const OLD = 'Запись: Помыть полы';
const FRESH = 'Запись: Свежее';

const refreshSignal = (eventId: string): RefreshSignal => ({
  event: 'taskCreated',
  eventId,
  trace: Trace.fromEvent({ eventId, correlationId: eventId }).toJSON(),
});

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

let ids = 0;

const sceneOf = (
  messenger = MemoryMessenger.editing(),
  snapshot?: ConversationSnapshot,
) => {
  const world = recordWorld();
  const calls = wizardCalls();
  const kit = new RuntimeKit(wizardLoaders(calls, world));
  kit.ucs.answer(CompleteTaskUcDef, recordAnswer(world));
  const conversation = new Conversation(
    {
      app: WizardAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => `r-${++ids}`),
      views: wizardViews({}, ({ data }) => `Запись: ${data?.title}`),
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: testUuid(1),
      home: 'start',
      requestIds: () => `form-${++ids}`,
      epochs: () => `ep${String(++ids).padStart(3, '0')}`,
    },
    snapshot,
  );
  const head = () => ({ id: `s-${++ids}`, peer: PEER, sender: 'sender-a' });
  const latest = (): Shown => {
    const entry = messenger.journal.findLast(
      (item): item is Shown =>
        (item.op === 'sent' || item.op === 'edited') &&
        item.message.options.length > 0,
    );
    if (entry === undefined) throw new Error('показа нет');
    return entry;
  };
  const refOf = (label: string) => {
    const option = latest().message.options.find((o) => o.label === label);
    if (option === undefined) throw new Error(`нет «${label}»`);
    return option.ref;
  };
  const pressRef = (ref: string) =>
    conversation.receive({ ...head(), kind: 'press', ref, press: `p-${ids}` });
  const s = {
    world,
    calls,
    kit,
    conversation,
    messenger,
    body: () => PlainText.of(latest().message.text),
    labels: () => latest().message.options.map((o) => o.label),
    refOf,
    pressRef,
    press: (label: string) => pressRef(refOf(label)),
    text: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    /** Сигнал `cancel` без мастера: «вид заново». */
    again: () => conversation.receive({ ...head(), kind: 'cancel' }),
    enter: () =>
      conversation.receive({ ...head(), kind: 'enter', entry: 'record' }),
    emit: async (eventId: string) => {
      kit.refresh.emit(refreshSignal(eventId));
      await conversation.settled();
    },
    /** Срок ближайшего повтора вышел. */
    tick: async () => {
      const ran = kit.clock.tick();
      await conversation.settled();
      return ran;
    },
    exhaust: async () => {
      while (await s.tick()) {
        // повторы ядра кончаются сами
      }
    },
  };
  return s;
};

/** Карточка показана, данные сменились, сигнал пришёл, чтение молчит. */
const silent = async (messenger = MemoryMessenger.editing()) => {
  const s = sceneOf(messenger);
  await s.enter();
  s.world.record.title = 'Свежее';
  s.world.failure = SILENCE;
  const journal = messenger.journal.length;
  await s.emit('e-1');
  return { ...s, journal };
};

const EACH = [
  ['editing', () => MemoryMessenger.editing()],
  ['windowed', () => MemoryMessenger.windowed(() => 0)],
] as const;

describe('Сигнал, а чтение не ответило — беседа', () => {
  test.each(EACH)(
    'показанное стоит, подписка жива, сообщений нет (%s)',
    async (_name, make) => {
      const s = await silent(make());

      expect(s.body()).toBe(OLD);
      expect(s.messenger.journal).toHaveLength(s.journal);
      expect(s.kit.refresh.watching()).toHaveLength(1);
    },
  );

  test('сервис поднялся, пришёл сигнал — свежий вид без предупреждения', async () => {
    const s = await silent();
    s.world.failure = undefined;

    await s.emit('e-2');

    expect(s.body()).toBe(FRESH);
  });

  test('сигнала больше нет: повтор ядра догнал — свежий вид, предупреждения не было', async () => {
    const s = await silent();
    s.world.failure = undefined;

    await s.tick();

    expect(s.body()).toBe(FRESH);
  });

  test('повторы кончились — вид с предупреждением, кнопки целы; один раз и при новых сигналах', async () => {
    const s = await silent();
    const labels = s.labels();

    await s.exhaust();
    const journal = s.messenger.journal.length;
    await s.emit('e-2');
    await s.exhaust();

    expect(s.body()).toBe(`${BEHIND}\n\n${OLD}`);
    expect(s.labels()).toEqual(labels);
    expect(s.messenger.journal).toHaveLength(journal);
  });

  test('предупреждение снимается, и когда данные оказались прежними', async () => {
    const s = await silent();
    await s.exhaust();
    s.world.record.title = 'Помыть полы';
    s.world.failure = undefined;

    await s.emit('e-2');

    expect(s.body()).toBe(OLD);
  });

  test('жест человека: экран читается до показа — свежее без предупреждения', async () => {
    const s = await silent();
    s.world.failure = undefined;

    await s.again();

    expect(s.body()).toBe(FRESH);
  });

  test('жест человека, а сервис всё молчит — прежний вид с предупреждением, не отказ', async () => {
    const s = await silent();

    await s.again();

    expect(s.body()).toBe(`${BEHIND}\n\n${OLD}`);
    expect(s.labels()).not.toContain(VIEW_TEXTS.retry);
    expect(s.kit.refresh.watching()).toHaveLength(1);
  });

  test('определённый отказ встаёт вместо экрана', async () => {
    const s = await silent();
    s.world.failure = DENIED;

    await s.emit('e-2');

    expect(s.body()).toBe(ErrorText.of(DENIED).summary);
    expect(s.kit.refresh.watching()).toEqual([]);
  });

  test('действие по старым данным: версию ловит сервер, экран читается заново', async () => {
    const s = await silent();
    s.world.record.version += 1;
    await s.press('Сохранить');
    await s.text('Моё название');
    for (let step = 0; step < 5; step += 1) await s.press(WIZARD_TEXTS.next);
    s.world.failure = undefined;

    await s.press(WIZARD_TEXTS.send);

    expect(s.calls.sent).toEqual([]);
    expect(s.conversation.snapshot().draft).toBeDefined();
    expect(s.conversation.screen()?.revision).toBeGreaterThan(1);
  });

  test('мастер открыт: шаг на месте, слова отмены обычные, после отмены экран читается', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Подать');
    await s.text('Черновик');
    const step = s.body();
    s.world.record.title = 'Свежее';
    s.world.failure = SILENCE;

    await s.emit('e-1');
    await s.exhaust();
    expect(s.body()).toBe(step);

    s.world.failure = undefined;
    await s.press(WIZARD_TEXTS.cancel);
    expect(s.body()).toBe(WIZARD_TEXTS.cancelConfirm);
    await s.press(WIZARD_TEXTS.cancelYes);
    expect(s.body()).toEndWith(FRESH);
    expect(s.body()).not.toContain(BEHIND);
  });

  test('снимок и подъём: экран читается подъёмом, предупреждения нет', async () => {
    const s = await silent();
    const next = sceneOf(s.messenger, s.conversation.snapshot());
    next.world.record.title = 'Свежее';

    await next.again();

    expect(next.body()).toBe(FRESH);
  });

  test('после подъёма сервис замолчал на сигнале — пометка приходит без жеста', async () => {
    const first = sceneOf();
    await first.enter();
    const s = sceneOf(first.messenger, first.conversation.snapshot());
    // Сигнал собеседника без показа: экран поднят, а в чате — прежний вид.
    await s.pressRef('nosuchref');
    s.world.failure = SILENCE;
    await s.emit('e-1');
    await s.exhaust();

    expect(s.body()).toBe(`${BEHIND}\n\n${OLD}`);
  });

  test('беседа закрыта, пока ждёт повтора, — повтора нет', async () => {
    const s = await silent();

    s.conversation.close();

    expect(s.kit.clock.waiting()).toEqual([]);
  });
});
