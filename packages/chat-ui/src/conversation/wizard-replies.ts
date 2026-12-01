import {
  type Choice,
  FieldInput,
  FORM_TEXTS,
  type FormField,
  type Place,
} from 'dmg-ui';
import { Graphemes } from '../limit/graphemes';
import type { LengthUnit } from '../limit/limit.types';
import { TextLength } from '../limit/text-length';
import type { Accent, Message, MessageOption } from '../message/message.types';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { VIEW_TEXTS } from '../view/view.const';
import type { Wizard } from '../wizard/wizard';
import { STRIP_ICONS, STRIP_WIDTH, WIZARD_TEXTS } from '../wizard/wizard.const';
import type { WizardAct, WizardCursor } from '../wizard/wizard.types';
import { WizardGate } from '../wizard/wizard-gate';
import { WizardRoute } from '../wizard/wizard-route';
import { WizardStrip } from '../wizard/wizard-strip';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { Layout } from './conversation.types';
import { ConversationReplies } from './conversation-replies';
import { OptionLayout } from './option-layout';

/** Кнопка мастера: подпись, подпись отключённой (причина — на нажатии) и акцент. */
type NavButton = {
  readonly act: WizardAct;
  readonly label: string;
  readonly blocked?: string;
  readonly accent?: Accent;
};

/** Навигация шага после лесенки и раскладка вариантов под тот же лимит. */
type Fitted = {
  readonly nav: readonly NavButton[];
  readonly layout: Layout;
};

/** Порядок навигации на экране: «Очистить» перед «Отменой». */
const ORDER: readonly WizardAct[] = ['prev', 'next', 'send', 'clear', 'cancel'];

/** Пределы обрезки значения: в шаге и в строке итога. */
const STEP_VALUE_LIMIT = 120;
const SUMMARY_VALUE_LIMIT = 80;
/** Предел строки замечания: валибот повторяет в нём ввод целиком. */
const ISSUE_LIMIT = 120;
/** Акцент подтверждения отмены. */
const DANGER: Accent = 'danger';

/**
 * Сообщения мастера: шаг поля, итог, подтверждение отмены и продолжение
 * отложенного ввода. Текст собирается из данных формы (значение, замечание,
 * подсказка, пределы — ядро) и констант канала; ссылки на кнопки выдаёт
 * `ConversationReplies`. Полоса шагов — `WizardStrip`; кнопки укладываются
 * лесенкой: навигация убывает с конца, варианты сверх лимита идут номерами
 * в тексте.
 * @see wizard-replies.test.ts
 */
export class WizardReplies {
  private readonly layout: OptionLayout;
  private readonly length: TextLength;

  constructor(
    private readonly replies: ConversationReplies,
    private readonly capabilities: MessengerCapabilities,
  ) {
    this.layout = new OptionLayout(capabilities.options.max);
    this.length = new TextLength(capabilities.text.unit);
  }

  /** Сообщение шага или итога живого мастера; `note` — приписка после полосы. */
  step(wizard: Wizard, place: Place, note?: string): Message {
    const cursor = wizard.cursor();
    if (cursor.kind === 'summary') return this.summary(wizard, place, note);
    const field = WizardReplies.fieldOf(wizard, cursor.name);
    if (wizard.form().route().total === 1) {
      return this.single(wizard, field, note);
    }
    return this.wide(wizard, field, place, note);
  }

  /** Подтверждение отмены: «Отменить» с опасным акцентом и «Продолжить ввод». */
  cancelConfirm(wizard: Wizard): Message {
    const at = WizardReplies.at(wizard);
    return this.replies.text(WIZARD_TEXTS.cancelConfirm, [
      this.nav(wizard, at, {
        act: 'cancelYes',
        label: WIZARD_TEXTS.cancelYes,
        accent: DANGER,
      }),
      this.nav(wizard, at, {
        act: 'cancelNo',
        label: WIZARD_TEXTS.resume,
      }),
    ]);
  }

  /** Отложенный ввод той же цели: «Продолжить ввод» или «Начать заново». */
  unfinished(wizard: Wizard, label: string): Message {
    const { filled, total } = wizard.progress();
    const at = WizardReplies.at(wizard);
    return this.replies.text(WIZARD_TEXTS.unfinished(label, filled, total), [
      this.nav(wizard, at, { act: 'resume', label: WIZARD_TEXTS.resume }),
      this.nav(wizard, at, { act: 'restart', label: WIZARD_TEXTS.restart }),
    ]);
  }

