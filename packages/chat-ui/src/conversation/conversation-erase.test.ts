import { describe, expect, test } from 'bun:test';
import { type DomainError, err, F, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type AnyScreenDef,
  AppCodeLoaders,
  Availability,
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
import { TextBuilder } from '../message/text-builder';
import { LimitedMessenger } from '../messenger/limited-messenger';
import type { MessengerPort } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS, MAX_SIGNAL_ID } from './conversation.const';
import type { ConversationSignal } from './conversation.types';

// Секрет не остаётся в переписке (D-UI-180): текст, пришедший, когда
// беседа ждала поле `F.secret` (шаг мастера или одиночный ввод основного
// действия), после разбора уходит мессенджеру на удаление — `erase(peer,
// handle)` с handle сообщения из сигнала; и когда значение не прошло
// проверку, и когда текст отклонён правилом цитаты (секрет всё равно в
// чате), и когда набранный номер на шаге секрета нажал строку. Текст почти
// наверняка секрет и без ввода: основное действие с первым полем-секретом
// отключено (заметка с причиной) или черновик отложен на шаге секрета
// (вопрос о продолжении). Номер строки без мастера — не секрет. Нет `handle`
// или `erase` — как прежде; итог `erase` ответа не меняет. Мессенджер — за
// стражем лимитов, как у узла бесед.

const RowShape = v.object({
  id: v.pipe(v.string(), v.description('Ключ строки')),
  title: v.pipe(v.string(), v.description('Подпись строки')),
});

/** Прихожая: переход к замку — путь беседы не пуст. */
const HallScreenDef = ScreenDef.define({
  name: 'hall',
  label: 'Прихожая',
  description: 'Экран перед замком.',
  reads: [],
  data: v.object({}),
  actions: {
    toLock: {
      label: 'К замку',
      description: 'Переход к замку.',
      to: (): readonly AnyScreenDef[] => [LockScreenDef],
    },
    toSafe: {
      label: 'К сейфу',
      description: 'Переход к сейфу.',
      to: (): readonly AnyScreenDef[] => [SafeScreenDef],
    },
  },
});

/**
 * Сейф: основное — секрет первым полем, затем несекретный комментарий;
 * строки номерами — действие строки с переходом в прихожую.
 */
const SafeScreenDef = ScreenDef.define({
  name: 'safe',
  label: 'Сейф',
  description: 'Основное действие: секрет, затем комментарий.',
  reads: [],
  data: v.object({ items: v.array(RowShape) }),
  actions: {
    pick: {
      label: 'Выбрать',
      description: 'Строка — переход в прихожую.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
      to: (): readonly AnyScreenDef[] => [HallScreenDef],
    },
    open: {
      label: 'Открыть сейф',
      description: 'Код, затем комментарий.',
      input: v.object({
        code: v.pipe(F.secret(v.string()), v.title('Код')),
        comment: v.pipe(v.string(), v.title('Комментарий')),
      }),
    },
  },
  primary: 'open',
});

/**
 * Экран «Замок»: основное — одно поле-секрет (отключается); «Сменить» —
 * логин, затем секрет; строки номерами — действие строки с переходом в
 * прихожую.
 */
const LockScreenDef = ScreenDef.define({
  name: 'lock',
  label: 'Замок',
  description: 'Основное действие с секретом и действие с двумя полями.',
  reads: [],
  data: v.object({ items: v.array(RowShape) }),
  actions: {
    pick: {
      label: 'Выбрать',
      description: 'Строка — переход в прихожую.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
      to: (): readonly AnyScreenDef[] => [HallScreenDef],
    },
    unlock: {
      label: 'Открыть',
      description: 'Пин одним полем.',
      input: v.object({
        pin: v.pipe(
          F.secret(v.string()),
          v.minLength(4, 'Не короче 4 знаков'),
          v.title('Пин'),
        ),
      }),
    },
    change: {
      label: 'Сменить',
      description: 'Логин, затем новый код.',
      input: v.object({
        login: v.pipe(v.string(), v.title('Логин')),
        code: v.pipe(
          F.secret(v.string()),
          v.minLength(4, 'Не короче 4 знаков'),
          v.title('Код'),
        ),
      }),
    },
  },
  primary: 'unlock',
});

/** Мир теста: собранные входы и замок «заблокирован» (основное отключено). */
type World = { readonly inputs: unknown[]; locked: boolean };

