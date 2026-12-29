import {
  type Choice,
  FieldDate,
  FieldInput,
  FORM_TEXTS,
  type FormField,
  type Place,
} from 'dmg-ui';
import { Graphemes } from '../limit/graphemes';
import type { LengthUnit } from '../limit/limit.types';
import { TextLength } from '../limit/text-length';
import type { Accent, Message, MessageOption } from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { VIEW_TEXTS } from '../view/view.const';
import type { Wizard } from '../wizard/wizard';
import {
  MEMO_SAMPLES,
  NAV_ROW,
  STRIP_ELLIPSIS,
  STRIP_ICONS,
  STRIP_WIDTH,
  WIZARD_ROWS,
  WIZARD_TEXTS,
} from '../wizard/wizard.const';
import type { WizardAct, WizardCursor } from '../wizard/wizard.types';
import { WizardGate } from '../wizard/wizard-gate';
import { WizardRoute } from '../wizard/wizard-route';
import { WizardStrip } from '../wizard/wizard-strip';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { Layout, RefIssuer } from './conversation.types';
import { ConversationReplies } from './conversation-replies';
import { OptionLayout } from './option-layout';

/** Кнопка мастера: подпись, подпись отключённой (причина — на нажатии) и акцент. */
type NavButton = {
  readonly act: WizardAct;
  readonly label: string;
  readonly blocked?: string;
  readonly accent?: Accent;
};

/**
 * Строка текста мастера: простая, жирная целиком (`bold`) или
 * «**Подпись:** значение» — подпись жирным, значение как есть, а при `code` —
 * строчным кодом (мессенджер копирует его по нажатию, D-UI-146).
 */
type Line =
  | string
  | { readonly bold: string }
  | { readonly label: string; readonly value: string; readonly code?: true };

/** Навигация шага после лесенки и раскладка вариантов под тот же лимит. */
type Fitted = {
  readonly nav: readonly NavButton[];
  readonly layout: Layout;
};

/** Порядок навигации на экране: «Очистить» перед «Отменой». */
const ORDER: readonly WizardAct[] = [
  'prev',
  'next',
  'send',
  'clear',
  'cancel',
  'format',
];

/** Пределы обрезки значения: в шаге и в строке итога. */
const STEP_VALUE_LIMIT = 120;
const SUMMARY_VALUE_LIMIT = 80;
/** Предел строки замечания: валибот повторяет в нём ввод целиком. */
const ISSUE_LIMIT = 120;
/** Подписей в «Выбрано: …», когда предел набора не задан. */
const CHOSEN_LABELS = 3;
/** Акцент подтверждения отмены. */
const DANGER: Accent = 'danger';

/**
 * Сообщения мастера: шаг поля, итог, подтверждение отмены и продолжение
 * отложенного ввода. Текст собирается из данных формы (значение, замечание,
 * подсказка, пределы — ядро) и констант канала; ссылки на кнопки —
 * у выдавателя `RefIssuer`. Полоса шагов — `WizardStrip`; кнопки
 * укладываются лесенкой: навигация убывает с конца, варианты сверх лимита
 * идут номерами в тексте.
 * @see wizard-replies.test.ts
 */
export class WizardReplies {
  private readonly layout: OptionLayout;

  constructor(
    private readonly replies: RefIssuer,
    private readonly capabilities: MessengerCapabilities,
    /** Кнопок навигации в ряду; по умолчанию `NAV_ROW`, тест подменяет. */
    private readonly navRow: number = NAV_ROW,
  ) {
    if (!Number.isInteger(navRow) || navRow < 1) {
      throw new Error(
        'WizardReplies: кнопок навигации в ряду — целое больше нуля',
      );
    }
    this.layout = new OptionLayout(capabilities.options.max);
  }

