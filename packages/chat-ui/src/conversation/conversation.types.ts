import type { Identified, Trace } from 'dmg-core';
import type {
  AddressJson,
  AnyUiAppDef,
  AppCodeLoaders,
  NotificationActions,
  RenderContext,
  ScreenRuntime,
  UiObserver,
} from 'dmg-ui';
import type {
  DeliveredNotification,
  PersonPlaces,
  RecipientCallers,
  ServerContext,
  UiServer,
} from 'dmg-ui/server';
import type { Accent, Message, MessageOption } from '../message/message.types';
import type {
  MessageHandle,
  MessengerPort,
} from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';
import type { WizardAct, WizardJson } from '../wizard/wizard.types';
import type { ConversationStore } from './conversation-store.types';
import type { OLD_HELP_SECTIONS } from './help-deck.const';
import type { HelpTexts } from './help-deck.types';

// Данные беседы — простые объекты JSON, классы работают над ними: сигналы
// мессенджера, записи таблицы ссылок, снимок беседы; спеки беседы и узла
// бесед. Таблица ссылок — D-UI-44, снимок —
// D-UI-45.

/** Вид вложения: только место, до действия не доводится. */
export type AttachmentKind = 'file' | 'audio' | 'image' | 'video';

/** Вложение: вид и непрозрачный идентификатор содержимого у мессенджера. */
export type Attachment = {
  readonly kind: AttachmentKind;
  readonly handle: string;
};

/** Общая часть каждого сигнала. */
export type SignalHead = {
  /** Идентификатор для отсева повтора: уникален у мессенджера; до `MAX_SIGNAL_ID` символов. */
  readonly id: string;
  /** Собеседник — ключ беседы; непрозрачная строка мессенджера; не пустая, до `MAX_PEER_LENGTH` символов. */
  readonly peer: string;
  /** Личность транспорта отправителя; uuid даёт порт проекта `people`. */
  readonly sender: string;
};

/** Сигнал беседы: данные, которые мессенджер строит из своего апдейта. */
export type ConversationSignal =
  | (SignalHead & {
      readonly kind: 'enter';
      readonly entry: string;
      /**
       * Код ссылки на экран (D-UI-127): у узла со ссылками (`links`) код по
       * `LINK_CODE` открывает адрес из хранилища вместо входа `entry`;
       * отказ — заметка «Ссылка не найдена.» и вход `entry`. Нет `links` —
       * не читается; пустая строка — как без параметра. Внешние данные: до
       * `MAX_SIGNAL_TEXT` символов.
       */
      readonly param?: string;
      /** Текст после команды; читает вход с `text: true`. До MAX_SIGNAL_TEXT; пустой — обычный вход. */
      readonly text?: string;
    })
  /**
   * Вход по адресу от проекта (D-UI-127): мост подаёт его, как сигнал
   * `enter`; мессенджеры из апдейтов его не строят. Адрес проходит
   * `AddressCodec.decode`, путь сброшен; не декодировался — заметка «Ссылка
   * не найдена.» и вход home. JSON адреса — до `MAX_SIGNAL_TEXT` знаков.
   */
  | (SignalHead & { readonly kind: 'open'; readonly address: AddressJson })
  | (SignalHead & {
      readonly kind: 'text';
      readonly text: string;
      /**
       * Тот же текст строкой с лёгким markdown: оформление мессенджера
       * переведено в знаки, набранные знаки — тоже разметка. Берёт его только
       * поле с меткой `fieldMarked`; ключа нет — равен `text`. Внешние данные:
       * длиннее `MAX_SIGNAL_TEXT` — не читается.
       */
      readonly marked?: string;
      /**
       * Цитата: handle процитированного сообщения у мессенджера. При живом
       * экране цитата не на сообщение его места (уведомление, прежний экран)
       * — заметка-отказ, текст не ввод; ключа нет — текст как прежде.
       * Внешние данные: до `MAX_SIGNAL_ID` символов.
       */
      readonly replyTo?: MessageHandle;
      /**
       * handle самого сообщения собеседника у мессенджера (как handle
       * исходящих): по нему беседа просит удалить текст, пришедший в
       * поле-секрет (`MessengerPort.erase`). Ключа нет — не удаляется; в
       * снимок и лог не идёт. Внешние данные: до `MAX_SIGNAL_ID` символов.
       */
      readonly handle?: MessageHandle;
    })
  | (SignalHead & {
      readonly kind: 'press';
      readonly ref: string;
      /** Идентификатор нажатия для ответа порта; непрозрачен, в лог не идёт. */
      readonly press: string;
    })
  | (SignalHead & {
      readonly kind: 'attachment';
      readonly attachment: Attachment;
    })
  | (SignalHead & { readonly kind: 'cancel' })
  /** «Назад» собеседника: у мессенджеров — команда или жест, не нажатие варианта. */
  | (SignalHead & { readonly kind: 'back' })
  /**
   * Справка собеседника (D-UI-107): команда мессенджера, переведённая в
   * сигнал. Ответ — заметка со справкой живого экрана (без него — общая);
   * состояние беседы не меняется.
   */
  | (SignalHead & { readonly kind: 'help' })
  /**
   * Ссылка на живой экран (D-UI-127): ответ — заметка с URL кода адреса
   * экрана (без состояния и пути); состояние беседы не меняется, как у
   * справки. Нет экрана — «Здесь нет экрана для ссылки.», нет `links` —
   * «Ссылки здесь не выдаются.».
   */
  | (SignalHead & { readonly kind: 'link' });

