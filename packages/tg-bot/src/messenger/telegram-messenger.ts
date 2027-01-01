import { err, ok } from 'dmg-core';
import type {
  CommunityPort,
  Delivery,
  Message,
  MessageHandle,
  MessengerCapabilities,
  MessengerPort,
  SendOptions,
  Updated,
} from 'dmg-ui/chat-ui';
import * as v from 'valibot';
import type { BotApi, InlineKeyboardMarkup } from '../bot-api/bot-api.types';
import { BotApiCaller } from '../bot-api/bot-api-caller';
import type { BotApiOutcome } from '../bot-api/bot-api-caller.types';
import { SentMessageSchema } from '../bot-api/bot-api-schema';
import { TelegramCommunity } from '../community/telegram-community';
import { TelegramLog } from '../telegram-log';
import type { TelegramOperation } from '../telegram-log.types';
import {
  CHOSEN_SEPARATOR,
  NO_PREVIEW,
  TELEGRAM_CAPABILITIES,
  TELEGRAM_LIMITS,
  TELEGRAM_TEXTS,
} from './telegram.const';
import { telegramInteger } from './telegram-integer';
import { TelegramKeyboard } from './telegram-keyboard';
import type {
  TelegramContent,
  TelegramMessengerSpec,
} from './telegram-messenger.types';
import { TelegramText } from './telegram-text';

const REJECTED = err({ reason: 'rejected' as const });
const UNAVAILABLE = err({ reason: 'unavailable' as const });

/**
 * Мессенджер Telegram поверх порта Bot API (D-UI-61). Собеседник — только
 * целое положительное число (личный чат): неверный ответ `peers` не отправит
 * экран в группу или публичный канал. Уход экрана с `chosen` — правка текста:
 * прежний текст и строка «Твой выбор: <подпись>», клавиатура снята. Методы не бросают (ERR-01):
 * недоставка — значение, бросок порта — `unavailable` и `error`.
 */
export class TelegramMessenger implements MessengerPort {
  readonly capabilities: MessengerCapabilities = TELEGRAM_CAPABILITIES;
  /** Операции группы: на том же порту; в `Communities` идёт мимо стража. */
  readonly community: CommunityPort;
  /** Есть, только если у порта Bot API есть `sendChatAction`. */
  declare readonly busy?: MessengerPort['busy'];
  private readonly api: BotApi;
  private readonly log: TelegramLog;
  private readonly caller: BotApiCaller;

  constructor(spec: TelegramMessengerSpec) {
    this.api = spec.api;
    this.log = new TelegramLog(spec.logger);
    this.caller = new BotApiCaller(this.log);
    this.community = new TelegramCommunity({
      api: spec.api,
      caller: this.caller,
      log: this.log,
      now: spec.now ?? Date.now,
    });
    if (spec.api.sendChatAction !== undefined) {
      const send = spec.api.sendChatAction.bind(spec.api);
      this.busy = (peer) => this.typing(peer, send);
    }
  }