  /** Сообщение шага или итога живого мастера; `note` — приписка после полосы. */
  step(wizard: Wizard, place: Place, note?: string): Message {
    const cursor = wizard.cursor();
    if (cursor.kind === 'summary') return this.summary(wizard, place, note);
    const field = wizard.form().field(cursor.name);
    if (wizard.form().route().total === 1) {
      return this.single(wizard, field, place, note);
    }
    return this.wide(wizard, field, place, note);
  }

  /**
   * Сообщение перед вопросом поля с оформлением: прежний текст блоком кода со
   * знаками, чтобы скопировать и прислать обратно (D-UI-231). Нет поля, метки
   * или значения, и значение длиннее сообщения — `undefined`: обрезанный
   * текст основой не служит.
   */
  prior(wizard: Wizard): Message | undefined {
    const cursor = wizard.cursor();
    if (cursor.kind !== 'field') return undefined;
    const value = WizardReplies.priorText(wizard.form().field(cursor.name));
    if (value === undefined || !this.sendable(value)) return undefined;
    const text = new TextBuilder().codeBlock(value).build();
    return { kind: 'text', text, options: [] };
  }

  /** Памятка «Как оформить»: знаки строчным кодом — и как их увидят люди. */
  memo(): Message {
    const text = new TextBuilder()
      .bold(WIZARD_TEXTS.memoTitle)
      .paragraph()
      .text(WIZARD_TEXTS.memoLead);
    for (const sample of MEMO_SAMPLES) {
      text.line().code(sample).text(' — ').marked(sample);
    }
    text.paragraph().text(WIZARD_TEXTS.memoEdit);
    return { kind: 'text', text: text.build(), options: [] };
  }

  /** Что сказано в вопросе о прежнем тексте; прежнего текста нет — `undefined`. */
  private priorLine(field: FormField): string | undefined {
    const value = WizardReplies.priorText(field);
    if (value === undefined) return undefined;
    return this.sendable(value)
      ? WIZARD_TEXTS.markedAbove
      : WIZARD_TEXTS.markedLong;
  }

  /** Прежний текст поля с оформлением: непустая строка значения. */
  private static priorText(field: FormField): string | undefined {
    const { marked, value } = field;
    return marked === true && typeof value === 'string' && value.trim() !== ''
      ? value
      : undefined;
  }

  /** Текст влезает в одно сообщение без кнопок. */
  private sendable(value: string): boolean {
    const { max, unit } = this.capabilities.text;
    return new TextLength(unit).ofString(value) <= max;
  }

  /**
   * Подтверждение отмены: «Отменить» с опасным акцентом и «Продолжить ввод».
   * `doubted` — отправленное могло записаться: закрытие ввода его не отменит.
   */
  cancelConfirm(wizard: Wizard, doubted = false): Message {
    const at = WizardReplies.at(wizard);
    return this.message(
      doubted ? WIZARD_TEXTS.closeConfirm : WIZARD_TEXTS.cancelConfirm,
      this.withRows(wizard, at, [
        {
          act: 'cancelYes',
          label: doubted ? WIZARD_TEXTS.closeYes : WIZARD_TEXTS.cancelYes,
          accent: DANGER,
        },
        { act: 'cancelNo', label: WIZARD_TEXTS.resume },
      ]),
    );
  }

  /** Отложенный ввод той же цели: «Продолжить ввод» или «Начать заново». */
  unfinished(wizard: Wizard, label: string): Message {
    const { filled, total } = wizard.progress();
    const at = WizardReplies.at(wizard);
    return this.message(
      WIZARD_TEXTS.unfinished(label, filled, total),
      this.withRows(wizard, at, [
        { act: 'resume', label: WIZARD_TEXTS.resume },
        { act: 'restart', label: WIZARD_TEXTS.restart },
      ]),
    );
  }

