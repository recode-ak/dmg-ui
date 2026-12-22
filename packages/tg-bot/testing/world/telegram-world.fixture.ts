import { EventDef, type Identified, type Timestamp } from 'dmg-core';
import type { WorldPorts } from 'dmg-core/testing';
import * as v from 'valibot';
import { TelegramWorld } from './telegram-world';
import type {
  TelegramWorldNode,
  TelegramWorldPorts,
  TelegramWorldSpec,
} from './telegram-world.types';

/** Люди мира-заглушки: id Telegram — их личные чаты. */
export const STUB_PERSONS = {
  anna: { telegram: 1001, name: 'Анна' },
  boris: { telegram: 1002, name: 'Борис' },
} as const;

/** Алфавит base64url — знаки случайного кода ссылки заглушки. */
const BASE64URL =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Случайный код ссылки на экран: 22 знака base64url, как `LINK_CODE`. */
const randomCode = (): string =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(22)),
    (byte) => BASE64URL[byte % 64],
  ).join('');

/** Кнопки ответа на прочий текст: «Ещё», «Молча», ссылка «Сайт». */
const KEYS = {
  inline_keyboard: [
    [
      { text: 'Ещё', callback_data: 'more' },
      { text: 'Молча', callback_data: 'silent' },
    ],
    [{ text: 'Сайт', url: 'https://example.org' }],
  ],
};

/** Событие прогона задания, кончившегося в остановке сборки-заглушки. */
export const StubJobEvents = EventDef.define('stub.job', {
  finished: {
    label: 'Задание кончилось',
    description: 'Прогон задания дошёл до конца в остановке сборки.',
    payload: v.object({}),
  },
});

/** Микрозадач, которые обработчик события ждёт до записи: дольше уборки без оседания. */
const HANDLER_HOPS = 20;

/** Событие кончившегося прогона задания — его публикуют остановка и часы заглушки. */
const jobFinished = (runId: string) => ({
  ...StubJobEvents.finished.make({}),
  eventId: `job-${runId}`,
  occurredAt: 0,
  aggregateId: 'job',
  cause: { kind: 'job' as const, job: 'stub', runId },
  correlationId: `job-${runId}`,
});

/**
 * Сборка-заглушка: шина мира и общий журнал фикстуры. Запуск возвращает
 * остановку, которая публикует событие кончившегося прогона задания;
 * `listenJobs` подписывает на него обработчик самой сборки.
 */
export class StubApp {
  constructor(
    readonly ports: WorldPorts,
    readonly journal: string[],
  ) {}

  /** Обработчик сборки: «задание доставлено (сборка)» спустя `HANDLER_HOPS` микрозадач. */
  listenJobs(): void {
    this.ports.bus.subscribe(StubJobEvents.finished, async () => {
      for (let hop = 0; hop < HANDLER_HOPS; hop++) await Promise.resolve();
      this.journal.push('задание доставлено (сборка)');
    });
  }

  start(): () => void {
    return () => {
      this.journal.push('стоп');
      this.ports.bus.publish(jobFinished('run-1'));
    };
  }

  /** Колбэк часов заглушки бросает: сбой сдвига продукта. */
  clockFails = false;

  /** Колбэк часов заглушки: запись с прежним моментом и событие прогона задания. */
  clocked(before: Timestamp): void {
    if (this.clockFails) throw new Error('колбэк сдвига упал');
    this.journal.push(`часы: ${before}`);
    this.ports.bus.publish(jobFinished('clock'));
  }
}

/** Поля апдейта, которые читает заглушка. */
type StubUpdate = {
  readonly message?: {
    readonly chat: { readonly id: number };
    readonly text: string;
  };
  readonly callback_query?: {
    readonly id: string;
    readonly data: string;
    readonly message: {
      readonly message_id: number;
      readonly chat: { readonly id: number };
    };
  };
  readonly chat_join_request?: { readonly user_chat_id: number };
};

