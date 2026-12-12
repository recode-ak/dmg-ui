import {
  type ActionView,
  type AnyScreenDef,
  ExternalUrl,
  type InstanceView,
  type LocalView,
  type Refusal,
  UiIds,
} from 'dmg-ui';
import type {
  Accent,
  FormattedText,
  MessageLink,
  TextFragment,
} from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from './app-chat-views';
import { ChoiceList } from './choice-list';
import { MAX_VIEW_MESSAGES, VIEW_TEXTS } from './view.const';
import type {
  AnyScreenPresenter,
  ComposedMessage,
  ViewMessage,
  ViewOption,
} from './view.types';
import { ViewKit } from './view-kit';

/** Показ вида: сообщения без заметки перед видом и ключ истории. */
export type ComposedScreen = {
  readonly messages: readonly ComposedMessage[];
  /** Ключ следа в истории как его дало представление; экран без следа — нет. */
  readonly history?: string;
};

/** Подписи действий и локальных действий одного экрана по именам. */
type ScreenLabels = {
  readonly actions: ReadonlyMap<string, string>;
  readonly locals: ReadonlyMap<string, string>;
};

/**
 * Сборщик показа (D-UI-50): вид → сообщения представления без беседы,
 * ссылок на её записи и сервера. Варианты по умолчанию — доступные действия, затем
 * локальные (подписи из Def), затем отключённые — вариант `disabled` с
 * пометкой в подписи (D-UI-105), «Назад» последним при непустом пути; вид в
 * отказе — текст отказа, «Повторить», «Назад», «В начало»; шапка — первым
 * абзацем первого сообщения. Действия-ссылки вида — не варианты, а
 * кнопки-ссылки последнего сообщения с подписью из Def (D-UI-168). Вывод не
 * по правилам — дефект представления.
 * @see screen-composer.test.ts
 * @see screen-composer-links.test.ts
 */
export class ScreenComposer {
  private readonly ids: UiIds;
  private readonly labels = new Map<string, ScreenLabels>();

  constructor(
    private readonly views: AppChatViews,
    private readonly capabilities: MessengerCapabilities,
  ) {
    this.ids = new UiIds(views.set);
  }

  /** `back` — путь не пуст. Дефект представления — бросок с id экрана, без данных вида. */
  compose(view: InstanceView, back: boolean): ComposedScreen {
    if (view.status === 'refused') {
      return { messages: this.headed(view, [this.refused(view, back)]) };
    }
    const presenter = this.views.screen(view.screen);
    const lists = ScreenComposer.lists(view, presenter);
    const options = this.options(view, back, lists);
    const kit = new ViewKit(this.capabilities, options, lists);
    const output = presenter.render(view, kit);
    const rendered = 'kind' in output ? [output] : output;
    this.check(view.screen, rendered, options);
    const messages = this.withLinks(
      view,
      ScreenComposer.withChoices(rendered, lists, kit),
    );
    const shown =
      this.capabilities.links === undefined
        ? ScreenComposer.textLinks(messages)
        : messages;
    const history = presenter.history(view);
    const composed = { messages: this.headed(view, shown) };
    return history === undefined ? composed : { ...composed, history };
  }

  /** Текст отказа: у кода из `catches` — текст представления, если он есть. */
  refusal(view: InstanceView, refusal: Refusal): string {
    const own = refusal.caught
      ? this.views.screen(view.screen).caught(refusal.code)
      : undefined;
    return own ?? refusal.text;
  }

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
   * Кнопки-ссылки последнего сообщения (D-UI-168): действия-ссылки вида в
   * порядке вида, подпись — из Def, адрес — `ActionView.link`; ссылок нет —
   * сообщения как есть, ключа `links` нет.
   */
  private withLinks(
    view: InstanceView,
    messages: readonly ViewMessage[],
  ): readonly ComposedMessage[] {
    const last = messages.at(-1);
    const labels = this.labelsOf(view.screen);
    const links = view.actions.flatMap((action): readonly MessageLink[] =>
      action.link === undefined
        ? []
        : [
            {
              label: labels.actions.get(action.name) ?? action.name,
              url: action.link,
            },
          ],
    );
    if (last === undefined || links.length === 0) return messages;
    return [...messages.slice(0, -1), { ...last, links }];
  }

