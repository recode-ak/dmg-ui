import { MemoryLogger } from 'dmg-core/testing';
import { type AnyScreenDef, ScreenPreview } from 'dmg-ui';
import {
  type AppChatViews,
  type Message,
  MessagePreview,
} from 'dmg-ui/chat-ui';
import {
  type EditMessageTextParams,
  type SendMessageParams,
  TELEGRAM_CAPABILITIES,
  TelegramMessenger,
} from 'dmg-ui/tg-bot';
import { MemoryBotApi } from 'dmg-ui/tg-bot/testing';
import { exampleCodes } from '../example-codes';
import { EXAMPLE_CHAT, EXAMPLE_CONTEXT } from './telegram-preview.const';

/**
 * Показ экранов учебного примера в Telegram без живого диалога (D-UI-67):
 * вид примера из Def — сообщения `MessagePreview` на возможностях Telegram
 * (как их собирает беседа: ряды, акценты, ссылки вариантов), последнее — с
 * вариантами — уходит через `TelegramMessenger` на `MemoryBotApi`.
 * Результат — запрос, который получил бы Bot API: JSON для снимков.
 */
export class TelegramPreview {
  private readonly preview: ScreenPreview;
  private readonly messages: MessagePreview;

  constructor(views: AppChatViews) {
    this.preview = new ScreenPreview({
      set: views.set,
      codes: exampleCodes(),
    });
    this.messages = new MessagePreview(views, TELEGRAM_CAPABILITIES);
  }

  /** Запрос `sendMessage` экрана по примеру. */
  async screen(def: AnyScreenDef, example: string): Promise<SendMessageParams> {
    const { api } = await this.shown(def, example);
    const sent = api.journal.find((call) => call.method === 'sendMessage');
    if (sent === undefined) {
      throw new Error(`TelegramPreview: ${def.name} не отправлен`);
    }
    return sent.params;
  }

  /** Запрос `editMessageText` ушедшего экрана (прежний текст и строка выбора): нажат вариант с подписью `label`. */
  async retired(
    def: AnyScreenDef,
    example: string,
    label: string,
  ): Promise<EditMessageTextParams> {
    const { api, messenger, message } = await this.shown(def, example);
    const chosen = message.options.find((option) => option.label === label);
    if (chosen === undefined) {
      throw new Error(`TelegramPreview: нет варианта «${label}»`);
    }
    await messenger.retire(String(EXAMPLE_CHAT), '1', message, chosen.ref);
    const edited = api.journal.find(
      (call) => call.method === 'editMessageText',
    );
    if (edited === undefined) {
      throw new Error(`TelegramPreview: ${def.name} не закрыт`);
    }
    return edited.params;
  }

  private async shown(def: AnyScreenDef, example: string) {
    const message = await this.message(def, example);
    const api = new MemoryBotApi();
    const messenger = new TelegramMessenger({
      api,
      logger: new MemoryLogger(),
    });
    await messenger.show(String(EXAMPLE_CHAT), message);
    return { api, messenger, message };
  }

  /** Последнее сообщение вида — с вариантами экрана (у примеров сообщение одно). */
  private async message(def: AnyScreenDef, example: string): Promise<Message> {
    const view = await this.preview.screen(def, example, EXAMPLE_CONTEXT);
    const message = this.messages.screen(view).at(-1);
    if (message === undefined) {
      throw new Error(`TelegramPreview: ${def.name} без вывода`);
    }
    return message;
  }
}
