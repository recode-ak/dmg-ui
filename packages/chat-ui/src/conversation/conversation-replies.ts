import {
  type AddressJson,
  type AnyScreenDef,
  DefText,
  FieldInput,
  FORM_TEXTS,
  type FormField,
  type InstanceView,
  type NotificationPress,
  type Refusal,
  RefusalText,
  UiIds,
} from 'dmg-ui';
import type { NotificationOutlink } from 'dmg-ui/server';
import type {
  Accent,
  FormattedText,
  Message,
  MessageLink,
  MessageOption,
} from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';
import { LayerLines } from '../view/layer-lines';
import { type ComposedScreen, ScreenComposer } from '../view/screen-composer';
import { VIEW_TEXTS } from '../view/view.const';
import type { ViewOption } from '../view/view.types';
import { WIZARD_ROWS, WIZARD_TEXTS } from '../wizard/wizard.const';
import { CONVERSATION_TEXTS, NOTICE_ACTIONS_ROW } from './conversation.const';
import type {
  ChoiceValue,
  Layout,
  RefIssuer,
  RefTarget,
  Sending,
  Serial,
} from './conversation.types';
import { HelpDeck } from './help-deck';
import { PLATFORM_CARD } from './help-deck.const';
import type { DeckCard, HelpCardPage } from './help-deck.types';
import type { OptionLayout } from './option-layout';
import type { RefTable } from './ref-table';

/** Срез вариантов страницы и номер следующей страницы для «Ещё». */
type PageSlice = {
  readonly start: number;
  readonly end: number;
  readonly next: number | undefined;
};

/** Кнопка-ссылка уведомления: `id` уведомления, имя ссылки в Def и адрес (D-UI-168). */
type NoticeOutlink = NotificationOutlink & { readonly notification: string };

/** Подтверждаемое действие живого экрана и собранный вход. */
type ConfirmTarget = {
  readonly screen: Serial;
  readonly revision: number;
  readonly action: string;
  /** Собранный вход — у подтверждения без мастера. */
  readonly input?: unknown;
  /** Номер мастера: «Да» — повторная отправка живого мастера с тем же входом. */
  readonly draft?: Serial;
};

/**
 * Показ беседы: показ вида (`ComposedScreen`), вопрос поля, заметка и
 * подтверждение → `Message` со ссылками таблицы. Варианты-намерения вида
 * становятся ссылками; у вопроса поля — варианты, у шага мастера — свои
 * кнопки (`WizardReplies`). Сверх лимита — страницы с «Ещё» у вариантов
 * последнего сообщения или номера в тексте вопроса (`OptionLayout`).
 * Ссылки на записи таблицы выдаёт только `option` — единственное место
 * `RefTable.add` у беседы.
 */
export class ConversationReplies implements RefIssuer {
  private readonly ids: UiIds;

  constructor(
    views: AppChatViews,
    private readonly refs: RefTable,
    private readonly layout: OptionLayout,
    private readonly capabilities: MessengerCapabilities,
    /** `id` экрана входа home; нет — кнопка справки любого экрана — о нём. */
    private readonly home?: string,
  ) {
    this.ids = new UiIds(views.set);
  }

  /** Сколько сообщений займёт показ вида с заметкой `lead`; записей таблицы не заводит. */
  size(composed: ComposedScreen, lead: string | undefined): number {
    return new LayerLines(this.capabilities).over(lead, composed.messages)
      .length;
  }

  /** Показ вида экрана `serial` на странице `page`; `lead` — заметка над видом (`LayerLines`), в показанное не входит. */
  screen(
    composed: ComposedScreen,
    view: InstanceView,
    serial: Serial,
    lead?: string,
    page = 0,
  ): readonly Message[] {
    const messages = new LayerLines(this.capabilities).over(
      lead,
      composed.messages,
    );
    const last = messages.length - 1;
    return messages.map((message, i) => {
      const links = message.links ?? [];
      return this.message(
        message.text,
        i === last
          ? this.options(message.options, links.length, view, serial, page)
          : [],
        i === last ? links : [],
      );
    });
  }

