import { type AnyUseCaseDef, F } from 'dmg-core';
import { Address } from '../address/address';
import { PlugAction } from '../manifest/plug-action';
import type { ScreenAction } from '../manifest/screen-action';
import { SchemaCheck } from '../schema/schema-check';
import { CodeDefect } from '../screen/code-defect';
import type { Transition } from '../screen/transition.types';
import type { ActionEnd, ActionRunSpec } from './action-run.types';
import { ActionTransition } from './action-transition';
import type {
  ActionOutcome,
  Refusal,
  UnavailableReason,
} from './outcome.types';
import { RefusalText } from './refusal-text';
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
 * необъявленный переход, выход или заметка — дефект и отказ
 * `SERVER_INTERNAL`.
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
      return this.defect(action, error);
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
    const answer = await this.call(action, action.uc, step, ctx);
    return 'refusal' in answer
      ? this.refused(answer.refusal)
      : this.caught(
          this.settle(action, frame, answer.transition),
          answer.caught,
        );
  }

  /** Пометить конец отказом, по которому код увёл переходом. */
  private caught(end: ActionEnd, refusal: Refusal | undefined): ActionEnd {
    return refusal === undefined ? end : { ...end, caught: refusal };
  }

  /** Имена полей входа действия: у действия без входа — пусто. */
  private static fieldsOf(action: ScreenAction): readonly string[] {
    return Object.keys(action.input?.entries ?? {});
  }

  /**
   * Вызов UC действия и шаг по ответу: `done`, `caught` или отказ. Код с
   * полем и код на форме остаются на ней: уйти по переходу и показать
   * замечание у формы сразу нельзя, поэтому `step.caught` для них не зовётся
   * (D-UI-135, D-UI-235); код на форме у действия без формы — как обычный.
   * Свой ли код — по `catches` действия: у варианта вклада — варианта, у
   * своего действия — экрана (`refusalsOf`). Молчание сервиса у действия с
   * `repeat` — отказ `again`, `step.caught` не зовётся (D-UI-292).
   */
  private async call(
    action: ScreenAction,
    uc: AnyUseCaseDef,
    step: ErasedStep,
    ctx: ErasedStepContext,
  ): Promise<
    | { readonly transition: Transition; readonly caught?: Refusal }
    | { readonly refusal: Refusal }
  > {
    const { unit, calls, ucs, request } = this.spec;
    this.stage = 'command';
    const input = step.command === undefined ? ctx.input : step.command(ctx);
    this.stage = 'порт UC';
    const wire = await ucs.call(calls.of(uc, input, request.trace));
    this.stage = 'ответ UC';
    const result = uc.restoreResult(wire);
    this.stage = result.ok ? 'done' : 'caught';
    if (result.ok) {
      const transition = step.done(ctx, result.value);
      return { transition: this.redirected(action, ctx, transition) };
    }
    const refusals = unit.refusalsOf(action.name);
    const refusal = refusals.of(result.error, ActionRun.fieldsOf(action));
    const repeated = RefusalText.repeated(refusal, action.repeat);
    if (repeated.again) return { refusal: repeated };
    const onForm =
      refusal.field !== undefined ||
      (action.hasForm && refusals.keepsForm(refusal.code));
    if (!onForm && refusal.caught && step.caught !== undefined) {
      return { transition: step.caught(ctx, result.error), caught: refusal };
    }
    return { refusal };
  }

  /**
   * Переход после успеха решения вклада: адрес от `afterPlug` экрана вместо
   * прежнего, заметка вклада остаётся (D-UI-235). Бросок, не адрес и чужой
   * экран — запись `defect` и прежний переход: UC уже исполнен, его успех не
   * становится отказом.
   */
  private redirected(
    action: ScreenAction,
    ctx: ErasedStepContext,
    transition: Transition,
  ): Transition {
    if (!(action instanceof PlugAction)) return transition;
    const { unit, actionNode, request, records } = this.spec;
    try {
      const to = unit.afterPlug(ctx, ctx.context);
      if (to === undefined) return transition;
      if (!(to instanceof Address) || to.screen !== unit.def) {
        throw new CodeDefect(
          `${this.where}: afterPlug вернул не адрес своего экрана`,
        );
      }
      return { ...transition, to };
    } catch (cause) {
      records.defect(
        actionNode,
        request.trace,
        cause,
        `${this.where}: afterPlug`,
      );
      return transition;
    }
  }

  /** Проверка перехода по манифесту; необъявленное — бросок (дефект в `run`). */
  private settle(
    action: ScreenAction,
    frame: ScreenFrame,
    transition: Transition,
  ): ActionEnd {
    this.stage = 'переход';
    const { unit, codec } = this.spec;
    return new ActionTransition(unit, codec, this.where).settle(
      action,
      frame,
      transition,
    );
  }

  private refused(refusal: Refusal): ActionEnd {
    const { actionNode, request, records } = this.spec;
    records.refused(actionNode, request.trace, refusal);
    return this.end({ kind: 'refused', refusal });
  }

  /**
   * Дефект исполнения. Бросок до ответа UC (`command`, порт) у действия с
   * `repeat` — отказ `again`; когда UC уже ответил (разбор ответа, `done`),
   * «не получилось» могло бы солгать, и отказ прежний.
   */
  private defect(action: ScreenAction, cause: unknown): ActionEnd {
    const { unit, actionNode, request, records } = this.spec;
    records.defect(
      actionNode,
      request.trace,
      cause,
      `${this.where}: ${this.stage}`,
    );
    const refusal = unit.refusals.defect();
    const unsent = this.stage === 'command' || this.stage === 'порт UC';
    return this.end({
      kind: 'refused',
      refusal: unsent ? RefusalText.repeated(refusal, action.repeat) : refusal,
    });
  }

  private unavailable(reason: UnavailableReason): ActionEnd {
    return this.end({ kind: 'unavailable', reason });
  }

  private end(outcome: ActionOutcome): ActionEnd {
    return { kind: 'outcome', outcome };
  }
}
