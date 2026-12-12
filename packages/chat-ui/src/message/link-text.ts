import { ExternalUrl } from 'dmg-ui';
import type { FormattedText, MessageLink, TextFragment } from './message.types';
import { TextTail } from './text-tail';

/** Сообщение со ссылками: у показа экрана варианты — намерения, у порта — с записью. */
type LinkedMessage<O> = {
  readonly kind: 'text';
  readonly text: FormattedText;
  readonly options: readonly O[];
  readonly links?: readonly MessageLink[];
};

/**
 * Текстовый запас канала без кнопок-ссылок (D-UI-142, D-UI-168): ссылки —
 * фрагментами `link` в конце текста, через пустую строку, каждая своей
 * строкой. Адрес, который отверг `ExternalUrl`, уходит в текст только
 * подписью: ссылка без проверки на краю канала осталась бы кликабельной.
 * Общий для показа экрана и уведомления.
 * @see D-UI-168
 */
export const LinkText = {
  /** Текст со ссылками в конце; ссылок нет — текст как есть. */
  appended(text: FormattedText, links: readonly MessageLink[]): FormattedText {
    if (links.length === 0) return text;
    const tail: TextFragment[] = [];
    for (const [index, link] of links.entries()) {
      if (index > 0) tail.push({ text: '\n', styles: [] });
      tail.push(
        ExternalUrl.isSafe(link.url)
          ? { text: link.label, styles: [], link: link.url }
          : { text: link.label, styles: [] },
      );
    }
    return TextTail.paragraph(text, tail);
  },

  /**
   * Сообщение для канала без кнопок-ссылок (`capabilities.links` нет):
   * ссылки — в конец текста (`appended`), ключа `links` нет. Канал с
   * кнопками-ссылками сюда не идёт — решает зовущий.
   */
  message<O>(message: LinkedMessage<O>): LinkedMessage<O> {
    return {
      kind: message.kind,
      text: LinkText.appended(message.text, message.links ?? []),
      options: message.options,
    };
  },
} as const;
