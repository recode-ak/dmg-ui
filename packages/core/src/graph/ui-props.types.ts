import type { NormalizedRule } from 'dmg-core';
import type { NormalizedSchema } from '../manifest/normalized.types';
import type { NormalizedPlugCatch } from '../manifest/plug-def.types';
import type { PlugTextTemplate } from '../manifest/plug-text.types';
import type {
  NormalizedSocketText,
  NormalizedSocketVariant,
  VariantKind,
} from '../manifest/socket-def.types';

/** Тексты элемента `props`: исход, выход, локальное действие, вход, подтверждение. */
export type UiItemProps = {
  readonly label: string;
  readonly description: string;
};

/** Выход экрана в `props` исхода сторис: `id` экрана и имя выхода. */
export type UiOutcomeExitProps = {
  readonly screen: string;
  readonly exit: string;
};

/**
 * Цель исхода в `props`: `back`, `home`, адрес — `id` экрана и параметры, или
 * адрес по данным выхода — `id` экрана и пути параметров в `data` выхода.
 */
export type UiOutcomeAfterProps =
  | 'back'
  | 'home'
  | { readonly screen: string; readonly params: unknown }
  | {
      readonly screen: string;
      readonly from: Readonly<Record<string, string>>;
    };

export type UiOutcomeProps = UiItemProps & {
  readonly name: string;
  readonly exits: readonly UiOutcomeExitProps[];
  /** Всегда есть: умолчание `back` видно в графе. */
  readonly after: UiOutcomeAfterProps;
};

export type UiLocalProps = UiItemProps & {
  readonly name: string;
  /** Подсказка; без неё ключа нет. */
  readonly hint?: string;
  readonly input?: NormalizedSchema;
};

export type UiExitProps = {
  readonly name: string;
  readonly label: string;
  /** Вторая строка выхода; нет — выход из одной строки (R-61). */
  readonly description?: string;
  readonly data?: NormalizedSchema;
};

/** Заметка экрана в `props` (D-UI-175): тексты и схема данных подстановок. */
export type UiNoteProps = UiItemProps & {
  readonly name: string;
  readonly data?: NormalizedSchema;
};

export type UiEntryProps = UiItemProps & {
  readonly name: string;
  /** `id` экрана входа. */
  readonly screen: string;
  readonly params: unknown;
  /** Вход принимает текст (UI-52); у прочих входов ключа нет. */
  readonly text?: true;
};

/**
 * Вход сторис в `props`: с какого узла (`id` источника) пользователь попадает
 * на её экран (`id` экрана). Вид задаёт источник: приложение UI,
 * уведомление, действие экрана вне сторис или исход другой сторис.
 */
export type UiStartsFromProps =
  | {
      readonly via: 'entry';
      readonly from: string;
      readonly screen: string;
      /** Имя входа в `entries` приложения UI. */
      readonly name: string;
    }
  | {
      readonly via: 'notification';
      readonly from: string;
      readonly screen: string;
      /** `id` события уведомления — тот же, что у ребра `notifiedBy`. */
      readonly event: string;
    }
  | {
      readonly via: 'action' | 'redirect';
      readonly from: string;
      readonly screen: string;
    }
  | {
      /** Вариант-переход вклада места на экране `host`. */
      readonly via: 'variant';
      readonly from: string;
      readonly screen: string;
      /** `id` экрана места варианта. */
      readonly host: string;
    };

/** `props` узла `uiSet`. */
export type UiSetProps = {
  readonly app: string;
};

/** `props` узла `uiModule` (D-UI-119). */
export type UiModuleProps = {
  /** Раздел (`true`) или вспомогательный модуль; считается на наборе. */
  readonly section: boolean;
  /** Пакет модуля; у модуля проекта ключа нет. */
  readonly suppliedBy?: string;
};

/** `props` узла `story`. */
export type UiStoryProps = {
  /** Подсказка; без неё ключа нет. */
  readonly hint?: string;
  readonly callers: readonly string[];
  readonly goal: string;
  /** `id` экрана старта. */
  readonly start: string;
  readonly outcomes: readonly UiOutcomeProps[];
  /**
   * Входы снаружи на любой экран сторис; переход между её экранами входом не
   * считается. Ключ есть всегда, без входов — пусто; порядок — `UiStoryEntries`.
   */
  readonly startsFrom: readonly UiStartsFromProps[];
  /** Правило доступа, свёрнутое, как `policy` UC; без доступа ключа нет. */
  readonly access?: NormalizedRule;
};

/** `props` узла `screen`; порядок ключей фиксирован. */
export type UiScreenProps = {
  /** Подсказка; без неё ключа нет. */
  readonly hint?: string;
  readonly params: NormalizedSchema;
  readonly state?: NormalizedSchema;
  /** Схема данных экрана: метки полей — в снимке (D-UI-182). */
  readonly data: NormalizedSchema;
  readonly primary?: string;
  /** Экран-разговор (UI-53); у прочих ключа нет. */
  readonly talk?: { readonly end: string };
  readonly locals: readonly UiLocalProps[];
  readonly exits: readonly UiExitProps[];
  /** Заметки экрана (D-UI-175); без заметок ключа нет. */
  readonly notes?: readonly UiNoteProps[];
  readonly examples: readonly string[];
  /** Почему экран сам не обновляется; без отказа ключа нет. */
  readonly refreshNever?: string;
};

