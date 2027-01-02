import type { AddressJson } from '../address/address-codec.types';
import type {
  AnyScreenDef,
  DataOf,
  ItemTexts,
  StateOf,
} from '../manifest/screen-def.types';
import type { FieldIssue } from '../schema/schema-check.types';
import type { ActionField } from '../screen/action-input.types';
import type { ViewAvailability } from '../screen/availability.types';
import type { ActionEditing, RowChoice } from '../screen/screen-code.types';
import type { ViewContext } from './context.types';

/**
 * Отказ: код ошибки, главная строка `ErrorText`, признак «у экрана свой
 * ответ» (код из `catches`), поле входа, к которому отказ привязан, и причина
 * повтора запроса у `REQUEST_CONFLICT`.
 */
export type Refusal = {
  readonly code: string;
  readonly text: string;
  readonly caught: boolean;
  /** Поле из `catches`; ключа нет, если привязки нет или поля нет у входа. */
  readonly field?: string;
  /**
   * Причина `REQUEST_CONFLICT`: `input` — другой вход, `in_progress` — запрос
   * ещё идёт, `executed` — запрос уже исполнен, ответ не хранится.
   */
  readonly reason?: string;
  /**
   * Дело можно повторить (D-UI-292): действие с `repeat`, сервис не
   * ответил. `text` — уже слова для человека, `caught` — `false`.
   */
  readonly again?: true;
};

/** Почему действие недоступно. */
export type UnavailableReason = 'unknown' | 'disabled' | 'readOnly' | 'closed';

/**
 * Исход действия экрана; что показать и куда перейти, решает канал. `note`
 * у `moved` и `stayed` — готовый текст заметки экрана или вклада действия-
 * варианта (D-UI-175): ядро заполнило подстановки, канал показывает его
 * перед видом; без заметки ключа нет. `caught` у `moved`, `stayed` и `exited`
 * — отказ, по которому код экрана увёл сюда сам (`step.caught`): без него те
 * же три исхода значат, что действие удалось. Нет отказа — ключа нет.
 */
export type ActionOutcome =
  | {
      readonly kind: 'moved';
      readonly address: AddressJson;
      readonly note?: string;
      readonly caught?: Refusal;
    }
  | {
      readonly kind: 'stayed';
      readonly revision: number;
      readonly note?: string;
      readonly caught?: Refusal;
    }
  | {
      readonly kind: 'exited';
      readonly exit: string;
      readonly data?: unknown;
      readonly caught?: Refusal;
    }
  | { readonly kind: 'rejected'; readonly issues: readonly FieldIssue[] }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
  | { readonly kind: 'stale'; readonly revision: number }
  | { readonly kind: 'unavailable'; readonly reason: UnavailableReason }
  | {
      readonly kind: 'confirm';
      readonly label: string;
      readonly description: string;
    };

/** Исход локального действия; `refused` — дефект кода, экземпляр прежний. */
export type LocalOutcome =
  | { readonly kind: 'changed' }
  | { readonly kind: 'rejected'; readonly issues: readonly FieldIssue[] }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
  | { readonly kind: 'unavailable'; readonly reason: UnavailableReason };

/**
 * Действие в виде экземпляра: доступность (доступно или отключено с
 * причиной; скрытого в виде нет), подсказка, поля входа, подтверждение.
 * `rows` — только у действия строки: строки текущих данных в порядке
 * списка, значение — ключ строки; канал без строк собирает тот же вход
 * полем `choice` из `fields`. Действия строки одного списка вместе (пара у
 * строки) — `rowGroups`.
 */
export type ActionView = {
  readonly name: string;
  readonly hint?: string;
  readonly availability: ViewAvailability;
  readonly fields: readonly ActionField[];
  /** Признак правки из кода экрана; у создания ключа нет. */
  readonly editing?: ActionEditing;
  readonly confirm?: ItemTexts;
  readonly rows?: readonly RowChoice[];
  /** Множественный выбор строк (`RowSpec.many`, D-UI-159); у прочих ключа нет. */
  readonly many?: true;
  /**
   * Адрес действия-ссылки (D-UI-168) — значение поля `data` по пути из Def;
   * есть только у показанной ссылки: без адреса, скрытой или отключённой
   * ссылки в виде нет. Адрес не проверен — проверяет край канала.
   */
  readonly link?: string;
};

/** Локальное действие в виде экземпляра; скрытого в виде нет. */
export type LocalView = {
  readonly name: string;
  readonly hint?: string;
  readonly availability: ViewAvailability;
  readonly fields: readonly ActionField[];
};

/**
 * Вид экземпляра для представления канала. У `refused` нет данных и
 * действий, есть `refusal`.
 */
export type InstanceView = {
  readonly screen: string;
  readonly address: AddressJson;
  readonly revision: number;
  readonly status: 'ready' | 'refused';
  readonly hint?: string;
  readonly data?: unknown;
  readonly state?: unknown;
  readonly refusal?: Refusal;
  /**
   * Данные могли измениться, а чтение по сигналу не ответило: вид прежний.
   * `retrying` — ядро ещё повторит само, `waiting` — ждёт следующего сигнала
   * или `catchUp`. У свежего вида ключа нет.
   */
  readonly behind?: 'retrying' | 'waiting';
  readonly context: ViewContext;
  readonly primary?: string;
  readonly actions: readonly ActionView[];
  readonly locals: readonly LocalView[];
};

/**
 * Вид экземпляра в типах экрана — для представления канала. Только тип:
 * соответствие `data` и `state` схемам экрана гарантирует ядро, приведение
 * делает канал один раз.
 */
export type ScreenViewOf<D extends AnyScreenDef> = Omit<
  InstanceView,
  'data' | 'state'
> & {
  readonly data?: DataOf<D>;
  readonly state?: StateOf<D>;
};

/**
 * Почему изменился вид экземпляра: перечитывание по сигналу, действие с
 * исходом `stayed` или локальное действие; `behind` — чтение по сигналу не
 * ответило, вид прежний, но несвежий. `revision` — ревизия после.
 */
export type ViewChange = {
  readonly cause: 'refreshed' | 'acted' | 'local' | 'behind';
  readonly revision: number;
};

/** Снимок экземпляра для хранения каналом; восстанавливает `restore`. */
export type InstanceJson = {
  readonly address: AddressJson;
  readonly state: unknown;
  readonly revision: number;
};
