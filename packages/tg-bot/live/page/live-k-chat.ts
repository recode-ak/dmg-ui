import { LiveParts } from './live-parts';
import type {
  LiveButton,
  LiveChat,
  LiveMessage,
  LiveTime,
} from './live-run.types';
import { LiveText } from './live-text';

/** Элемент разметки web Telegram `/k/`, без которого панель не работает: имя и селектор. */
/** Часть разметки `/k/`: имя для человека и селектор для агента. */
export type KPart = { readonly name: string; readonly selector: string };

/** Открытый чат `/k/`: скрытые чаты (прежний, ветка) стоят в разметке рядом, бывает — раньше. */
const OPEN = '.chat.active';

/**
 * Разметка web Telegram `/k/` (D-UI-214): по прототипу школы. Сменилась —
 * правка здесь; самопроверка при встраивании называет пропавший элемент.
 * Всё — внутри открытого чата; лент у него бывает несколько (первая —
 * пустая): сообщения — из всех.
 */
const K = {
  feed: { name: 'лента открытого чата', selector: `${OPEN} .bubbles-inner` },
  input: {
    name: 'поле ввода открытого чата',
    selector: `${OPEN} .input-message-input[contenteditable="true"]`,
  },
  send: {
    name: 'кнопка отправки открытого чата',
    selector: `${OPEN} .btn-send`,
  },
  title: {
    name: 'заголовок открытого чата',
    selector: `${OPEN} .chat-info .peer-title`,
  },
} as const satisfies Record<string, KPart>;

/** Сообщение ленты, служебное, исходящее, текст, служебные части текста, клавиатура, ряд, кнопка, всплывающий ответ, прокрутка. */
const BUBBLE = '.bubble[data-mid]';
const SERVICE = 'service';
const OUT = 'is-out';
const TEXT = '.message';
const NOT_TEXT = '.time, .reply-markup, .bubble-pin';
const MARKUP = '.reply-markup';
const ROW = '.reply-markup-row';
const BUTTON = '.reply-markup-button';
const TOAST = '.toast';
const SCROLL = `${OPEN} .bubbles .scrollable-y`;
/** Пауза между вводом и отправкой: `/k/` включает кнопку отправки по вводу. */
const TYPE_MS = 200;

/**
 * Помощник чата `/k/` (D-UI-214): читает сообщения и кнопки, вводит и
 * отправляет текст, жмёт кнопку сообщения. Текст людей и бота — только
 * чтением `textContent`, в разметку не попадает.
 */
export class KChat implements LiveChat {
  readonly markup = `сообщение (${BUBBLE}), своё (.${OUT}), текст (${TEXT})`;
  readonly feed = KChat.describe(K.feed);

  constructor(
    private readonly doc: Document,
    private readonly time: LiveTime,
  ) {}

  /** Каких элементов разметки нет. */
  static missing(doc: Document): KPart[] {
    return Object.values(K).filter(
      (part) => doc.querySelector(part.selector) === null,
    );
  }

  messages(): readonly LiveMessage[] {
    return this.bubbles()
      .filter((bubble) => !bubble.classList.contains(SERVICE))
      .map((bubble) => ({
        id: bubble.dataset.mid ?? '',
        text: KChat.text(bubble),
        rows: KChat.rows(bubble),
        out: bubble.classList.contains(OUT),
      }));
  }

