import type { TextLimit } from '../limit/limit.types';
import { TextLength } from '../limit/text-length';
import { TextTrimmer } from '../limit/text-trimmer';
import type {
  FormattedText,
  Message,
  MessageLink,
  MessageOption,
  TextMessage,
} from '../message/message.types';
import type {
  Fitted,
  LimitCut,
  LimitName,
  MessengerCapabilities,
} from './messenger.types';

/**
 * Подгонка сообщения под возможности мессенджера (D-UI-39, D-UI-142): чистая,
 * без лога. Порядок разрезов: адрес ссылки (длиннее `links.url` в байтах
 * UTF-8 — ссылка отброшена), подпись ссылки (`options.label`), число
 * вариантов и ссылок вместе (`options.max`: ссылки сохраняются первыми, их
 * хвост сверх лимита отброшен), подпись варианта, текст. Ссылка оставленного
 * варианта длиннее `options.ref` — бросок (дефект общей части); текст — по
 * `textWithOptions`, если есть хоть одна кнопка. Уложилось — тот же объект и
 * разрезов нет; входное сообщение не меняется. Безопасность адреса не
 * проверяется: это край мессенджера.
 */
export class MessageFit {
  constructor(private readonly capabilities: MessengerCapabilities) {}

  /** Сообщение в лимитах и разрезы по порядку: ссылки, варианты, подписи, текст. */
  message(message: Message): Fitted<Message> {
    switch (message.kind) {
      case 'text':
        return this.textMessage(message);
      default:
        return this.unknownKind(message.kind);
    }
  }

  /** Ответ на нажатие по `pressAnswer`; лимита нет — как есть. */
  answer(text: string): Fitted<string> {
    const limit = this.capabilities.pressAnswer;
    if (limit === undefined) return { value: text, cuts: [] };
    const trimmed = new TextTrimmer(limit).trimString(text);
    if (trimmed === text) return { value: text, cuts: [] };
    const length = new TextLength(limit.unit).ofString(text);
    return { value: trimmed, cuts: [this.cut('pressAnswer', limit, length)] };
  }

  private textMessage(message: TextMessage): Fitted<Message> {
    const cuts: LimitCut[] = [];
    const links = this.keptLinkCount(this.keptLinks(message.links, cuts), cuts);
    const buttons = this.capabilities.links === undefined ? 0 : links.length;
    const kept = this.keptOptions(message.options, buttons, cuts);
    this.checkRefs(kept);
    const options = kept.map((option, index) =>
      this.fittedOption(option, index, cuts),
    );
    const text = this.fittedText(
      message.text,
      options.length > 0 || links.length > 0,
      cuts,
    );
    if (cuts.length === 0) return { value: message, cuts };
    return {
      value: {
        kind: message.kind,
        text,
        options,
        ...(links.length === 0 ? {} : { links }),
      },
      cuts,
    };
  }

  /**
   * Ссылки в пределах `links.url`: адрес длиннее — отброшена; подпись длиннее
   * `options.label` — обрезана с «…». Сначала все адреса, затем все подписи:
   * разрезы идут в порядке измерения. Нет возможности — ссылки как есть.
   */
  private keptLinks(
    links: readonly MessageLink[] | undefined,
    cuts: LimitCut[],
  ): readonly MessageLink[] {
    if (links === undefined || links.length === 0) return [];
    const urlLimit = this.capabilities.links?.url;
    if (urlLimit === undefined) return links;
    const byUrl = new TextLength('utf8');
    const fitted = links
      .map((link, index) => ({ link, index }))
      .filter(({ link, index }) => {
        const length = byUrl.ofString(link.url);
        if (length <= urlLimit) return true;
        cuts.push({
          limit: 'link',
          max: urlLimit,
          unit: 'utf8',
          length,
          index,
        });
        return false;
      });
    return fitted.map(({ link }, index) => {
      const limit = this.capabilities.options.label;
      const label = new TextTrimmer(limit).trimString(link.label);
      if (label === link.label) return link;
      const length = new TextLength(limit.unit).ofString(link.label);
      cuts.push({ ...this.cut('link', limit, length), index });
      return { ...link, label };
    });
  }

  /**
   * Ссылок больше `options.max` — хвост отброшен: больше кнопок мессенджер не
   * примет, и вариантам места уже не остаётся. Без возможности ссылок
   * (`capabilities.links`) кнопок-ссылок нет — их показывает текстом канал, —
   * поэтому лимит вариантов они не занимают.
   */
  private keptLinkCount(
    links: readonly MessageLink[],
    cuts: LimitCut[],
  ): readonly MessageLink[] {
    if (this.capabilities.links === undefined) return links;
    const { max } = this.capabilities.options;
    if (links.length <= max) return links;
    cuts.push({ limit: 'options', max, length: links.length });
    return links.slice(0, max);
  }

  /**
   * Варианты сверх лимита: ссылки занимают его первыми, лишние варианты
   * отбрасываются с хвоста.
   */
  private keptOptions(
    options: readonly MessageOption[],
    links: number,
    cuts: LimitCut[],
  ): readonly MessageOption[] {
    const { max } = this.capabilities.options;
    const total = options.length + links;
    if (total <= max) return options;
    cuts.push({ limit: 'options', max, length: total });
    return options.slice(0, Math.max(max - links, 0));
  }

  private checkRefs(options: readonly MessageOption[]): void {
    const max = this.capabilities.options.ref;
    if (options.some((option) => option.ref.length > max))
      throw new Error(`ссылка варианта длиннее ${max} символов`);
  }

  private fittedOption(
    option: MessageOption,
    index: number,
    cuts: LimitCut[],
  ): MessageOption {
    const limit = this.capabilities.options.label;
    const label = new TextTrimmer(limit).trimString(option.label);
    if (label === option.label) return option;
    const length = new TextLength(limit.unit).ofString(option.label);
    cuts.push({ ...this.cut('label', limit, length), index });
    return { ...option, label };
  }

  private fittedText(
    text: FormattedText,
    withOptions: boolean,
    cuts: LimitCut[],
  ): FormattedText {
    const name = withOptions ? 'textWithOptions' : 'text';
    const limit = this.capabilities[name];
    const trimmed = new TextTrimmer(limit).trim(text);
    if (trimmed === text) return text;
    cuts.push(this.cut(name, limit, new TextLength(limit.unit).of(text)));
    return trimmed;
  }

  /** Разрез обрезки: лимит, его предел и единица, исходная длина. */
  private cut(name: LimitName, limit: TextLimit, length: number): LimitCut {
    return { limit: name, max: limit.max, unit: limit.unit, length };
  }

  /** Вид, которого общая часть ещё не знает (ERR-06): в тексте только вид. */
  private unknownKind(kind: never): never {
    throw new Error(`неизвестный вид сообщения: ${String(kind)}`);
  }
}
