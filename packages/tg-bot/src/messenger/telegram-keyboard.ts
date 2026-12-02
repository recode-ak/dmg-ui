import { ExternalUrl } from 'dmg-ui';
import {
  type MessageLink,
  type MessageOption,
  MessageRows,
  TextLength,
} from 'dmg-ui/chat-ui';
import type {
  CallbackButton,
  InlineKeyboardMarkup,
  UrlButton,
} from '../bot-api/bot-api.types';
import {
  ACCENT_STYLES,
  TELEGRAM_LIMITS,
  TELEGRAM_URL_SCHEMES,
} from './telegram.const';

/**
 * Инлайн-клавиатура из вариантов сообщения (D-UI-61, D-UI-137, D-UI-142):
 * кнопки-ссылки — первыми рядами по одной, затем ряды по ключу `row` — в ряду
 * не больше `TELEGRAM_LIMITS.row` кнопок, вариант без ключа — своя строка;
 * `text` — подпись как есть, `callback_data` — ссылка беседы как есть, `style`
 * — из акцента. Небезопасный адрес отбрасывается без броска: экран не должен
 * падать из-за настройки окружения.
 */
export class TelegramKeyboard {
  private static readonly bytes = new TextLength('utf8');

  private constructor(
    private readonly options: readonly MessageOption[],
    private readonly links: readonly MessageLink[],
  ) {}

  static of(
    options: readonly MessageOption[],
    links: readonly MessageLink[] = [],
  ): InlineKeyboardMarkup {
    return new TelegramKeyboard(
      options,
      TelegramKeyboard.linked(links),
    ).markup();
  }

  /** Адрес годится URL-кнопкой: безопасный внешний или профиль Telegram. */
  static safe(url: string): boolean {
    return ExternalUrl.isSafe(url) || TELEGRAM_URL_SCHEMES.test(url);
  }

  /** Ссылки, которые станут кнопками; остальные отброшены. */
  static linked(links: readonly MessageLink[]): readonly MessageLink[] {
    return links.filter((link) => TelegramKeyboard.safe(link.url));
  }

  /**
   * Каждая ссылка — 1–64 байта UTF-8, как требует Bot API. Ссылки беседы —
   * `[a-z0-9]` до 16 знаков, а страж меряет их в знаках: проверка в байтах —
   * страховка.
   */
  static fits(options: readonly MessageOption[]): boolean {
    return new TelegramKeyboard(options, []).refsFit();
  }

  private markup(): InlineKeyboardMarkup {
    const rows = [
      ...this.links.map((link): readonly UrlButton[] => [
        { text: link.label.toWellFormed(), url: link.url },
      ]),
      ...MessageRows.of(this.options, TELEGRAM_LIMITS.row).map((row) =>
        row.map((option) => this.button(option)),
      ),
    ];
    return { inline_keyboard: rows };
  }

  private button(option: MessageOption): CallbackButton {
    const button = {
      text: option.label.toWellFormed(),
      callback_data: option.ref,
    };
    return option.accent === undefined
      ? button
      : { ...button, style: ACCENT_STYLES[option.accent] };
  }

  private refsFit(): boolean {
    return this.options.every((option) => {
      const size = TelegramKeyboard.bytes.ofString(option.ref);
      return size > 0 && size <= TELEGRAM_LIMITS.callbackData;
    });
  }
}