/**
 * Узел-заглушка над подставным Telegram: отвечает в своей очереди, которую
 * ждёт только `settled` (к возврату `receive` ответа нет); после `close`
 * `settled` бросает; `start` подписывает обработчик события задания (прогон
 * от часов — ещё «часы: задание прошло» Анне). Ответы — у `handle`.
 */
export class StubNode implements TelegramWorldNode {
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private failNext = false;
  private failStarting = false;
  /** Сколько раз мир звал `settled` этого узла. */
  settledCalls = 0;
  private unsubscribe: (() => void) | undefined;

  constructor(
    readonly app: StubApp,
    readonly ports: TelegramWorldPorts,
  ) {}

  /** Следующий `settled` бросит «сбой оседания». */
  failSettled(): void {
    this.failNext = true;
  }

  /** `start` бросит «узел не запустился». */
  failStart(): void {
    this.failStarting = true;
  }

  start(): void {
    if (this.failStarting) throw new Error('узел не запустился');
    this.app.journal.push('start');
    this.unsubscribe = this.app.ports.bus.subscribe(
      StubJobEvents.finished,
      async (event) => {
        for (let hop = 0; hop < HANDLER_HOPS; hop++) await Promise.resolve();
        this.app.journal.push('задание доставлено');
        if (event.cause.kind === 'job' && event.cause.runId === 'clock') {
          await this.ports.telegram.sendMessage({
            chat_id: STUB_PERSONS.anna.telegram,
            text: 'часы: задание прошло',
          });
        }
      },
    );
  }

  async receive(update: unknown): Promise<void> {
    this.queue = this.queue.then(() => this.handle(update as StubUpdate));
  }

  async settled(): Promise<void> {
    this.settledCalls += 1;
    if (this.closed) throw new Error('узел закрыт');
    if (this.failNext) {
      this.failNext = false;
      throw new Error('сбой оседания');
    }
    await this.queue;
  }

  close(): void {
    this.closed = true;
    this.unsubscribe?.();
    this.app.journal.push('close');
  }

