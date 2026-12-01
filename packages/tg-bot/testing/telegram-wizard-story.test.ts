import { describe, expect, test } from 'bun:test';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp } from 'dmg-core/testing/example';
import { Conversations, MemoryConversationStore } from 'dmg-ui/chat-ui';
import { ApiAppDispatch, type PersonPlaces, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import { TelegramMessenger, TelegramUpdates } from 'dmg-ui/tg-bot';
import {
  type BotApiCall,
  type BotChatLine,
  MemoryBotApi,
  TestUpdates,
} from '.';
import {
  FILL_LABEL,
  SurveyAppDef,
  SurveySetDef,
  surveyCodes,
  surveyViews,
} from './telegram-wizard.fixture';

// Мастер на Telegram (D-UI-137, крит. 5): проводка — клавиатура рядами
// (строки `inline_keyboard`), правка на месте тем же сообщением, тост причины
// без `show_alert`, одно новое сообщение за текстовый ввод; введённый текст в
// журнал логгера не попадает (ERR-07). Содержание шагов и полосы закрыто
// снимками `chat-ui` — здесь не повторяется. Мир — малая фикстура
// `telegram-wizard.fixture`; `Conversations` требует сервер UI: локальное
// действие его диспетчер не вызывает (по образцу мира `telegram-fields-story`).

const A = testUuid(1);
const CHAT_A = 7350001234;
const BOT = 7350009000;
const ENTRY_POINTS = [{ entry: 'start', via: 'command', key: 'start' }];
const tmp = useTempDir('dmg-ui-telegram-wizard-');

/** Подписи кнопок мастера, как их видит человек (WIZARD_TEXTS не экспортирован из входа пакета). */
const PREV = '◀️ Пред.';
const NEXT = 'След.';
const CANCEL = '❌ Отмена';
const SEND = '✅ Отправить';
const FIRST_STEP = 'Это первый шаг';
const OFF = '🚫';
/** Введённое человеком: в журнале логгера его быть не должно. */
const TYPED_TITLE = 'Купить редкий хлеб';

const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

/** Приложение, сервер, порт Bot API и беседы одного человека — владельца A. */
const world = () => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const context = { bus, logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { ...context, clock: () => T0 },
  );
  const server = new UiServer({
    set: SurveySetDef,
    dispatch: new ApiAppDispatch(example.api),
    context,
  });
  const api = new MemoryBotApi();
  const updates = new TestUpdates();
  const messenger = new TelegramMessenger({ api, logger });
  let epoch = 0;
  const conversations = new Conversations({
    app: SurveyAppDef,
    codes: surveyCodes(),
    server,
    views: surveyViews(),
    observer: new MemoryUiObserver(),
    messenger,
    store: new MemoryConversationStore(),
    logger,
    people: async (sender) => (sender === String(CHAT_A) ? A : undefined),
    peers: async (uuid) => (uuid === A ? String(CHAT_A) : undefined),
    callers: example.callers,
    places,
    epochs: () => {
      epoch += 1;
      return `e${String(epoch).padStart(4, '0')}`;
    },
  });
  const telegram = new TelegramUpdates({
    conversations,
    messenger,
    logger,
    entryPoints: ENTRY_POINTS,
    bot: BOT,
  });

  /** Живое место — последнее сообщение чата с нажимаемой кнопкой. */
  const place = (): BotChatLine => {
    const line = api
      .chat(CHAT_A)
      .findLast((l) =>
        l.keyboard.flat().some((button) => 'callback_data' in button),
      );
    if (line === undefined) throw new Error('живого места нет');
    return line;
  };

  return {
    api,
    logger,
    place,
    say: (text: string) => telegram.receive(updates.text(CHAT_A, text)),
    /** Нажатие кнопки живого места по подписи. */
    press: async (label: string) => {
      const line = place();
      const button = line.keyboard.flat().find((one) => one.text === label);
      if (button === undefined || !('callback_data' in button)) {
        throw new Error(`нет кнопки «${label}» в живом месте`);
      }
      await telegram.receive(
        updates.press(CHAT_A, button.callback_data, line.message_id),
      );
    },
    settle: async () => {
      await bus.delivered();
      await conversations.settled();
    },
    /** Записи журнала порта после `from`. */
    since: (from: number): readonly BotApiCall[] => api.journal.slice(from),
  };
};

type World = ReturnType<typeof world>;

/** Подписи строк клавиатуры сообщения. */
const rows = (line: BotChatLine): string[][] =>
  line.keyboard.map((row) => row.map((button) => button.text));

/** Методы журнала по порядку. */
const methods = (calls: readonly BotApiCall[]): string[] =>
  calls.map((call) => call.method);

/** Владелец A открыл экран: «/start» и нажатие «Заполнить» — первый шаг мастера. */
const atFirstStep = async (): Promise<World> => {
  const w = world();
  await w.say('/start');
  await w.settle();
  await w.press(FILL_LABEL);
  await w.settle();
  return w;
};