  /**
   * Инициатива не меняет способ: Telegram пишет первым после первого входящего, это сверяет беседа.
   * `silent` — только у нового сообщения: правка звука не даёт.
   */
  async show(
    peer: string,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<MessageHandle>> {
    return this.deliver('show', peer, message, send);
  }

  async notify(
    peer: string,
    message: Message,
    send?: Pick<SendOptions, 'silent'>,
  ): Promise<Delivery<MessageHandle>> {
    return this.deliver('notify', peer, message, send);
  }

  async update(
    peer: string,
    handle: MessageHandle,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<Updated>> {
    const chat = this.target('update', peer, message);
    if (chat === undefined) return REJECTED;
    const messageId = telegramInteger(handle, 'positive');
    if (messageId === undefined) {
      this.log.badHandle('update');
      return this.resend(chat, message, send);
    }
    const outcome = await this.caller.call(
      'editMessageText',
      () =>
        this.api.editMessageText({
          chat_id: chat,
          message_id: messageId,
          ...TelegramMessenger.content(TelegramText.of(message.text)),
          reply_markup: this.markup('update', message),
          link_preview_options: NO_PREVIEW,
        }),
      'update',
    );
    switch (outcome.kind) {
      case 'done':
        return ok({ handle, edited: true });
      case 'refused': {
        if (outcome.failure.notModified()) return ok({ handle, edited: true });
        const reason = outcome.failure.reason();
        if (reason === 'rejected') return this.resend(chat, message, send);
        return err({ reason });
      }
      case 'failed':
        return UNAVAILABLE;
      default:
        outcome satisfies never;
        return UNAVAILABLE;
    }
  }

  async retire(
    peer: string,
    handle: MessageHandle,
    message: Message,
    chosen?: string,
  ): Promise<Delivery<void>> {
    const chat = this.target('retire', peer);
    if (chat === undefined) return REJECTED;
    const messageId = telegramInteger(handle, 'positive');
    if (messageId === undefined) {
      this.log.badHandle('retire');
      return REJECTED;
    }
    const content =
      chosen === undefined
        ? undefined
        : TelegramMessenger.withChoice(message, chosen);
    const outcome =
      content === undefined
        ? await this.caller.call(
            'editMessageReplyMarkup',
            () =>
              this.api.editMessageReplyMarkup({
                chat_id: chat,
                message_id: messageId,
              }),
            'retire',
          )
        : await this.caller.call(
            'editMessageText',
            () =>
              this.api.editMessageText({
                chat_id: chat,
                message_id: messageId,
                ...TelegramMessenger.content(content),
                link_preview_options: NO_PREVIEW,
              }),
            'retire',
          );
    return TelegramMessenger.settled(outcome);
  }

  async answer(
    // biome-ignore lint/correctness/noUnusedFunctionParameters: ответ на нажатие — по его id, собеседник Bot API не нужен
    peer: string,
    press: string,
    text?: string,
  ): Promise<Delivery<void>> {
    return this.answerPress(press, text);
  }

  /** Ответ на нажатие по его id: у беседы и у нажатия, отвергнутого приёмом апдейтов (собеседника у такого нет). */
  async answerPress(press: string, text?: string): Promise<Delivery<void>> {
    const outcome = await this.caller.call('answerCallbackQuery', () =>
      this.api.answerCallbackQuery(
        text === undefined
          ? { callback_query_id: press }
          : { callback_query_id: press, text: text.toWellFormed() },
      ),
    );
    return TelegramMessenger.settled(outcome);
  }

  /**
   * Удаление сообщения собеседника в его личном чате (`deleteMessage`): текст
   * поля-секрета не остаётся в переписке. Отказ (нет права, сообщение
   * старше 48 ч) — недоставка и `warn` без id; «сообщения нет» — `ok` без
   * записи: удалять уже нечего. Собеседник или handle не целое положительное
   * — `rejected` и `error`, без вызова API. Не бросает (ERR-01).
   */
  async erase(peer: string, handle: MessageHandle): Promise<Delivery<void>> {
    const chat = this.target('erase', peer);
    if (chat === undefined) return REJECTED;
    const messageId = telegramInteger(handle, 'positive');
    if (messageId === undefined) {
      this.log.badHandle('erase');
      return REJECTED;
    }
    const outcome = await this.caller.call(
      'deleteMessage',
      () => this.api.deleteMessage({ chat_id: chat, message_id: messageId }),
      'erase',
    );
    if (outcome.kind === 'refused' && outcome.failure.messageNotFound()) {
      return ok();
    }
    return TelegramMessenger.settled(outcome);
  }

  /**
   * Удаление служебной строки группы о выводе участника ботом (D-UI-165):
   * после `exclude` Telegram оставляет в ленте «<бот> исключил(а) <имя>».
   * Нет права `can_delete_messages` — отказ Bot API уходит в лог `warn`
   * (без id), строка остаётся; «сообщения нет» (уже удалено, повтор
   * апдейта) — без записи. Не бросает (ERR-01).
   */
  async removeLeftNotice(chat: number, message: number): Promise<void> {
    await this.caller.call(
      'deleteMessage',
      () => this.api.deleteMessage({ chat_id: chat, message_id: message }),
      'leftNotice',
    );
  }

  /**
   * «Печатает…» в личном чате (`sendChatAction`). Собеседник не целое
   * положительное — `rejected` и `error`, без вызова API. Не бросает.
   */
  private async typing(
    peer: string,
    send: NonNullable<BotApi['sendChatAction']>,
  ): Promise<Delivery<void>> {
    const chat = this.target('busy', peer);
    if (chat === undefined) return REJECTED;
    const outcome = await this.caller.call(
      'sendChatAction',
      () => send({ chat_id: chat, action: 'typing' }),
      'busy',
    );
    return TelegramMessenger.settled(outcome);
  }

  private async deliver(
    operation: 'show' | 'notify',
    peer: string,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<MessageHandle>> {
    const chat = this.target(operation, peer, message);
    if (chat === undefined) return REJECTED;
    return this.send(operation, chat, message, send);
  }

  /** Откат правки: новое сообщение вместо прежнего. */
  private async resend(
    chat: number,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<Updated>> {
    const sent = await this.send('update', chat, message, send);
    return sent.ok ? ok({ handle: sent.value, edited: false }) : sent;
  }

  private async send(
    operation: 'show' | 'notify' | 'update',
    chat: number,
    message: Message,
    send?: SendOptions,
  ): Promise<Delivery<MessageHandle>> {
    const markup = this.markup(operation, message);
    const outcome = await this.caller.call(
      'sendMessage',
      () =>
        this.api.sendMessage({
          chat_id: chat,
          ...TelegramMessenger.content(TelegramText.of(message.text)),
          ...(markup.inline_keyboard.length > 0
            ? { reply_markup: markup }
            : {}),
          link_preview_options: NO_PREVIEW,
          ...(send?.silent === true ? { disable_notification: true } : {}),
        }),
      operation,
    );
    switch (outcome.kind) {
      case 'done': {
        const sent = v.safeParse(SentMessageSchema, outcome.result);
        if (sent.success) return ok(String(sent.output.message_id));
        this.log.badResult('sendMessage', operation);
        return UNAVAILABLE;
      }
      case 'refused':
        return err({ reason: outcome.failure.reason() });
      case 'failed':
        return UNAVAILABLE;
      default:
        outcome satisfies never;
        return UNAVAILABLE;
    }
  }

  /** Клавиатура: кнопки-ссылки первыми; небезопасный адрес — одна запись `warn` на вызов, без адреса. */
  private markup(
    operation: TelegramOperation,
    message: Message,
  ): InlineKeyboardMarkup {
    const links = message.links ?? [];
    const kept = TelegramKeyboard.linked(links);
    if (kept.length < links.length) this.log.badUrl(operation);
    return TelegramKeyboard.of(message.options, kept);
  }

  /**
   * Чат собеседника или `undefined` с записью `error`: собеседник не целое
   * положительное или `callback_data` варианта вне 1–64 байт — без вызова API.
   */
  private target(
    operation: TelegramOperation,
    peer: string,
    message?: Message,
  ): number | undefined {
    const chat = telegramInteger(peer, 'positive');
    if (chat === undefined) {
      this.log.badPeer(operation);
      return undefined;
    }
    if (message !== undefined && !TelegramKeyboard.fits(message.options)) {
      this.log.badCallbackData(operation);
      return undefined;
    }
    return chat;
  }

  /** Итог правки без нового handle: «not modified» — тоже `ok`. */
  private static settled(outcome: BotApiOutcome): Delivery<void> {
    switch (outcome.kind) {
      case 'done':
        return ok();
      case 'refused':
        return outcome.failure.notModified()
          ? ok()
          : err({ reason: outcome.failure.reason() });
      case 'failed':
        return UNAVAILABLE;
      default:
        outcome satisfies never;
        return UNAVAILABLE;
    }
  }

  /**
   * Прежний текст и строка выбора с подписью нажатого. Нажатого нет среди
   * вариантов или текст со строкой не влезает в предел — `undefined`: только
   * снятие клавиатуры.
   */
  private static withChoice(
    message: Message,
    chosen: string,
  ): TelegramContent | undefined {
    const option = message.options.find(
      (candidate) => candidate.ref === chosen,
    );
    if (option === undefined) return undefined;
    const shown = TelegramText.of(message.text);
    const text = `${shown.text}${CHOSEN_SEPARATOR}${TELEGRAM_TEXTS.chosen}${option.label.toWellFormed()}`;
    if (text.length > TELEGRAM_LIMITS.text) return undefined;
    return { text, entities: shown.entities };
  }

  /** Поля текста запроса; сущностей нет — поля нет. */
  private static content(content: TelegramContent): {
    readonly text: string;
    readonly entities?: TelegramContent['entities'];
  } {
    return content.entities.length > 0
      ? { text: content.text, entities: content.entities }
      : { text: content.text };
  }
}
