import { LINK_CODE } from 'dmg-ui/chat-ui';
import type { InlineKeyboardButton } from 'dmg-ui/tg-bot';
import type { BotApiCall } from '../bot-api/memory-bot-api.types';
import type { TelegramWorldStep } from '../world/telegram-world.types';
import type { ChatTranscriptSpec } from './chat-transcript.types';

/** uuid в любом регистре. */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Значение параметра `start` ссылки на бота — кандидат в коды ссылок на экран. */
const START = /[?&]start=([A-Za-z0-9_-]+)/g;

type Keyboard = readonly (readonly InlineKeyboardButton[])[];

/**
 * Стенограмма мира (D-UI-210): шаги по порядку — кто что сделал — и после
 * каждого всё, что пришло в чаты по журналу порта: новое сообщение, правка
 * на месте, снятые кнопки, удаление, ответ на нажатие. Кнопки — рядами,
 * кнопка-ссылка — подписью с `↗` без адреса. Меню команд, операции группы и
 * темы — в журнале порта, не здесь. Одинакова от прогона к прогону: uuid
 * человека мира — `‹uuid <имя>›`, прочие uuid и коды ссылок на экран
 * (`LINK_CODE` после `start=`) — `‹uuid <n>›`, `‹код <n>›` по порядку появления.
 * Номер нового сообщения — по счёту отправок в чат, как у подставного порта:
 * заданный порту отказ отправки счёт сдвигает.
 */
export class ChatTranscript {
  private readonly sent = new Map<string, number>();

  private constructor(private readonly spec: ChatTranscriptSpec) {}

  /** Стенограмма по журналу и шагам мира; ни шагов, ни сообщений — пустая строка. */
  static of(spec: ChatTranscriptSpec): string {
    return new ChatTranscript(spec).render();
  }

  private render(): string {
    const { journal, steps } = this.spec;
    const sections: string[] = [];
    const firstFrom = steps[0]?.from ?? journal.length;
    const before = this.calls(0, firstFrom);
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

  /** Строки вызовов журнала `[from, until)`, видимых в чатах. */
  private calls(from: number, until: number): string[] {
    return this.spec.journal
      .slice(from, until)
      .flatMap((call) => this.call(call));
  }

  private call(call: BotApiCall): string[] {
    switch (call.method) {
      case 'sendMessage': {
        const { chat_id, message_thread_id } = call.params;
        const where = `${this.who(chat_id)}${message_thread_id === undefined ? '' : `, тема ${message_thread_id}`}`;
        const key = `${chat_id}:${message_thread_id ?? ''}`;
        const id = (this.sent.get(key) ?? 0) + 1;
        this.sent.set(key, id);
        return [
          `- ${where} ← сообщение ${id}:`,
          ...ChatTranscript.text(call.params.text),
          ...ChatTranscript.rows(
            call.params.reply_markup?.inline_keyboard ?? [],
          ),
        ];
      }
      case 'editMessageText': {
        const keyboard = call.params.reply_markup?.inline_keyboard ?? [];
        return [
          `- ${this.who(call.params.chat_id)}, правка сообщения ${call.params.message_id}:`,
          ...ChatTranscript.text(call.params.text),
          ...(keyboard.length > 0
            ? ChatTranscript.rows(keyboard)
            : ['  без кнопок']),
        ];
      }
      case 'editMessageReplyMarkup': {
        const keyboard = call.params.reply_markup?.inline_keyboard ?? [];
        const head = `- ${this.who(call.params.chat_id)}, кнопки сообщения ${call.params.message_id}`;
        return keyboard.length > 0
          ? [`${head}:`, ...ChatTranscript.rows(keyboard)]
          : [`${head} сняты`];
      }
      case 'deleteMessage':
        return [
          `- ${this.who(call.params.chat_id)}, удалено сообщение ${call.params.message_id}`,
        ];
      case 'answerCallbackQuery': {
        const { callback_query_id, text } = call.params;
        const presser = this.spec.pressers.get(callback_query_id);
        const who = presser === undefined ? 'кто-то' : this.who(presser);
        if (text === undefined || text === '') {
          return [`- ${who}, ответ на нажатие без текста`];
        }
        return [`- ${who}, ответ на нажатие: «${text}»`];
      }
      default:
        return [];
    }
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
