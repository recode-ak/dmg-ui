import { type AnyUseCaseDef, F } from 'dmg-core';
import { Address } from '../address/address';
import type { ScreenAction } from '../manifest/screen-action';
import { SchemaCheck } from '../schema/schema-check';
import { CodeDefect } from '../screen/code-defect';
import type { Transition } from '../screen/transition.types';
import type { ActionEnd, ActionRunSpec } from './action-run.types';
import type {
  ActionOutcome,
  Refusal,
  UnavailableReason,
} from './outcome.types';
import type {
  ErasedStep,
  ErasedStepContext,
  ScreenFrame,
} from './screen-unit.types';

export type {
  ActionEnd,
  ActionRunSpec,
  ActRequest,
  LocalRequest,
} from './action-run.types';

/**
 * Одно исполнение действия строго по порядку: закрыт → ревизия → имя (и
 * состав приложения: отрезанное действие и действие-ссылка — неизвестное) →
 * «только чтение» → доступность → подтверждение → вход → `command` → UC →
 * `done`/`caught` → проверка перехода. Не бросает: бросок кода экрана,
 * необъявленный переход или выход — дефект и отказ `SERVER_INTERNAL`.
 */
export class ActionRun {
  private readonly spec: ActionRunSpec;
  private readonly where: string;
  /** Этап исполнения — в тексте дефекта при чужом броске. */
  private stage = 'availability';

  constructor(spec: ActionRunSpec) {
    this.spec = spec;
    this.where = `Экран ${spec.unit.def.name}, действие ${spec.request.action}`;
  }

  async run(): Promise<ActionEnd> {
    const { unit, frame, closed, revision, context, request } = this.spec;
    if (closed) return this.unavailable('closed');
    if (request.revision !== revision) {
      return this.end({ kind: 'stale', revision });
    }
    const action = unit.action(request.action);
    if (action === undefined || this.spec.reach.cuts(unit.def, action)) {
      return this.unavailable('unknown');
    }
    // Ссылку открывает канал, исполнить её нельзя (D-UI-168).
    if (action.link !== undefined) return this.unavailable('unknown');
    if (context.readOnly && action.uc !== undefined) {
      return this.unavailable('readOnly');
    }
    if (frame === undefined) return this.unavailable('disabled');
    try {
      return await this.perform(action, frame);
    } catch (error) {
      return this.defect(error);
    }
  }

  private async perform(
    action: ScreenAction,
    frame: ScreenFrame,
  ): Promise<ActionEnd> {
    const { unit, context, request } = this.spec;
    // Скрытое и отключённое — один исход без текста: причина — только в виде.
    if (unit.availability(action.name, frame, context).kind !== 'available') {
      return this.unavailable('disabled');
    }
    if (action.confirm !== undefined && request.confirmed !== true) {
      const { label, description } = action.confirm;
      return this.end({ kind: 'confirm', label, description });
    }
    this.stage = 'вход';
    const input = unit.checkInput(action.name, request.input, frame);
    if (!input.ok)
      return this.end({ kind: 'rejected', issues: input.error.issues });
    this.stage = 'версия правки';
    // Явная версия запроса главнее: канал, заполнивший форму, прислал ту,
    // которую видел человек в ней. Без неё версию называет режим правки
    // действия — так проверку версии получает и действие без полей.
    const asked = request.expectedVersion;
    const version = new SchemaCheck(F.expectedVersion('записи')).run(
      asked ?? unit.editing(action.name, frame)?.version,
    );
    if (!version.ok) {
      // Версия, которую прислал канал, — ввод человека: отказ формы. Версия
      // режима правки — код экрана: не по схеме, значит дефект (ERR-06).
      if (asked === undefined) {
        throw new CodeDefect(
          `${this.where}: версия режима правки не по схеме версии записи`,
        );
      }
      return this.end({ kind: 'rejected', issues: version.error });
    }
    const ctx: ErasedStepContext = {
      ...frame,
      input: input.value,
      context: {
        locale: context.locale,
        timeZone: context.timeZone,
        subject: context.subject,
      },
      ...(version.value === undefined
        ? {}
        : { expectedVersion: version.value }),
    };
    const step = unit.step(action.name);
    if (action.uc === undefined) {
      this.stage = 'done';
      return this.settle(action, frame, step.done(ctx, undefined));
    }
    const answer = await this.call(
      action.uc,
      step,
      ctx,
      ActionRun.fieldsOf(action),
    );
    return 'refusal' in answer
      ? this.refused(answer.refusal)
      : this.settle(action, frame, answer.transition);
  }

