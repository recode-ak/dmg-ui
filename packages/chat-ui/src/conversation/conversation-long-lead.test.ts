import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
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
import { LimitedMessenger } from '../messenger/limited-messenger';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { MAX_VIEW_MESSAGES, VIEW_TEXTS } from '../view/view.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';

// Текст экрана впритык к пределу мессенджера: строка слоя над ним (исход
// дела, «Данные могли устареть», шапка) не съедает его конец.

const PEER = 'peer-a';
const SAVED = 'Задача принята.';
const BEHIND: string = CONVERSATION_TEXTS.behind;
const HEADER = `(${VIEW_TEXTS.delegate})`;
const MAX = MemoryMessenger.editing().capabilities.textWithOptions.max;
const LONG = `${'я'.repeat(MAX - 5)}КОНЕЦ`;

type World = {
  text: string;
  /** Сообщений в выводе представления; текст — в первом. */
  parts: number;
  failure?: DomainError;
};

const SheetScreenDef = ScreenDef.define({
  name: 'sheet',
  label: 'Лист',
  description: 'Длинный текст и два дела.',
  reads: [],
  data: v.object({ text: v.pipe(v.string(), v.description('Текст')) }),
  actions: {
    save: { label: 'Сохранить', description: 'Дело со словами об успехе.' },
    keep: { label: 'Оставить', description: 'Дело без слов.' },
  },
  notes: { saved: { label: SAVED, description: 'Принято.' } },
});

type Sheet = typeof SheetScreenDef;

class SheetCode extends ScreenCode<Sheet> {
  override readonly actions: Partial<ActionSteps<Sheet>> = {
    save: {
      done: () => ({
        to: SheetScreenDef.at({}),
        note: SheetScreenDef.notes.saved.with(),
      }),
    },
    keep: { done: () => SheetScreenDef.at({}) },
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<Result<{ text: string }, DomainError>> {
    const { failure, text } = this.world;
    return failure === undefined ? ok({ text }) : err(failure);
  }
}

const SheetUiModuleDef = UiModuleDef.define({
  name: 'longSheet',
  label: 'Лист',
  description: 'Длинный лист.',
  screens: [SheetScreenDef],
  stories: [],
});

const SheetSetDef = UiSetDef.define({
  name: 'longSheetUi',
  label: 'Набор листа',
  description: 'Один длинный экран.',
  app: ExampleAppDef,
  modules: [SheetUiModuleDef],
});

const SheetAppDef = UiAppDef.define({
  name: 'longSheetDialog',
  label: 'Лист',
  description: 'Приложение UI длинного листа.',
  set: SheetSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Лист',
      description: 'Лист.',
      address: SheetScreenDef.at({}),
    },
  },
});

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

let ids = 0;