  /**
   * Шаг поля, когда видимых полей больше одного: полоса, шаг, значение и
   * подсказки. При правке (D-UI-149) поле человеку знакомо: «Подсказки»,
   * «Примера» и «Пределов» нет, «Сейчас» есть всегда — пустое «не задано»;
   * «Формат» даты, «Можно несколько» набора и подсказка секрета остаются.
   */
  private wide(
    wizard: Wizard,
    field: FormField,
    place: Place,
    note?: string,
  ): Message {
    const form = wizard.form();
    const editing = form.isEditing();
    const at = WizardReplies.at(wizard);
    const limits = new FieldInput(field).limitsText();
    const value =
      field.kind === 'choice' || field.kind === 'choices'
        ? undefined
        : form.valueText(field.name, place);
    const current =
      editing &&
      field.kind !== 'choice' &&
      field.kind !== 'choices' &&
      (value === undefined || value === '')
        ? WIZARD_TEXTS.unset
        : value;
    const prior = this.priorLine(field);
    const fitted = this.ladder(
      field.choices?.length ?? 0,
      this.fieldNav(wizard, field),
    );
    const slice = ConversationReplies.slice(
      fitted.layout,
      field.choices?.length ?? 0,
      wizard.shownPage(),
    );
    const choices = (field.choices ?? []).slice(slice.start, slice.end);
    const lines: readonly (Line | undefined)[] = [
      note,
      this.issue(wizard, field),
      WizardReplies.stepText(wizard, field),
      prior ??
        WizardReplies.copyable(
          field,
          WizardReplies.labeled(
            WIZARD_TEXTS.current,
            current === undefined
              ? undefined
              : this.clip(
                  WizardReplies.oneLine(current),
                  STEP_VALUE_LIMIT,
                  'grapheme',
                ),
          ),
        ),
      editing
        ? undefined
        : WizardReplies.labeled(WIZARD_TEXTS.hint, field.hint),
      WizardReplies.format(field, place),
      editing
        ? undefined
        : WizardReplies.copyable(
            field,
            WizardReplies.labeled(
              CONVERSATION_TEXTS.example,
              field.example === undefined ? undefined : String(field.example),
            ),
          ),
      WizardReplies.chosenText(field),
      editing && field.kind !== 'choices'
        ? undefined
        : WizardReplies.limits(field, limits),
      field.secret === true ? FORM_TEXTS.secretHint : undefined,
      ...WizardReplies.numbers(fitted.layout, slice.start, choices),
      WizardReplies.numbersHint(fitted.layout, field),
    ];
    const options = [
      ...(fitted.layout.kind === 'numbers'
        ? []
        : choices.map((choice) => this.choice(wizard, field, choice))),
      ...this.more(wizard, slice.next),
      ...this.navButtons(wizard, at, fitted.nav),
    ];
    return this.headed(this.strip(wizard), lines, options);
  }