  /** Шаг поля, когда видимых полей больше одного: полоса, шаг, значение и подсказки. */
  private wide(
    wizard: Wizard,
    field: FormField,
    place: Place,
    note?: string,
  ): Message {
    const form = wizard.form();
    const at = WizardReplies.at(wizard);
    const route = form.route();
    const limits = new FieldInput(field).limitsText();
    const current =
      field.kind === 'choice' || field.kind === 'choices'
        ? undefined
        : form.valueText(field.name, place);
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
    const lines = [
      WizardStrip.of(route.steps, wizard.cursor(), STRIP_WIDTH),
      note,
      this.issue(field),
      WizardReplies.stepText(wizard, field),
      current === undefined
        ? undefined
        : `${WIZARD_TEXTS.current}: ${this.clip(WizardReplies.oneLine(current), STEP_VALUE_LIMIT, 'grapheme')}`,
      field.hint,
      WizardReplies.format(field),
      field.example === undefined
        ? undefined
        : `${CONVERSATION_TEXTS.example}: ${field.example}`,
      WizardReplies.limits(field, limits),
      field.secret === true ? FORM_TEXTS.secretHint : undefined,
      this.counter(field),
      ...WizardReplies.numbers(fitted.layout, slice.start, choices),
    ].filter((line): line is string => line !== undefined && line !== '');
    const options = [
      ...(fitted.layout.kind === 'numbers'
        ? []
        : choices.map((choice) => this.choice(wizard, field, choice))),
      ...this.more(wizard, slice.next),
      ...this.navButtons(wizard, at, fitted.nav),
    ];
    return this.replies.text(lines.join('\n'), options);
  }

  /** Шаг единственного видимого поля (М=1): прежний вопрос поля, без полосы и итога. */
  private single(wizard: Wizard, field: FormField, note?: string): Message {
    const at = WizardReplies.at(wizard);
    const gate = new WizardGate(wizard.form());
    const items = field.choices?.length ?? 0;
    const nav: readonly NavButton[] = [
      {
        act: 'next',
        label: WIZARD_TEXTS.next,
        blocked: gate.next(field.name),
      },
      { act: 'cancel', label: WIZARD_TEXTS.cancel },
    ];
    const fitted = this.ladder(items, nav);
    const slice = ConversationReplies.slice(
      fitted.layout,
      items,
      wizard.shownPage(),
    );
    const choices = (field.choices ?? []).slice(slice.start, slice.end);
    const ask = ConversationReplies.field(field, this.issue(field) ?? note);
    const lines = [
      ask,
      ...WizardReplies.numbers(fitted.layout, slice.start, choices),
    ];
    const text =
      fitted.layout.kind === 'numbers' ? lines.join('\n\n') : lines.join('\n');
    const options = [
      ...(fitted.layout.kind === 'numbers'
        ? []
        : choices.map((choice) => this.choice(wizard, field, choice))),
      ...this.more(wizard, slice.next),
      ...this.navButtons(wizard, at, fitted.nav),
    ];
    return this.replies.text(text, options);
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
    const lines = [
      WizardStrip.of(form.route().steps, wizard.cursor(), STRIP_WIDTH),
      WIZARD_TEXTS.summary,
      note,
      ...form.notes().map((text) => this.clip(text, ISSUE_LIMIT, 'grapheme')),
      ...form.summary(place).map((row) => {
        const value = form.valueText(row.name, place) ?? FORM_TEXTS.empty;
        const shown = this.clip(
          WizardReplies.oneLine(value),
          SUMMARY_VALUE_LIMIT,
          'grapheme',
        );
        return `${row.changed ? `${STRIP_ICONS.changed} ` : ''}${row.label}: ${shown}`;
      }),
    ].filter((line): line is string => line !== undefined && line !== '');
    return this.replies.text(
      lines.join('\n'),
      this.navButtons(wizard, at, fitted.nav),
    );
  }