/** Номер экрана или черновика беседы: растёт с каждым открытым экраном и начатым черновиком, хранится в снимке. */
export type Serial = number;

/** Значение варианта поля входа. */
export type ChoiceValue = string | number | boolean;

/** Чем кончилось дело кнопки уведомления: ответ на нажатие и строка после него. */
export type NoticeSettled = {
  readonly reply: string;
  readonly note?: string;
};

/** Запись таблицы ссылок: ссылка и цель; экран и черновик — номерами беседы. */
export type RefEntry =
  | {
      readonly ref: string;
      readonly kind: 'action';
      readonly screen: Serial;
      readonly revision: number;
      readonly action: string;
      readonly label: string;
    }
  | {
      readonly ref: string;
      readonly kind: 'local';
      readonly screen: Serial;
      readonly revision: number;
      readonly local: string;
      readonly label: string;
    }
  | {
      readonly ref: string;
      readonly kind: 'confirm';
      readonly screen: Serial;
      readonly revision: number;
      readonly action: string;
      readonly yes: boolean;
      /** Собранный вход — данные собеседника: только в снимке, не в логе; у действия без полей нет. */
      readonly input?: unknown;
      /** Номер мастера, чей вход подтверждается: «Да» — повторная отправка живого мастера. */
      readonly draft?: Serial;
      readonly label: string;
    }
  | {
      readonly ref: string;
      readonly kind: 'choice';
      readonly draft: Serial;
      readonly field: string;
      readonly value: ChoiceValue;
      readonly label: string;
    }
  /**
   * Кнопка мастера черновика `draft`: шаг, отправка, отмена и продолжение.
   * `at` — имя поля или пустая строка у итога.
   */
  | {
      readonly ref: string;
      readonly kind: 'wizard';
      readonly draft: Serial;
      readonly at: string;
      readonly act: WizardAct;
      readonly label: string;
      /** Ревизия показа — только у «Отправить» (D-UI-267). */
      readonly revision?: number;
    }
  | {
      readonly ref: string;
      readonly kind: 'page';
      readonly of: 'screen' | 'field';
      readonly owner: Serial;
      readonly page: number;
      readonly label: string;
    }
  | {
      readonly ref: string;
      readonly kind: 'open';
      readonly address: AddressJson;
      readonly label: string;
    }
  /**
   * Кнопка действия уведомления: нажатие исполняет `action` уведомления
   * `notification` с входом `input` — без живого экрана, как `open`. Вход —
   * данные собеседника: только в снимке, не в логе. `reply` — готовый ответ
   * на успех с подстановками из данных уведомления (D-UI-175), тоже данные
   * собеседника; ключа нет без подстановки и в снимках до `0.35.0`.
   * `message` — дошедшее сообщение уведомления (D-UI-150): его правят на
   * месте после нажатия; ключа нет у записи до доставки и в снимках до
   * `0.18.0`.
   */
  | {
      readonly ref: string;
      readonly kind: 'notice';
      readonly notification: string;
      readonly action: string;
      readonly input: unknown;
      readonly reply?: string;
      readonly label: string;
      readonly message?: NoticeMessage;
      /** Дело кнопки вызвано, а ответа ещё нет: пишется только записью в снимок. */
      readonly begun?: true;
      /**
       * Дело кнопки кончено, а сообщение уведомления ещё не правлено: нажатие
       * повторяет правку и ответ, дела не зовёт (D-UI-296).
       */
      readonly settled?: NoticeSettled;
    }
  /**
   * Строка действия строки живого экрана `screen` (D-UI-129): нажатие
   * исполняет `action` с входом строки. Вход — данные собеседника: только в
   * снимке, не в логе.
   */
  | {
      readonly ref: string;
      readonly kind: 'row';
      readonly screen: Serial;
      readonly revision: number;
      readonly action: string;
      readonly input: unknown;
      readonly label: string;
    }
  /**
   * Отключённое действие или локальное действие живого экрана `screen`
   * (D-UI-105): без ревизии и без причины — причину на нажатие беседа берёт
   * из живого вида.
   */
  | {
      readonly ref: string;
      readonly kind: 'disabled';
      readonly screen: Serial;
      readonly name: string;
      readonly label: string;
    }
  /** «Назад» живого экрана `screen`: с другого экрана — «Эта кнопка устарела.». */
  | {
      readonly ref: string;
      readonly kind: 'back';
      readonly screen: Serial;
      readonly label: string;
    }
  | { readonly ref: string; readonly kind: 'home'; readonly label: string }
  /**
   * Кнопка справки: карточка `card`, справка по месту (`index` без `card` и
   * `message` — кнопка вида) или «Вернуться» к делу. `message` — дошедшее
   * сообщение справки (как у `notice`, D-UI-150): карточка правит его на
   * месте; ключа нет до доставки. `card` — отдельным ключом, а не целью:
   * прежняя версия пакета принимает такой снимок (D-UI-233).
   */
  | {
      readonly ref: string;
      readonly kind: 'help';
      readonly to: HelpTarget;
      readonly card?: string;
      readonly label: string;
      readonly message?: NoticeMessage;
    };