/** `props` узла `action`. */
export type UiActionProps = {
  /** Подсказка; без неё ключа нет. */
  readonly hint?: string;
  readonly input?: NormalizedSchema;
  /**
   * Подтверждение скалярами (подпись — вопрос, описание): строка таблицы
   * снимка пишет только скаляры; без подтверждения ключей нет.
   */
  readonly confirm?: string;
  readonly confirmDescription?: string;
  /** Строки действия строки (`RowSpec`); у прочих действий ключа нет. */
  readonly row?: UiRowProps;
  /**
   * Путь к полю адреса в `data` экрана у действия-ссылки; у прочих действий
   * ключа нет.
   * @see D-UI-168
   */
  readonly link?: string;
  /** Действие вместо возврата по пути (UI-48); у прочих действий ключа нет. */
  readonly back?: true;
  /** Повтор безвреден (D-UI-292); без `repeat` ключей нет. */
  readonly repeat?: true;
  /** Свои слова `repeat.note`; без них ключа нет. */
  readonly repeatNote?: string;
};

/**
 * `props` узла `variant` под вкладом: поля действия, которые у варианта
 * бывают, вид, «что будет» и тексты заметок исхода с подстановками
 * `{путь}` из `data` вклада; ключ только у заданного поля.
 */
export type UiVariantProps = {
  readonly hint?: string;
  readonly input?: NormalizedSchema;
  /**
   * Подтверждение скалярами (подпись — вопрос, описание): строка таблицы
   * снимка пишет только скаляры; без подтверждения ключей нет.
   */
  readonly confirm?: string;
  readonly confirmDescription?: string;
  readonly link?: string;
  readonly kind: VariantKind;
  readonly effect: string;
  readonly done?: string;
  readonly catches?: readonly NormalizedPlugCatch[];
  readonly repeat?: true;
  readonly repeatNote?: string;
};

/** `props` узла `socket`: договор места; без `take` ключа нет. */
export type UiSocketProps = {
  readonly given: NormalizedSchema;
  readonly take?: NormalizedSchema;
  readonly texts: readonly NormalizedSocketText[];
  readonly variants: 'any' | readonly NormalizedSocketVariant[];
};

/**
 * `props` узла `plug`: ключ в месте, шаблоны текстов (строка или список
 * строк с `{путь}`) и схема данных. Место — ребро `plugs`, чтения — рёбра
 * `reads`, варианты — узлы `variant` под вкладом.
 */
export type UiPlugProps = {
  readonly key: string;
  /** Шаблоны: строка или ветка (R-63); у `many` — список. */
  readonly texts: Readonly<Record<string, PlugTextTemplate>>;
  readonly data: NormalizedSchema;
  /** Имена примеров вклада (D-UI-205). */
  readonly examples: readonly string[];
  /** Почему вклад сам не обновляется; без отказа ключа нет. */
  readonly refreshNever?: string;
};

/** `props` ребра `hosts`: путь в `data` экрана к показу вклада или списку показов. */
export type UiHostsProps = {
  readonly at: string;
};

/**
 * Строки действия строки в `props`: путь к списку в данных, поля ключа и
 * подписи; смысл выбора — множественный, поле отметки и поле строки списка
 * (D-UI-159).
 */
export type UiRowProps = {
  readonly list: string;
  readonly key: string;
  readonly label: string;
  readonly many?: true;
  readonly chosen?: string;
  readonly line?: string;
};

/**
 * Получатели в `props` уведомления; UC вариантов `query` и `place` — ребро
 * `recipients`. `place` — имена полей выхода UC: ключ сообщества и handle темы.
 */
export type UiRecipientsProps =
  | { readonly from: 'payload'; readonly fields: readonly string[] }
  | {
      readonly from: 'query';
      readonly input: Readonly<Record<string, string>>;
      readonly fields: readonly string[];
    }
  | {
      readonly from: 'place';
      readonly input: Readonly<Record<string, string>>;
      readonly place: {
        readonly community: string;
        readonly topic: string;
      };
    };

/** `props` узла `notification`. */
export type UiNotificationProps = {
  readonly recipients: UiRecipientsProps;
  /** Кому — словами; без `audience` у Def ключа нет. */
  readonly audience?: readonly string[];
  /** JSON Schema данных уведомления: по ней UI-41 видит метки полей (D-UI-143). */
  readonly data: NormalizedSchema;
  readonly examples: readonly string[];
  /** Свои подписи ссылок: `id` экрана → подпись; ключа нет без своих подписей. */
  readonly linkLabels?: Readonly<Record<string, string>>;
  /** Заметки действий уведомления — форма заметки экрана; без заметок ключа нет. */
  readonly notes?: readonly UiNoteProps[];
};

/**
 * `props` узла `notificationAction`: у действия с UC — поле входа UC → поле
 * payload события и ответ на успех; у действия-ссылки — путь адреса в данных
 * уведомления (D-UI-168).
 */
export type UiNotificationActionProps =
  | {
      readonly input: Readonly<Record<string, string>>;
      readonly reply: string;
      readonly repeat?: true;
      readonly repeatNote?: string;
    }
  | { readonly link: string };

/** `props` узла `uiApp`. */
export type UiAppProps = {
  /** `id` набора UI. */
  readonly set: string;
  readonly channel: string;
  /** `id` корневых сторис дерева приложения (`StoryTree`); без сторис — пусто. */
  readonly roots: readonly string[];
  readonly entries: readonly UiEntryProps[];
};

/** Запись перечитывания в `props` ребра `refreshedBy`. */
export type UiRefreshRecordProps = {
  readonly params: Readonly<Record<string, string>>;
  readonly subject?: string;
  readonly any: boolean;
};

/** `props` ребра `refreshedBy`: все записи экрана или вклада на одно событие. */
export type UiRefreshedByProps = {
  readonly records: readonly UiRefreshRecordProps[];
};