  /**
   * Уведомление: текст, затем варианты-действия `notice` одним рядом (подпись
   * — `label` действия из Def, D-UI-147), затем по варианту-ссылке `open` на
   * каждый адрес; подпись ссылки — своя из `links` уведомления, иначе
   * экрана-цели (вне набора — «Открыть»).
   * Кнопки-ссылки `outlinks` — в `links` сообщения в порядке доставки,
   * подпись — `label` действия-ссылки из Def (D-UI-168); записей таблицы у
   * них нет. Действия или ссылки нет в Def уведомления — ошибка доставки,
   * бросок.
   */
  notice(
    notification: string,
    text: FormattedText,
    links: readonly AddressJson[],
    actions: readonly NotificationPress[],
    outlinks: readonly NoticeOutlink[] = [],
  ): Message {
    // Подписи — до выдачи записей таблицы: бросок по Def не оставляет записей.
    const labelled = actions.map((action) => ({
      action,
      label: this.actionLabel(action),
    }));
    const external = outlinks.map(
      ({ notification, name, link }): MessageLink => ({
        label: this.linkLabel(notification, name),
        url: link,
      }),
    );
    const buttons = labelled.map(({ action, label }) => ({
      ...this.option(label, { kind: 'notice', ...action, label }),
      row: NOTICE_ACTIONS_ROW,
    }));
    const def = this.ids.findNotification(notification);
    const options = links.map((address) => {
      const screen = this.ids.findScreen(address.screen);
      const label =
        screen === undefined
          ? VIEW_TEXTS.open
          : (def?.linkLabel(screen) ?? screen.label);
      return this.option(label, { kind: 'open', address, label });
    });
    return this.message(text, [...buttons, ...options], external);
  }

  /** Подпись действия уведомления из Def набора. */
  private actionLabel({ notification, action }: NotificationPress): string {
    const def = this.noticeAction(notification, action);
    if (def === undefined) {
      throw new Error(
        `ConversationReplies: у уведомления ${notification} нет действия ${action}`,
      );
    }
    return def.label;
  }

  /** Подпись действия-ссылки уведомления из Def набора; не ссылка — бросок. */
  private linkLabel(notification: string, name: string): string {
    const def = this.noticeAction(notification, name);
    if (def === undefined || !('link' in def)) {
      throw new Error(
        `ConversationReplies: у уведомления ${notification} нет ссылки ${name}`,
      );
    }
    return def.label;
  }

  /** Действие уведомления из Def набора по имени; нет — `undefined`. */
  private noticeAction(notification: string, name: string) {
    const actions = this.ids.findNotification(notification)?.actions;
    return actions !== undefined && Object.hasOwn(actions, name)
      ? actions[name]
      : undefined;
  }

  /**
   * Отказ отправки словами: дело могло исполниться — человек это читает и
   * знает, как проверить. `cancel` — подпись отмены живого мастера: экран
   * покажет она; мастера нет — проверять нечем, кроме как самому.
   */
  static outcome(refusal: Refusal, cancel?: string): string {
    if (!RefusalText.mayHaveRun(refusal) || refusal.reason === 'executed') {
      return refusal.text;
    }
    if (refusal.reason === 'input') return FORM_TEXTS.superseded;
    const check =
      cancel === undefined
        ? FORM_TEXTS.check
        : CONVERSATION_TEXTS.checkByCancel(cancel);
    return refusal.reason === 'in_progress'
      ? `${FORM_TEXTS.stillRunning} ${check}`
      : `${refusal.text}. ${FORM_TEXTS.unsure} ${check}`;
  }

  /**
   * Вопрос поля входа для мастера из одного поля (М=1) абзацами (D-UI-160):
   * `Введи|Выбери: …`, подсказка, затем пример и пределы — по строке;
   * `note` — замечание перед ним через пустую строку. Скрытая подпись
   * (`labelHidden`) снимает строку вопроса, если есть подсказка: вопрос
   * задаёт она; без подсказки строка остаётся — пустого вопроса нет. `prior` —
   * слова о прежнем тексте поля с оформлением, последним абзацем.
   */
  static field(field: FormField, note?: string, prior?: string): string {
    const ask = field.choices === undefined ? 'Введи' : 'Выбери';
    const limits = new FieldInput(field).limitsText();
    const facts = [
      field.example === undefined
        ? undefined
        : `${CONVERSATION_TEXTS.example}: ${field.example}`,
      limits === undefined
        ? undefined
        : `${CONVERSATION_TEXTS.limits}: ${limits}`,
    ].filter((line) => line !== undefined);
    const asked =
      field.labelHidden === true && field.hint !== undefined
        ? undefined
        : `${ask}: ${field.label}`;
    return ConversationReplies.join([
      note,
      asked,
      field.hint,
      facts.join('\n'),
      prior,
    ]);
  }

  /** Справка живого экрана: текст `body`, кнопка к карточке платформы `about` и «Вернуться». */
  screenHelp(body: string, about: DeckCard, resume: string): Message {
    return this.text(body, [
      this.cardButton(about.label, about),
      this.resumeButton(true, resume),
    ]);
  }

