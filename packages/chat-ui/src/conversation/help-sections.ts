import { type AnyScreenDef, DefText } from 'dmg-ui';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { HELP_SECTION_TEXTS } from './conversation.const';
import { HELP_SECTION_KEYS } from './help-sections.const';
import type {
  HelpSection,
  HelpSectionLine,
  HelpSectionsSpec,
  UnrevisedHelpTexts,
} from './help-sections.types';

/**
 * Разделы справки о беседе: как с ней говорить — кнопки, ввод, «Ещё» и
 * номера, сообщения по инициативе, команды. Раздел и строка есть, только
 * если это есть у приложения (ввод мастером — поле действия или локального
 * действия, кроме выбора строки; уведомления), у представлений (выбор
 * номерами), у мессенджера (правка сообщений, слова команд) и у спеки бесед
 * (ссылки, команда входа). «Ещё» и `/cancel` — только если они в приложении
 * возможны (D-UI-225). Тексты — продукта (`texts`) или
 * `HELP_SECTION_TEXTS`; слоты шаблонов — подписи кнопок `VIEW_TEXTS` и
 * `WIZARD_TEXTS`, слова команд и подпись входа. Показа нет: разделы — данные.
 *
 * @see help-sections.test.ts
 */
export class HelpSections {
  private readonly screens: readonly AnyScreenDef[];
  private readonly texts: UnrevisedHelpTexts;

  private constructor(private readonly spec: HelpSectionsSpec) {
    this.screens = [
      ...new Set(spec.app.stories.flatMap((story) => story.screens)),
    ];
    this.texts = spec.texts ?? HELP_SECTION_TEXTS;
  }

  /** Разделы по порядку: кнопки, ввод, «Ещё» и номера, сообщения, команды. */
  static of(spec: HelpSectionsSpec): readonly HelpSection[] {
    return new HelpSections(spec).sections();
  }

  /**
   * Тексты справки продукта — только со слотами своей строки (слоты той же
   * строки пакета `HELP_SECTION_TEXTS`). Опечатка слота или слот чужой
   * строки — беседа заполнила бы его пустым или оставила буквально: бросок
   * с ключами строк и слотами; `owner` — кто собирается (`Conversations`,
   * `MessagePreview`).
   */
  static assertSlots(owner: string, texts: UnrevisedHelpTexts): void {
    const own = templates(texts);
    const foreign = [...templates(HELP_SECTION_TEXTS)].flatMap(
      ([key, reference]) => {
        const known = new Set(DefText.slots(reference));
        const extra = DefText.slots(own.get(key) ?? '').filter(
          (slot) => !known.has(slot),
        );
        return extra.length === 0
          ? []
          : [`${key}: ${extra.map((slot) => `{${slot}}`).join(', ')}`];
      },
    );
    if (foreign.length > 0) {
      throw new Error(
        `${owner}: в текстах справки слоты не своей строки — ${foreign.join('; ')}`,
      );
    }
  }

  private sections(): readonly HelpSection[] {
    return [
      this.buttons(),
      this.input(),
      this.more(),
      this.notices(),
      this.commands(),
    ].filter((section) => section !== undefined);
  }

  private buttons(): HelpSection {
    const texts = this.texts.buttons;
    return {
      key: 'buttons',
      label: texts.label,
      lines: [
        { key: 'last', text: texts.last },
        { key: 'back', text: fill(texts.back, { back: VIEW_TEXTS.back }) },
        {
          key: 'stale',
          text: fill(texts.stale, {
            home: VIEW_TEXTS.home,
            retry: VIEW_TEXTS.retry,
          }),
        },
      ],
    };
  }

  private input(): HelpSection | undefined {
    if (!this.asksAnywhere()) return undefined;
    const texts = this.texts.input;
    return {
      key: 'input',
      label: texts.label,
      lines: [
        { key: 'answer', text: texts.answer },
        {
          key: 'steps',
          text: fill(texts.steps, {
            next: WIZARD_TEXTS.next,
            prev: WIZARD_TEXTS.prev,
          }),
        },
        {
          key: 'cancel',
          text: fill(texts.cancel, { cancel: WIZARD_TEXTS.cancel }),
        },
        {
          key: 'resume',
          text: fill(texts.resume, {
            resume: WIZARD_TEXTS.resume,
            restart: WIZARD_TEXTS.restart,
          }),
        },
      ],
    };
  }

