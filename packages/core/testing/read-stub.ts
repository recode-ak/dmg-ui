import type {
  AnyUseCaseDef,
  DomainError,
  Err,
  InputOf,
  OutputOf,
  Result,
  UseCaseErrorOf,
} from 'dmg-core';
import type {
  ActionContext,
  AnyNotificationDef,
  AnyScreenDef,
  AnySocketDef,
  LoadContext,
  NotificationLoadContext,
  NotificationPayloadOf,
  NotificationPlaceOf,
  ParamsOf,
  PlugShowOf,
  PlugsPort,
  ReadPort,
} from 'dmg-ui';
import { PlugRefused } from 'dmg-ui';

/** Ответ стаба: выход или отказ UC. */
type Answer = Result<unknown, unknown>;

/** Записанный вызов чтения: имя UC и вход. */
export type ReadCall = { readonly uc: string; readonly input: unknown };

/** Записанный запрос показа вклада: имя места, ключ и что дал код. */
export type ShowCall = {
  readonly socket: string;
  readonly key: string;
  readonly given: unknown;
};

/**
 * Подставное чтение для тестов кода уведомления и `load` экрана
 * (D-UI-172): ответ по UC задаёт тест (`answer`, тип — выход и ошибки UC),
 * вызовы — в `calls`. Порт `read` подходит любому Def: UC без ответа —
 * бросок с именем UC. Порт `plugs` — показы вкладов мест, заданные тестом
 * (`answerShow`), запросы — в `shown`; без заданных — вкладов нет.
 * Полный контекст `load` собирает сам (R-36): `notificationContext`,
 * `screenContext` — новый порт контекста добавляется здесь, а не в тестах.
 * @see packages/core/testing/read-stub.test.ts
 */
export class ReadStub {
  readonly calls: ReadCall[] = [];
  readonly shown: ShowCall[] = [];
  /** Ключ — сам Def UC: ответ положен с типом именно этого UC. */
  private readonly answers = new Map<AnyUseCaseDef, Answer>();
  /** По месту и ключу в порядке задания: показ, отказ или `undefined`. */
  private readonly shows = new Map<object, Map<string, unknown>>();

  answer<U extends AnyUseCaseDef>(
    uc: U,
    result: Result<OutputOf<U>, UseCaseErrorOf<U>>,
  ): this {
    this.answers.set(uc, result);
    return this;
  }

  /**
   * Показ вклада `key` в месте `socket` для порта `plugs`, тип — показ этого
   * места; `undefined` — ключ есть, дела нет; `err` — отказ чтения вклада
   * (D-UI-247). Порядок ключей — порядок задания, как порядок модулей набора.
   */
  answerShow<T extends AnySocketDef>(
    socket: T,
    key: string,
    show: PlugShowOf<T> | Err<DomainError> | undefined,
  ): this {
    const keys = this.shows.get(socket) ?? new Map<string, unknown>();
    keys.set(key, show);
    this.shows.set(socket, keys);
    return this;
  }

  /**
   * Порт вкладов для `load` кода экрана и уведомления: ключи и показы из
   * `answerShow`; ключа нет — показа нет; заданный отказ — бросок
   * `PlugRefused` с ключом вместо имени вклада. Сборку показа по коду вклада
   * проверяют исполнитель экрана и уведомитель.
   */
  readonly plugs: PlugsPort = {
    keys: (socket) => [...(this.shows.get(socket)?.keys() ?? [])],
    show: async <T extends AnySocketDef>(
      socket: T,
      key: string,
      given: unknown,
    ) => {
      this.shown.push({ socket: socket.name, key, given });
      // Ответ положен `answerShow` с типом этого места.
      const answer = this.shows.get(socket)?.get(key) as
        | PlugShowOf<T>
        | Err<DomainError>
        | undefined;
      if (answer !== undefined && 'error' in answer) {
        throw new PlugRefused(key, answer.error);
      }
      return answer;
    },
  };

  /** Порт `read` для `load` кода уведомления и экрана. */
  readonly read: ReadPort<{ readonly reads: readonly AnyUseCaseDef[] }> =
    async <U extends AnyUseCaseDef>(uc: U, input: InputOf<U>) => {
      this.calls.push({ uc: uc.name, input });
      const answer = this.answers.get(uc);
      if (answer === undefined) {
        throw new Error(`ReadStub: нет ответа на ${uc.name}`);
      }
      // Ответ положен `answer` с типом этого Def: в карте тип стёрт.
      return answer as Result<OutputOf<U>, UseCaseErrorOf<U>>;
    };

  /**
   * Контекст `load` кода уведомления: `payload` и место получателя теста
   * (`place`; у уведомления в место — нет, R-69), `read` и `plugs` стаба. Def — из ожидаемого типа (`code.load(stub.notificationContext(…))`);
   * вне вызова — явно: `notificationContext<typeof Def>(…)`. Поле, а не
   * метод: разбор стаба (`const { notificationContext } = stub`) не теряет его.
   */
  readonly notificationContext = <D extends AnyNotificationDef>(
    spec: {
      readonly payload: NotificationPayloadOf<D>;
    } & NotificationPlaceOf<D>,
  ): NotificationLoadContext<D> =>
    ({
      payload: spec.payload,
      read: this.read,
      plugs: this.plugs,
      ...(spec.place === undefined ? {} : { place: spec.place }),
      // Место есть ровно тогда, когда его требует `NotificationPlaceOf<D>`:
      // условный тип по `D` сборкой объекта не выводится.
    }) as NotificationLoadContext<D>;

  /**
   * Контекст `load` кода экрана: `params` и `context` теста, `read` и
   * `plugs` стаба. Def и субъект — из ожидаемого типа
   * (`code.load(stub.screenContext(…))`); вне вызова — оба явно:
   * `screenContext<typeof Def, Subject>(…)` (без субъекта — `unknown`).
   */
  readonly screenContext = <D extends AnyScreenDef, S = unknown>(spec: {
    readonly params: ParamsOf<D>;
    readonly context: ActionContext<S>;
  }): LoadContext<D, S> => ({
    params: spec.params,
    context: spec.context,
    read: this.read,
    plugs: this.plugs,
  });
}