  /**
   * Карточка справки: название со счётом и рассказ; кнопки — к делу, «Пред.» и
   * «След.» рядом, последняя — «Вернуться» (без живого экрана — «В начало»).
   * Кнопок больше предела мессенджера — уступает кнопка к делу.
   */
  helpCard({ cards, at, live, resume }: HelpCardPage): Message {
    const card = cards[at];
    if (card === undefined) {
      throw new Error(`ConversationReplies: карточки справки ${at} нет`);
    }
    const nav = [
      { label: WIZARD_TEXTS.prev, to: cards[at - 1] },
      { label: WIZARD_TEXTS.next, to: cards[at + 1] },
    ].flatMap(({ label, to }) => (to === undefined ? [] : [{ label, to }]));
    const { open } = card;
    const lead =
      open === undefined || this.layout.room(nav.length + 1) === 0
        ? []
        : [this.option(open.label, { kind: 'open', ...open })];
    return this.text(HelpDeck.text(card, at + 1, cards.length), [
      ...lead,
      ...nav.map(({ label, to }) => ({
        ...this.cardButton(label, to),
        row: WIZARD_ROWS.nav,
      })),
      this.resumeButton(live, resume),
    ]);
  }

  private cardButton(label: string, card: DeckCard): MessageOption {
    return this.option(label, {
      kind: 'help',
      to: 'index',
      card: card.key,
      label,
    });
  }

  private resumeButton(live: boolean, resume: string): MessageOption {
    return live
      ? this.option(resume, { kind: 'help', to: 'resume', label: resume })
      : this.option(VIEW_TEXTS.home, { kind: 'home', label: VIEW_TEXTS.home });
  }

  /** Заметка без вариантов. */
  note(text: string): Message {
    return this.text(text, []);
  }

  /**
   * Текст выхода из Def экрана: подпись и описание с подстановками `{путь}`
   * из `data` исхода (D-UI-175); у выхода с `note: false` — `undefined`, вид
   * цели идёт без заметки (D-UI-162).
   */
  exit(view: InstanceView, exit: string, data: unknown): string | undefined {
    const def = this.def(view.screen);
    const found = Object.entries(def.exits).find(
      ([name]) => name === exit,
    )?.[1];
    if (found === undefined) {
      throw new Error(
        `ConversationReplies: у экрана ${view.screen} нет выхода ${exit}`,
      );
    }
    if (found.note === false) return undefined;
    return ConversationReplies.join([
      DefText.fill(found.label, data),
      found.description === undefined
        ? undefined
        : DefText.fill(found.description, data),
    ]);
  }

  /** Подтверждение действия: «Да» исполняет с собранным входом или живым мастером, «Нет» — обратно. */
  confirm(
    label: string,
    description: string,
    target: ConfirmTarget,
    sending: Sending = {},
  ): Message {
    const input = target.input === undefined ? {} : { input: target.input };
    const draft = target.draft === undefined ? {} : { draft: target.draft };
    const entry = (yes: boolean, text: string) =>
      this.option(text, {
        kind: 'confirm',
        screen: target.screen,
        revision: target.revision,
        action: target.action,
        yes,
        ...input,
        ...draft,
        label: text,
      });
    const { lead, sent } = sending;
    const question = ConversationReplies.join([lead, label, description, sent]);
    return this.text(question, [
      entry(true, VIEW_TEXTS.yes),
      entry(false, VIEW_TEXTS.no),
    ]);
  }

  /** Варианты последнего сообщения вида: страница раскладки и «Ещё»; ссылки занимают место как служебные кнопки. */
  private options(
    options: readonly ViewOption[],
    links: number,
    view: InstanceView,
    serial: Serial,
    page: number,
  ): MessageOption[] {
    const slice = ConversationReplies.slice(
      this.layout.of(options.length, links, false),
      options.length,
      page,
      options.map((option) => option.row),
    );
    return [
      ...options
        .slice(slice.start, slice.end)
        .map((option) =>
          this.option(
            option.label,
            this.target(view, serial, option),
            ScreenComposer.accent(option),
            option.row,
          ),
        ),
      ...this.more(slice, serial),
    ];
  }

  private target(
    view: InstanceView,
    screen: Serial,
    option: ViewOption,
  ): RefTarget {
    const { revision } = view;
    switch (option.kind) {
      case 'action':
        return {
          kind: 'action',
          screen,
          revision,
          action: option.name,
          label: option.label,
        };
      case 'local':
        return {
          kind: 'local',
          screen,
          revision,
          local: option.name,
          label: option.label,
        };
      case 'row':
        return {
          kind: 'row',
          screen,
          revision,
          action: option.name,
          input: this.rowInput(view, option.name, option.value),
          label: option.label,
        };
      case 'disabled':
        return {
          kind: 'disabled',
          screen,
          name: option.name,
          label: option.label,
        };
      case 'retry':
        return { kind: 'open', address: view.address, label: option.label };
      case 'home':
        return { kind: 'home', label: option.label };
      case 'back':
        return { kind: 'back', screen, label: option.label };
      case 'help':
        // Кнопка вида экрана home открывает карточки и позже, с любого экрана.
        return {
          kind: 'help',
          to: 'index',
          ...(view.screen === this.home ? { card: PLATFORM_CARD } : {}),
          label: option.label,
        };
      default: {
        const unknownKind: never = option;
        throw new Error(
          `ConversationReplies: неизвестный вид варианта ${(unknownKind as ViewOption).kind}`,
        );
      }
    }
  }

