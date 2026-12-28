import type {
  AnyUseCaseDef,
  DomainError,
  OutputOf,
  Result,
  InputOf as UcInputOf,
  UseCaseErrorOf,
} from 'dmg-core';
import type * as v from 'valibot';
import type { PlugShowOf } from '../manifest/plug-show.types';
import type {
  AnyScreenDef,
  DataOf,
  ParamsOf,
  StateOf,
} from '../manifest/screen-def.types';
import type { AnySocketDef } from '../manifest/socket-def.types';
import type { ActionContext } from './action-context.types';
import type { Availability } from './availability';
import type { ActionName, LocalName } from './screen-logic.types';
import type { Transition } from './transition.types';

/** Вариант значения поля входа: значение и его подпись. */
export type Choice = {
  readonly value: string | number | boolean;
  readonly label: string;
};

/**
 * Строка действия строки в виде (D-UI-159): вариант и смысл выбора —
 * полное описание `line` и отметка `chosen`; ключи есть, только когда их
 * задаёт `RowSpec`.
 */
export type RowChoice = Choice & {
  readonly line?: string;
  readonly chosen?: boolean;
};

/** Варианты полей входа по именам полей; поле без вариантов не указано. */
export type FieldChoices = Readonly<Partial<Record<string, readonly Choice[]>>>;

/** Начальные значения полей входа по именам полей. */
export type FieldValues = Readonly<Record<string, unknown>>;

/** Тип входа по схеме входа; действие без входа — `undefined`. */
export type InputOf<I> = I extends v.GenericSchema
  ? v.InferOutput<I>
  : undefined;

/**
 * Функция локального действия: новое состояние из текущего, данных и
 * проверенного входа. UC не вызывает, перехода не возвращает.
 */
export type LocalFn<D extends AnyScreenDef, I> = (
  state: StateOf<D>,
  data: DataOf<D>,
  input: I,
) => StateOf<D>;

/** Функции локальных действий по именам `locals` манифеста экрана. */
export type LocalFns<D extends AnyScreenDef> = {
  readonly [K in keyof D['locals']]: LocalFn<
    D,
    InputOf<D['locals'][K]['input']>
  >;
};

/**
 * Чтение для загрузки: только query UC из `reads` узла (экрана или
 * уведомления). Необъявленный UC не компилируется, а в рантайме — дефект.
 */
export type ReadPort<D extends { readonly reads: readonly AnyUseCaseDef[] }> = <
  U extends D['reads'][number],
>(
  uc: U,
  input: UcInputOf<U>,
) => Promise<Result<OutputOf<U>, UseCaseErrorOf<U>>>;

/**
 * Порт показа вкладов мест экрана: только места, стоящие на экране, иначе —
 * дефект. `keys` — ключи вкладов места в наборе; `show` — показ вклада по
 * ключу (его загрузка по `given`) или `undefined`: вклада с ключом нет или
 * дела нет. Показ кладётся в `data` по пути `at` места.
 */
export type PlugsPort = {
  keys(socket: AnySocketDef): readonly string[];
  show<T extends AnySocketDef>(
    socket: T,
    key: string,
    given: v.InferInput<T['given']>,
  ): Promise<PlugShowOf<T> | undefined>;
};

/**
 * Вход загрузки экрана: параметры адреса, чтение, показ вкладов его мест и
 * контекст с субъектом `S`.
 */
export type LoadContext<D extends AnyScreenDef, S = unknown> = {
  readonly params: ParamsOf<D>;
  readonly read: ReadPort<D>;
  readonly plugs: PlugsPort;
  readonly context: ActionContext<S>;
};

/**
 * Вход шага действия: параметры, данные, состояние, вход действия, контекст и
 * версия правки, которую видел человек (D-57).
 */
export type StepContext<D extends AnyScreenDef, I, S = unknown> = {
  readonly params: ParamsOf<D>;
  readonly data: DataOf<D>;
  readonly state: StateOf<D>;
  readonly input: I;
  readonly context: ActionContext<S>;
  readonly expectedVersion?: number;
};

/**
 * Вход функции доступности: параметры, данные, состояние, субъект и
 * контекст кода (место и тот же субъект).
 */
export type AvailabilityContext<D extends AnyScreenDef, S = unknown> = {
  readonly params: ParamsOf<D>;
  readonly data: DataOf<D>;
  readonly state: StateOf<D>;
  readonly subject?: S;
  readonly context: ActionContext<S>;
};

/**
 * Вход `afterPlug`: параметры адреса, данные кадра до решения и контекст кода
 * (место и субъект).
 */
export type AfterPlugContext<D extends AnyScreenDef, S = unknown> = {
  readonly params: ParamsOf<D>;
  readonly data: DataOf<D>;
  readonly context: ActionContext<S>;
};

/** Функция доступности действия или локального действия. */
export type AvailabilityFn<D extends AnyScreenDef, S = unknown> = (
  ctx: AvailabilityContext<D, S>,
) => Availability;

/** Функции доступности по именам `actions` и `locals` манифеста экрана. */
export type AvailabilityFns<D extends AnyScreenDef, S = unknown> = {
  readonly [K in ActionName<D> | LocalName<D>]: AvailabilityFn<D, S>;
};

/** Вход UC действия; у действия без `uc` — `undefined`. */
export type UcInputFor<U> = U extends AnyUseCaseDef ? UcInputOf<U> : undefined;

/** Выход UC действия; у действия без `uc` — `undefined`. */
export type UcOutputFor<U> = U extends AnyUseCaseDef ? OutputOf<U> : undefined;

/**
 * Признак режима правки: есть — действие правит запись, создание его не имеет.
 * `version` — версия записи, с которой начата правка: база `expectedVersion`.
 */
export type ActionEditing = { readonly version?: number };

/**
 * Шаги действия: `command` строит вход UC (без него — вход действия),
 * `done` даёт переход по выходу UC, `caught` — по отказу с кодом из
 * `catches` экрана. Порт UC шагам не виден: вызывает исполнитель.
 */
export type ActionStep<D extends AnyScreenDef, I, U, S = unknown> = {
  command?(ctx: StepContext<D, I, S>): UcInputFor<U>;
  done(ctx: StepContext<D, I, S>, output: UcOutputFor<U>): Transition;
  caught?(ctx: StepContext<D, I, S>, error: DomainError): Transition;
};

/**
 * Шаги действий по именам `actions` манифеста экрана; `S` — тип субъекта.
 * У действия-ссылки шага нет — ключа тоже (D-UI-168).
 */
export type ActionSteps<D extends AnyScreenDef, S = unknown> = {
  readonly [K in keyof D['actions'] as D['actions'][K]['link'] extends string
    ? never
    : K]: ActionStep<
    D,
    InputOf<D['actions'][K]['input']>,
    D['actions'][K]['uc'],
    S
  >;
};
