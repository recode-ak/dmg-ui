import type { AnyScreenDef } from 'dmg-ui';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { CONVERSATION_HOME, HELP_SECTION_TEXTS } from './conversation.const';
import type {
  HelpSection,
  HelpSectionLine,
  HelpSectionsSpec,
} from './help-sections.types';

/**
 * Разделы справки о беседе: как с ней говорить — кнопки, ввод, «Ещё» и
 * номера, сообщения по инициативе, команды. Раздел и строка есть, только
 * если это есть у приложения (ввод мастером — поле действия или локального
 * действия, кроме выбора строки; уведомления; вход «в начало»), у
 * представлений (выбор номерами), у мессенджера (правка сообщений, слова
 * команд) и у спеки бесед (ссылки). Тексты — `HELP_SECTION_TEXTS`, подписи
 * кнопок — `VIEW_TEXTS` и `WIZARD_TEXTS`. Показа нет: разделы — данные.
 *
 * @see help-sections.test.ts
 */
export class HelpSections {
  private readonly screens: readonly AnyScreenDef[];

  private constructor(private readonly spec: HelpSectionsSpec) {
    this.screens = [
      ...new Set(spec.app.stories.flatMap((story) => story.screens)),
    ];
  }

  /** Разделы по порядку: кнопки, ввод, «Ещё» и номера, сообщения, команды. */
  static of(spec: HelpSectionsSpec): readonly HelpSection[] {
    return new HelpSections(spec).sections();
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
    const texts = HELP_SECTION_TEXTS.buttons;
    return {
      key: 'buttons',
      label: texts.label,
      lines: [
        { key: 'last', text: texts.last },
        { key: 'back', text: texts.back(VIEW_TEXTS.back) },
        { key: 'stale', text: texts.stale },
      ],
    };
  }

  private input(): HelpSection | undefined {
    if (!this.screens.some((screen) => this.asks(screen))) return undefined;
    const texts = HELP_SECTION_TEXTS.input;
    return {
      key: 'input',
      label: texts.label,
      lines: [
        { key: 'answer', text: texts.answer },
        {
          key: 'steps',
          text: texts.steps(WIZARD_TEXTS.next, WIZARD_TEXTS.prev),
        },
        { key: 'cancel', text: texts.cancel(WIZARD_TEXTS.cancel) },
        {
          key: 'resume',
          text: texts.resume(WIZARD_TEXTS.resume, WIZARD_TEXTS.restart),
        },
      ],
    };
  }

  private more(): HelpSection {
    const texts = HELP_SECTION_TEXTS.more;
    const numbers = this.screens.some((screen) => this.numbered(screen));
    return {
      key: 'more',
      label: texts.label,
      lines: [
        { key: 'more', text: texts.more(VIEW_TEXTS.more) },
        ...(numbers ? [{ key: 'numbers', text: texts.numbers }] : []),
      ],
    };
  }

  private notices(): HelpSection | undefined {
    if (this.spec.app.notifications.length === 0) return undefined;
    const texts = HELP_SECTION_TEXTS.notices;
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
    const texts = HELP_SECTION_TEXTS.commands;
    const lines: HelpSectionLine[] = [
      { key: 'help', text: texts.help(commands.help) },
      { key: 'cancel', text: texts.cancel(commands.cancel) },
      { key: 'back', text: texts.back(commands.back) },
    ];
    const home = this.spec.home ?? CONVERSATION_HOME;
    const { entries } = this.spec.app;
    if (Object.hasOwn(entries, home)) {
      const entry = entries[home];
      if (entry !== undefined) {
        lines.push({
          key: 'start',
          text: texts.start(`${commands.entry}${home}`, entry.label),
        });
      }
    }
    if (this.spec.links) {
      lines.push({ key: 'link', text: texts.link(commands.link) });
    }
    return { key: 'commands', label: texts.label, lines };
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

  /** Представление экрана показывает выбор хоть одного действия номерами. */
  private numbered(screen: AnyScreenDef): boolean {
    const presenter = this.spec.views.registry(screen).screen(screen);
    return Object.keys(this.spec.app.set.actionsOf(screen)).some(
      (action) => presenter.choice(action) === 'numbers',
    );
  }
}
