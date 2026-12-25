import type {
  BotApiCallOutcome,
  BotChatLine,
} from '../bot-api/memory-bot-api.types';
import { ChatLabel } from '../case/chat-label';
import { ChatStepLabel } from '../case/chat-step-label';
import type { TestTextEntity } from '../updates/test-updates.types';
import type {
  TelegramPersonData,
  TelegramPersonHost,
} from './telegram-world.types';

/** `callback_data` нажимаемой кнопки `label` (подпись без эмодзи, `ChatLabel`) сообщения; нет — `undefined`. */
const dataOf = (line: BotChatLine, label: string): string | undefined => {
  for (const button of line.keyboard.flat()) {
    if (ChatLabel.same(button.text, label) && 'callback_data' in button) {
      return button.callback_data;
    }
  }
  return undefined;
};

/** Порт принял вызов: отказанный, брошенный или ждущий человек не видел. */
const accepted = (outcome: BotApiCallOutcome | undefined): boolean =>
  typeof outcome === 'object' && outcome.ok;

/** В сообщении есть нажимаемая кнопка (кнопка-ссылка не нажимается). */
const live = (line: BotChatLine): boolean =>
  line.keyboard.flat().some((button) => 'callback_data' in button);

/**
 * Человек мира Telegram (D-UI-209, D-UI-207): собеседник со своим личным
 * чатом. Каждый шаг — апдейт узлу и оседание мира: к возврату в чатах всё,
 * что бот ответил через шину, беседы и уведомления. Нажимает по подписи
 * живого сообщения, а не прошлого; старое сообщение — `pressIn` по тексту.
 */
export class TelegramPerson<P extends TelegramPersonData> {
  private lastPress: string | undefined;

  constructor(
    private readonly world: TelegramPersonHost,
    readonly key: string,
    readonly uuid: string,
    readonly data: P,
  ) {}

  /** Человек в текстах неудач: имя, ключ — в скобках, как в ответе `/persona`. */
  private get who(): string {
    return `${this.data.name} (${this.key})`;
  }

  /** Текст или команда в личный чат с ботом; `entities` — его оформление. */
  async say(text: string, entities?: readonly TestTextEntity[]): Promise<void> {
    await this.world.act(ChatStepLabel.say(this.data.name, text), () =>
      this.world.updates.text(this.data.telegram, text, entities),
    );
  }

  /** Нажатие кнопки `label` живого места; нет такой нажимаемой — исключение с подписями места. */
  async press(label: string): Promise<void> {
    await this.world.act(ChatStepLabel.press(this.data.name, label), () => {
      const line = this.place();
      const data = dataOf(line, label);
      if (data === undefined) {
        const labels = this.labels().join(', ');
        throw new Error(
          `TelegramWorld: ${this.who}: нет кнопки «${label}» в живом месте; есть: ${labels}`,
        );
      }
      return this.pressUpdate(line.message_id, data);
    });
  }

  /**
   * Нажатие кнопки `label` в последнем сообщении, чей текст содержит `text`
   * и где она нажимаема; нет такого — исключение.
   */
  async pressIn(text: string, label: string): Promise<void> {
    await this.world.act(
      ChatStepLabel.pressIn(this.data.name, text, label),
      () => {
        const line = this.lines().findLast(
          (candidate) =>
            candidate.text.includes(text) &&
            dataOf(candidate, label) !== undefined,
        );
        const data = line === undefined ? undefined : dataOf(line, label);
        if (line === undefined || data === undefined) {
          throw new Error(
            `TelegramWorld: ${this.who}: нет сообщения с «${text}» и кнопкой «${label}»`,
          );
        }
        return this.pressUpdate(line.message_id, data);
      },
    );
  }

  /** Сообщения чата глазами человека. */
  lines(): readonly BotChatLine[] {
    return this.world.telegram.chat(this.data.telegram);
  }

  /** Последнее сообщение чата; чат пуст — исключение. */
  last(): BotChatLine {
    const line = this.lines().at(-1);
    if (line === undefined) {
      throw new Error(`TelegramWorld: ${this.who}: чат пуст`);
    }
    return line;
  }

  /** Живое место — последнее сообщение с нажимаемой кнопкой; нет — исключение. */
  place(): BotChatLine {
    const line = this.lines().findLast(live);
    if (line === undefined) {
      throw new Error(`TelegramWorld: ${this.who}: нет живого места`);
    }
    return line;
  }

  /** Подписи кнопок живого места по рядам, кнопки-ссылки тоже. */
  labels(): string[] {
    return this.place().keyboard.flatMap((row) =>
      row.map((button) => button.text),
    );
  }

  /**
   * Текст ответа бота на последнее нажатие этого человека; ответ без текста —
   * `undefined`. Нажатий не было или ответа, принятого портом, нет — исключение.
   */
  answer(): string | undefined {
    const pressed = this.lastPress;
    if (pressed === undefined) {
      throw new Error(`TelegramWorld: ${this.who}: ещё ничего не нажимал`);
    }
    const { telegram } = this.world;
    for (const call of telegram.journal.toReversed()) {
      if (
        call.method === 'answerCallbackQuery' &&
        call.params.callback_query_id === pressed &&
        accepted(telegram.outcome(call))
      ) {
        return call.params.text;
      }
    }
    throw new Error(
      `TelegramWorld: ${this.who}: на последнее нажатие ответа нет`,
    );
  }

  /** Апдейт нажатия; его id — последнее нажатие человека. */
  private pressUpdate(messageId: number, data: string): unknown {
    const update = this.world.updates.press(
      this.data.telegram,
      data,
      messageId,
    );
    this.lastPress = update.callback_query.id;
    return update;
  }
}