class HallCode extends ScreenCode<typeof HallScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof HallScreenDef>> = {
    toLock: { done: () => LockScreenDef.at({}) },
    toSafe: { done: () => SafeScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class SafeCode extends ScreenCode<typeof SafeScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof SafeScreenDef>> = {
    pick: { done: () => HallScreenDef.at({}) },
    open: { done: () => SafeScreenDef.at({}) },
  };

  override async load(): Promise<
    Result<v.InferOutput<(typeof SafeScreenDef)['data']>, DomainError>
  > {
    return ok({ items: [{ id: 's1', title: 'Полка' }] });
  }
}

class LockCode extends ScreenCode<typeof LockScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof LockScreenDef>> = {
    pick: { done: () => HallScreenDef.at({}) },
    unlock: { done: ({ input }) => this.took(input) },
    change: { done: ({ input }) => this.took(input) },
  };

  override readonly availability = {
    unlock: () =>
      this.world.locked
        ? Availability.disabled('Замок заблокирован')
        : Availability.yes(),
  };

  constructor(private readonly world: World) {
    super();
  }

  override async load(): Promise<
    Result<v.InferOutput<(typeof LockScreenDef)['data']>, DomainError>
  > {
    return ok({
      items: [
        { id: 'b1', title: 'Первая' },
        { id: 'b2', title: 'Вторая' },
      ],
    });
  }

  private took(input: unknown) {
    this.world.inputs.push(input);
    return LockScreenDef.at({});
  }
}

const LockUiModuleDef = UiModuleDef.define({
  name: 'lock',
  label: 'Замок',
  description: 'Экран с секретными полями.',
  screens: [LockScreenDef, HallScreenDef, SafeScreenDef],
  stories: [],
});

const LockSetDef = UiSetDef.define({
  name: 'lockUi',
  label: 'Набор замка',
  description: 'Локальный экран секретного ввода.',
  app: ExampleAppDef,
  modules: [LockUiModuleDef],
});