/** Куда ведёт кнопка справки: справка, «Вернуться» или раздел прежней версии (`OLD_HELP_SECTIONS`). */
export type HelpTarget =
  | 'index'
  | 'resume'
  | (typeof OLD_HELP_SECTIONS)[number];

/** Запись кнопки справки о беседе. */
export type HelpEntry = Extract<RefEntry, { readonly kind: 'help' }>;

/** Запись шага черновика: вариант поля, кнопка мастера, «Ещё» вариантов поля. */
export type StepEntry =
  | {
      readonly ref: string;
      readonly kind: 'choice';
      readonly draft: Serial;
      readonly field: string;
      readonly value: ChoiceValue;
      readonly label: string;
    }
  | {
      readonly ref: string;
      readonly kind: 'wizard';
      readonly draft: Serial;
      readonly at: string;
      readonly act: WizardAct;
      readonly label: string;
      /** Ревизия показа — только у «Отправить» (D-UI-267). */
      readonly revision?: number;
    }
  | {
      readonly ref: string;
      readonly kind: 'page';
      readonly of: 'field';
      readonly owner: Serial;
      readonly page: number;
      readonly label: string;
    };

/** Запись кнопки действия уведомления. */
export type NoticeEntry = Extract<RefEntry, { readonly kind: 'notice' }>;

/** Дошедшее сообщение уведомления (D-UI-150): handle мессенджера и ссылки всех его вариантов. */
export type NoticeMessage = {
  readonly handle: MessageHandle;
  readonly refs: readonly string[];
};