  /**
   * Шаг единственного видимого поля (М=1): прежний вопрос поля, без полосы и
   * итога. «След.» — только где её можно нажать (D-UI-160): у набора всегда
   * (подтверждает отмеченное; пустой — отключена с причиной), у прочих —
   * когда ворота пропускают: необязательное пустым, значение из кода экрана.
   * Иначе ответ уходит вводом или нажатием варианта.
   */
  private single(
    wizard: Wizard,
    field: FormField,
    place: Place,
    note?: string,
  ): Message {
    const at = WizardReplies.at(wizard);
    const gate = new WizardGate(wizard.form());
    const items = field.choices?.length ?? 0;
    const blocked = gate.next(field.name);
    const nav: readonly NavButton[] = [
      ...(field.kind === 'choices' || blocked === undefined
        ? [
            {
              act: 'next' as const,
              label: WizardReplies.nextLabel(field, blocked),
              blocked,
            },
          ]
        : []),
      { act: 'cancel', label: WIZARD_TEXTS.cancel },
      ...(blocked === undefined ? WizardReplies.clearNav(gate, field) : []),
      ...WizardReplies.formatNav(field),
    ];
    const fitted = this.ladder(items, nav);
    const slice = ConversationReplies.slice(
      fitted.layout,
      items,
      wizard.shownPage(),
    );
    const choices = (field.choices ?? []).slice(slice.start, slice.end);
    const ask = ConversationReplies.field(
      field,
      this.issue(wizard, field) ?? note,
      this.priorLine(field) ??
        // Ворота закрыты — значения, которое уйдёт, нет; отмеченное набора
        // названо и тогда.
        (blocked !== undefined && field.kind !== 'choices'
          ? undefined
          : this.currentLine(wizard, field, place, fitted.layout)),
    );
    const lines = [
      ask,
      ...WizardReplies.numbers(fitted.layout, slice.start, choices),
      WizardReplies.numbersHint(fitted.layout, field),
    ].filter((line): line is string => line !== undefined && line !== '');
    const text =
      fitted.layout.kind === 'numbers' ? lines.join('\n\n') : lines.join('\n');
    const options = [
      ...(fitted.layout.kind === 'numbers'
        ? []
        : choices.map((choice) => this.choice(wizard, field, choice))),
      ...this.more(wizard, slice.next),
      ...this.navButtons(wizard, at, fitted.nav),
    ];
    return this.message(text, options);
  }

  /**
   * Что лежит в единственном поле: у него нет итога, и без этой строки
   * значение, которое уйдёт, человек не видит. Варианты все кнопками — они и
   * отмечают выбранное; пустое, которого никто не задавал, не называется.
   */
  private currentLine(
    wizard: Wizard,
    field: FormField,
    place: Place,
    layout: Layout,
  ): string | undefined {
    if (field.choices !== undefined && layout.kind === 'all') return undefined;
    const chosen = WizardReplies.chosenText(field);
    if (chosen !== undefined) return `${chosen.label}: ${chosen.value}`;
    const value = WizardReplies.lying(wizard, field, place);
    if (value === undefined) return undefined;
    return `${WIZARD_TEXTS.current}: ${this.stepValue(value)}`;
  }

  /**
   * Что лежит в поле, словами; пустое и одни пробелы — `undefined`. Одно
   * правило для шага и для вопроса подтверждения.
   */
  private static lying(
    wizard: Wizard,
    field: FormField,
    place: Place,
  ): string | undefined {
    if (WizardGate.blank(field) && field.assigned !== true) return undefined;
    const value = wizard.form().valueText(field.name, place) ?? '';
    return value.trim() === '' ? undefined : value;
  }

  /**
   * Строка «Подпись: значение» того, что уйдёт, — для вопроса подтверждения.
   * Только у единственного поля: у нескольких всё показал итог.
   */
  sent(wizard: Wizard, place: Place): string | undefined {
    const form = wizard.form();
    if (form.route().total !== 1) return undefined;
    const field = form.fields().find((item) => item.visible);
    if (field === undefined) return undefined;
    const value =
      WizardReplies.lying(wizard, field, place) ??
      (WizardGate.blank(field) ? field.skip : undefined) ??
      FORM_TEXTS.empty;
    return `${field.label}: ${this.stepValue(value)}`;
  }

  /** Значение одной строкой в пределе шага. */
  private stepValue(value: string): string {
    return this.clip(
      WizardReplies.oneLine(value),
      STEP_VALUE_LIMIT,
      'grapheme',
    );
  }