  /** Кнопки шага поля: «Пред.», «След.», «Очистить» (при значении) и «Отмена». */
  private fieldNav(wizard: Wizard, field: FormField): readonly NavButton[] {
    const form = wizard.form();
    const gate = new WizardGate(form);
    const before = new WizardRoute(form).before(field.name);
    return [
      {
        act: 'prev',
        label: WIZARD_TEXTS.prev,
        blocked: before === undefined ? WIZARD_TEXTS.first : undefined,
      },
      {
        act: 'next',
        label: WIZARD_TEXTS.next,
        blocked: gate.next(field.name),
      },
      { act: 'cancel', label: WIZARD_TEXTS.cancel },
      ...(gate.clearShown(field.name)
        ? [
            {
              act: 'clear' as const,
              label: WIZARD_TEXTS.clear,
              blocked: gate.clearBlock(field.name),
            },
          ]
        : []),
    ];
  }

  /**
   * Лесенка кнопок (СП-5): для `k` от числа навигации вниз до двух берётся
   * первая раскладка вариантов, у которой кнопок не больше лимита. Навигация
   * убывает с конца: «Очистить», затем «Отмена».
   */
  private ladder(items: number, nav: readonly NavButton[]): Fitted {
    for (let k = nav.length; k >= 2; k -= 1) {
      const kept = nav.slice(0, k);
      const layout = this.layout.of(items, k, true);
      if (
        WizardReplies.buttons(items, layout, k) <= this.capabilities.options.max
      ) {
        return { nav: kept, layout };
      }
    }
    return { nav: nav.slice(0, 2), layout: this.layout.of(items, 2, true) };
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

  /** Вариант поля кнопкой: выбранный — с «✅», подпись обрезана до предела. */
  private choice(
    wizard: Wizard,
    field: FormField,
    choice: Choice,
  ): MessageOption {
    const { label } = this.capabilities.options;
    const text = this.clip(choice.label, label.max - 2, label.unit);
    const chosen = WizardReplies.chosen(field, choice);
    const shown = chosen ? `${STRIP_ICONS.filled} ${text}` : text;
    return this.replies.option(shown, {
      kind: 'choice',
      draft: wizard.serial(),
      field: field.name,
      value: choice.value,
      label: shown,
    });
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
    return [...nav]
      .sort((left, right) => ORDER.indexOf(left.act) - ORDER.indexOf(right.act))
      .map((button) => this.nav(wizard, at, button));
  }

  private nav(wizard: Wizard, at: string, button: NavButton): MessageOption {
    const label =
      button.blocked === undefined
        ? button.label
        : `${VIEW_TEXTS.disabledMark} ${button.label}`;
    return this.replies.option(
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

  /** Текущее значение варианта того же поля. */
  private static chosen(field: FormField, choice: Choice): boolean {
    const { value } = field;
    if (Array.isArray(value)) {
      return value.some((item) => String(item) === String(choice.value));
    }
    return value !== undefined && String(value) === String(choice.value);
  }

  /** Замечание поля первой строкой: первое, обрезано до 120. */
  private issue(field: FormField): string | undefined {
    const [issue] = field.issues;
    return issue === undefined
      ? undefined
      : this.clip(issue, ISSUE_LIMIT, 'grapheme');
  }

  /** «Шаг N/M · подпись» — номер шага ядра и подпись поля. */
  private static stepText(
    wizard: Wizard,
    field: FormField,
  ): string | undefined {
    const text = wizard.form().route().text(field.name);
    return text === undefined ? undefined : `${text} · ${field.label}`;
  }

  /** «Формат: …» у поля даты. */
  private static format(field: FormField): string | undefined {
    return field.kind === 'date' && field.format !== undefined
      ? FORM_TEXTS.format(field.format)
      : undefined;
  }

  /** «Пределы: …»; у набора — «Можно несколько · …» вместо них. */
  private static limits(
    field: FormField,
    limits: string | undefined,
  ): string | undefined {
    if (field.kind === 'choices') {
      return limits === undefined ? undefined : WIZARD_TEXTS.multiple(limits);
    }
    return limits === undefined
      ? undefined
      : `${CONVERSATION_TEXTS.limits}: ${limits}`;
  }

  /** Счётчик длинного текста: длина в единице порта и предел. */
  private counter(field: FormField): string | undefined {
    if (field.long !== true) return undefined;
    const limit = field.limits?.maxLength ?? this.capabilities.text.max;
    const value = typeof field.value === 'string' ? field.value : '';
    return `${this.length.ofString(value)} / ${limit}`;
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

  private static fieldOf(wizard: Wizard, name: string): FormField {
    const field = wizard
      .form()
      .fields()
      .find((item) => item.name === name);
    if (field === undefined) throw new Error(`Мастер: нет поля ${name}`);
    return field;
  }
}