/** Цель без ссылки — то, что передаётся в `RefTable.add`; варианты те же, что у `RefEntry`. */
export type RefTarget =
  | {
      readonly kind: 'action';
      readonly screen: Serial;
      readonly revision: number;
      readonly action: string;
      readonly label: string;
    }
  | {
      readonly kind: 'local';
      readonly screen: Serial;
      readonly revision: number;
      readonly local: string;
      readonly label: string;
    }
  | {
      readonly kind: 'confirm';
      readonly screen: Serial;
      readonly revision: number;
      readonly action: string;
      readonly yes: boolean;
      readonly input?: unknown;
      readonly draft?: Serial;
      readonly label: string;
    }
  | {
      readonly kind: 'choice';
      readonly draft: Serial;
      readonly field: string;
      readonly value: ChoiceValue;
      readonly label: string;
    }
  | {
      readonly kind: 'wizard';
      readonly draft: Serial;
      readonly at: string;
      readonly act: WizardAct;
      readonly label: string;
      /** Ревизия показа — только у «Отправить» (D-UI-267). */
      readonly revision?: number;
    }
  | {
      readonly kind: 'page';
      readonly of: 'screen' | 'field';
      readonly owner: Serial;
      readonly page: number;
      readonly label: string;
    }
  | {
      readonly kind: 'open';
      readonly address: AddressJson;
      readonly label: string;
    }
  | {
      readonly kind: 'notice';
      readonly notification: string;
      readonly action: string;
      readonly input: unknown;
      readonly reply?: string;
      readonly label: string;
    }
  | {
      readonly kind: 'row';
      readonly screen: Serial;
      readonly revision: number;
      readonly action: string;
      readonly input: unknown;
      readonly label: string;
    }
  | {
      readonly kind: 'disabled';
      readonly screen: Serial;
      readonly name: string;
      readonly label: string;
    }
  | { readonly kind: 'back'; readonly screen: Serial; readonly label: string }
  | { readonly kind: 'home'; readonly label: string }
  | {
      readonly kind: 'help';
      readonly to: HelpTarget;
      readonly card?: string;
      readonly label: string;
    };

/** Живое место беседы в снимке: сообщения последнего показа, положение, след и последнее сообщение. */
export type PlaceJson = {
  /** Сообщения живого места — последнего показа вида или шага, по порядку. */
  readonly handles: readonly MessageHandle[];
  /** Живое место последнее в беседе; нет — нет. */
  readonly latest?: boolean;
  /** SHA-256 (hex) ключа следа в истории, если место показывает вид экрана со следом. */
  readonly history?: string;
  /** Последнее сообщение места со ссылками — для `retire` после перезапуска. */
  readonly message?: Message;
  /** Последний показ в место не дошёл; нет — дошёл. */
  readonly missed?: boolean;
};

/** Живой экран беседы в снимке. */
export type LiveScreenJson = {
  readonly serial: Serial;
  /** Снимок экземпляра ядра как есть: адрес, состояние и ревизию проверяет `ScreenRuntime.restore`. */
  readonly instance: unknown;
  /** Отпечаток вида, показанного последним (`ScreenFingerprint`). */
  readonly shown: string;
  /** Страница вариантов экрана при листании. */
  readonly page: number;
  /**
   * Экран под сомнением: показанное не отвечает, что с делом; `unsure` — и
   * исход неизвестен. `shown` под сомнением пуст.
   */
  readonly doubt?: { readonly unsure: boolean; readonly repeat?: true };
  /**
   * Отправка под сомнением уже повторена: кнопки ввода ревизий по `to`
   * включительно дела не зовут; `unsure` — исход дела неизвестен.
   */
  readonly resent?: { readonly to: number; readonly unsure: boolean };
} & PlaceJson;

/**
 * Черновик входа в снимке: мастер — чья цель собирается, форма, курсор и
 * страница вариантов. Форму проверяет ядро (`InputForm.fromJson`).
 */
export type DraftJson = WizardJson;

/** Снимок беседы: данные по схеме `ConversationSnapshotSchema`. */
export type ConversationSnapshot = {
  readonly version: 2;
  /** uuid владельца беседы — сверка с личностью сигнала, а не её источник. */
  readonly person: string;
  /** Последний выданный номер экрана и черновика. */
  readonly serial: Serial;
  /** Не больше `MAX_REFS`, старые первыми. */
  readonly refs: readonly RefEntry[];
  /** Не больше `MAX_SEEN`, каждый не длиннее `MAX_SIGNAL_ID`. */
  readonly seen: readonly string[];
  /** Ключи отсева уведомлений (SHA-256 hex), не больше `MAX_NOTIFIED`, старые первыми; пустой — поля нет. */
  readonly notified?: readonly string[];
  readonly screen?: LiveScreenJson;
  readonly draft?: DraftJson;
  /**
   * Снимок прочитан читателем версии 1 (`LegacySnapshot`), и в нём был
   * черновик: первый сигнал беседы ответит `WIZARD_TEXTS.legacy`. Схема
   * снимка признак не пишет — его ставит только читатель, снимок его не
   * сохраняет.
   */
  readonly interrupted?: boolean;
  /**
   * Путь переходов: снимки экземпляров ядра, старые первыми, не больше
   * `MAX_PATH`; состояние экранов — данные собеседника. Пустой путь — поля нет.
   */
  readonly path?: readonly unknown[];
};