  /** Итог: полоса, «Итог», замечания формы и строки «Подпись: значение». */
  private summary(wizard: Wizard, place: Place, note?: string): Message {
    const form = wizard.form();
    const at = WizardReplies.at(wizard);
    const gate = new WizardGate(form);
    const nav: readonly NavButton[] = [
      { act: 'prev', label: WIZARD_TEXTS.prev },
      {
        act: 'send',
        label: WIZARD_TEXTS.send,
        blocked: gate.send(),
      },
      { act: 'cancel', label: WIZARD_TEXTS.cancel },
    ];
    const fitted = this.ladder(0, nav);
    const lines: readonly (Line | undefined)[] = [
      { bold: WIZARD_TEXTS.summary },
      note,
      ...form.notes().map((text) => this.clip(text, ISSUE_LIMIT, 'grapheme')),
      ...form.summary(place).map((row) => {
        const value = form.valueText(row.name, place) ?? FORM_TEXTS.empty;
        const shown = this.clip(
          WizardReplies.oneLine(value),
          SUMMARY_VALUE_LIMIT,
          'grapheme',
        );
        return {
          label: `${row.changed ? `${STRIP_ICONS.changed} ` : ''}${row.label}`,
          value: shown,
        };
      }),
    ];
    return this.headed(
      this.strip(wizard),
      lines,
      this.navButtons(wizard, at, fitted.nav),
    );
  }

  /** Кнопки шага поля: «Пред.», «След.», «Очистить» (при значении) и «Отмена». */
  private fieldNav(wizard: Wizard, field: FormField): readonly NavButton[] {
    const form = wizard.form();
    const gate = new WizardGate(form);
    const before = new WizardRoute(form).before(field.name);
    const blocked = gate.next(field.name);
    return [
      {
        act: 'prev',
        label: WIZARD_TEXTS.prev,
        blocked: before === undefined ? WIZARD_TEXTS.first : undefined,
      },
      {
        act: 'next',
        label: WizardReplies.nextLabel(field, blocked),
        blocked,
      },
      { act: 'cancel', label: WIZARD_TEXTS.cancel },
      ...WizardReplies.clearNav(gate, field),
      ...WizardReplies.formatNav(field),
    ];
  }

  /** «Очистить» — где полю есть что снять или есть причина, почему нельзя. */
  private static clearNav(
    gate: WizardGate,
    field: FormField,
  ): readonly NavButton[] {
    return gate.clearShown(field.name)
      ? [
          {
            act: 'clear',
            label: WIZARD_TEXTS.clear,
            blocked: gate.clearBlock(field.name),
          },
        ]
      : [];
  }

  /** «Как оформить» — у поля с оформлением, последней: лесенка снимает её первой. */
  private static formatNav(field: FormField): readonly NavButton[] {
    return field.marked === true
      ? [{ act: 'format', label: WIZARD_TEXTS.format }]
      : [];
  }

  /**
   * Лесенка кнопок: для `k` от числа навигации вниз до двух берётся
   * первое `k`, где кнопок не больше лимита и варианты остаются кнопками;
   * номера в тексте — только когда кнопками их не уложить. Навигация убывает
   * с конца: «Очистить», затем «Отмена».
   */
  private ladder(items: number, nav: readonly NavButton[]): Fitted {
    const { max } = this.capabilities.options;
    let numbered: Fitted | undefined;
    for (let k = nav.length; k >= 2; k -= 1) {
      const layout = this.layout.of(items, k, true);
      if (WizardReplies.buttons(items, layout, k) > max) continue;
      const fitted: Fitted = { nav: nav.slice(0, k), layout };
      if (items < 2 || layout.kind !== 'numbers') return fitted;
      numbered ??= fitted;
    }
    return (
      numbered ?? {
        nav: nav.slice(0, 2),
        layout: this.layout.of(items, 2, true),
      }
    );
  }

  /** Кнопок в сообщении: варианты, «Ещё» и навигация. */
  private static buttons(items: number, layout: Layout, nav: number): number {
    switch (layout.kind) {
      case 'all':
        return items + nav;
      case 'pages':
        return Math.min(layout.size, items) + nav + 1;
      case 'numbers':
        return nav + (layout.count > 1 ? 1 : 0);
      default: {
        const unknownKind: never = layout;
        throw new Error(
          `WizardReplies: неизвестная раскладка ${String(unknownKind)}`,
        );
      }
    }
  }

