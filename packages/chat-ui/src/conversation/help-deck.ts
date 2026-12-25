import { AddressCodec, type AnyUiAppDef, DefText, HelpCards } from 'dmg-ui';
import { TextLength } from '../limit/text-length';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { HELP_CARD_TEXTS, HELP_TEXTS } from './conversation.const';
import { PLATFORM_CARD } from './help-deck.const';
import type {
  DeckCard,
  HelpDeckSpec,
  UnrevisedHelpTexts,
} from './help-deck.types';

/** Строки текстов справки: ревизия — не строка. */
const TEXT_KEYS = [
  'resume',
  'label',
  'buttons',
  'input',
  'commands',
  'help',
] as const satisfies readonly (keyof UnrevisedHelpTexts)[];

/**
 * Карточки справки беседы (D-UI-233): первая — платформы, «как работать с
 * ботом», за ней карточки UI-модулей приложения (`HelpCards`). Строка о вводе
 * есть, только если приложение спрашивает ввод мастером, о командах — если у
 * мессенджера есть их слова. Показа нет: карточки — данные.
 *
 * @see help-deck.test.ts
 */
export class HelpDeck {
  private constructor(
    readonly platform: DeckCard,
    private readonly product: HelpCards,
    private readonly codec: AddressCodec,
  ) {}

  /** Ошибка объявления карточки модуля — бросок `HelpCards`. */
  static of(spec: HelpDeckSpec): HelpDeck {
    const texts = spec.texts ?? HELP_CARD_TEXTS;
    return new HelpDeck(
      {
        key: PLATFORM_CARD,
        label: texts.label,
        text: HelpDeck.platformText(spec, texts),
      },
      HelpCards.of(spec.app),
      new AddressCodec(spec.app.set),
    );
  }

  /**
   * Тексты справки продукта — только со слотами своей строки (слоты той же
   * строки `HELP_CARD_TEXTS`): чужой слот остался бы буквально. Бросок с
   * ключами строк и слотами; `owner` — кто собирается (`Conversations`,
   * `MessagePreview`).
   */
  static assertSlots(owner: string, texts: UnrevisedHelpTexts): void {
    const foreign = TEXT_KEYS.flatMap((key) => {
      const known = new Set(DefText.slots(HELP_CARD_TEXTS[key]));
      const extra = DefText.slots(texts[key]).filter(
        (slot) => !known.has(slot),
      );
      return extra.length === 0
        ? []
        : [`${key}: ${extra.map((slot) => `{${slot}}`).join(', ')}`];
    });
    if (foreign.length > 0) {
      throw new Error(
        `${owner}: в текстах справки слоты не своей строки — ${foreign.join('; ')}`,
      );
    }
  }

  /** Текст сообщения карточки: название, счёт (карточек больше одной) и рассказ. */
  static text(card: DeckCard, at: number, of: number): string {
    const count = of > 1 ? ` · ${at} ${HELP_TEXTS.of} ${of}` : '';
    return `${card.label}${count}\n\n${card.text}`;
  }

  /** Есть ли карточка с правом: нет — субъект не нужен. */
  guarded(): boolean {
    return this.product.guarded();
  }

  /** Карточки, открытые субъекту; карточка платформы — всегда и первой. Правило бросило — в `broken`. */
  visible(
    subject: unknown,
    broken: (error: unknown) => void,
  ): readonly DeckCard[] {
    return this.with(this.product.visible(subject, broken));
  }

  /** Все карточки, и те, что с правом. */
  all(): readonly DeckCard[] {
    return this.with(this.product.all);
  }

  /** Карточка со счётом длиннее сообщения мессенджера — бросок с ключами карточек. */
  assertFits(owner: string, capabilities: MessengerCapabilities): void {
    const { max, unit } = capabilities.textWithOptions;
    const length = new TextLength(unit);
    const cards = this.all();
    const long = cards.filter(
      (card) =>
        length.ofString(HelpDeck.text(card, cards.length, cards.length)) > max,
    );
    if (long.length > 0) {
      throw new Error(
        `${owner}: карточки справки длиннее ${max} (${capabilities.name}) — ${long.map((card) => card.key).join(', ')}`,
      );
    }
  }

  private with(product: HelpCards['all']): readonly DeckCard[] {
    return [
      this.platform,
      ...product.map(({ open, ...card }) => ({
        ...card,
        ...(open === undefined
          ? {}
          : {
              open: {
                label: open.label,
                address: this.codec.encode(open.address),
              },
            }),
      })),
    ];
  }

  private static platformText(
    { app, capabilities }: HelpDeckSpec,
    texts: UnrevisedHelpTexts,
  ): string {
    const asks = HelpDeck.asks(app);
    const { commands } = capabilities;
    return [
      texts.buttons,
      ...(asks
        ? [DefText.fill(texts.input, { cancel: WIZARD_TEXTS.cancel })]
        : []),
      ...(commands === undefined
        ? []
        : [
            DefText.fill(asks ? texts.commands : texts.help, {
              help: commands.help,
              cancel: commands.cancel,
            }),
          ]),
    ].join('\n');
  }

  /**
   * Приложение спрашивает ввод мастером: поле у действия экрана (своего или
   * варианта вклада), кроме действия выбора строки, или у локального действия.
   */
  private static asks(app: AnyUiAppDef): boolean {
    return app.stories
      .flatMap((story) => story.screens)
      .some(
        (screen) =>
          Object.values(app.set.actionsOf(screen)).some(
            (a) => a.input !== undefined && a.row === undefined,
          ) || Object.values(screen.locals).some((l) => l.input !== undefined),
      );
  }
}
