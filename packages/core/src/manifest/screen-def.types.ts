import type {
  AnyErrorDef,
  AnyEventDef,
  AnyUseCaseDef,
  DefSpec,
  DefTexts,
} from 'dmg-core';
import type * as v from 'valibot';
import type { ActionFieldsSpec, ActionInputOf } from './action-fields.types';
import type { NormalizedSchema } from './normalized.types';
import type { ScreenAction } from './screen-action';
import type { ScreenDef } from './screen-def';
import type { ScreenExit } from './screen-exit';
import type { ScreenLocal } from './screen-local';
import type { ScreenNote } from './screen-note';
import type { NormalizedSocketAt, SocketAtSpec } from './socket-def.types';

/**
 * Схема параметров адреса и состояния — объект без лишних ключей:
 * `v.object` отбросил бы лишнее молча.
 */
export type StrictSchema = v.StrictObjectSchema<
  v.ObjectEntries,
  v.ErrorMessage<v.StrictObjectIssue> | undefined
>;

/** Схема входа действия — объект полей. */
export type InputSchema =
  | v.ObjectSchema<v.ObjectEntries, v.ErrorMessage<v.ObjectIssue> | undefined>
  | StrictSchema;

/** Параметры экрана без поля `params` в спеке — пустой объект. */
export type EmptyParams = v.StrictObjectSchema<
  Record<string, never>,
  undefined
>;

/** Тексты элемента экрана; имя элемента — его ключ в спеке. */
export type ItemTexts = {
  readonly label: string;
  readonly description: string;
};

/**
 * Подсказка человеку: необязательный текст о том, как пользоваться
 * сторис, экраном, действием или локальным действием. Нет подсказки — ключа
 * нет ни в виде, ни в графе.
 */
export type HintText = {
  readonly hint?: string;
};

/**
 * Строки действия строки: `list` — путь к массиву в `data` через точку,
 * `key` — поле элемента, чьё значение идёт в единственное поле входа,
 * `label` — поле элемента с подписью (строка). Смысл выбора (D-UI-159):
 * `many` — множественный выбор (нажатие переключает отметку), `chosen` —
 * поле элемента (`boolean`) «отмечена сейчас», `line` — поле элемента
 * (строка) с полным описанием варианта для показа списком. Действия с
 * равным `list` — пара у строки (`rowGroups`): у каждого свои `key` и
 * `label`, строки — по месту в списке. Форму сверяет правило графа.
 */
export type RowSpec = {
  readonly list: string;
  readonly key: string;
  readonly label: string;
  readonly many?: true;
  readonly chosen?: string;
  readonly line?: string;
};

/**
 * Повтор безвреден (D-UI-292): второй вызов UC с тем же входом ничего не
 * добавит. Объект — со своими словами отказа.
 */
export type RepeatSpec = true | { readonly note: string };

/**
 * Действие экрана. Без `uc` — действие-переход (меню, листание). `to` — thunk: взаимные
 * ссылки экранов иначе падают при импорте. Свой экран в `to` не
 * объявляется — переход на него разрешён неявно. С `link` — действие-ссылка
 * (D-UI-168): адрес наружу, без исполнения.
 */