  /**
   * Вариант поля кнопкой: выбранный — с «✅», недоступный при набранном
   * пределе — с «🚫» (причина — на нажатии, D-UI-105). Запас под значок
   * постоянный — самый широкий из значков поля в единице подписи (у
   * одиночного выбора — «✅ »): подпись не меняется при выборе. Подпись
   * вместе с «…» не длиннее предела минус запас — иначе страж отверг бы кнопку.
   */
  private choice(
    wizard: Wizard,
    field: FormField,
    choice: Choice,
  ): MessageOption {
    const { label } = this.capabilities.options;
    const chosen = WizardReplies.chosen(field, choice);
    const blocked =
      !chosen &&
      new WizardGate(wizard.form()).choose(field.name, choice.value) !==
        undefined;
    const mark = chosen
      ? `${STRIP_ICONS.filled} `
      : blocked
        ? `${VIEW_TEXTS.disabledMark} `
        : '';
    const measure = new TextLength(label.unit);
    const markWidth = Math.max(
      measure.ofString(`${STRIP_ICONS.filled} `),
      field.kind === 'choices'
        ? measure.ofString(`${VIEW_TEXTS.disabledMark} `)
        : 0,
    );
    const text = this.clip(
      choice.label,
      label.max - markWidth - measure.ofString(STRIP_ELLIPSIS),
      label.unit,
    );
    const shown = `${mark}${text}`;
    const option = this.replies.option(shown, {
      kind: 'choice',
      draft: wizard.serial(),
      field: field.name,
      value: choice.value,
      label: shown,
    });
    return field.kind === 'choice' && field.layout === 'row'
      ? { ...option, row: WIZARD_ROWS.choices }
      : option;
  }

  /** «Ещё» — следующая страница вариантов поля по кругу. */
  private more(wizard: Wizard, next: number | undefined): MessageOption[] {
    if (next === undefined) return [];
    const label = VIEW_TEXTS.more;
    return [
      this.replies.option(label, {
        kind: 'page',
        of: 'field',
        owner: wizard.serial(),
        page: next,
        label,
      }),
    ];
  }

  /**
   * Кнопки навигации со ссылками; отключённая — та же ссылка с пометкой.
   * Порядок показа — «Пред.», «След.», «Очистить», «Отмена»: лесенка отбирает
   * их по приоритету («Очистить» уходит первой), а не по месту в ряду.
   */
  private navButtons(
    wizard: Wizard,
    at: string,
    nav: readonly NavButton[],
  ): MessageOption[] {
    return this.withRows(
      wizard,
      at,
      [...nav].sort(
        (left, right) => ORDER.indexOf(left.act) - ORDER.indexOf(right.act),
      ),
    );
  }

  /**
   * Кнопки навигации в заданном порядке с ключом ряда: `nav`, затем `nav2`,
   * `nav3`… — по `navRow` кнопок в ряду (D-UI-137). Ряд — раскладка уже
   * отобранных кнопок: порядок и число не меняются.
   */
  private withRows(
    wizard: Wizard,
    at: string,
    nav: readonly NavButton[],
  ): MessageOption[] {
    return nav.map((button, index) =>
      this.nav(wizard, at, button, this.rowKey(index)),
    );
  }

  /** Ключ ряда навигации по месту кнопки — из `WIZARD_ROWS`. */
  private rowKey(index: number): string {
    const block = Math.floor(index / this.navRow);
    return block === 0 ? WIZARD_ROWS.nav : `${WIZARD_ROWS.nav}${block + 1}`;
  }

  private nav(
    wizard: Wizard,
    at: string,
    button: NavButton,
    key: string,
  ): MessageOption {
    const label =
      button.blocked === undefined
        ? button.label
        : `${VIEW_TEXTS.disabledMark} ${button.label}`;
    const option = this.replies.option(
      label,
      {
        kind: 'wizard',
        draft: wizard.serial(),
        at,
        act: button.act,
        label,
      },
      button.accent,
    );
    return { ...option, row: key };
  }