  async send(text: string): Promise<void> {
    // Ввод забирает фокус в поле чата: бывший в панели — вернуть сразу, до
    // паузы, иначе набранное дальше уйдёт боту.
    const active = this.doc.activeElement as HTMLElement | null | undefined;
    const held = active?.closest(`#${LiveParts.ROOT}`) ? active : undefined;
    const input = this.required(K.input);
    // Отправка заменяет содержимое поля: черновик и набранное между отправками
    // шага боту не уходят.
    this.lending(held, input, () => {
      input.focus();
      this.doc.execCommand('selectAll', false);
      this.doc.execCommand('insertText', false, text);
    });
    // Набранное в чат за паузу к отправке не примешивается, где бы ни был
    // фокус при отправке. Слушатель — после `insertText`: тот сам шлёт
    // `beforeinput`. Клавиши поля чата гасятся тоже: Enter отправил бы раньше
    // клика, а клик по пустому полю `/k/` — запись голоса.
    const guard = (event: Event) => event.preventDefault();
    const keys = (event: Event) => {
      const at = event.target as Node;
      if (at !== input && !input.contains?.(at)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    input.addEventListener?.('beforeinput', guard, true);
    this.doc.addEventListener?.('keydown', keys, true);
    try {
      await this.time.sleep(TYPE_MS);
      // Человек за паузу ушёл из панели — фокус ему не возвращать.
      const still = this.doc.activeElement === held ? held : undefined;
      this.lending(still, input, () => {
        this.required(K.send).click();
        const scroll = this.doc.querySelector(SCROLL);
        if (scroll !== null) scroll.scrollTop = scroll.scrollHeight;
      });
    } finally {
      input.removeEventListener?.('beforeinput', guard, true);
      this.doc.removeEventListener?.('keydown', keys, true);
    }
  }

  /**
   * Действие, что может увести фокус из `held` в чат: пока он отдан, на
   * элементе — `data-lent`, и панель считает фокус своим.
   */
  private lending(
    held: HTMLElement | undefined,
    input: HTMLElement,
    act: () => void,
  ): void {
    if (held?.dataset) held.dataset.lent = 'true';
    try {
      act();
    } finally {
      if (held !== undefined) this.giveBack(held, input);
    }
  }

  /**
   * Фокус — назад в `held`, если он в поле чата `input` или ничей; человек
   * ушёл сам — не забирается, а `held` узнаёт об уходе событием `blur`.
   */
  private giveBack(held: HTMLElement, input: HTMLElement): void {
    const now = this.doc.activeElement;
    const free = now === null || now === this.doc.body;
    if (free || now === input || now === held) held.focus();
    delete held.dataset?.lent;
    if (this.doc.activeElement !== held) held.dispatchEvent(new Event('blur'));
  }

  press(id: string, label: string): boolean {
    const bubble = this.bubbles().find((b) => b.dataset.mid === id);
    const keyboard = bubble && KChat.keyboard(bubble);
    const button = [
      ...(keyboard?.querySelectorAll<HTMLElement>(BUTTON) ?? []),
    ].find(
      (b) =>
        b.querySelector('a') === null &&
        LiveText.same(b.textContent ?? '', label),
    );
    if (button === undefined) return false;
    button.click();
    return true;
  }

  toast(): string {
    return [...this.doc.querySelectorAll(TOAST)]
      .map((t) => (t.textContent ?? '').trim())
      .filter((t) => t !== '')
      .join(' | ');
  }

  title(): string {
    return (this.required(K.title).textContent ?? '').trim();
  }

  /** Сообщения всех лент открытого чата по порядку; лент нет — разметка сменилась. */
  private bubbles(): HTMLElement[] {
    this.required(K.feed);
    return [
      ...this.doc.querySelectorAll<HTMLElement>(`${K.feed.selector} ${BUBBLE}`),
    ];
  }

  private required(part: KPart): HTMLElement {
    const found = this.doc.querySelector<HTMLElement>(part.selector);
    if (found === null) {
      throw new Error(
        `разметка web Telegram сменилась — не найдено: ${KChat.describe(part)}`,
      );
    }
    return found;
  }

  /** Текст сообщения без времени и кнопок; `<br>` — перевод строки. */
  private static text(bubble: Element): string {
    const source = bubble.querySelector(TEXT);
    if (source === null) return '';
    const copy = source.cloneNode(true) as Element;
    for (const extra of copy.querySelectorAll(NOT_TEXT)) extra.remove();
    for (const br of copy.querySelectorAll('br')) br.replaceWith('\n');
    return (copy.textContent ?? '').trim();
  }

  /**
   * Живая клавиатура сообщения — последняя не `inert`: при смене и снятии
   * кнопок `/k/` 0,25 с держит `inert`-копию уходящей.
   */
  private static keyboard(bubble: Element): Element | undefined {
    return [...bubble.querySelectorAll(`${MARKUP}:not([inert])`)].at(-1);
  }

  /** Ряды кнопок живой клавиатуры; кнопка со ссылкой внутри — кнопка-ссылка; она есть, а кнопок в сообщении нет — разметка сменилась. */
  private static rows(bubble: Element): LiveButton[][] {
    const keyboard = KChat.keyboard(bubble);
    if (keyboard !== undefined && bubble.querySelector(BUTTON) === null) {
      throw new Error(
        `разметка web Telegram сменилась — не найдено: кнопка сообщения (${BUTTON})`,
      );
    }
    const rows = keyboard?.querySelectorAll(ROW) ?? [];
    return [...rows].map((row) =>
      [...row.querySelectorAll(BUTTON)].map((button) => ({
        label: (button.textContent ?? '').trim(),
        link: button.querySelector('a') !== null,
      })),
    );
  }

  /** Часть для агента: `имя (селектор)`. */
  static describe(part: KPart): string {
    return `${part.name} (${part.selector})`;
  }
}