/** Сообщение шага или итога мастера в предпросмотре: имя поля или пустая строка у итога. */
export type WizardPreviewMessage = {
  readonly at: string;
  readonly message: Message;
};

/** Раскладка вариантов под лимит мессенджера (`OptionLayout`). */
export type Layout =
  /** Все варианты — кнопками. */
  | { readonly kind: 'all' }
  /** Кнопки страницы и «Ещё» по кругу. */
  | { readonly kind: 'pages'; readonly size: number; readonly count: number }
  /** Номера в тексте и «Ещё», если страниц больше одной. */
  | { readonly kind: 'numbers'; readonly size: number; readonly count: number };

/** След на каждый сигнал беседы. */
export type SignalTraces = {
  next(): Trace;
};

/**
 * Выдаватель ссылок у сообщений (`ConversationReplies.option`): ссылку на
 * цель выдаёт он, а не тот, кто строит сообщение. Мастеру и предпросмотру
 * нужен только этот метод — таблица ссылок беседы им не видна.
 */
export type RefIssuer = {
  option(
    label: string,
    target: RefTarget,
    accent?: Accent,
    row?: string,
  ): MessageOption;
};

/** Контекст рендера личности беседы на сигнал. */
export type ConversationContexts = {
  context(trace: Trace): Promise<RenderContext>;
};

/**
 * Ответ на текст, которого экран не ждёт: `above` — экран с кнопками стоит
 * выше; `bare` — нажать выше нечего (экран без кнопок) или ответ идёт
 * первым абзацем вида, кнопки — под ним.
 */
export type NoTextTexts = {
  readonly above: string;
  readonly bare: string;
};

/**
 * Замена текстов беседы собеседнику: `closed` — кнопка ушедшего экрана,
 * `unknownRef` — ссылки нет в таблице беседы; `noText` — ответ на текст,
 * которого экран не ждёт (D-UI-228), оба случая вместе; `help` — тексты
 * справки о беседе своим голосом, полным набором (`HelpTexts`). Только текст
 * собеседнику: записи лога остаются прежними.
 */
export type ConversationTextOverrides = {
  readonly closed?: string;
  readonly unknownRef?: string;
  readonly noText?: NoTextTexts;
  readonly help?: HelpTexts;
};

/**
 * Порт проекта: хранилище ссылок на экран, код ↔ адрес (D-UI-127). Формат
 * кода `LINK_CODE` гарантирует только беседа: хранилище, которое держит код
 * именем файла или ключом, само проверяет `LINK_CODE` в `get` и `put` — его
 * могут звать и мимо беседы. `get` — данные JSON, как после круга через JSON
 * (беседа снова проверяет их `AddressCodec.decode`); нет записи —
 * `undefined`. `put` — новая запись: беседа зовёт его, только когда под
 * кодом записи нет. Бросок — отказ ссылки, не беседы.
 */
export type LinkStore = {
  get(code: string): Promise<AddressJson | undefined>;
  put(code: string, address: AddressJson): Promise<void>;
};

/** Почему код или адрес не открыт: формат кода, нет записи, адрес не декодирован, сбой порта. */
export type LinkRejection = 'format' | 'unknown' | 'address' | 'port';

/** Шаг выдачи ссылки, на котором случился бросок: код адреса, чтение и запись хранилища, URL проекта. */
export type LinkOperation = 'code' | 'get' | 'put' | 'url';

/** Ссылки на экран у узла бесед (D-UI-127): хранилище кодов и URL кода — его строит пакет мессенджера (D-UI-100). */
export type ConversationLinks = {
  readonly store: LinkStore;
  readonly url: (code: string) => string;
};

