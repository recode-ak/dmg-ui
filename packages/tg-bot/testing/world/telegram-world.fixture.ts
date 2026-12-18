import { EventDef } from 'dmg-core';
import type { WorldPorts } from 'dmg-core/testing';
import * as v from 'valibot';
import type {
  TelegramWorldNode,
  TelegramWorldPorts,
} from './telegram-world.types';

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
      this.ports.bus.publish({
        ...StubJobEvents.finished.make({}),
        eventId: 'job-run-1',
        occurredAt: 0,
        aggregateId: 'job',
        cause: { kind: 'job', job: 'stub', runId: 'run-1' },
        correlationId: 'job-run-1',
      });
    };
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
 * ждёт только `settled` (к возврату `receive` ответа нет). Текст `для <id>:
 * <t>` уходит в чат `<id>` без кнопок, прочий — «ответ: <t>» с кнопками
 * «Ещё», «Молча» и ссылкой «Сайт» (текст «другое» — кнопки «Другое» и
 * «Глухо»); нажатие «Ещё» — ответ `нажато: <чат>:<сообщение>`, «Глухо» —
 * без ответа, прочее — ответ без текста; заявка — «заявка принята». После
 * `close` `settled` бросает; `start` подписывает обработчик события задания.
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
      async () => {
        for (let hop = 0; hop < HANDLER_HOPS; hop++) await Promise.resolve();
        this.app.journal.push('задание доставлено');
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

  private async handle(update: StubUpdate): Promise<void> {
    await Promise.resolve();
    const { telegram } = this.ports;
    if (update.message !== undefined) {
      const { chat, text } = update.message;
      const to = /^для (\d+): (.*)$/.exec(text);
      if (to !== null) {
        await telegram.sendMessage({
          chat_id: Number(to[1]),
          text: to[2] ?? '',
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
      await telegram.sendMessage({
        chat_id: chat.id,
        text: `ответ: ${text}`,
        reply_markup: {
          inline_keyboard: [
            [
              { text: 'Ещё', callback_data: 'more' },
              { text: 'Молча', callback_data: 'silent' },
            ],
            [{ text: 'Сайт', url: 'https://example.org' }],
          ],
        },
      });
      return;
    }
    if (update.callback_query !== undefined) {
      const { id, data, message } = update.callback_query;
      if (data === 'deaf') return;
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