  // Текст `для <id>: <t>` — в чат `<id>` без кнопок; `правь <n>: <t>` правит
  // сообщение `<n>` своего чата без кнопок, `правь с кнопками <n>: <t>` — с
  // кнопками ответа; `кнопки <n>` снимает кнопки, `удали <n>` удаляет; `uuid`,
  // `ссылка` — случайный uuid или код ссылки на экран; `дважды <t>` — два
  // ответа на `<t>`; «другое» — кнопки «Другое» и «Глухо»; «метки» — кнопки
  // с меткой состояния «🚫 Хлеб» и без метки «Анна»; «голос» — кнопки «👎»,
  // «👍» (ответ `голос: down|up`); прочий — «ответ:
  // <t>» с кнопками ответа. Нажатие «Ещё» — ответ `нажато: <чат>:<сообщение>`,
  // «Глухо» — без ответа, прочее — ответ без текста; заявка — «заявка принята».
  private async handle(update: StubUpdate): Promise<void> {
    await Promise.resolve();
    const { telegram } = this.ports;
    if (update.message !== undefined) {
      const { chat, text } = update.message;
      const to = /^для (-?\d+): (.*)$/.exec(text);
      if (to !== null) {
        await telegram.sendMessage({
          chat_id: Number(to[1]),
          text: to[2] ?? '',
        });
        return;
      }
      const edit = /^правь( с кнопками)? (\d+): ([\s\S]*)$/.exec(text);
      if (edit !== null) {
        await telegram.editMessageText({
          chat_id: chat.id,
          message_id: Number(edit[2]),
          text: edit[3] ?? '',
          ...(edit[1] === undefined ? {} : { reply_markup: KEYS }),
        });
        return;
      }
      const bare = /^(кнопки|новые кнопки|удали) (\d+)$/.exec(text);
      if (bare !== null) {
        const target = { chat_id: chat.id, message_id: Number(bare[2]) };
        await (bare[1] === 'кнопки'
          ? telegram.editMessageReplyMarkup(target)
          : bare[1] === 'новые кнопки'
            ? telegram.editMessageReplyMarkup({ ...target, reply_markup: KEYS })
            : telegram.deleteMessage(target));
        return;
      }
      if (text === 'uuid' || text === 'ссылка') {
        await telegram.sendMessage({
          chat_id: chat.id,
          text:
            text === 'uuid'
              ? `uuid: ${crypto.randomUUID()}`
              : `ссылка: https://t.me/stub_bot?start=${randomCode()}`,
        });
        return;
      }
      if (text === 'голос') {
        await telegram.sendMessage({
          chat_id: chat.id,
          text: 'голос',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '👎', callback_data: 'down' },
                { text: '👍', callback_data: 'up' },
              ],
            ],
          },
        });
        return;
      }
      if (text === 'метки') {
        await telegram.sendMessage({
          chat_id: chat.id,
          text: 'метки',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '🚫 Хлеб', callback_data: 'off' },
                { text: 'Анна', callback_data: 'anna' },
              ],
            ],
          },
        });
        return;
      }
      if (text === 'другое') {
        await telegram.sendMessage({
          chat_id: chat.id,
          text: 'другое',
          reply_markup: {
            inline_keyboard: [
              [
                { text: 'Другое', callback_data: 'other' },
                { text: 'Глухо', callback_data: 'deaf' },
              ],
            ],
          },
        });
        return;
      }
      const twice = /^дважды (.*)$/.exec(text);
      for (const reply of twice === null ? [text] : [twice[1], twice[1]]) {
        await telegram.sendMessage({
          chat_id: chat.id,
          text: `ответ: ${reply}`,
          reply_markup: KEYS,
        });
      }
      return;
    }
    if (update.callback_query !== undefined) {
      const { id, data, message } = update.callback_query;
      if (data === 'deaf') return;
      if (data === 'up' || data === 'down') {
        await telegram.answerCallbackQuery({
          callback_query_id: id,
          text: `голос: ${data}`,
        });
        return;
      }
      await telegram.answerCallbackQuery(
        data === 'more'
          ? {
              callback_query_id: id,
              text: `нажато: ${message.chat.id}:${message.message_id}`,
            }
          : { callback_query_id: id },
      );
      return;
    }
    if (update.chat_join_request !== undefined) {
      await telegram.sendMessage({
        chat_id: update.chat_join_request.user_chat_id,
        text: 'заявка принята',
      });
    }
  }
}

/**
 * Мир над заглушкой: журнал фикстуры общий для сборки, узлов, часов и уборки;
 * `restartFails` — второй узел не собирается (`bot`) или не запускается
 * (`start`); колбэк часов — `StubApp.clocked`; `personUuid` и `caller` — как в
 * объявлении мира.
 */
export const stubWorld = async (
  extra: {
    readonly restartFails?: 'bot' | 'start';
  } & Pick<
    TelegramWorldSpec<
      StubApp,
      (typeof STUB_PERSONS)[keyof typeof STUB_PERSONS],
      Identified
    >,
    'personUuid' | 'caller'
  > = {},
) => {
  const journal: string[] = [];
  const built: { app: StubApp; ports: TelegramWorldPorts; node: StubNode }[] =
    [];
  const world = await TelegramWorld.create({
    app: (ports) => new StubApp(ports, journal),
    persons: STUB_PERSONS,
    ...(extra.personUuid === undefined ? {} : { personUuid: extra.personUuid }),
    ...(extra.caller === undefined ? {} : { caller: extra.caller }),
    start: (app) => app.start(),
    bot: (app, ports) => {
      const restarting = built.length > 0;
      if (restarting && extra.restartFails === 'bot') {
        throw new Error('узел не собрался');
      }
      const node = new StubNode(app, ports);
      if (restarting && extra.restartFails === 'start') node.failStart();
      built.push({ app, ports, node });
      return node;
    },
    onClock: (app, before) => app.clocked(before),
    cleanup: () => {
      journal.push('уборка');
    },
  });
  return { world, journal, built };
};