  /**
   * Текстовый запас канала без кнопок-ссылок (D-UI-142): ссылки последнего
   * сообщения — фрагментами `link` в конце текста, через пустую строку,
   * каждая своей строкой; ключа `links` в показе нет. Адрес, который отверг
   * `ExternalUrl`, уходит в текст только подписью: ссылка без проверки на
   * краю канала осталась бы кликабельной.
   */
  private static textLinks(
    messages: readonly ComposedMessage[],
  ): readonly ComposedMessage[] {
    const last = messages.at(-1);
    const links: readonly MessageLink[] = last?.links ?? [];
    if (last === undefined || links.length === 0) return messages;
    const tail: TextFragment[] = [];
    for (const [index, link] of links.entries()) {
      if (index > 0) tail.push({ text: '\n', styles: [] });
      tail.push(
        ExternalUrl.isSafe(link.url)
          ? { text: link.label, styles: [], link: link.url }
          : { text: link.label, styles: [] },
      );
    }
    const text = ScreenComposer.appended(
      last.text,
      { text: '\n\n', styles: [] },
      tail,
    );
    return [
      ...messages.slice(0, -1),
      { kind: 'text', text, options: last.options },
    ];
  }

  /**
   * Текст с абзацем и хвостом: абзац в конец простого фрагмента (как у
   * `TextBuilder`), иначе отдельным фрагментом.
   */
  private static appended(
    text: FormattedText,
    paragraph: TextFragment,
    tail: readonly TextFragment[],
  ): FormattedText {
    const last = text.at(-1);
    if (last === undefined) return tail;
    if (
      last.styles.length === 0 &&
      last.link === undefined &&
      last.moment === undefined
    ) {
      return [
        ...text.slice(0, -1),
        { ...last, text: last.text + paragraph.text },
        ...tail,
      ];
    }
    return [...text, paragraph, ...tail];
  }

  /** Вид в отказе: представление не вызывается, ключа истории нет. */
  private refused(view: InstanceView, back: boolean): ViewMessage {
    const text =
      view.refusal === undefined ? '' : this.refusal(view, view.refusal);
    const options: ViewOption[] = [{ kind: 'retry', label: VIEW_TEXTS.retry }];
    if (back) options.push({ kind: 'back', label: VIEW_TEXTS.back });
    options.push({ kind: 'home', label: VIEW_TEXTS.home });
    return { kind: 'text', text: TextBuilder.of(text), options };
  }

  /** Списки действий выбора вида по записи представления: строки и их показ. */
  private static lists(
    view: InstanceView,
    presenter: AnyScreenPresenter,
  ): ReadonlyMap<string, ChoiceList> {
    return new Map(
      view.actions
        .filter((action) => action.rows !== undefined)
        .map((action) => [
          action.name,
          new ChoiceList(action, presenter.choice(action.name)),
        ]),
    );
  }

  /**
   * Блоки списков номерами (D-UI-159), которых представление не поставило
   * само (`kit.choices`), — абзацем в конец текста последнего сообщения;
   * только если строки действия в его вариантах остались.
   */
  private static withChoices(
    messages: readonly ViewMessage[],
    lists: ReadonlyMap<string, ChoiceList>,
    kit: ViewKit,
  ): readonly ViewMessage[] {
    const last = messages.at(-1);
    if (last === undefined) return messages;
    const blocks = [...lists]
      .filter(
        ([name, list]) =>
          list.numbered() &&
          !kit.hasPlaced(name) &&
          last.options.some(
            (option) => option.kind === 'row' && option.name === name,
          ),
      )
      .map(([, list]) => list.lines());
    if (blocks.length === 0) return messages;
    const text = ScreenComposer.appended(
      last.text,
      { text: '\n\n', styles: [] },
      [{ text: blocks.join('\n\n'), styles: [] }],
    );
    return [...messages.slice(0, -1), { ...last, text }];
  }

  /**
   * Варианты по умолчанию: доступные действия (действие строки — вариантом
   * на каждую строку, на своём месте), доступные локальные, затем
   * отключённые (действия, затем локальные) с пометкой в подписи, «Назад»
   * при `back`. Причина в вариант не идёт; действие-ссылка — не вариант
   * (`withLinks`).
   */
  private options(
    view: InstanceView,
    back: boolean,
    lists: ReadonlyMap<string, ChoiceList>,
  ): readonly ViewOption[] {
    const labels = this.labelsOf(view.screen);
    const actionLabel = (name: string) => labels.actions.get(name) ?? name;
    const localLabel = (name: string) => labels.locals.get(name) ?? name;
    const available = (item: ActionView | LocalView) =>
      item.availability.kind === 'available';
    const disabled = (item: ActionView | LocalView) =>
      item.availability.kind === 'disabled';
    const actions = view.actions.filter((action) => action.link === undefined);
    const marked = (name: string, label: string): ViewOption => ({
      kind: 'disabled',
      name,
      label: `${VIEW_TEXTS.disabledMark} ${label}`,
    });
    return [
      ...actions.filter(available).flatMap((action): readonly ViewOption[] =>
        action.rows === undefined
          ? [
              {
                kind: 'action',
                name: action.name,
                label: actionLabel(action.name),
              },
            ]
          : (lists.get(action.name)?.options() ?? []),
      ),
      ...view.locals.filter(available).map(
        (local): ViewOption => ({
          kind: 'local',
          name: local.name,
          label: localLabel(local.name),
        }),
      ),
      ...actions
        .filter(disabled)
        .map((action) => marked(action.name, actionLabel(action.name))),
      ...view.locals
        .filter(disabled)
        .map((local) => marked(local.name, localLabel(local.name))),
      ...(back ? [{ kind: 'back', label: VIEW_TEXTS.back } as const] : []),
    ];
  }