export type ActionSpec = ItemTexts &
  HintText & {
    readonly visible?: boolean;
    /**
     * Действие-ссылка (D-UI-168): путь через точку к строковому полю `data`
     * с адресом. Вместе с `uc`, `to`, `input`, `fields`, `confirm`, `row` —
     * бросок конструктора; шага кода у ссылки нет.
     */
    readonly link?: string;
    readonly input?: InputSchema;
    /** Command UC действия; что он command — правило графа. */
    readonly uc?: AnyUseCaseDef;
    /**
     * Форма из входа UC вместо `input`: схему входа действия собирает
     * `ActionFields` при определении экрана; требует `uc`.
     */
    readonly fields?: ActionFieldsSpec;
    readonly to?: () => readonly AnyScreenDef[];
    /** Подтверждение; тексты статичны, данные рисует представление. */
    readonly confirm?: ItemTexts;
    /**
     * Действие строки: объявлено один раз над элементом списка данных, вход —
     * ключ нажатой строки, подпись варианта — из строки. На одном списке их
     * может быть несколько: каналы ставят их у строки парой, в порядке Def.
     */
    readonly row?: RowSpec;
    /**
     * Повтор безвреден (D-UI-292): на молчание сервиса действие отвечает
     * «можно повторить», а не «исход неизвестен». Без `uc` — бросок
     * конструктора.
     */
    readonly repeat?: RepeatSpec;
    /**
     * Действие вместо возврата по пути: канал с возвратом по пути не
     * предлагает свой возврат, пока действие доступно, а просьбу вернуться
     * исполняет этим действием; одно на экран, без строки и ввода, не
     * основное — UI-48. Вместе с `link` — бросок конструктора.
     */
    readonly back?: true;
  };

/** Локальное действие: меняет состояние экрана, UC не вызывает. */
export type LocalSpec = ItemTexts &
  HintText & {
    readonly input?: InputSchema;
  };

/**
 * Выход экрана; выходы объявляет экран, а не действие: любое действие вправе
 * вернуть любой выход. `description` — вторая строка текста выхода; нет
 * ключа — выход из одной строки (R-61).
 */
export type ExitSpec = {
  readonly label: string;
  readonly description?: string;
  readonly data?: v.GenericSchema;
  /**
   * Заметка выхода: `false` — канал не показывает текст выхода перед видом
   * цели (выход-навигация: вид цели сам говорит, где человек). Тексты выхода
   * остаются для графа и документов. Нет ключа — заметка есть.
   * @see D-UI-162
   */
  readonly note?: false;
};

/**
 * Заметка экрана (D-UI-175): объявляет экран, как выход; действие уходит с
 * ней переходом `{ to, note }` из `done` или `caught`. Канал показывает
 * подпись с подстановками `{путь}` из `data` перед видом; описание — когда
 * заметка звучит (граф, документы).
 */
export type NoteSpec = ItemTexts & {
  readonly data?: v.GenericSchema;
};

/**
 * Событие перечитывания: `params` — параметр экземпляра → поле
 * payload, `subject` — поле payload с `uuid` субъекта, `any` — явное
 * «всем». Ключи — строки, их сверяют правила формы манифеста в графе.
 */
export type RefreshSpec = {
  readonly event: AnyEventDef;
  readonly params?: Readonly<Record<string, string>>;
  readonly subject?: string;
  readonly any?: true;
};

/**
 * `refresh` экрана и вклада: записи событий или прямой отказ
 * `{ never: 'почему' }` — причина непустая, подписок нет. Нужен ли отказ,
 * судит правило канала с долгоживущим экраном (PG-09 у страничного).
 */
export type RefreshDeclSpec =
  | readonly RefreshSpec[]
  | { readonly never: string };

/** Пример экрана; соответствие схемам проверяет правило графа, а не конструктор. */
export type ScreenExampleSpec = ItemTexts & {
  readonly params: unknown;
  readonly data: unknown;
  readonly state?: unknown;
};

/**
 * Перехваченная ошибка с полем: отказ ложится на поле входа действия, а не
 * уводит экран по переходу (D-UI-135).
 */
export type CatchFieldSpec = {
  readonly error: AnyErrorDef;
  readonly field: string;
  readonly form?: never;
};

/**
 * Перехваченная ошибка на форме: у действия с формой отказ остаётся на ней,
 * введённое цело, а `caught` кода экрана не зовётся (D-UI-235).
 */
export type CatchFormSpec = {
  readonly error: AnyErrorDef;
  readonly form: true;
  readonly field?: never;
};

/** Элемент `catches` экрана: код, код с полем или код на форме. */
export type CatchSpec = AnyErrorDef | CatchFieldSpec | CatchFormSpec;