  private more(): HelpSection | undefined {
    if (!this.screens.some((screen) => this.overflows(screen)))
      return undefined;
    const texts = this.texts.more;
    const numbers = this.screens.some((screen) => this.numbered(screen));
    return {
      key: 'more',
      label: texts.label,
      lines: [
        { key: 'more', text: fill(texts.more, { more: VIEW_TEXTS.more }) },
        ...(numbers ? [{ key: 'numbers', text: texts.numbers }] : []),
      ],
    };
  }

  private notices(): HelpSection | undefined {
    if (this.spec.app.notifications.length === 0) return undefined;
    const texts = this.texts.notices;
    return {
      key: 'notices',
      label: texts.label,
      lines: [
        { key: 'first', text: texts.first },
        ...(this.spec.capabilities.edit
          ? [{ key: 'press', text: texts.press }]
          : []),
      ],
    };
  }

  private commands(): HelpSection | undefined {
    const { commands } = this.spec.capabilities;
    if (commands === undefined) return undefined;
    const texts = this.texts.commands;
    const lines: HelpSectionLine[] = [
      { key: 'help', text: fill(texts.help, { command: commands.help }) },
      ...(this.asksAnywhere()
        ? [
            {
              key: 'cancel',
              text: fill(texts.cancel, { command: commands.cancel }),
            },
          ]
        : []),
      { key: 'back', text: fill(texts.back, { command: commands.back }) },
    ];
    const entry = this.startEntry();
    if (entry !== undefined) {
      lines.push({
        key: 'start',
        text: fill(texts.start, { command: entry.command, entry: entry.label }),
      });
    }
    if (this.spec.links) {
      lines.push({
        key: 'link',
        text: fill(texts.link, { command: commands.link }),
      });
    }
    return { key: 'commands', label: texts.label, lines };
  }

  /** Команда входа спеки и подпись её входа; команды нет или входа нет у приложения — `undefined`. */
  private startEntry():
    | { readonly command: string; readonly label: string }
    | undefined {
    const { start, app } = this.spec;
    if (start === undefined || !Object.hasOwn(app.entries, start.entry)) {
      return undefined;
    }
    const entry = app.entries[start.entry];
    return entry === undefined
      ? undefined
      : { command: start.command, label: entry.label };
  }

  /**
   * Экран спрашивает ввод мастером: поле у действия (своего или варианта
   * вклада), кроме действия выбора строки, или у локального действия.
   */
  private asks(screen: AnyScreenDef): boolean {
    const actions = Object.values(this.spec.app.set.actionsOf(screen));
    return (
      actions.some((a) => a.input !== undefined && a.row === undefined) ||
      Object.values(screen.locals).some((l) => l.input !== undefined)
    );
  }

  private asksAnywhere(): boolean {
    return this.screens.some((screen) => this.asks(screen));
  }

  /**
   * «Ещё» на экране возможно: ввод (варианты поля даёт код экрана), строки
   * (их число — данные) или действия и локальные вместе с «Назад» и кнопкой
   * справки не помещаются в предел вариантов мессенджера.
   */
  private overflows(screen: AnyScreenDef): boolean {
    const actions = Object.values(this.spec.app.set.actionsOf(screen));
    return (
      this.asks(screen) ||
      actions.some((a) => a.row !== undefined) ||
      actions.length + Object.keys(screen.locals).length + 2 >
        this.spec.capabilities.options.max
    );
  }

  /** Представление экрана показывает выбор хоть одного действия номерами. */
  private numbered(screen: AnyScreenDef): boolean {
    const presenter = this.spec.views.registry(screen).screen(screen);
    return Object.keys(this.spec.app.set.actionsOf(screen)).some(
      (action) => presenter.choice(action) === 'numbers',
    );
  }
}

/** Строки текстов справки по ключу: `heading`, `index`, `resume` и `раздел.строка`. */
function templates(texts: UnrevisedHelpTexts): ReadonlyMap<string, string> {
  const lines = new Map<string, string>([
    ['heading', texts.heading],
    ['index', texts.index],
    ['resume', texts.resume],
  ]);
  for (const section of HELP_SECTION_KEYS) {
    for (const [line, text] of Object.entries(texts[section])) {
      if (typeof text === 'string') lines.set(`${section}.${line}`, text);
    }
  }
  return lines;
}

/** Шаблон строки справки со слотами `{имя}` (D-UI-175). */
function fill(
  template: string,
  slots: Readonly<Record<string, string>>,
): string {
  return DefText.fill(template, slots);
}
