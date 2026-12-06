import { type AnyUseCaseDef, toJsonSchema } from 'dmg-core';
import { ActionFields } from './action-fields';
import type {
  ActionSpec,
  AnyScreenDef,
  InputSchema,
  ItemTexts,
  NormalizedAction,
  RowSpec,
} from './screen-def.types';

/**
 * Действие экрана: тексты, подсказка, вход, вызов command UC, переходы,
 * подтверждение и строки списка (действие строки).
 * Узел графа под экраном; имя — ключ в `actions` спеки. `U` — Def UC
 * действия: по нему типизируются шаги кода (`ActionStep`).
 */
export class ScreenAction<
  I extends InputSchema | undefined = InputSchema | undefined,
  U extends AnyUseCaseDef | undefined = AnyUseCaseDef | undefined,
> {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly visible: boolean;
  readonly hint: string | undefined;
  readonly input: I;
  readonly uc: U;
  readonly confirm: ItemTexts | undefined;
  /** Строки действия строки; у прочих — `undefined`. */
  readonly row: RowSpec | undefined;
  private readonly to: (() => readonly AnyScreenDef[]) | undefined;

  /** `screen` — имя экрана для текста ошибки спеки `fields`. */
  constructor(name: string, spec: ActionSpec, screen: string) {
    this.name = name;
    this.label = spec.label;
    this.description = spec.description;
    this.visible = spec.visible ?? false;
    this.hint = spec.hint;
    // `I` — `ActionInputOf` спеки: схема из `fields`, `input` или `undefined`
    // без обоих — ровно то, что строит `ActionFields`; TS не связывает ключи
    // спеки с параметром типа.
    this.input = new ActionFields(screen, name, spec).input() as I;
    // То же для `U` (`UcOf`): без `uc` в спеке — `undefined`.
    this.uc = spec.uc as U;
    this.confirm = spec.confirm;
    this.row = spec.row;
    this.to = spec.to;
  }

  /** Экраны, куда ведёт действие, кроме своего: переход на свой экран разрешён неявно; раскрывает thunk `to`. */
  targets(): readonly AnyScreenDef[] {
    return this.to?.() ?? [];
  }

  normalize(): NormalizedAction {
    return {
      name: this.name,
      label: this.label,
      description: this.description,
      visible: this.visible,
      ...(this.hint === undefined ? {} : { hint: this.hint }),
      input: this.input === undefined ? undefined : toJsonSchema(this.input),
      uc: this.uc?.name,
      to: this.targets().map((screen) => screen.name),
      confirm: this.confirm,
      ...(this.row === undefined ? {} : { row: this.row }),
    };
  }
}
