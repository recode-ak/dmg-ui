import { LINK_CODE } from 'dmg-ui/chat-ui';
import type { InlineKeyboardButton } from 'dmg-ui/tg-bot';
import type {
  BotApiCall,
  BotApiCallOutcome,
} from '../bot-api/memory-bot-api.types';
import type { TelegramWorldStep } from '../world/telegram-world.types';
import type { ChatTranscriptSpec } from './chat-transcript.types';

/** uuid в любом регистре. */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Значение параметра `start` ссылки на бота — кандидат в коды ссылок на экран. */
const START = /[?&]start=([A-Za-z0-9_-]+)/g;

type Keyboard = readonly (readonly InlineKeyboardButton[])[];

/**
 * Стенограмма мира (D-UI-210): шаги по порядку и после каждого всё, что
 * пришло в чаты по журналу порта, вызов без успеха — «не дошло»; кнопки
 * рядами, кнопка-ссылка — с `↗`. uuid и коды ссылок на экран — метками,
 * одинаково от прогона к прогону; номер сообщения — из ответа порта.
 */
export class ChatTranscript {
  private constructor(private readonly spec: ChatTranscriptSpec) {}

  /** Стенограмма по журналу и шагам мира; ни шагов, ни сообщений — пустая строка. */
  static of(spec: ChatTranscriptSpec): string {
    return new ChatTranscript(spec).render();
  }

  private render(): string {
    const { journal, steps, since } = this.spec;
    const sections: string[] = [];
    const firstFrom = steps[0]?.from ?? journal.length;
    const before = this.calls(since, firstFrom);
    if (before.length > 0)
      sections.push(['### 0. До шагов', ...before].join('\n'));
    steps.forEach((step: TelegramWorldStep, index) => {
      const until = steps[index + 1]?.from ?? journal.length;
      const calls = this.calls(step.from, until);
      const label = step.label.replaceAll('\n', ' ⏎ ');
      sections.push(
        [
          `### ${index + 1}. ${label}`,
          ...(calls.length > 0 ? calls : ['- ничего не пришло']),
        ].join('\n'),
      );
    });
    return this.masked(sections.join('\n\n'));
  }

  /**
   * Строки вызовов журнала `[from, until)`, видимых в чатах: по людям в
   * порядке `persons`, затем чаты вне людей по id; в одном чате — порядок
   * журнала. Очерёдность между чатами в шаге зависит от планировщика, а не
   * от продукта (D-UI-210).
   */
  private calls(from: number, until: number): string[] {
    return this.spec.journal
      .slice(from, until)
      .map((call, index) => ({ call, index, chat: this.chatOf(call) }))
      .sort((a, b) => this.byChat(a.chat, b.chat) || a.index - b.index)
      .flatMap(({ call }) => this.call(call));
  }

  /** Чат, в котором вызов виден: адресат, у ответа на нажатие — нажавший. */
  private chatOf(call: BotApiCall): string | undefined {
    if (call.method === 'answerCallbackQuery') {
      const presser = this.spec.pressers.get(call.params.callback_query_id);
      return presser === undefined ? undefined : String(presser);
    }
    return 'chat_id' in call.params ? String(call.params.chat_id) : undefined;
  }

  /** Порядок чатов: люди по `persons`, прочие по id, неизвестный — последним. */
  private byChat(a: string | undefined, b: string | undefined): number {
    const rank = (chat: string | undefined) => {
      if (chat === undefined) return Number.MAX_SAFE_INTEGER;
      const index = this.spec.people.findIndex(
        ({ telegram }) => String(telegram) === chat,
      );
      return index === -1 ? this.spec.people.length : index;
    };
    return rank(a) - rank(b) || (a ?? '').localeCompare(b ?? '');
  }

