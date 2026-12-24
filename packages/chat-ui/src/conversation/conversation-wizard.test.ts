import { describe, expect, test } from 'bun:test';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import {
  WizardAppDef,
  wizardCalls,
  wizardLoaders,
  wizardViews,
} from '../../testing/wizard-screen.fixture';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';

// Сигналы беседы вокруг мастера (D-UI-136): `/back` — «◀️ Пред.»
// на шаге и уход с экрана с первого шага; уход с экрана откладывает
// черновик, возврат к тому же действию на том же адресе предлагает
// «Продолжить ввод» или «Начать заново», другая цель заменяет отложенный
// черновик без вопроса; отложенный черновик переживает перезапуск беседы;
// кнопки мастера с чужого экрана (шаг, «Продолжить ввод», «Начать заново»)
// ничего не меняют — «Действие сейчас недоступно.».
// Экраны — «Заявка» и «Доска» (`testing/wizard-screen.fixture`).

/** Ответ на текст, которого экран не ждёт, вместе с видом (D-UI-225). */
const unread = (view: string) => `${CONVERSATION_TEXTS.noText}\n\n${view}`;

const A = testUuid(1);
const PEER = 'peer-a';

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const { prev, next } = WIZARD_TEXTS;

/** Беседа на исполнителе с заглушками; `snapshot` — беседа после перезапуска. */
const sceneOf = (
  options: {
    readonly messenger?: MemoryMessenger;
    readonly snapshot?: ConversationSnapshot;
    readonly calls?: ReturnType<typeof wizardCalls>;
  } = {},
) => {
  const messenger = options.messenger ?? MemoryMessenger.editing();
  const calls = options.calls ?? wizardCalls();
  const logger = new MemoryLogger();
  const kit = new RuntimeKit(wizardLoaders(calls));
  let requests = 0;
  let epochs = 0;
  let ids = 0;
  const conversation = new Conversation(
    {
      app: WizardAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      views: wizardViews(),
      messenger,
      logger,
      peer: PEER,
      person: A,
      home: 'start',
      epochs: () => {
        epochs += 1;
        return `ep${String(epochs).padStart(3, '0')}`;
      },
    },
    options.snapshot,
  );
  const head = () => {
    ids += 1;
    return {
      id: `s-${ids}-${options.snapshot === undefined ? 'a' : 'b'}`,
      peer: PEER,
      sender: 'sender-a',
    };
  };
  const shown = (): Shown[] =>
    messenger.journal.filter(
      (entry): entry is Shown => entry.op === 'sent' || entry.op === 'edited',
    );
  /** Последнее показанное сообщение с кнопками: шаг, итог или вид. */
  const latest = (): Shown => {
    const entry = shown()
      .reverse()
      .find((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('сообщений с кнопками нет');
    return entry;
  };
  const refOf = (label: string): string => {
    const option = latest().message.options.find((o) => o.label === label);
    if (option === undefined) throw new Error(`нет кнопки «${label}»`);
    return option.ref;
  };
  const pressRef = (ref: string) =>
    conversation.receive({
      ...head(),
      kind: 'press',
      ref,
      press: `p-${ids}`,
    });
  return {
    calls,
    logger,
    messenger,
    conversation,
    enter: (entry: string) =>
      conversation.receive({ ...head(), kind: 'enter', entry }),
    text: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    /** Текст цитатой на сообщение `replyTo` (handle мессенджера). */
    quote: (text: string, replyTo: string) =>
      conversation.receive({ ...head(), kind: 'text', text, replyTo }),
    back: () => conversation.receive({ ...head(), kind: 'back' }),
    press: (label: string) => pressRef(refOf(label)),
    pressRef,
    refOf,
    /** handle последнего показанного сообщения с кнопками. */
    handle: () => latest().handle,
    body: () => PlainText.of(latest().message.text),
    labels: () => latest().message.options.map((o) => o.label),
    /** Тексты реакции беседы после записи `from`: ответы на нажатие и новые сообщения. */
    reactions: (from: number): string[] =>
      messenger.journal.slice(from).flatMap((entry) => {
        if (entry.op === 'answered') {
          return entry.text === undefined ? [] : [entry.text];
        }
        return entry.op === 'sent' ? [PlainText.of(entry.message.text)] : [];
      }),
    /** Номер живого экрана беседы. */
    live: () => conversation.snapshot().screen?.serial,
    draft: () => conversation.snapshot().draft,
  };
};

type Scene = ReturnType<typeof sceneOf>;

const TITLE_STRIP = '🔵 Название › ⚪ Приоритет · 3→';

/** Первый шаг «Создать» без введённого. */
const TITLE_STEP = [
  TITLE_STRIP,
  '',
  'Шаг 1/5: Название',
  'Подсказка: Коротко: что нужно сделать',
  'Пример: Помыть полы',
  'Пределы: от 1 до 80 символов',
].join('\n');

/** Вид «Заявка» открыт, кнопки вида — на экране; ссылка «На доску» взята заранее. */
const viewOfRequest = async (s: Scene) => {
  await s.enter('start');
  return s.refOf('На доску');
};

/** Введено название и приоритет: курсор — «Дни», заполнено два шага из пяти. */
const interrupt = async (s: Scene) => {
  const toBoard = await viewOfRequest(s);
  await s.press('Создать');
  await s.text('Помыть полы');
  await s.text('Срочный');
  await s.pressRef(toBoard);
  return toBoard;
};

describe('Conversation — «Назад» и мастер', () => {
  test('/back на втором шаге — «◀️ Пред.»: прежний шаг, введённое цело, экран тот же', async () => {
    const s = sceneOf();
    await viewOfRequest(s);
    await s.press('Создать');
    await s.text('Помыть полы');
    const screen = s.live();

    await s.back();

    expect(s.body()).toBe(
      [
        TITLE_STRIP,
        '',
        'Шаг 1/5: Название',
        'Сейчас: Помыть полы',
        'Подсказка: Коротко: что нужно сделать',
        'Пример: Помыть полы',
        'Пределы: от 1 до 80 символов',
      ].join('\n'),
    );
    expect(s.live()).toBe(screen);
    expect(s.draft()?.cursor).toEqual({ kind: 'field', name: 'title' });
    expect(s.calls.sent).toEqual([]);
  });

  test('/back на первом шаге — уход с экрана, черновик отложен: в снимке, но не живой', async () => {
    const s = sceneOf();
    await s.enter('board');
    await s.press('Открыть заявку');
    await s.press('Создать');
    const draft = s.draft();
    const requestScreen = s.live();

    await s.back();

    expect(s.body()).toBe('Доска');
    expect(s.live()).not.toBe(requestScreen);
    expect(s.draft()).toEqual(draft);
    expect(s.draft()?.screen).toBe(requestScreen);
  });

  test('текст отложенному черновику не идёт: на экране без основного действия — вид с ответом', async () => {
    const s = sceneOf();
    await s.enter('board');
    await s.press('Открыть заявку');
    await s.press('Создать');
    await s.back();
    const draft = s.draft();
    const from = s.messenger.journal.length;

    await s.text('Помыть полы');

    expect(draft).toBeDefined();
    expect(s.reactions(from)).toEqual([unread('Доска')]);
    expect(s.draft()).toEqual(draft);
    expect(s.calls.sent).toEqual([]);
  });
});

describe('Conversation — продолжение черновика', () => {
  /** Вернулись на «Заявку» тем же адресом: заново нажимаем то же действие. */
  const returnToRequest = async (s: Scene) => {
    await s.press('Открыть заявку');
  };

  test('уход нажатием вида откладывает черновик; возврат к тому же действию — вопрос с числом заполненных', async () => {
    const s = sceneOf();
    await interrupt(s);
    const parked = s.draft();

    await returnToRequest(s);
    await s.press('Создать');

    expect(parked?.screen).not.toBe(s.live());
    expect(s.body()).toBe(WIZARD_TEXTS.unfinished('Создать', 2, 5));
    expect(s.labels()).toEqual([WIZARD_TEXTS.resume, WIZARD_TEXTS.restart]);
    expect(s.draft()).toEqual(parked);
    expect(s.calls.sent).toEqual([]);
  });

  test('«Продолжить ввод» — шаг, на котором ушли; значения целы; экран и ревизия цели — нынешние', async () => {
    const s = sceneOf();
    await interrupt(s);
    await returnToRequest(s);
    await s.press('Создать');

    await s.press(WIZARD_TEXTS.resume);

    expect(s.body()).toStartWith('←2 · 🔵 Дни › ⚪ Срок · 1→\n\nШаг 3/5: Дни');
    expect(s.draft()).toMatchObject({
      screen: s.live(),
      target: {
        kind: 'action',
        action: 'create',
        revision: s.conversation.screen()?.revision,
      },
      cursor: { kind: 'field', name: 'days' },
    });
    await s.press(prev);
    await s.press(prev);
    expect(s.body()).toContain('Сейчас: Помыть полы');
  });

  test('«Продолжить ввод»: введённое отправляется одним входом после доведения до конца', async () => {
    const s = sceneOf();
    await interrupt(s);
    await returnToRequest(s);
    await s.press('Создать');
    await s.press(WIZARD_TEXTS.resume);

    await s.text('1 3');
    await s.press(next);
    await s.text('12.12.2026 09:30');
    await s.press(next);
    await s.press(WIZARD_TEXTS.send);

    expect(s.calls.sent).toMatchObject([
      {
        action: 'create',
        input: {
          title: 'Помыть полы',
          priority: 'urgent',
          days: ['mon', 'wed'],
        },
      },
    ]);
    expect(s.draft()).toBeUndefined();
  });

  test('«Начать заново» — шаг 1 нового мастера, прежнее введённое не вернулось', async () => {
    const s = sceneOf();
    await interrupt(s);
    const parked = s.draft();
    await returnToRequest(s);
    await s.press('Создать');

    await s.press(WIZARD_TEXTS.restart);

    expect(s.body()).toBe(TITLE_STEP);
    expect(s.draft()?.serial).toBeGreaterThan(parked?.serial ?? 0);
    expect(s.draft()?.cursor).toEqual({ kind: 'field', name: 'title' });
    expect(s.draft()?.screen).toBe(s.live());
  });

  test('другое действие того же экрана — отложенный черновик заменён без вопроса', async () => {
    const s = sceneOf();
    await interrupt(s);
    await returnToRequest(s);

    await s.press('Править');

    expect(s.body()).toStartWith(
      '🔵 Название › ✅ Приоритет · 4→\n\nШаг 1/6: Название',
    );
    expect(s.draft()?.target).toMatchObject({ kind: 'action', action: 'edit' });
  });

  test('после замены вернуться к прежнему действию — вопроса нет: отложенного больше нет', async () => {
    const s = sceneOf();
    await interrupt(s);
    await returnToRequest(s);
    const toBoard = s.refOf('На доску');
    await s.press('Править');
    await s.text('Помыть полы завтра');
    await s.pressRef(toBoard);
    await returnToRequest(s);

    await s.press('Создать');

    expect(s.body()).toBe(TITLE_STEP);
  });

  test('тот же экран с другими параметрами (другая заявка) — отложенный заменён без вопроса', async () => {
    const s = sceneOf();
    await interrupt(s);

    await s.press('Открыть другую');
    await s.press('Создать');

    expect(s.body()).toBe(TITLE_STEP);
    expect(s.draft()?.address).toMatchObject({ params: { id: 'req-2' } });
  });

  test('перезапуск беседы между уходом и возвратом: отложенный черновик в снимке, вопрос тот же', async () => {
    const before = MemoryMessenger.editing();
    const first = sceneOf({ messenger: before });
    await interrupt(first);
    const open = first.refOf('Открыть заявку');
    const saved = v.parse(
      ConversationSnapshotSchema,
      JSON.parse(JSON.stringify(first.conversation.snapshot())),
    );
    first.conversation.close();

    const second = sceneOf({
      messenger: MemoryMessenger.editing(),
      snapshot: saved,
    });
    await second.pressRef(open);
    await second.press('Создать');

    expect(second.body()).toBe(WIZARD_TEXTS.unfinished('Создать', 2, 5));
    await second.press(WIZARD_TEXTS.resume);
    expect(second.body()).toStartWith(
      '←2 · 🔵 Дни › ⚪ Срок · 1→\n\nШаг 3/5: Дни',
    );
  });
});

describe('Conversation — кнопки отложенного мастера на чужом экране (D-UI-136)', () => {
  /**
   * Мастер «Создать» на «Заявке» req-1 отложен уходом на «Доску»; возврат
   * «Создать» предложил продолжить — кнопки предложения взяты до ухода.
   */
  const offered = async (s: Scene) => {
    await interrupt(s);
    await s.press('Открыть заявку');
    const toBoard = s.refOf('На доску');
    await s.press('Создать');
    return {
      toBoard,
      resume: s.refOf(WIZARD_TEXTS.resume),
      restart: s.refOf(WIZARD_TEXTS.restart),
    };
  };

  test.each([
    ['«Продолжить ввод»', 'resume'],
    ['«Начать заново»', 'restart'],
  ] as const)(
    'старая %s на «Доске»: мастер не переезжает, экран прежний, вызова нет; текст не уходит мастеру',
    async (_, which) => {
      const s = sceneOf();
      const offer = await offered(s);
      await s.pressRef(offer.toBoard);
      const parked = s.draft();
      const board = s.live();
      const from = s.messenger.journal.length;

      await s.pressRef(offer[which]);
      await s.text('Помыть полы');

      expect(s.reactions(from)).toEqual([
        CONVERSATION_TEXTS.unavailable,
        unread('Доска'),
      ]);
      expect(s.body()).toBe(unread('Доска'));
      expect(s.live()).toBe(board);
      expect(s.draft()).toEqual(parked);
      expect(s.calls.sent).toEqual([]);
    },
  );

  test.each([
    ['«Продолжить ввод»', 'resume'],
    ['«Начать заново»', 'restart'],
  ] as const)(
    'старая %s на «Заявке» другой заявки (req-2): адрес мастера не тот — мастер и экран прежние, вызова нет',
    async (_, which) => {
      const s = sceneOf();
      const offer = await offered(s);
      await s.pressRef(offer.toBoard);
      await s.press('Открыть другую');
      const parked = s.draft();
      const other = s.live();
      const from = s.messenger.journal.length;

      await s.pressRef(offer[which]);

      expect(s.reactions(from)).toEqual([CONVERSATION_TEXTS.unavailable]);
      expect(s.body()).toBe('Заявка');
      expect(s.live()).toBe(other);
      expect(s.draft()).toEqual(parked);
      expect(s.draft()?.address).toMatchObject({ params: { id: 'req-1' } });
      expect(s.calls.sent).toEqual([]);
    },
  );

  test.each([
    ['вариант «Срочный»', 'Срочный'],
    [`«${prev}»`, prev],
    [`«${WIZARD_TEXTS.cancel}»`, WIZARD_TEXTS.cancel],
  ])(
    'кнопка шага отложенного мастера — %s — на «Доске»: «Действие сейчас недоступно.», курсор и значения не тронуты, вид «Доски» на месте',
    async (_, label) => {
      const s = sceneOf();
      const toBoard = await viewOfRequest(s);
      await s.press('Создать');
      await s.text('Помыть полы');
      const step = s.refOf(label);
      await s.pressRef(toBoard);
      const parked = s.draft();
      const from = s.messenger.journal.length;

      await s.pressRef(step);

      expect(s.reactions(from)).toEqual([CONVERSATION_TEXTS.unavailable]);
      expect(s.body()).toBe('Доска');
      expect(s.draft()).toEqual(parked);
      expect(parked?.cursor).toEqual({ kind: 'field', name: 'priority' });
    },
  );
});

/** handle сообщения уведомления у мессенджера: вне живого места беседы. */
const noticeHandle = async (messenger: MemoryMessenger): Promise<string> => {
  const sent = await messenger.notify(PEER, {
    kind: 'text',
    text: TextBuilder.of('Новая заявка'),
    options: [],
  });
  if (!sent.ok) throw new Error('уведомление не доставлено');
  return sent.value;
};

const TITLE = { kind: 'field', name: 'title' } as const;
const PRIORITY = { kind: 'field', name: 'priority' } as const;

describe('Conversation — цитата при ожидании ввода (D-UI-180)', () => {
  test('цитата на уведомление — отказ, мастер на том же шаге; следующий текст без цитаты — ответ мастеру', async () => {
    const s = sceneOf();
    await viewOfRequest(s);
    await s.press('Создать');
    const draft = s.draft();
    const notice = await noticeHandle(s.messenger);
    const from = s.messenger.journal.length;

    await s.quote('Помыть полы', notice);

    expect(s.reactions(from)).toEqual([CONVERSATION_TEXTS.foreignQuote]);
    expect(s.draft()).toEqual(draft);
    expect(draft?.cursor).toEqual(TITLE);
    expect(s.calls.sent).toEqual([]);

    await s.text('Помыть полы');

    expect(s.draft()?.cursor).toEqual(PRIORITY);
  });

  test('цитата на вопрос шага мастера — ввод как прежде', async () => {
    const s = sceneOf();
    await viewOfRequest(s);
    await s.press('Создать');

    await s.quote('Помыть полы', s.handle());

    expect(s.draft()?.cursor).toEqual(PRIORITY);
  });

  test('мессенджер без правки (windowed): цитата на вопрос шага — ввод как прежде', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.windowed(() => 0) });
    await s.enter('start');
    const view = s.handle();
    await s.press('Создать');
    const asked = s.handle();

    await s.quote('Помыть полы', asked);

    expect(asked).not.toBe(view);
    expect(s.draft()?.cursor).toEqual(PRIORITY);
  });

  test('цитата на сообщение прежнего экрана — отказ, мастер на том же шаге', async () => {
    const s = sceneOf({ messenger: MemoryMessenger.windowed(() => 0) });
    await s.enter('board');
    const board = s.handle();
    await s.press('Открыть заявку');
    await s.press('Создать');
    const draft = s.draft();
    const from = s.messenger.journal.length;

    await s.quote('Помыть полы', board);

    expect(board).not.toBe(s.handle());
    expect(s.reactions(from)).toEqual([CONVERSATION_TEXTS.foreignQuote]);
    expect(s.draft()).toEqual(draft);
  });

  test('подъём беседы из снимка: цитата на вопрос шага принимается', async () => {
    const messenger = MemoryMessenger.editing();
    const first = sceneOf({ messenger });
    await viewOfRequest(first);
    await first.press('Создать');
    const asked = first.handle();
    const saved = v.parse(
      ConversationSnapshotSchema,
      JSON.parse(JSON.stringify(first.conversation.snapshot())),
    );
    first.conversation.close();

    const second = sceneOf({ messenger, snapshot: saved });
    await second.quote('Помыть полы', asked);

    expect(second.draft()?.cursor).toEqual(PRIORITY);
  });

  test('нет живого экрана — цитата не мешает: вход home, отказа нет', async () => {
    const s = sceneOf();
    const notice = await noticeHandle(s.messenger);
    const from = s.messenger.journal.length;

    await s.quote('Помыть полы', notice);

    expect(s.live()).toBeDefined();
    expect(s.reactions(from)).not.toContain(CONVERSATION_TEXTS.foreignQuote);
  });
});

describe('Conversation — команда перебивает ожидание ввода (D-UI-180)', () => {
  test('/start посреди мастера — следующий текст не доходит до UC: мастер не живой', async () => {
    const s = sceneOf();
    await viewOfRequest(s);
    await s.press('Создать');
    await s.text('Помыть полы');

    await s.enter('start');
    const from = s.messenger.journal.length;
    await s.text('Срочный');

    expect(s.draft()?.screen).not.toBe(s.live());
    expect(s.draft()?.cursor).toEqual(PRIORITY);
    expect(s.reactions(from)).toEqual([unread('Заявка')]);
    expect(s.calls.sent).toEqual([]);
  });
});