describe('Telegram — мастер: ряды клавиатуры, правка на месте, тост', () => {
  test('первый шаг: последняя строка клавиатуры — ряд навигации из трёх кнопок', async () => {
    const w = await atFirstStep();

    const last = rows(w.place()).at(-1);

    expect(last).toEqual([`${OFF} ${PREV}`, `${OFF} ${NEXT}`, CANCEL]);
  });

  test('«Пред.» на первом шаге: тост причины без show_alert, сообщение не правится', async () => {
    const w = await atFirstStep();
    const from = w.api.journal.length;
    const before = w.place();

    await w.press(`${OFF} ${PREV}`);
    await w.settle();

    const calls = w.since(from);
    expect(methods(calls)).toEqual(['answerCallbackQuery']);
    const [answer] = calls;
    expect(answer?.params).toMatchObject({ text: FIRST_STEP });
    expect(answer?.params).not.toHaveProperty('show_alert');
    expect(w.place()).toEqual(before);
  });

  test('ввод текста: следующий шаг — одно новое сообщение; варианты — по строке, навигация — одним рядом', async () => {
    const w = await atFirstStep();
    const from = w.api.journal.length;

    await w.say(TYPED_TITLE);
    await w.settle();

    const sent = w.since(from).filter((call) => call.method === 'sendMessage');
    expect(sent).toHaveLength(1);
    expect(rows(w.place())).toEqual([
      ['Первый'],
      ['Второй'],
      ['Третий'],
      ['Четвёртый'],
      ['Пятый'],
      [PREV, `${OFF} ${NEXT}`, CANCEL],
    ]);
  });

  test('нажатие вариантов правит то же сообщение, «✅» у выбранных; предел — отказ тостом, правки нет', async () => {
    const w = await atFirstStep();
    await w.say(TYPED_TITLE);
    await w.settle();
    const { message_id } = w.place();

    for (const label of ['Первый', 'Второй']) {
      const from = w.api.journal.length;
      await w.press(label);
      await w.settle();
      const calls = w.since(from);
      expect(calls.filter((call) => call.method === 'sendMessage')).toEqual([]);
      const edits = calls.filter((call) => call.method === 'editMessageText');
      expect(edits).toHaveLength(1);
      expect(edits[0]?.params).toMatchObject({ message_id });
    }
    expect(rows(w.place()).flat()).toEqual(
      expect.arrayContaining(['✅ Первый', '✅ Второй', `${OFF} Третий`]),
    );

    const from = w.api.journal.length;
    await w.press(`${OFF} Третий`);
    await w.settle();

    const calls = w.since(from);
    expect(methods(calls)).toEqual(['answerCallbackQuery']);
    expect(calls[0]?.params).toHaveProperty('text');
    expect(calls[0]?.params).not.toHaveProperty('show_alert');
  });

  test('шкала: варианты 1…5 — одна строка клавиатуры, навигация — отдельная строка', async () => {
    const w = await atFirstStep();
    await w.say(TYPED_TITLE);
    await w.press('Первый');
    await w.press(NEXT);
    await w.settle();

    const keyboard = rows(w.place());

    expect(keyboard).toHaveLength(2);
    expect(keyboard[0]).toEqual(['1', '2', '3', '4', '5']);
  });

  test('итог: «✅ Отправить» исполняет действие; после текстового ввода все шаги правят одно сообщение', async () => {
    const w = await atFirstStep();
    const from = w.api.journal.length;

    await w.say(TYPED_TITLE);
    await w.press('Первый');
    await w.press(NEXT);
    await w.press('4');
    await w.settle();
    const stepMessage = w.place().message_id;
    await w.press(SEND);
    await w.settle();

    const calls = w.since(from);
    expect(calls.filter((call) => call.method === 'sendMessage')).toHaveLength(
      1,
    );
    const edited = calls.filter((call) => call.method === 'editMessageText');
    expect(edited.length).toBeGreaterThan(0);
    for (const call of edited) {
      expect(call.params).toMatchObject({ message_id: stepMessage });
    }
    expect(w.place().message_id).toBe(stepMessage);
    expect(rows(w.place()).flat()).toContain(FILL_LABEL);
  });

  test('журнал логгера: введённого текста нет (ERR-07)', async () => {
    const w = await atFirstStep();

    await w.say(TYPED_TITLE);
    await w.press('Первый');
    await w.press(NEXT);
    await w.press('4');
    await w.press(SEND);
    await w.settle();

    expect(JSON.stringify(w.logger.records)).not.toContain(TYPED_TITLE);
  });
});

describe('Telegram — мастер: мир собран', () => {
  test('экран «Опрос»: «/start» показывает кнопку «Заполнить»', async () => {
    const w = world();

    await w.say('/start');
    await w.settle();

    expect(rows(w.place()).flat()).toContain(FILL_LABEL);
  });
});