  /** Проверка вывода: число сообщений, варианты только у последнего и только из вариантов по умолчанию. */
  private check(
    screen: string,
    messages: readonly ViewMessage[],
    defaults: readonly ViewOption[],
  ): void {
    const defect = (reason: string): never => {
      throw new Error(
        `ScreenComposer: представление экрана ${screen} — ${reason}`,
      );
    };
    if (messages.length === 0) defect('пустой вывод');
    if (messages.length > MAX_VIEW_MESSAGES) {
      defect(`сообщений больше ${MAX_VIEW_MESSAGES}`);
    }
    if (messages.slice(0, -1).some((message) => message.options.length > 0)) {
      defect('варианты не у последнего сообщения');
    }
    const allowed = new Set(defaults.map(ScreenComposer.key));
    const used = new Set<string>();
    for (const option of messages.at(-1)?.options ?? []) {
      const key = ScreenComposer.key(option);
      if (!allowed.has(key)) defect('вариант не из вариантов по умолчанию');
      if (used.has(key)) defect('повтор варианта');
      if (option.label === '') defect('пустая подпись варианта');
      used.add(key);
    }
  }

  /** Имя цели варианта — для сверки и отпечатка; у «Назад», «Повторить», «В начало» имени нет. */
  static target(option: ViewOption): string | undefined {
    switch (option.kind) {
      case 'action':
      case 'local':
      case 'row':
      case 'disabled':
        return option.name;
      case 'back':
      case 'retry':
      case 'home':
        return undefined;
      default: {
        const unknownKind: never = option;
        throw new Error(
          `ScreenComposer: неизвестный вид варианта ${(unknownKind as ViewOption).kind}`,
        );
      }
    }
  }

  /** Ключ ряда варианта (D-UI-148): у любого вида, включая строку списка (`row`). */
  static row(option: ViewOption): string | undefined {
    return option.row;
  }

  /** Акцент варианта (D-UI-66): есть только у `action` и `local`, у остальных видов (и у `disabled`) — `undefined`. */
  static accent(option: ViewOption): Accent | undefined {
    return option.kind === 'action' || option.kind === 'local'
      ? option.accent
      : undefined;
  }

  /**
   * Сверка варианта: вид и имя цели (`disabled:<имя>`), у строки — ещё и
   * значение (`row:<имя>:<значение>`); подпись не входит.
   */
  private static key(option: ViewOption): string {
    if (option.kind === 'row') {
      return `row:${option.name}:${JSON.stringify(option.value)}`;
    }
    const target = ScreenComposer.target(option);
    return target === undefined ? option.kind : `${option.kind}:${target}`;
  }

  /** Шапка заместителя и «только чтение» — первым абзацем первого сообщения. */
  private headed(
    view: InstanceView,
    messages: readonly ComposedMessage[],
  ): readonly ComposedMessage[] {
    const header = this.header(view);
    if (header === undefined) return messages;
    return messages.map((message, i) =>
      i === 0
        ? { ...message, text: ScreenComposer.lead(header, message.text) }
        : message,
    );
  }

  private header(view: InstanceView): string | undefined {
    const { delegate, readOnly } = view.context;
    if (!delegate && !readOnly) return undefined;
    const marks = [
      delegate ? VIEW_TEXTS.delegate : undefined,
      readOnly ? VIEW_TEXTS.readOnly : undefined,
    ].filter((mark) => mark !== undefined);
    return `(${marks.join(', ')})`;
  }

  /** Подписи действий и локальных действий — из Def экрана (`UiIds.findScreen`). */
  private labelsOf(screen: string): ScreenLabels {
    const cached = this.labels.get(screen);
    if (cached !== undefined) return cached;
    const def = this.def(screen);
    const labels: ScreenLabels = {
      actions: new Map(
        Object.entries(def.actions).map(([name, spec]) => [name, spec.label]),
      ),
      locals: new Map(
        Object.entries(def.locals).map(([name, spec]) => [name, spec.label]),
      ),
    };
    this.labels.set(screen, labels);
    return labels;
  }

  private def(screen: string): AnyScreenDef {
    const def = this.ids.findScreen(screen);
    if (def === undefined) {
      throw new Error(`ScreenComposer: экран ${screen} вне набора`);
    }
    return def;
  }
}