const LockAppDef = UiAppDef.define({
  name: 'lockDialog',
  label: 'Замок в диалоге',
  description: 'Приложение UI локального экрана.',
  set: LockSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Замок',
      description: 'Экран с секретом.',
      address: LockScreenDef.at({}),
    },
    hall: {
      label: 'Прихожая',
      description: 'Экран перед замком.',
      address: HallScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(LockSetDef, [
  ChatViews.of(LockUiModuleDef, [
    ScreenPresenter.of(LockScreenDef, {
      choices: { pick: 'numbers' },
      render: (_view, kit) => kit.message('Замок'),
    }),
    ScreenPresenter.for(HallScreenDef, () => 'Прихожая'),
    ScreenPresenter.of(SafeScreenDef, {
      choices: { pick: 'numbers' },
      render: (_view, kit) => kit.message('Сейф'),
    }),
  ]),
]);

const A = testUuid(1);
const PEER = 'peer-a';
const SECRET = 'pin-9931';
const HANDLE = 'u-4471';

/** Двойник, который удаляет сообщения собеседника. */
const erasing = () =>
  new MemoryMessenger({
    capabilities: MemoryMessenger.editing().capabilities,
    erase: true,
  });

/** Порт двойника, у которого удаление всегда не доходит (`blocked`). */
const refusing = (inner: MemoryMessenger): MessengerPort => ({
  capabilities: inner.capabilities,
  show: (...args) => inner.show(...args),
  update: (...args) => inner.update(...args),
  retire: (...args) => inner.retire(...args),
  answer: (...args) => inner.answer(...args),
  notify: (...args) => inner.notify(...args),
  erase: async () => err({ reason: 'blocked' }),
});

type Erased = Extract<MessengerEntry, { op: 'erased' }>;

/** Беседа на исполнителе с заглушками; мессенджер — за стражем лимитов. */
const sceneOf = (
  memory: MemoryMessenger = erasing(),
  port: MessengerPort = memory,
) => {
  const world: World = { inputs: [], locked: false };
  const { inputs } = world;
  const logger = new MemoryLogger();
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(LockSetDef, [
      CodeLoaders.of(LockUiModuleDef, [
        CodeLoader.screen(LockScreenDef, async () => new LockCode(world)),
        CodeLoader.screen(HallScreenDef, async () => new HallCode()),
        CodeLoader.screen(SafeScreenDef, async () => new SafeCode()),
      ]),
    ]),
  );
  let requests = 0;
  let epochs = 0;
  let ids = 0;
  const conversation = new Conversation({
    app: LockAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views,
    messenger: new LimitedMessenger({ port, logger }),
    logger,
    peer: PEER,
    person: A,
    home: 'start',
    epochs: () => {
      epochs += 1;
      return `ep${String(epochs).padStart(3, '0')}`;
    },
  });
  const head = () => {
    ids += 1;
    return { id: `s-${ids}`, peer: PEER, sender: 'sender-a' };
  };
  const refOf = (label: string): string => {
    for (const line of [...memory.chat(PEER)].reverse()) {
      const option = line.message.options.find((o) => o.label === label);
      if (option !== undefined) return option.ref;
    }
    throw new Error(`нет варианта «${label}»`);
  };
  return {
    memory,
    logger,
    kit,
    inputs,
    world,
    conversation,
    enter: (entry = 'start') =>
      conversation.receive({ ...head(), kind: 'enter', entry }),
    back: () => conversation.receive({ ...head(), kind: 'back' }),
    screen: () => conversation.screen()?.address.screen,
    press: (label: string) =>
      conversation.receive({
        ...head(),
        kind: 'press',
        ref: refOf(label),
        press: `p-${ids}`,
      }),
    /** Текст человека; `handle` — его сообщения у мессенджера, `replyTo` — цитата. */
    say: (
      text: string,
      extra: { readonly handle?: string; readonly replyTo?: string } = {},
    ) => conversation.receive({ ...head(), kind: 'text', text, ...extra }),
    erased: (): Erased[] =>
      memory.journal.filter((entry): entry is Erased => entry.op === 'erased'),
    cursor: () => conversation.snapshot().draft?.cursor,
    /** Мастер жив: экран показа — экран мастера. */
    live: () =>
      conversation.snapshot().draft?.screen ===
      conversation.snapshot().screen?.serial,
    /** Что видит собеседник: тексты сообщений и правок по порядку. */
    seen: () =>
      memory.journal.flatMap((entry) =>
        entry.op === 'sent' || entry.op === 'edited'
          ? [PlainText.of(entry.message.text)]
          : [],
      ),
  };
};

type Scene = ReturnType<typeof sceneOf>;

/** «Сменить»: логин введён, мастер ждёт код (поле-секрет). */
const atSecretStep = async (s: Scene) => {
  await s.enter();
  await s.press('Сменить');
  await s.say('admin');
};

/** handle уведомления у мессенджера: вне живого места беседы. */
const noticeHandle = async (memory: MemoryMessenger): Promise<string> => {
  const sent = await memory.notify(PEER, {
    kind: 'text',
    text: TextBuilder.of('Новая заявка'),
    options: [],
  });
  if (!sent.ok) throw new Error('уведомление не доставлено');
  return sent.value;
};

describe('Conversation — секрет удаляется из переписки (D-UI-180)', () => {
  test('шаг мастера на поле-секрете: значение принято, erase(peer, handle) — один раз, после ответа беседы', async () => {
    const s = sceneOf();
    await atSecretStep(s);

    await s.say(SECRET, { handle: HANDLE });

    expect(s.cursor()).toEqual({ kind: 'summary' });
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
    expect(s.memory.journal.at(-1)).toEqual({
      op: 'erased',
      peer: PEER,
      handle: HANDLE,
    });
  });

  test('значение секрета не прошло проверку: замечание поля, мастер на том же шаге, erase вызван', async () => {
    const s = sceneOf();
    await atSecretStep(s);

    await s.say('abc', { handle: HANDLE });

    expect(s.cursor()).toEqual({ kind: 'field', name: 'code' });
    expect(s.seen().at(-1)).toContain('⚠️ Код');
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('одиночный ввод основного действия с полем-секретом: значение ушло в действие, erase вызван', async () => {
    const s = sceneOf();
    await s.enter();

    await s.say(SECRET, { handle: HANDLE });

    expect(s.inputs).toEqual([{ pin: SECRET }]);
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('одиночный ввод основного действия, секрет не прошёл проверку: erase вызван, действие не исполнено', async () => {
    const s = sceneOf();
    await s.enter();

    await s.say('abc', { handle: HANDLE });

    expect(s.inputs).toEqual([]);
    expect(s.seen().at(-1)).toBe('Символов должно быть не меньше 4');
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('шаг несекретного поля — erase не вызван', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Сменить');

    await s.say('admin', { handle: HANDLE });

    expect(s.cursor()).toEqual({ kind: 'field', name: 'code' });
    expect(s.erased()).toEqual([]);
  });

  test('секретный шаг, цитата на уведомление (отказ правила цитаты): заметка-отказ, erase вызван', async () => {
    const s = sceneOf();
    await atSecretStep(s);
    const notice = await noticeHandle(s.memory);

    await s.say(SECRET, { handle: HANDLE, replyTo: notice });

    expect(s.seen().at(-1)).toBe(CONVERSATION_TEXTS.foreignQuote);
    expect(s.cursor()).toEqual({ kind: 'field', name: 'code' });
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('сигнал без handle — erase не вызван, значение принято', async () => {
    const s = sceneOf();
    await atSecretStep(s);

    await s.say(SECRET);

    expect(s.cursor()).toEqual({ kind: 'summary' });
    expect(s.erased()).toEqual([]);
  });

  test('мессенджер без erase — ввод как прежде, без броска: журнал тот же, что у удаляющего, без записи erased', async () => {
    const plain = sceneOf(MemoryMessenger.editing());
    const withErase = sceneOf();
    for (const s of [plain, withErase]) {
      await atSecretStep(s);
      await s.say(SECRET, { handle: HANDLE });
    }

    expect(plain.cursor()).toEqual({ kind: 'summary' });
    expect(plain.memory.journal).toEqual(
      withErase.memory.journal.filter((entry) => entry.op !== 'erased'),
    );
    expect(plain.logger.records).toEqual(withErase.logger.records);
  });

  test('erase не дошёл: ответ собеседнику прежний, в логе — недоставка erase с причиной, без handle', async () => {
    const failing = erasing();
    const refused = sceneOf(failing, refusing(failing));
    const delivered = sceneOf();
    for (const s of [refused, delivered]) {
      await atSecretStep(s);
      await s.say(SECRET, { handle: HANDLE });
    }

    expect(refused.memory.journal).toEqual(
      delivered.memory.journal.filter((entry) => entry.op !== 'erased'),
    );
    expect(refused.cursor()).toEqual({ kind: 'summary' });
    expect(refused.logger.records).toEqual([
      ...delivered.logger.records,
      {
        level: 'warn',
        source: 'chat-ui',
        message: CONVERSATION_TEXTS.undelivered,
        meta: {
          messenger: failing.capabilities.name,
          operation: 'erase',
          reason: 'blocked',
        },
      },
    ]);
  });

  test('лог, след ядра и снимок — без значения секрета и handle сообщения', async () => {
    const failing = erasing();
    for (const s of [sceneOf(), sceneOf(failing, refusing(failing))]) {
      await atSecretStep(s);
      await s.say('abc', { handle: HANDLE });
      await s.say(SECRET, { handle: HANDLE });

      const json = JSON.stringify([
        s.logger.records,
        s.kit.observer.records,
        s.conversation.snapshot(),
      ]);
      expect(json).not.toContain(SECRET);
      expect(json).not.toContain(HANDLE);
    }
  });
});

describe('Conversation — секрет: номер строки, отключённое основное, отложенный черновик', () => {
  test('шаг секрета, набранный номер видимой строки: строка нажата, мастер отложен, erase вызван', async () => {
    const s = sceneOf();
    await atSecretStep(s);

    await s.say('1', { handle: HANDLE });

    expect(s.screen()).toBe('lockUi/lock/hall');
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('без мастера набранный номер нажал строку — не секрет: erase не вызван', async () => {
    const s = sceneOf();
    await s.enter();

    await s.say('1', { handle: HANDLE });

    expect(s.screen()).toBe('lockUi/lock/hall');
    expect(s.inputs).toEqual([]);
    expect(s.erased()).toEqual([]);
  });

  test('основное с первым полем-секретом отключено: причина заметкой, erase вызван', async () => {
    const s = sceneOf();
    s.world.locked = true;
    await s.enter();

    await s.say(SECRET, { handle: HANDLE });

    expect(s.seen().at(-1)).toBe('Замок заблокирован');
    expect(s.inputs).toEqual([]);
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('черновик отложен на шаге секрета: текст — вопрос о продолжении, erase вызван', async () => {
    const s = sceneOf();
    await s.enter('hall');
    await s.press('К замку');
    await s.press('Открыть');
    await s.back();
    await s.press('К замку');

    await s.say(SECRET, { handle: HANDLE });

    expect(s.live()).toBe(false);
    expect(s.cursor()).toEqual({ kind: 'field', name: 'pin' });
    expect(s.seen().at(-1)).toContain('Незаконченный ввод: «Открыть»');
    expect(s.inputs).toEqual([]);
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });
});

// Чужая цитата отвергает текст раньше сбора входа: ожидание секрета
// читается до разбора по всем путям — не только у живого мастера.
// Без живого мастера число — номер строки: нажатие строки — не секрет, а
// промах («Нет варианта с номером N.») при основном с первым полем-секретом
// — почти наверняка секрет (PIN).
describe('Conversation — число без мастера и отложенный черновик основного', () => {
  test('промах номера при основном с первым полем-секретом: ответ «нет варианта» заметкой, erase вызван', async () => {
    const s = sceneOf();
    await s.enter();

    await s.say('97', { handle: HANDLE });

    expect(s.seen().at(-1)).toBe('Нет варианта с номером 97.');
    expect(s.inputs).toEqual([]);
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('черновик основного отложен на несекретном шаге при первом поле-секрете: вопрос о продолжении, erase не вызван', async () => {
    const s = sceneOf();
    await s.enter('hall');
    await s.press('К сейфу');
    await s.press('Открыть сейф');
    await s.say('code-5521');
    await s.say('1');
    await s.press('К сейфу');

    await s.say('комментарий', { handle: HANDLE });

    expect(s.live()).toBe(false);
    expect(s.cursor()).toEqual({ kind: 'field', name: 'comment' });
    expect(s.seen().at(-1)).toContain('Незаконченный ввод: «Открыть сейф»');
    expect(s.erased()).toEqual([]);
  });
});

describe('Conversation — секрет с чужой цитатой без живого мастера', () => {
  test('одиночный ввод основного с полем-секретом, цитата на уведомление: отказ, erase вызван', async () => {
    const s = sceneOf();
    await s.enter();
    const notice = await noticeHandle(s.memory);

    await s.say(SECRET, { handle: HANDLE, replyTo: notice });

    expect(s.seen().at(-1)).toBe(CONVERSATION_TEXTS.foreignQuote);
    expect(s.inputs).toEqual([]);
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('основное с первым полем-секретом отключено, цитата на уведомление: отказ, erase вызван', async () => {
    const s = sceneOf();
    s.world.locked = true;
    await s.enter();
    const notice = await noticeHandle(s.memory);

    await s.say(SECRET, { handle: HANDLE, replyTo: notice });

    expect(s.seen().at(-1)).toBe(CONVERSATION_TEXTS.foreignQuote);
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('черновик отложен на шаге секрета, цитата на уведомление: отказ, erase вызван', async () => {
    const s = sceneOf();
    await s.enter('hall');
    await s.press('К замку');
    await s.press('Открыть');
    await s.back();
    await s.press('К замку');
    const notice = await noticeHandle(s.memory);

    await s.say(SECRET, { handle: HANDLE, replyTo: notice });

    expect(s.seen().at(-1)).toBe(CONVERSATION_TEXTS.foreignQuote);
    expect(s.live()).toBe(false);
    expect(s.erased()).toEqual([{ op: 'erased', peer: PEER, handle: HANDLE }]);
  });

  test('основное без поля-секрета первым (прихожая без полей), цитата на уведомление: erase не вызван', async () => {
    const s = sceneOf();
    await s.enter('hall');
    const notice = await noticeHandle(s.memory);

    await s.say(SECRET, { handle: HANDLE, replyTo: notice });

    expect(s.seen().at(-1)).toBe(CONVERSATION_TEXTS.foreignQuote);
    expect(s.erased()).toEqual([]);
  });
});

describe('Conversation — предел handle сигнала text', () => {
  const head = { id: 's-1', peer: PEER, sender: 'sender-a' };
  const at = (length: number): ConversationSignal => ({
    ...head,
    kind: 'text',
    text: SECRET,
    handle: 'u'.repeat(length),
  });

  test('ровно MAX_SIGNAL_ID — принят, длиннее — «handle»', () => {
    expect(Conversation.rejects(at(MAX_SIGNAL_ID))).toBeUndefined();
    expect(Conversation.rejects(at(MAX_SIGNAL_ID + 1))).toBe('handle');
  });
});