/** Спека экрана. Без `params` — пустой объект, без `state` — состояния нет. */
export type ScreenSpec = DefSpec &
  HintText & {
    readonly params?: StrictSchema;
    /** Query UC загрузки; что они query — правило графа. */
    readonly reads: readonly AnyUseCaseDef[];
    readonly data: v.GenericSchema;
    readonly state?: StrictSchema;
    readonly actions?: Readonly<Record<string, ActionSpec>>;
    readonly locals?: Readonly<Record<string, LocalSpec>>;
    /** Имя основного действия; что оно есть в `actions` — правило графа. */
    readonly primary?: string;
    /**
     * Экран — разговор: просьба прервать исполняет действие `end`, введённое и
     * показанное канал не хранит. Своё в `params` и `state` хранится — текста
     * разговора там не держать. UI-53.
     */
    readonly talk?: { readonly end: string };
    readonly exits?: Readonly<Record<string, ExitSpec>>;
    /** Заметки действий экрана (D-UI-175). */
    readonly notes?: Readonly<Record<string, NoteSpec>>;
    /** События, по которым экран перечитывается, или отказ с причиной. */
    readonly refresh?: RefreshDeclSpec;
    /**
     * Коды отказа, у которых на экране свой ответ; код с `field` — отказ на
     * поле, с `form` — на форме.
     */
    readonly catches?: readonly CatchSpec[];
    /** Места вкладов других модулей на экране. */
    readonly sockets?: readonly SocketAtSpec[];
    readonly examples?: Readonly<Record<string, ScreenExampleSpec>>;
  };

/** Схема параметров по спеке: объявленная или пустой объект. */
export type ParamsSchemaOf<S extends ScreenSpec> = S extends {
  readonly params: infer P extends StrictSchema;
}
  ? P
  : EmptyParams;

/** Схема состояния по спеке; без `state` — `undefined`. */
export type StateSchemaOf<S extends ScreenSpec> = S extends {
  readonly state: infer P extends StrictSchema;
}
  ? P
  : undefined;

/** Схема входа действия или локального действия по его спеке. */
export type InputSchemaOf<A extends LocalSpec> = A extends {
  readonly input: infer I extends InputSchema;
}
  ? I
  : undefined;

/** Def UC действия по его спеке; действие без `uc` — `undefined`. */
export type UcOf<A extends ActionSpec> = A extends {
  readonly uc: infer U extends AnyUseCaseDef;
}
  ? U
  : undefined;

/** Путь ссылки по спеке действия; действие не ссылка — `undefined` (D-UI-168). */
export type LinkOf<A extends ActionSpec> = A extends {
  readonly link: infer L extends string;
}
  ? L
  : undefined;

/** Действия экрана по ключам спеки. */
export type ScreenActions<S extends ScreenSpec> = {
  readonly [K in keyof NonNullable<S['actions']>]: ScreenAction<
    ActionInputOf<NonNullable<S['actions']>[K]>,
    UcOf<NonNullable<S['actions']>[K]>,
    LinkOf<NonNullable<S['actions']>[K]>
  >;
};

/** Локальные действия экрана по ключам спеки. */
export type ScreenLocals<S extends ScreenSpec> = {
  readonly [K in keyof NonNullable<S['locals']>]: ScreenLocal<
    InputSchemaOf<NonNullable<S['locals']>[K]>
  >;
};

/** Выходы экрана по ключам спеки. */
export type ScreenExits<S extends ScreenSpec> = {
  readonly [K in keyof NonNullable<S['exits']>]: ScreenExit;
};

/** Заметки экрана по ключам спеки. */
export type ScreenNotes<S extends ScreenSpec> = {
  readonly [K in keyof NonNullable<S['notes']>]: ScreenNote;
};

/**
 * Любой Def экрана — структурно, по публичным членам. Без `at`: метод с
 * типом входа ломает вариантность (как `command` у `AnyUseCaseDef`).
 * Схемы, действия и локальные действия — общего вида: схемы valibot
 * инвариантны, конкретный экран иначе к нему не присваивается.
 */
