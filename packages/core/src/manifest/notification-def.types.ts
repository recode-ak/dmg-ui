import type {
  AnyErrorDef,
  AnyEventDef,
  AnyUseCaseDef,
  DefSpec,
  DefTexts,
} from 'dmg-core';
import type * as v from 'valibot';
import type { NormalizedSchema } from './normalized.types';
import type { NotificationAction } from './notification-action';
import type { NotificationDef } from './notification-def';
import type { NotificationLink } from './notification-link';
import type { NotificationNote } from './notification-note';
import type {
  AnyScreenDef,
  ItemTexts,
  NormalizedNote,
  NoteSpec,
  RepeatSpec,
} from './screen-def.types';
import type { NormalizedSocketAt, SocketAtSpec } from './socket-def.types';

/**
 * Поля места из выхода query UC: ключ сообщества и handle темы.
 * `topic` обязателен — без него уведомление ушло бы в общую ленту.
 */
export type PlaceRecipientFields = {
  readonly community: string;
  readonly topic: string;
};

/**
 * Получатели уведомления: `payload` — поля payload с `uuid` получателя;
 * `query` — поля выхода query UC (объект или элементы массива), вызванного
 * системой; `place` — строки `{ community, topic }` из выхода query UC —
 * адресат-место, а не человек; `input` — поле входа UC → поле payload.
 * Сверка — правило графа.
 */
export type RecipientsSpec =
  | {
      readonly from: 'payload';
      readonly fields: readonly string[];
    }
  | {
      readonly from: 'query';
      readonly uc: AnyUseCaseDef;
      readonly input: Readonly<Record<string, string>>;
      readonly fields: readonly string[];
    }
  | {
      readonly from: 'place';
      readonly uc: AnyUseCaseDef;
      readonly input: Readonly<Record<string, string>>;
      readonly place: PlaceRecipientFields;
    };

/** Получатели в нормализованной форме: UC — именем. */
export type NormalizedRecipients =
  | { readonly from: 'payload'; readonly fields: readonly string[] }
  | {
      readonly from: 'query';
      readonly uc: string;
      readonly input: Readonly<Record<string, string>>;
      readonly fields: readonly string[];
    }
  | {
      readonly from: 'place';
      readonly uc: string;
      readonly input: Readonly<Record<string, string>>;
      readonly place: PlaceRecipientFields;
    };

/** Пример уведомления; соответствие схеме проверяет правило графа, а не конструктор. */
export type NotificationExampleSpec = {
  readonly label: string;
  readonly description: string;
  readonly data: unknown;
  /**
   * Payload события по схеме `payload` события Def — по желанию: с ним
   * превью примера несёт переходы из `links` кода, без него —
   * только действия и ссылки наружу (D-UI-183). Сверяет UI-20.
   */
  readonly payload?: unknown;
};

/**
 * Действие уведомления: вызывает command UC от имени получателя. `input` —
 * поле входа UC → поле payload события (как `recipients.input`); `catches` —
 * отказы UC, которые считаются обычным ходом; `reply` — ответ на успех.
 * Сверка — правило графа.
 */
export type NotificationActionSpec = ItemTexts & {
  readonly uc: AnyUseCaseDef;
  readonly input: Readonly<Record<string, string>>;
  readonly catches?: readonly AnyErrorDef[];
  readonly reply: string;
  /** Повтор безвреден (D-UI-292), как у действия экрана. */
  readonly repeat?: RepeatSpec;
  readonly link?: never;
};

/**
 * Действие-ссылка уведомления: `link` — путь через точку к строковому полю
 * `data` уведомления, адрес наружу. Исполнения нет: ни UC, ни входа, ни
 * перехватов, ни ответа.
 * @see D-UI-168
 */
export type NotificationLinkSpec = ItemTexts & {
  readonly link: string;
  readonly uc?: never;
  readonly input?: never;
  readonly catches?: never;
  readonly reply?: never;
  readonly repeat?: never;
};

/**
 * Ссылка уведомления на экран со своей подписью: подпись говорит, что там
 * сделать («▶️ Продолжить анкету»), а не куда ведёт; без неё — `label`
 * экрана. Подпись — на пару «уведомление, экран».
 */
export type NotificationScreenLinkSpec = {
  readonly screen: AnyScreenDef;
  readonly label: string;
};