  private call(call: BotApiCall): string[] {
    const outcome = this.spec.outcome(call);
    const failure = ChatTranscript.failure(outcome);
    const lost = (who: string, what: string) => [
      `- ${who}, не дошло (${what}): ${failure}`,
    ];
    switch (call.method) {
      case 'sendMessage': {
        const { chat_id, message_thread_id } = call.params;
        const where = `${this.who(chat_id)}${message_thread_id === undefined ? '' : `, тема ${message_thread_id}`}`;
        if (failure !== undefined) return lost(where, 'сообщение');
        return [
          `- ${where} ← сообщение ${ChatTranscript.messageId(outcome)}:`,
          ...ChatTranscript.text(call.params.text),
          ...ChatTranscript.rows(
            call.params.reply_markup?.inline_keyboard ?? [],
          ),
        ];
      }
      case 'editMessageText': {
        const { chat_id, message_id } = call.params;
        if (failure !== undefined)
          return lost(this.who(chat_id), `правка сообщения ${message_id}`);
        const keyboard = call.params.reply_markup?.inline_keyboard ?? [];
        return [
          `- ${this.who(chat_id)}, правка сообщения ${message_id}:`,
          ...ChatTranscript.text(call.params.text),
          ...(keyboard.length > 0
            ? ChatTranscript.rows(keyboard)
            : ['  без кнопок']),
        ];
      }
      case 'editMessageReplyMarkup': {
        const { chat_id, message_id } = call.params;
        if (failure !== undefined)
          return lost(this.who(chat_id), `кнопки сообщения ${message_id}`);
        const keyboard = call.params.reply_markup?.inline_keyboard ?? [];
        const head = `- ${this.who(chat_id)}, кнопки сообщения ${message_id}`;
        return keyboard.length > 0
          ? [`${head}:`, ...ChatTranscript.rows(keyboard)]
          : [`${head} сняты`];
      }
      case 'deleteMessage': {
        const { chat_id, message_id } = call.params;
        if (failure !== undefined)
          return lost(this.who(chat_id), `удаление сообщения ${message_id}`);
        return [`- ${this.who(chat_id)}, удалено сообщение ${message_id}`];
      }
      case 'answerCallbackQuery': {
        const { callback_query_id, text } = call.params;
        const presser = this.spec.pressers.get(callback_query_id);
        const who = presser === undefined ? 'кто-то' : this.who(presser);
        if (failure !== undefined) return lost(who, 'ответ на нажатие');
        if (text === undefined || text === '') {
          return [`- ${who}, ответ на нажатие без текста`];
        }
        return [`- ${who}, ответ на нажатие: «${text}»`];
      }
      default:
        return [];
    }
  }

  /** Почему вызов не дошёл; дошёл — `undefined`. */
  private static failure(
    outcome: BotApiCallOutcome | undefined,
  ): string | undefined {
    if (outcome === undefined) return 'ответа порта нет';
    if (outcome === 'thrown') return 'сбой порта';
    if (outcome.ok) return undefined;
    return `отказ порта ${outcome.error_code} «${outcome.description}»`;
  }

  /** `message_id` из ответа порта на отправку; нет — `?`. */
  private static messageId(outcome: BotApiCallOutcome | undefined): string {
    const result =
      typeof outcome === 'object' && outcome.ok ? outcome.result : undefined;
    const id = (result as { message_id?: unknown } | undefined)?.message_id;
    return typeof id === 'number' ? String(id) : '?';
  }

  /** Имя человека мира по id его чата, иначе `чат <id>`. */
  private who(chat: number | string): string {
    const person = this.spec.people.find(
      ({ telegram }) => String(telegram) === String(chat),
    );
    return person === undefined ? `чат ${chat}` : person.name;
  }

  /** Сообщение одной строкой: текст в кавычках, кнопки подряд (для текста неудачи). */
  static inline(line: {
    readonly text: string;
    readonly keyboard: Keyboard;
  }): string {
    const buttons = ChatTranscript.rows(line.keyboard).map((row) => row.trim());
    return [`«${line.text}»`, ...buttons].join(' ');
  }

  /** Текст в кавычках, строки — с отступом пункта. */
  private static text(text: string): string[] {
    return `«${text}»`.split('\n').map((line) => `  ${line}`);
  }

  /** Ряд кнопок строкой: `[подпись]`, кнопка-ссылка — `[подпись ↗]`. */
  private static rows(keyboard: Keyboard): string[] {
    return keyboard.map(
      (row) =>
        `  ${row
          .map((button) => `[${button.text}${'url' in button ? ' ↗' : ''}]`)
          .join(' ')}`,
    );
  }

  /** uuid и коды ссылок на экран — метками по порядку появления. */
  private masked(text: string): string {
    const named = new Map(
      this.spec.people.map(({ uuid, name }) => [
        uuid.toLowerCase(),
        `‹uuid ${name}›`,
      ]),
    );
    const others = new Map<string, string>();
    const withUuids = text.replace(UUID, (found) => {
      const key = found.toLowerCase();
      const known = named.get(key) ?? others.get(key);
      if (known !== undefined) return known;
      const mark = `‹uuid ${others.size + 1}›`;
      others.set(key, mark);
      return mark;
    });
    const codes = [
      ...new Set(
        [...withUuids.matchAll(START)]
          .map((match) => match[1] as string)
          .filter((code) => LINK_CODE.test(code)),
      ),
    ];
    return codes.reduce(
      (masked, code, index) => masked.replaceAll(code, `‹код ${index + 1}›`),
      withUuids,
    );
  }
}
