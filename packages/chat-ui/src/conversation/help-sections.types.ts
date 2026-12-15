import type { AnyUiAppDef, InstanceView } from 'dmg-ui';
import type { Message } from '../message/message.types';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';

// Разделы справки о беседе: что знает беседа о себе — кнопки, ввод, «Ещё»,
// сообщения по инициативе и команды мессенджера; тексты справки — полный
// набор с ревизией раздела.

/** Ключ раздела справки о беседе; порядок разделов — порядок этого списка. */
export type HelpSectionKey =
  | 'buttons'
  | 'input'
  | 'more'
  | 'notices'
  | 'commands';

/**
 * Шаблон строки со слотом `{K}`: строка без него — ошибка типа. Слоты
 * заполняет беседа (`DefText.fill`) подписями кнопок и словами команд.
 */
type Slot<K extends string> = `${string}{${K}}${string}`;

/**
 * Тексты раздела: ревизия смысла, подпись и строки по ключам. Пакет меняет
 * смысл раздела — растёт литерал `revision`, и тексты продукта с прежней
 * ревизией не собираются (`tsc`).
 */
type SectionTexts<Lines> = {
  readonly revision: 1;
  readonly label: string;
} & Lines;

/**
 * Тексты справки беседы — полный набор: заголовок разделов, подписи «К
 * справке» и «Вернуться», все разделы со всеми строками, и те, что
 * показываются по условию. Пакет — `HELP_SECTION_TEXTS`; продукт задаёт свой
 * голос `ConversationsSpec.texts.help`. Новый раздел или строка пакета —
 * новый обязательный ключ, снятая — лишний ключ литерала: оба — ошибка `tsc`
 * у продукта.
 */
export type HelpTexts = {
  /** Заголовок над кнопками разделов в оглавлении справки. */
  readonly heading: string;
  /** Подпись кнопки «К справке» в разделе. */
  readonly index: string;
  /** Подпись кнопки «Вернуться» к делу. */
  readonly resume: string;
  readonly buttons: SectionTexts<{
    readonly last: string;
    readonly back: Slot<'back'>;
    readonly stale: Slot<'home'> & Slot<'retry'>;
  }>;
  readonly input: SectionTexts<{
    readonly answer: string;
    readonly steps: Slot<'next'> & Slot<'prev'>;
    readonly cancel: Slot<'cancel'>;
    readonly resume: Slot<'resume'> & Slot<'restart'>;
  }>;
  readonly more: SectionTexts<{
    readonly more: Slot<'more'>;
    /** Есть выбор номерами в представлениях. */
    readonly numbers: string;
  }>;
  readonly notices: SectionTexts<{
    readonly first: string;
    /** Мессенджер правит сообщения. */
    readonly press: string;
  }>;
  readonly commands: SectionTexts<{
    readonly help: Slot<'command'>;
    readonly cancel: Slot<'command'>;
    readonly back: Slot<'command'>;
    /** Спека бесед называет команду входа (`ConversationsSpec.start`). */
    readonly start: Slot<'command'> & Slot<'entry'>;
    /** Беседа выдаёт ссылки на экран. */
    readonly link: Slot<'command'>;
  }>;
};

/** Строка раздела: по ключу продукт задаёт свой текст. */
export type HelpSectionLine = {
  readonly key: string;
  readonly text: string;
};

/** Раздел справки о беседе: ключ, подпись и строки по порядку. */
export type HelpSection = {
  readonly key: HelpSectionKey;
  readonly label: string;
  readonly lines: readonly HelpSectionLine[];
};

/**
 * Команда входа «в начало» у мессенджера: слово команды, как его набирает
 * человек, и имя входа приложения, на который она ведёт. Передаёт проект;
 * строит её таблица точек входа пакета мессенджера из точек проекта.
 */
export type ConversationStart = {
  readonly command: string;
  readonly entry: string;
};

/** Из чего собираются разделы: приложение, представления, мессенджер и спека бесед. */
export type HelpSectionsSpec = {
  readonly app: AnyUiAppDef;
  readonly views: AppChatViews;
  readonly capabilities: MessengerCapabilities;
  /** Беседа выдаёт ссылки на экран (`ConversationsSpec.links` задан). */
  readonly links: boolean;
  /** Команда входа; нет — строки `start` нет. */
  readonly start?: ConversationStart;
  /** Тексты справки; нет — `HELP_SECTION_TEXTS`. */
  readonly texts?: HelpTexts;
};

/** Сообщение справки о беседе: оглавление или раздел, разделы и тексты. */
export type HelpPage = {
  /** Справка экрана или общая — текст оглавления над заголовком разделов. */
  readonly body: string;
  readonly sections: readonly HelpSection[];
  /** Открыто оглавление или раздел. */
  readonly open: HelpSectionKey | 'index';
  /** Есть живой экран: последняя кнопка — «Вернуться», иначе «В начало». */
  readonly live: boolean;
  /** Посреди ввода: «Ввод и отмена» — первым среди разделов. */
  readonly wizard: boolean;
  readonly texts: HelpTexts;
};

/** Превью справки о беседе без беседы (`MessagePreview.help`): что было бы у беседы. */
export type HelpPreview = {
  readonly app: AnyUiAppDef;
  /** Вид живого экрана; нет — общая справка и «В начало». */
  readonly view?: InstanceView;
  /** Посреди ввода: «Ввод и отмена» — первым. */
  readonly wizard?: boolean;
  /** Беседа выдаёт ссылки на экран. */
  readonly links?: boolean;
  readonly start?: ConversationStart;
  /** Тексты продукта; нет — `HELP_SECTION_TEXTS`. */
  readonly texts?: HelpTexts;
};

/** Превью справки: оглавление и каждый раздел по порядку. */
export type HelpPreviewMessages = {
  readonly index: Message;
  readonly sections: readonly {
    readonly key: HelpSectionKey;
    readonly message: Message;
  }[];
};
