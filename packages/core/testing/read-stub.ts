import type {
  AnyUseCaseDef,
  InputOf,
  OutputOf,
  Result,
  UseCaseErrorOf,
} from 'dmg-core';
import type { ReadPort } from 'dmg-ui';

/** Ответ стаба: выход или отказ UC. */
type Answer = Result<unknown, unknown>;

/** Записанный вызов чтения: имя UC и вход. */
export type ReadCall = { readonly uc: string; readonly input: unknown };

/**
 * Подставное чтение для тестов кода уведомления и `load` экрана
 * (D-UI-172): ответ по UC задаёт тест (`answer`, тип — выход и ошибки UC),
 * вызовы — в `calls`. Порт `read` подходит любому Def: UC без ответа —
 * бросок с именем UC.
 * @see packages/core/testing/read-stub.test.ts
 */
export class ReadStub {
  readonly calls: ReadCall[] = [];
  /** Ключ — сам Def UC: ответ положен с типом именно этого UC. */
  private readonly answers = new Map<AnyUseCaseDef, Answer>();

  answer<U extends AnyUseCaseDef>(
    uc: U,
    result: Result<OutputOf<U>, UseCaseErrorOf<U>>,
  ): this {
    this.answers.set(uc, result);
    return this;
  }

  /** Порт для `load({ payload, read })` и `load({ params, read })`. */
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
}
