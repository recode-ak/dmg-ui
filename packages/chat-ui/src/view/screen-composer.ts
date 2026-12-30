import {
  type ActionView,
  type AnyScreenDef,
  type HelpSheet,
  type InstanceView,
  type LocalView,
  type Refusal,
  type RowGroup,
  rowGroups,
  UiIds,
} from 'dmg-ui';
import { TextLength } from '../limit/text-length';
import { LinkText } from '../message/link-text';
import type {
  Accent,
  FormattedText,
  MessageLink,
} from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import { TextTail } from '../message/text-tail';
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

/** Начало ключа ряда пары действий строки (`ScreenComposer.pairRow`). */
const PAIR_ROW_MARK = 'pair:';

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
 * пометкой в подписи (D-UI-105), «Назад» последним при непустом пути, если
 * нет доступного действия вместо «Назад» (`backAction`); вид в отказе — текст отказа, «Повторить», «Назад», «В начало»; шапка — над
 * показом (`over`). Несколько действий строки одного списка — пара
 * у строки с ключом ряда строки (`pairRow`). Действия-ссылки вида — не варианты, а
 * кнопки-ссылки последнего сообщения с подписью из Def (D-UI-168). Вывод не
 * по правилам — дефект представления.
 * @see screen-composer.test.ts
 * @see screen-composer-links.test.ts
 * @see screen-composer-pairs.test.ts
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
    const groups = rowGroups(
      view,
      this.views.set.actionsOf(this.def(view.screen)),
    );
    const options = this.options(view, back, lists, groups);
    const kit = new ViewKit(this.capabilities, options, lists);
    const output = presenter.render(view, kit);
    const rendered = ScreenComposer.own('kind' in output ? [output] : output);
    this.check(view.screen, rendered, options);
    const messages = this.withLinks(
      view,
      ScreenComposer.withChoices(rendered, lists, kit, groups),
    );
    const shown =
      this.capabilities.links === undefined
        ? ScreenComposer.textLinks(messages)
        : messages;
    const history = presenter.history(view);
    const composed = { messages: this.headed(view, shown) };
    return history === undefined ? composed : { ...composed, history };
  }

  /**
   * Доступное действие вместо «Назад» вида (`back: true` в Def экрана) —
   * имя; нет признака, действие скрыто, отключено или вид в отказе (действий
   * нет) — `undefined`.
   */
  backAction(view: InstanceView): string | undefined {
    const def = this.def(view.screen);
    return view.actions.find(
      (action) =>
        action.availability.kind === 'available' &&
        Object.hasOwn(def.actions, action.name) &&
        def.actions[action.name]?.back === true,
    )?.name;
  }

  /**
   * Доступное действие конца разговора вида (`talk.end` в Def экрана) — имя;
   * экран без `talk`, действие скрыто, отключено или вид в отказе —
   * `undefined`.
   */
  endAction(view: InstanceView): string | undefined {
    const end = this.def(view.screen).talk?.end;
    return view.actions.find(
      (action) =>
        action.name === end && action.availability.kind === 'available',
    )?.name;
  }

  /**
   * Лист справки живого экрана: у разговора с доступным концом последним
   * пунктом действий — команда прерывания с подписью конца. Нет слов команд у
   * мессенджера или живой мастер (`wizard`: команда прервёт ввод) — лист как
   * есть.
   */
  talkHelp(sheet: HelpSheet, view: InstanceView, wizard: boolean): HelpSheet {
    const command = this.capabilities.commands?.cancel;
    const end = this.endAction(view);
    if (wizard || command === undefined || end === undefined) return sheet;
    const hint = this.labelsOf(view.screen).actions.get(end) ?? end;
    const item = { name: 'cancel', label: command, hint };
    return { ...sheet, items: [...sheet.items, item] };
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
   * Слова слоя `head` над показом (D-UI-269): первым абзацем первого
   * сообщения, а не помещаются в его предел — отдельным сообщением перед ним,
   * чтобы страж не обрезал конец текста представления. Предел —
   * `textWithOptions` у единственного сообщения с кнопками или ссылками,
   * иначе `text`. Слов или сообщений нет — тот же список.
   */
  static over(
    head: string | undefined,
    messages: readonly ComposedMessage[],
    capabilities: MessengerCapabilities,
  ): readonly ComposedMessage[] {
    const [first, ...rest] = messages;
    if (head === undefined || head === '' || first === undefined) {
      return messages;
    }
    const buttons =
      rest.length === 0 &&
      first.options.length + (first.links?.length ?? 0) > 0;
    const { max, unit } = capabilities[buttons ? 'textWithOptions' : 'text'];
    const text = ScreenComposer.lead(head, first.text);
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

  /**
   * Вывод представления — только поля `ViewMessage` (D-UI-168): посторонний
   * ключ (свои `links` в обход Def) в показ не проходит — разворот дальше
   * несёт сообщение целиком.
   */
  private static own(messages: readonly ViewMessage[]): readonly ViewMessage[] {
    return messages.map(({ kind, text, options }) => ({ kind, text, options }));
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
   * сообщения уходят в его текст (`LinkText.message`, как у уведомления);
   * ключа `links` в показе нет.
   */
  private static textLinks(
    messages: readonly ComposedMessage[],
  ): readonly ComposedMessage[] {
    const last = messages.at(-1);
    if (last === undefined) return messages;
    return [...messages.slice(0, -1), LinkText.message(last)];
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
   * только если строки действия в его вариантах остались. У списка с
   * несколькими действиями строки блок один — по первому действию номерами:
   * отметка — его, текст строк — первого действия группы (`ChoiceList.lines`);
   * поставило представление блок любого из них — сборщик не дописывает.
   */
  private static withChoices(
    messages: readonly ViewMessage[],
    lists: ReadonlyMap<string, ChoiceList>,
    kit: ViewKit,
    groups: readonly RowGroup[],
  ): readonly ViewMessage[] {
    const last = messages.at(-1);
    if (last === undefined) return messages;
    const listOf = new Map(
      groups.flatMap((group) =>
        group.actions.map((name) => [name, group.list] as const),
      ),
    );
    const listKey = (name: string) => listOf.get(name) ?? name;
    const firstOf = new Map(
      groups.flatMap((group) => {
        const first = lists.get(group.actions[0] ?? '');
        return first === undefined ? [] : [[group.list, first] as const];
      }),
    );
    const shown = new Set(
      [...lists.keys()].filter((name) => kit.hasPlaced(name)).map(listKey),
    );
    const blocks: string[] = [];
    for (const [name, list] of lists) {
      const key = listKey(name);
      if (
        !list.numbered() ||
        shown.has(key) ||
        !last.options.some(
          (option) => option.kind === 'row' && option.name === name,
        )
      ) {
        continue;
      }
      shown.add(key);
      blocks.push(list.lines(firstOf.get(key)));
    }
    if (blocks.length === 0) return messages;
    const text = TextTail.paragraph(last.text, [
      { text: blocks.join('\n\n'), styles: [] },
    ]);
    return [...messages.slice(0, -1), { ...last, text }];
  }

  /**
   * Варианты по умолчанию: доступные действия (действие строки — вариантом
   * на каждую строку, на своём месте), доступные локальные, затем
   * отключённые (действия, затем локальные) с пометкой в подписи, «Назад»
   * при `back`, если нет доступного действия вместо «Назад» (`backAction`). Несколько доступных действий строки одного списка — пара
   * (`rowGroups`): у строки варианты всех их подряд, в порядке Def, с ключом
   * ряда строки (`pairRow`), на месте первого из них. Причина в вариант не
   * идёт; действие-ссылка — не вариант (`withLinks`).
   */
  private options(
    view: InstanceView,
    back: boolean,
    lists: ReadonlyMap<string, ChoiceList>,
    groups: readonly RowGroup[],
  ): readonly ViewOption[] {
    const labels = this.labelsOf(view.screen);
    const actionLabel = (name: string) => labels.actions.get(name) ?? name;
    const localLabel = (name: string) => labels.locals.get(name) ?? name;
    const available = (item: ActionView | LocalView) =>
      item.availability.kind === 'available';
    const disabled = (item: ActionView | LocalView) =>
      item.availability.kind === 'disabled';
    const actions = view.actions.filter((action) => action.link === undefined);
    const pairs = ScreenComposer.pairs(groups);
    const marked = (name: string, label: string): ViewOption => ({
      kind: 'disabled',
      name,
      label: `${VIEW_TEXTS.disabledMark} ${label}`,
    });
    const rowOptions = (action: ActionView): readonly ViewOption[] => {
      const group = pairs.get(action.name);
      if (group === undefined) return lists.get(action.name)?.options() ?? [];
      if (group.rows[0]?.[0]?.action !== action.name) return [];
      return group.rows.flatMap((cells, index) => {
        const row = ScreenComposer.pairRow(group.list, index + 1);
        return cells.flatMap(
          (cell) =>
            lists
              .get(cell.action)
              ?.paired(cell, index, row, actionLabel(cell.action)) ?? [],
        );
      });
    };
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
          : rowOptions(action),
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
      ...(back && this.backAction(view) === undefined
        ? [{ kind: 'back', label: VIEW_TEXTS.back } as const]
        : []),
    ];
  }

  /**
   * Пары: группы, где строки несут ячейки двух и больше доступных действий,
   * по имени каждого из них; одиночное действие строки в карту не входит.
   */
  private static pairs(
    groups: readonly RowGroup[],
  ): ReadonlyMap<string, RowGroup> {
    return new Map(
      groups.flatMap((group) => {
        const cells = group.rows[0] ?? [];
        return cells.length < 2
          ? []
          : cells.map((cell) => [cell.action, group] as const);
      }),
    );
  }

  /**
   * Ключ ряда строки `number` (с единицы) пары действий списка `list`:
   * непрозрачный, отличимый от ключей номеров (`<действие>#<ряд>`) и
   * представления; ряд представления (`ViewRows.join`) его переписывает.
   */
  static pairRow(list: string, number: number): string {
    return `${PAIR_ROW_MARK}${list}#${number}`;
  }

  /** Ключ ряда — ключ пары действий строки (`pairRow`). */
  static isPairRow(row: string | undefined): boolean {
    return row?.startsWith(PAIR_ROW_MARK) === true;
  }

  /**
   * Проверка вывода: число сообщений, варианты только у последнего и только
   * из вариантов по умолчанию — кроме кнопки справки: её представление
   * ставит само (D-UI-196): справка доступна на любом экране.
   */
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
    const allowed = new Set([...defaults.map(ScreenComposer.key), 'help']);
    const used = new Set<string>();
    for (const option of messages.at(-1)?.options ?? []) {
      const key = ScreenComposer.key(option);
      if (!allowed.has(key)) defect('вариант не из вариантов по умолчанию');
      if (used.has(key)) defect('повтор варианта');
      if (option.label === '') defect('пустая подпись варианта');
      used.add(key);
    }
  }

  /** Имя цели варианта — для сверки и отпечатка; у «Назад», «Повторить», «В начало» и справки имени нет. */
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
      case 'help':
        return undefined;
      default: {
        const unknownKind: never = option;
        throw new Error(
          `ScreenComposer: неизвестный вид варианта ${(unknownKind as ViewOption).kind}`,
        );
      }
    }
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

  /** Шапка заместителя и «только чтение» — над показом (`over`). */
  private headed(
    view: InstanceView,
    messages: readonly ComposedMessage[],
  ): readonly ComposedMessage[] {
    return ScreenComposer.over(this.header(view), messages, this.capabilities);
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

  /**
   * Подписи действий и локальных действий — из Def экрана
   * (`UiIds.findScreen`); действия — в наборе: свои и варианты вкладов мест
   * с подписью варианта (`UiSetDef.actionsOf`).
   */
  private labelsOf(screen: string): ScreenLabels {
    const cached = this.labels.get(screen);
    if (cached !== undefined) return cached;
    const def = this.def(screen);
    const labels: ScreenLabels = {
      actions: new Map(
        Object.entries(this.views.set.actionsOf(def)).map(([name, spec]) => [
          name,
          spec.label,
        ]),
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
