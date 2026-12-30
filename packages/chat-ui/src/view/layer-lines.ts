import { TextLength } from '../limit/text-length';
import type { FormattedText } from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { ComposedMessage } from './view.types';

/**
 * Строки слоя над показом вида (D-UI-269): заметка об исходе дела, «Данные
 * могли устареть…», шапка. Из пакета не экспортируется.
 * @see layer-lines.test.ts
 */
export class LayerLines {
  constructor(private readonly capabilities: MessengerCapabilities) {}

  /** Абзац `head` перед текстом — как собрал бы `TextBuilder`; пустые части опускаются. */
  static lead(head: string | undefined, text: FormattedText): FormattedText {
    if (head === undefined || head === '') return text;
    const [first, ...rest] = text;
    if (first === undefined) return TextBuilder.of(head);
    const paragraph = `${head}\n\n`;
    if (
      first.styles.length === 0 &&
      first.link === undefined &&
      first.moment === undefined
    ) {
      return [{ ...first, text: paragraph + first.text }, ...rest];
    }
    return [...TextBuilder.of(paragraph), ...text];
  }

  /**
   * Слова `head` над показом: первым абзацем первого сообщения, а не
   * помещаются в его предел — отдельным сообщением перед ним, чтобы страж не
   * обрезал конец текста представления. Предел — `textWithOptions` у
   * сообщения с кнопками или ссылками (они только у последнего, значит оно
   * единственное), иначе `text`. Слов или сообщений нет — тот же список.
   */
  over(
    head: string | undefined,
    messages: readonly ComposedMessage[],
  ): readonly ComposedMessage[] {
    const [first, ...rest] = messages;
    if (head === undefined || head === '' || first === undefined) {
      return messages;
    }
    const buttons = first.options.length + (first.links?.length ?? 0) > 0;
    const { max, unit } =
      this.capabilities[buttons ? 'textWithOptions' : 'text'];
    const text = LayerLines.lead(head, first.text);
    // Пустому тексту беречь нечего: слова — он и есть.
    if (first.text.length === 0 || new TextLength(unit).of(text) <= max) {
      return [{ ...first, text }, ...rest];
    }
    const apart: ComposedMessage = {
      kind: 'text',
      text: TextBuilder.of(head),
      options: [],
    };
    return [apart, ...messages];
  }
}