  /** Имена полей входа действия: у действия без входа — пусто. */
  private static fieldsOf(action: ScreenAction): readonly string[] {
    return Object.keys(action.input?.entries ?? {});
  }

  /**
   * Вызов UC действия и шаг по ответу: `done`, `caught` или отказ. Код с
   * полем остаётся на форме: уйти по переходу и показать замечание у поля
   * сразу нельзя, поэтому `step.caught` для него не зовётся (D-UI-135).
   */
  private async call(
    uc: AnyUseCaseDef,
    step: ErasedStep,
    ctx: ErasedStepContext,
    inputFields: readonly string[],
  ): Promise<
    { readonly transition: Transition } | { readonly refusal: Refusal }
  > {
    const { unit, calls, ucs, request } = this.spec;
    this.stage = 'command';
    const input = step.command === undefined ? ctx.input : step.command(ctx);
    this.stage = 'порт UC';
    const wire = await ucs.call(calls.of(uc, input, request.trace));
    const result = uc.restoreResult(wire);
    this.stage = result.ok ? 'done' : 'caught';
    if (result.ok) return { transition: step.done(ctx, result.value) };
    const refusal = unit.refusals.of(result.error, inputFields);
    if (
      refusal.field === undefined &&
      refusal.caught &&
      step.caught !== undefined
    ) {
      return { transition: step.caught(ctx, result.error) };
    }
    return { refusal };
  }

  /** Проверка перехода по манифесту; необъявленное — бросок (дефект в `run`). */
  private settle(
    action: ScreenAction,
    frame: ScreenFrame,
    transition: Transition,
  ): ActionEnd {
    const { unit, codec } = this.spec;
    const { where } = this;
    this.stage = 'переход';
    if (transition instanceof Address) {
      const target = transition.screen;
      if (target === unit.def) {
        // Параметры обеих сторон — выход одной схемы `params`: порядок
        // ключей один, сравнение через JSON корректно.
        const same =
          JSON.stringify(transition.params) === JSON.stringify(frame.params);
        if (same) return { kind: 'stay' };
      } else if (!action.targets().includes(target)) {
        throw new CodeDefect(
          `${where}: переход на экран ${target.name} вне to`,
        );
      }
      return this.end({ kind: 'moved', address: codec.encode(transition) });
    }
    return this.end(this.exited(where, transition));
  }

  /** Выход своего экрана с данными по схеме выхода. */
  private exited(where: string, value: unknown): ActionOutcome {
    if (typeof value !== 'object' || value === null || !('exit' in value)) {
      throw new CodeDefect(`${where}: переход — не адрес и не выход`);
    }
    const { exit } = value;
    const exits = this.spec.unit.def.exits;
    if (typeof exit !== 'string') {
      throw new CodeDefect(`${where}: имя выхода не строка`);
    }
    if (!Object.hasOwn(exits, exit)) {
      throw new CodeDefect(`${where}: выход ${exit} не из exits экрана`);
    }
    const data = 'data' in value ? value.data : undefined;
    const schema = exits[exit]?.data;
    if (schema !== undefined && !new SchemaCheck(schema).run(data).ok) {
      throw new CodeDefect(`${where}: данные выхода ${exit} не по схеме`);
    }
    return data === undefined
      ? { kind: 'exited', exit }
      : { kind: 'exited', exit, data };
  }

  private refused(refusal: Refusal): ActionEnd {
    const { actionNode, request, records } = this.spec;
    records.refused(actionNode, request.trace, refusal);
    return this.end({ kind: 'refused', refusal });
  }

  private defect(cause: unknown): ActionEnd {
    const { unit, actionNode, request, records } = this.spec;
    records.defect(
      actionNode,
      request.trace,
      cause,
      `${this.where}: ${this.stage}`,
    );
    return this.end({ kind: 'refused', refusal: unit.refusals.defect() });
  }

  private unavailable(reason: UnavailableReason): ActionEnd {
    return this.end({ kind: 'unavailable', reason });
  }

  private end(outcome: ActionOutcome): ActionEnd {
    return { kind: 'outcome', outcome };
  }
}