  /** Номера вариантов строками в тексте шага: `N. Подпись`. */
  private static numbers(
    layout: Layout,
    start: number,
    choices: readonly Choice[],
  ): readonly string[] {
    if (layout.kind !== 'numbers') return [];
    return choices.map((choice, i) => `${start + i + 1}. ${choice.label}`);
  }

  /** Подсказка ввода номерами — у набора, когда варианты идут номерами в тексте. */
  private static numbersHint(
    layout: Layout,
    field: FormField,
  ): string | undefined {
    return layout.kind === 'numbers' && field.kind === 'choices'
      ? WIZARD_TEXTS.numbers
      : undefined;
  }

  /**
   * «Выбрано: …» — подписи выбранных в порядке вариантов; не больше предела
   * набора (без предела — три), остальные — счётчиком «и ещё k».
   */
  private static chosenText(
    field: FormField,
  ): { readonly label: string; readonly value: string } | undefined {
    const { value, choices } = field;
    if (field.kind !== 'choices' || !Array.isArray(value)) return undefined;
    if (value.length === 0) return undefined;
    const labels = value.map((item) => {
      const choice = (choices ?? []).find(
        (option) => String(option.value) === String(item),
      );
      return choice?.label ?? String(item);
    });
    const shown = labels.slice(0, field.limits?.maxLength ?? CHOSEN_LABELS);
    const rest = labels.length - shown.length;
    const text =
      rest === 0
        ? shown.join(', ')
        : `${shown.join(', ')}${WIZARD_TEXTS.andMore(rest)}`;
    return {
      label: WIZARD_TEXTS.chosenLabel,
      value: WIZARD_TEXTS.chosen(text, labels.length, choices?.length ?? 0),
    };
  }

  /** Текущее значение варианта того же поля. */
  private static chosen(field: FormField, choice: Choice): boolean {
    const { value } = field;
    if (Array.isArray(value)) {
      return value.some((item) => String(item) === String(choice.value));
    }
    return value !== undefined && String(value) === String(choice.value);
  }

  /**
   * Замечание поля первой строкой: у набора — причина ворот ядра (`few`,
   * `many`) вместо текста схемы, у прочих — замечание поля; обрезано до 120.
   * Пустой набор причиной не считается: «Заполни» — кнопка «След.» и его
   * причина на нажатии, а не замечание шага.
   */
  private issue(wizard: Wizard, field: FormField): string | undefined {
    const chosen = Array.isArray(field.value) && field.value.length > 0;
    const reason =
      field.kind === 'choices' && chosen
        ? new WizardGate(wizard.form()).next(field.name)
        : undefined;
    const [first] = field.issues;
    const text = reason ?? first;
    return text === undefined
      ? undefined
      : this.clip(text, ISSUE_LIMIT, 'grapheme');
  }

  /**
   * Подпись «След.»: у пустого поля, которое ворота пропускают, — подпись
   * пропуска `fieldSkip`, если она есть (нажатие решает «без значения»,
   * D-UI-164); иначе — общая «След. ▶️».
   */
  private static nextLabel(
    field: FormField,
    blocked: string | undefined,
  ): string {
    const { skip } = field;
    return skip !== undefined &&
      WizardGate.blank(field) &&
      blocked === undefined
      ? skip
      : WIZARD_TEXTS.next;
  }

  /** «**Шаг N/M:** подпись» — номер шага ядра и подпись поля. */
  private static stepText(wizard: Wizard, field: FormField): Line | undefined {
    return WizardReplies.labeled(
      wizard.form().route().text(field.name),
      field.label,
    );
  }

