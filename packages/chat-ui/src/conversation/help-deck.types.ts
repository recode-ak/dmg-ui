import type {
  AddressJson,
  AnyUiAppDef,
  HelpCardRule,
  InstanceView,
} from 'dmg-ui';
import type { Message } from '../message/message.types';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { HELP_CARD_REVISION } from './help-deck.const';

// Справка беседы карточками: карточка платформы и карточки UI-модулей; тексты
// карточки платформы — полный набор, у продукта — с ревизией.

/**
 * Шаблон строки со слотом `{K}`: строка без него — ошибка типа. Слоты
 * заполняет беседа (`DefText.fill`) подписью кнопки и словами команд.
 */
type Slot<K extends string> = `${string}{${K}}${string}`;

/**
 * Тексты справки беседы без ревизии — как их держит пакет
 * (`HELP_CARD_TEXTS`) и читает беседа: подпись «Вернуться», название и строки
 * карточки платформы, и те, что показываются по условию.
 */
export type UnrevisedHelpTexts = {
  /** Подпись кнопки «Вернуться» к делу. */
  readonly resume: string;
  /** Название карточки платформы — и подпись кнопки к ней под справкой экрана. */
  readonly label: string;
  readonly buttons: string;
  /** Есть ввод мастером. */
  readonly input: Slot<'cancel'>;
  /** У мессенджера есть слова команд, в приложении есть ввод. */
  readonly commands: Slot<'help'> & Slot<'cancel'>;
  /** У мессенджера есть слова команд, ввода нет. */
  readonly help: Slot<'help'>;
};

/**
 * Тексты справки беседы продукта — полный набор `UnrevisedHelpTexts` и ревизия
 * смысла литералом (`HELP_CARD_REVISION`). Продукт задаёт свой голос
 * `ConversationsSpec.texts.help`; рассказ о самом продукте — карточка
 * UI-модуля (`UiModuleSpec.help`). Новая, снятая строка или смена смысла —
 * ошибка `tsc` у продукта.
 */
export type HelpTexts = UnrevisedHelpTexts & {
  readonly revision: typeof HELP_CARD_REVISION;
};

/** Карточка справки беседы: платформы или UI-модуля; адрес перехода — JSON. */
export type DeckCard = {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  readonly access?: HelpCardRule;
  readonly open?: { readonly label: string; readonly address: AddressJson };
};

/** Из чего собираются карточки: приложение, мессенджер и тексты. */
export type HelpDeckSpec = {
  readonly app: AnyUiAppDef;
  readonly capabilities: MessengerCapabilities;
  /** Тексты справки; нет — `HELP_CARD_TEXTS`. */
  readonly texts?: UnrevisedHelpTexts;
};

/** Показ карточки: видимые карточки и номер открытой. */
export type HelpCardPage = {
  readonly cards: readonly DeckCard[];
  readonly at: number;
  /** Есть живой экран: последняя кнопка — «Вернуться», иначе «В начало». */
  readonly live: boolean;
  /** Подпись «Вернуться». */
  readonly resume: string;
};

/** Превью справки без беседы (`MessagePreview.help`): что было бы у беседы. */
export type HelpPreview = {
  readonly app: AnyUiAppDef;
  /** Вид живого экрана; нет — справки экрана нет, у карточек «В начало». */
  readonly view?: InstanceView;
  /** Посреди ввода. */
  readonly wizard?: boolean;
  /** Тексты продукта; нет — `HELP_CARD_TEXTS`. */
  readonly texts?: HelpTexts;
};

/**
 * Превью справки: справка экрана (есть вид) и все карточки по порядку, и
 * карточки с правом: субъекта у превью нет.
 */
export type HelpPreviewMessages = {
  readonly screen?: Message;
  readonly cards: readonly {
    readonly key: string;
    readonly message: Message;
  }[];
};