  /** Вход нажатия строки: единственное поле входа действия — ключ строки. */
  private rowInput(
    view: InstanceView,
    action: string,
    value: ChoiceValue,
  ): Readonly<Record<string, ChoiceValue>> {
    const field = view.actions.find((item) => item.name === action)?.fields[0];
    if (field === undefined) {
      throw new Error(
        `ConversationReplies: у действия строки ${action} экрана ${view.screen} нет поля входа`,
      );
    }
    return { [field.name]: value };
  }

  /** «Ещё» — следующая страница вариантов экрана по кругу; страница одна — кнопки нет. */
  private more(slice: PageSlice, owner: Serial): MessageOption[] {
    if (slice.next === undefined) return [];
    const label = VIEW_TEXTS.more;
    return [
      this.option(label, {
        kind: 'page',
        of: 'screen',
        owner,
        page: slice.next,
        label,
      }),
    ];
  }

  /**
   * Варианты страницы `page` раскладки; номер страницы берётся по кругу.
   * `rows` — ключи рядов вариантов: граница страницы не рвёт пару действий
   * строки (`ScreenComposer.isPairRow`) — сдвигается к началу пары; пара
   * шире страницы начинается со своей страницы и режется по ней. Прочие
   * ключи и их отсутствие границ не двигают.
   */
  static slice(
    layout: Layout,
    items: number,
    page: number,
    rows: readonly (string | undefined)[] = [],
  ): PageSlice {
    if (layout.kind === 'all' || layout.count <= 1) {
      return { start: 0, end: items, next: undefined };
    }
    const starts = ConversationReplies.starts(layout.size, items, rows);
    const count = starts.length;
    const at = ((page % count) + count) % count;
    const start = starts[at] ?? 0;
    return {
      start,
      end: starts[at + 1] ?? items,
      next: count > 1 ? (at + 1) % count : undefined,
    };
  }

  /** Начала страниц по `size`; граница посреди пары — к началу пары. */
  private static starts(
    size: number,
    items: number,
    rows: readonly (string | undefined)[],
  ): readonly number[] {
    const starts = [0];
    let start = 0;
    while (start + size < items) {
      let end = start + size;
      const key = rows[end];
      if (ConversationReplies.splits(rows, end)) {
        let back = end;
        while (back > start && rows[back - 1] === key) back -= 1;
        if (back > start) end = back;
      }
      starts.push(end);
      start = end;
    }
    return starts;
  }

  /** Граница перед вариантом `at` проходит внутри пары действий строки. */
  private static splits(
    rows: readonly (string | undefined)[],
    at: number,
  ): boolean {
    const key = rows[at];
    return ScreenComposer.isPairRow(key) && rows[at - 1] === key;
  }

  /**
   * Единственное место переноса акцента (он есть только у `action` и
   * `local`) и ключа ряда (D-UI-148): без них полей нет.
   */
  option(
    label: string,
    target: RefTarget,
    accent?: Accent,
    row?: string,
  ): MessageOption {
    const ref = this.refs.add(target);
    return {
      ref,
      label,
      ...(accent === undefined ? {} : { accent }),
      ...(row === undefined ? {} : { row }),
    };
  }

  /** Строка без стилей — в сообщение. */
  text(text: string, options: readonly MessageOption[]): Message {
    return this.message(TextBuilder.of(text), options);
  }

  /** Единственное место, где беседа строит `Message`: текст, варианты со ссылками и кнопки-ссылки. */
  private message(
    text: FormattedText,
    options: readonly MessageOption[],
    links: readonly MessageLink[] = [],
  ): Message {
    return {
      kind: 'text',
      text,
      options,
      ...(links.length === 0 ? {} : { links }),
    };
  }

  /** Части текста через пустую строку; пустые части опускаются. */
  private static join(parts: readonly (string | undefined)[]): string {
    return parts
      .filter((part) => part !== undefined && part !== '')
      .join('\n\n');
  }

  private def(screen: string): AnyScreenDef {
    const def = this.ids.findScreen(screen);
    if (def === undefined) {
      throw new Error(`ConversationReplies: экран ${screen} вне набора`);
    }
    return def;
  }
}