const sceneOf = (
  world: World = { text: LONG, parts: 1 },
  inner = MemoryMessenger.editing(),
  {
    delegate = false,
    snapshot = undefined as ConversationSnapshot | undefined,
  } = {},
) => {
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(SheetSetDef, [
      CodeLoaders.of(SheetUiModuleDef, [
        CodeLoader.screen(SheetScreenDef, async () => new SheetCode(world)),
      ]),
    ]),
  );
  const logger = new MemoryLogger();
  const conversation = new Conversation(
    {
      app: SheetAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: {
        context: async () => ({ ...testRenderContext, delegate }),
      },
      traces: new DialogTraces(() => `r-${++ids}`),
      views: AppChatViews.ofSet(SheetSetDef, [
        ChatViews.of(SheetUiModuleDef, [
          ScreenPresenter.of(SheetScreenDef, {
            // Длинный текст — в первом сообщении, кнопки — у последнего.
            render: (view, sheet) => {
              const text = view.data?.text ?? '';
              if (world.parts === 1) return sheet.message(text);
              return [
                sheet.message(text, []),
                ...Array.from({ length: world.parts - 2 }, () =>
                  sheet.message('…', []),
                ),
                sheet.message('…'),
              ];
            },
          }),
        ]),
      ]),
      messenger: new LimitedMessenger({ port: inner, logger }),
      logger,
      peer: PEER,
      person: testUuid(1),
      home: 'start',
      epochs: () => `ep${String(++ids).padStart(3, '0')}`,
    },
    snapshot,
  );
  const head = () => ({ id: `s-${++ids}`, peer: PEER, sender: 'sender-a' });
  const shown = () =>
    inner.journal.filter(
      (item): item is Shown => item.op === 'sent' || item.op === 'edited',
    );
  const last = () => {
    const entry = shown().findLast((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('показа нет');
    return entry.message;
  };
  const press = async (label: string) => {
    const ref = last().options.find((option) => option.label === label)?.ref;
    if (ref === undefined) throw new Error(`нет «${label}»`);
    await conversation.receive({ ...head(), kind: 'press', ref, press: 'p' });
    await conversation.settled();
  };
  return {
    world,
    kit,
    conversation,
    inner,
    press,
    enter: () =>
      conversation.receive({ ...head(), kind: 'enter', entry: 'start' }),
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
    /** Показы с отметки журнала: правка или новое, текст и число кнопок. */
    since: (from: number) =>
      inner.journal.slice(from).flatMap((item) =>
        item.op === 'sent' || item.op === 'edited'
          ? [
              {
                op: item.op,
                text: PlainText.of(item.message.text),
                options: item.message.options.length,
              },
            ]
          : [],
      ),
    mark: () => inner.journal.length,
    /** Кнопки, что живы в чате собеседника: тексты их сообщений. */
    alive: () =>
      inner
        .chat(PEER)
        .filter((line) => !line.retired && line.message.options.length > 0)
        .map((line) => PlainText.of(line.message.text)),
    /** Порт не примет `number`-е по счёту новое сообщение. */
    lose: (number: number) => {
      const show = inner.show.bind(inner);
      let left = number;
      inner.show = (peer, message, send) => {
        left -= 1;
        if (left === 0) inner.failNext('unavailable');
        return show(peer, message, send);
      };
    },
    retired: (from: number) =>
      inner.journal.slice(from).filter((item) => item.op === 'retired').length,
    /** Разрезы стража и дефекты беседы. */
    complaints: () =>
      logger.records.filter(
        (entry) => entry.level === 'warn' || entry.level === 'error',
      ),
  };
};

describe('строка слоя над длинным текстом', () => {
  test('слова об исходе над текстом впритык — отдельным сообщением, текст цел, кнопки у него', async () => {
    const s = sceneOf();
    await s.enter();
    const from = s.mark();

    await s.press('Сохранить');

    expect(s.since(from)).toEqual([
      { op: 'sent', text: SAVED, options: 0 },
      { op: 'sent', text: LONG, options: 2 },
    ]);
    expect(s.retired(from)).toBe(1);
    expect(s.complaints()).toEqual([]);
  });

  test('пометка несвежести пришла и снята: одно сообщение, два, снова одно', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
    const silent = s.mark();

    await s.emit('e-1');

    expect(s.since(silent)).toEqual([
      { op: 'sent', text: BEHIND, options: 0 },
      { op: 'sent', text: LONG, options: 2 },
    ]);
    expect(s.retired(silent)).toBe(1);

    s.world.failure = undefined;
    const alive = s.mark();
    await s.emit('e-2');

    expect(s.since(alive)).toEqual([{ op: 'sent', text: LONG, options: 2 }]);
    expect(s.retired(alive)).toBe(1);
  });

  test('короткий экран — слова первым абзацем, правка на месте', async () => {
    const s = sceneOf({ text: 'Коротко', parts: 1 });
    await s.enter();
    const from = s.mark();

    await s.press('Сохранить');

    expect(s.since(from)).toEqual([
      { op: 'edited', text: `${SAVED}\n\nКоротко`, options: 2 },
    ]);
  });

  test('шапка и слова об исходе не помещаются — одним сообщением над текстом', async () => {
    const s = sceneOf(undefined, undefined, { delegate: true });
    await s.enter();
    const from = s.mark();

    await s.press('Сохранить');

    expect(s.since(from).map((shown) => shown.text)).toEqual([
      `${SAVED}\n\n${HEADER}`,
      LONG,
    ]);
    expect(s.complaints()).toEqual([]);
  });

  test('строка дошла, текст нет — перечитывание возвращает вид с кнопками', async () => {
    const s = sceneOf();
    await s.enter();
    s.lose(2);
    await s.press('Сохранить');
    expect(s.alive()).toEqual([]);

    await s.emit('e-1');

    expect(s.alive()).toEqual([LONG]);
  });

  test('из двух сообщений вида дошло первое — перечитывание возвращает кнопки', async () => {
    const s = sceneOf({ text: 'Коротко', parts: 2 });
    s.lose(2);
    await s.enter();
    expect(s.alive()).toEqual([]);

    await s.emit('e-1');

    expect(s.alive()).toEqual(['…']);
  });

  test('заметка поместилась, а с пометкой нет — новыми сообщениями она не повторяется', async () => {
    // Заметка над текстом помещается, пометка несвежести вместе с ней — нет.
    const text = 'я'.repeat(MAX - SAVED.length - 3);
    const s = sceneOf({ text, parts: 1 });
    await s.enter();
    await s.press('Сохранить');
    const silent = s.mark();

    s.world.failure = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
    await s.emit('e-1');
    s.world.failure = undefined;
    await s.emit('e-2');

    expect(s.since(silent).map((shown) => shown.text)).toEqual([
      BEHIND,
      text,
      text,
    ]);
  });

  describe(`вид из ${MAX_VIEW_MESSAGES} сообщений и строка слоя`, () => {
    const full = () => sceneOf({ text: LONG, parts: MAX_VIEW_MESSAGES });

    test('снимок проходит схему, следующее нажатие работает', async () => {
      const s = full();
      await s.enter();
      await s.press('Сохранить');

      const snapshot = s.conversation.snapshot();
      expect(snapshot.screen?.handles).toHaveLength(MAX_VIEW_MESSAGES);

      expect(v.safeParse(ConversationSnapshotSchema, snapshot).success).toBe(
        true,
      );
      const from = s.mark();
      await s.press('Оставить');
      expect(s.since(from)).toHaveLength(MAX_VIEW_MESSAGES);
    });

    test('после подъёма из снимка показ идёт новыми: строка сверху не повисает', async () => {
      const before = full();
      await before.enter();
      await before.press('Сохранить');
      const after = sceneOf(before.world, before.inner, {
        snapshot: before.conversation.snapshot(),
      });
      const buttons = before.inner
        .chat(PEER)
        .findLast(
          (line) => !line.retired && line.message.options.length > 0,
        )?.handle;
      const from = after.mark();

      await after.press('Оставить');

      expect(after.since(from).map((shown) => shown.op)).toEqual(
        Array.from({ length: MAX_VIEW_MESSAGES }, () => 'sent'),
      );
      // Кнопки сняты у того сообщения, где они были.
      expect(
        after.inner.journal
          .slice(from)
          .flatMap((item) => (item.op === 'retired' ? [item.handle] : [])),
      ).toEqual(buttons === undefined ? [] : [buttons]);
      expect(after.alive()).toEqual(['…']);
    });
  });
});