/** Спека уведомления: событие, получатели, чтение от имени получателя. */
export type NotificationSpec = DefSpec & {
  readonly event: AnyEventDef;
  readonly recipients: RecipientsSpec;
  /**
   * Кому — словами, как отвечают на вопрос «кому»: `['Студенту']`. Подпись
   * для человека; на адресацию (`recipients`) не влияет.
   * @see D-UI-223
   */
  readonly audience?: readonly [string, ...string[]];
  /** Query UC от имени получателя. */
  readonly reads: readonly AnyUseCaseDef[];
  readonly data: v.GenericSchema;
  /**
   * Экраны, на которые ведёт уведомление: экран или экран со своей подписью
   * ссылки; thunk — как `to` действия: взаимные ссылки иначе падают при
   * импорте.
   */
  readonly links?: () => readonly (AnyScreenDef | NotificationScreenLinkSpec)[];
  /** Действия уведомления: имя → действие с UC или действие-ссылка (D-UI-168). */
  readonly actions?: Readonly<
    Record<string, NotificationActionSpec | NotificationLinkSpec>
  >;
  /**
   * Места вкладов других модулей: показ вклада кладёт код уведомления по
   * пути `at` в `data` (`NotificationLoadContext.plugs`). Варианты вклада в
   * уведомлении не показываются и не исполняются: действия уведомления —
   * свои (`actions`, D-UI-147).
   */
  readonly sockets?: readonly SocketAtSpec[];
  /**
   * Заметки действий уведомления: что ещё изменилось после действия. Код
   * уведомления выбирает заметку по входу и выходу UC (`done`), канал
   * показывает её после ответа `reply`; форма — как у заметки экрана
   * (D-UI-175, D-UI-192).
   */
  readonly notes?: Readonly<Record<string, NoteSpec>>;
  readonly examples?: Readonly<Record<string, NotificationExampleSpec>>;
};

/**
 * Действие по его спеке: ссылка — `NotificationLink`, действие с UC —
 * `NotificationAction` своего UC (по нему `done` кода сужает выход).
 */
export type NotificationActionOf<A> = A extends { readonly link: string }
  ? NotificationLink
  : A extends { readonly uc: infer U extends AnyUseCaseDef }
    ? NotificationAction<U>
    : never;

/** Действия уведомления по ключам спеки. */
export type NotificationDefActions<S extends NotificationSpec> = {
  readonly [K in keyof NonNullable<S['actions']>]: NotificationActionOf<
    NonNullable<S['actions']>[K]
  >;
};

/** Заметки уведомления по ключам спеки. */
export type NotificationNotes<S extends NotificationSpec> = {
  readonly [K in keyof NonNullable<S['notes']>]: NotificationNote;
};

/** Любой Def уведомления — структурный тип публичных членов. */
export type AnyNotificationDef = {
  readonly [K in keyof NotificationDef]: NotificationDef[K];
};

/**
 * Действие уведомления в нормализованной форме: у действия с UC UC и ошибки —
 * именами; у ссылки — путь адреса (D-UI-168).
 */
export type NormalizedNotificationAction =
  | (ItemTexts & {
      readonly name: string;
      readonly uc: string;
      readonly input: Readonly<Record<string, string>>;
      /** Коды перехваченных ошибок. */
      readonly catches: readonly string[];
      readonly reply: string;
      /** Повтор безвреден (D-UI-292); у прочих действий ключа нет. */
      readonly repeat?: RepeatSpec;
    })
  | (ItemTexts & {
      readonly name: string;
      readonly link: string;
    });

/** Сериализуемая форма уведомления; ссылки — именами. */
export type NormalizedNotification = DefTexts & {
  readonly dmg: 'notification';
  readonly visible: boolean;
  readonly event: string;
  readonly recipients: NormalizedRecipients;
  /** Кому — словами; без `audience` в спеке ключа нет. */
  readonly audience?: readonly string[];
  readonly reads: readonly string[];
  readonly data: NormalizedSchema;
  readonly links: readonly string[];
  /** Свои подписи ссылок: имя экрана → подпись; ключа нет, когда своих подписей нет. */
  readonly linkLabels?: Readonly<Record<string, string>>;
  readonly actions: readonly NormalizedNotificationAction[];
  /** Места вкладов: место — именем; без мест ключа нет. */
  readonly sockets?: readonly NormalizedSocketAt[];
  /** Заметки действий; без заметок ключа нет. */
  readonly notes?: readonly NormalizedNote[];
  /** Имена примеров. */
  readonly examples: readonly string[];
};