  /**
   * «**Формат:** …» у поля даты; у `timestamp` — с зоной места на сейчас
   * («по времени UTC+5»): время человек вводит в ней.
   */
  private static format(field: FormField, place: Place): Line | undefined {
    if (field.kind !== 'date' || field.format === undefined) return undefined;
    const zone = FieldDate.of(field.format, place.timeZone).zoneText(
      Date.now(),
    );
    return {
      label: FORM_TEXTS.formatLabel,
      value: FORM_TEXTS.pattern(field.format, zone),
    };
  }

  /**
   * Значение шага, которое человек берёт за основу ввода, — строчным кодом
   * (D-UI-146): у поля даты «Сейчас» и «Пример» вводятся по шаблону, нажатие
   * копирует их целиком для правки. Текст обрезается «…» и в основу не
   * годится, у выбора ввод — кнопкой; там строка как есть.
   */
  private static copyable(
    field: FormField,
    line: Line | undefined,
  ): Line | undefined {
    if (field.kind !== 'date' || line === undefined) return line;
    return typeof line === 'object' && 'label' in line
      ? { ...line, code: true }
      : line;
  }

  /** «**Подпись:** значение»; нет подписи или значения — строки нет. */
  private static labeled(
    label: string | undefined,
    value: string | undefined,
  ): Line | undefined {
    return label === undefined || value === undefined || value === ''
      ? undefined
      : { label, value };
  }

  /** «**Пределы:** …»; у набора — «Можно несколько · …» вместо них. */
  private static limits(
    field: FormField,
    limits: string | undefined,
  ): Line | undefined {
    if (field.kind === 'choices') {
      return limits === undefined ? undefined : WIZARD_TEXTS.multiple(limits);
    }
    return WizardReplies.labeled(CONVERSATION_TEXTS.limits, limits);
  }

  /** Значение поля — одной строкой: перевод строки заменяется пробелом. */
  private static oneLine(text: string): string {
    return text.replace(/\n/g, ' ');
  }

  /** Обрезка значения и подписи до `max` с «…»; короче — как есть. */
  private clip(text: string, max: number, unit: LengthUnit): string {
    const length = new TextLength(unit);
    if (length.ofString(text) <= max) return text;
    let kept = '';
    for (const grapheme of new Graphemes(text).list()) {
      if (length.ofString(kept + grapheme) > max) break;
      kept += grapheme;
    }
    return `${kept}…`;
  }

  /** Имя поля курсора или пустая строка у итога — ключ кнопки шага. */
  private static at(wizard: Wizard): string {
    const cursor: WizardCursor = wizard.cursor();
    return cursor.kind === 'field' ? cursor.name : '';
  }

  /** Сообщение мастера: текст и уже выданные ссылки кнопок. */
  private message(text: string, options: readonly MessageOption[]): Message {
    return { kind: 'text', text: TextBuilder.of(text), options };
  }

  /**
   * Сообщение шага или итога: полоса шагов жирным, пустая строка, затем
   * строки; у строки с подписью — подпись жирным, значение как есть.
   */
  private headed(
    head: string | undefined,
    lines: readonly (Line | undefined)[],
    options: readonly MessageOption[],
  ): Message {
    const shown = lines.filter(
      (line): line is Line => line !== undefined && line !== '',
    );
    const text = new TextBuilder();
    if (head !== undefined) {
      text.bold(head);
      if (shown.length > 0) text.paragraph();
    }
    shown.forEach((line, index) => {
      if (index > 0) text.line();
      if (typeof line === 'string') {
        text.text(line);
      } else if ('bold' in line) {
        text.bold(line.bold);
      } else {
        text.bold(`${line.label}:`).text(' ');
        if (line.code === true) text.code(line.value);
        else text.text(line.value);
      }
    });
    return { kind: 'text', text: text.build(), options };
  }

  /** Первая строка шага и итога — полоса шагов маршрута. */
  private strip(wizard: Wizard): string | undefined {
    return WizardStrip.of(
      wizard.form().route().steps,
      wizard.cursor(),
      STRIP_WIDTH,
    );
  }
}