/** Всё, что нужно одной беседе одного собеседника; собирает узел бесед. */
export type ConversationSpec = {
  readonly app: AnyUiAppDef;
  readonly runtime: ScreenRuntime;
  /** Исполнитель действий уведомления на порте сессии личности собеседника. */
  readonly actions: NotificationActions;
  readonly contexts: ConversationContexts;
  readonly traces: SignalTraces;
  /** Представления приложения мессенджера; сборщик показа строит беседа. */
  readonly views: AppChatViews;
  /** У узла бесед — `LimitedMessenger`. */
  readonly messenger: MessengerPort;
  readonly logger: ServerContext['logger'];
  readonly peer: string;
  /** uuid владельца беседы. */
  readonly person: string;
  /** Вход «в начало»: после выхода, отказа адреса и невосстановленного экрана. */
  readonly home: string;
  /** Эпоха ссылок на каждое воплощение беседы. */
  readonly epochs: () => string;
  /** Id запросов формы мастера: тот же генератор, что у ключей следов; нет — случайный. */
  readonly requestIds?: () => string;
  /** Отложенный вызов «ответ готовится», возвращает отмену; по умолчанию — таймер среды. */
  readonly after?: (ms: number, run: () => void) => () => void;
  /** Проактивный показ отработал: узел бесед пишет снимок; без обработчика беседа живёт без узла. */
  readonly shown?: () => void;
  /**
   * Дело сейчас уйдёт в UC: узел записывает снимок, в нём — отметка. Не
   * бросает. Пишет мимо очереди собеседника: дело идёт внутри неё, и
   * постановка в неё взаимно заблокировала бы обоих.
   */
  readonly begun?: () => Promise<void>;
  /** Замена текстов устаревшей кнопки собеседнику; нет — тексты беседы. */
  readonly texts?: ConversationTextOverrides;
  /** Ссылки на экран; нет — `/link` отвечает «Ссылки здесь не выдаются.», `enter.param` не читается. */
  readonly links?: ConversationLinks;
};

/** Узел бесед одного приложения мессенджера. */
export type ConversationsSpec<U extends Identified> = {
  readonly app: AnyUiAppDef;
  readonly codes: AppCodeLoaders;
  readonly server: UiServer<U>;
  readonly views: AppChatViews;
  readonly observer: UiObserver;
  /** Узел сам оборачивает порт в `LimitedMessenger`. */
  readonly messenger: MessengerPort;
  /** Одно хранилище — на одно приложение мессенджера. */
  readonly store: ConversationStore;
  readonly logger: ServerContext['logger'];
  /** Личность транспорта → uuid; не знаем — `undefined`. Единственный источник личности. */
  readonly people: (sender: string) => Promise<string | undefined>;
  /** uuid → собеседник в этом мессенджере (личный чат); нет — `undefined`. Обратный к `people`. */
  readonly peers: (person: string) => Promise<string | undefined>;
  /**
   * Прислать уведомление без звука (D-UI-291): решает получатель, имя, след и
   * час. Нет порта, `false`, бросок или отказ промиса — со звуком. Зовётся
   * до очереди собеседника, в том числе на повтор события.
   */
  readonly quiet?: (
    notice: DeliveredNotification,
  ) => boolean | Promise<boolean>;
  readonly callers: RecipientCallers<U>;
  readonly places: PersonPlaces;
  /** Вход «в начало»; по умолчанию `start`. */
  readonly home?: string;
  /** Бесед в памяти; по умолчанию 1000. */
  readonly limit?: number;
  /**
   * Часы узла, возвращают отмену: «ответ готовится» и повторы чтения экрана
   * после молчания сервиса (D-UI-250); по умолчанию — таймер среды.
   */
  readonly after?: (ms: number, run: () => void) => () => void;
  /** Id запросов следа; по умолчанию — `crypto.randomUUID`. */
  readonly requestIds?: () => string;
  /** Эпохи ссылок; по умолчанию — случайные. */
  readonly epochs?: () => string;
  /** Свои слова в ответах собеседнику: устаревшая кнопка (D-UI-92), непринятый текст `noText` (D-UI-228), справка `help`; нет — тексты пакета. */
  readonly texts?: ConversationTextOverrides;
  /** Ссылки на экран (D-UI-127): `/link` и вход по коду; нет — ссылки не выдаются, `enter.param` не читается. */
  readonly links?: ConversationLinks;
};

/** Что вопрос подтверждения говорит сверх действия. */
export type Sending = {
  /** Первая строка: прежнее значение заменено. */
  readonly lead?: string;
  /** «Подпись: значение» того, что уйдёт. */
  readonly sent?: string;
};