export type AnyScreenDef = {
  readonly [K in Exclude<
    keyof ScreenDef,
    'at' | 'params' | 'state' | 'actions' | 'locals'
  >]: ScreenDef[K];
} & {
  readonly params: v.GenericSchema;
  readonly state: v.GenericSchema | undefined;
  readonly actions: Readonly<Record<string, ScreenAction>>;
  readonly locals: Readonly<Record<string, ScreenLocal>>;
};

/** Параметры адреса экрана — выход схемы `params`. */
export type ParamsOf<D extends AnyScreenDef> = v.InferOutput<D['params']>;

/** Данные загрузки экрана. */
export type DataOf<D extends AnyScreenDef> = v.InferOutput<D['data']>;

/** Состояние экрана; без схемы состояния — `undefined`. */
export type StateOf<D extends AnyScreenDef> = D['state'] extends v.GenericSchema
  ? v.InferOutput<D['state']>
  : undefined;

/** Сериализуемая форма действия; переходы — именами экранов. */
export type NormalizedAction = DefTexts &
  HintText & {
    readonly visible: boolean;
    readonly input: NormalizedSchema | undefined;
    readonly uc: string | undefined;
    readonly to: readonly string[];
    readonly confirm: ItemTexts | undefined;
    /** Строки действия строки; у прочих действий ключа нет. */
    readonly row?: RowSpec;
    /** Путь адреса действия-ссылки (D-UI-168); у прочих действий ключа нет. */
    readonly link?: string;
    /** Действие вместо возврата по пути (UI-48); у прочих действий ключа нет. */
    readonly back?: true;
    /** Повтор безвреден (D-UI-292); у прочих действий ключа нет. */
    readonly repeat?: RepeatSpec;
  };

/** Сериализуемая форма локального действия. */
export type NormalizedLocal = DefTexts &
  HintText & {
    readonly input: NormalizedSchema | undefined;
  };

/** Сериализуемая форма выхода. */
export type NormalizedExit = {
  readonly name: string;
  readonly label: string;
  /** Нет ключа — выход из одной строки (R-61). */
  readonly description?: string;
  readonly data: NormalizedSchema | undefined;
  /** Только у выхода без заметки (D-UI-162); иначе ключа нет. */
  readonly note?: false;
};

/** Сериализуемая форма заметки экрана (D-UI-175). */
export type NormalizedNote = DefTexts & {
  readonly data: NormalizedSchema | undefined;
};

/** Сериализуемая форма записи перечитывания; событие — именем. */
export type NormalizedRefresh = {
  readonly event: string;
  readonly params: Readonly<Record<string, string>>;
  readonly subject: string | undefined;
  readonly any: boolean;
};

/** Сериализуемая форма экрана: схемы — JSON Schema, ссылки — именами. */
export type NormalizedScreen = DefTexts &
  HintText & {
    readonly dmg: 'screen';
    readonly visible: boolean;
    readonly params: NormalizedSchema;
    readonly reads: readonly string[];
    readonly data: NormalizedSchema;
    readonly state: NormalizedSchema | undefined;
    readonly actions: readonly NormalizedAction[];
    readonly locals: readonly NormalizedLocal[];
    readonly primary: string | undefined;
    /** Экран-разговор (UI-53); у прочих экранов ключа нет. */
    readonly talk?: { readonly end: string };
    readonly exits: readonly NormalizedExit[];
    /** Заметки экрана (D-UI-175); без заметок ключа нет. */
    readonly notes?: readonly NormalizedNote[];
    readonly refresh: readonly NormalizedRefresh[];
    /** Почему экран сам не обновляется; без отказа ключа нет. */
    readonly refreshNever?: string;
    /** Коды ошибок. */
    readonly catches: readonly string[];
    /** Код ошибки → поле входа; без привязок ключа нет. */
    readonly catchFields?: Readonly<Record<string, string>>;
    /** Коды на форме (D-UI-235); без них ключа нет. */
    readonly catchForms?: readonly string[];
    /** Места вкладов: место — именем; без мест ключа нет. */
    readonly sockets?: readonly NormalizedSocketAt[];
    /** Имена примеров. */
    readonly examples: readonly string[];
  };
