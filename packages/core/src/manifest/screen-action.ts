import { type AnyUseCaseDef, toJsonSchema } from 'dmg-core';
import { ActionFields } from './action-fields';
import { DataPath } from './data-path';
import type {
  ActionSpec,
  AnyScreenDef,
  InputSchema,
  ItemTexts,
  NormalizedAction,
  RepeatSpec,
  RowSpec,
} from './screen-def.types';

/** Ключи спеки, несовместимые со ссылкой: у ссылки нет исполнения (D-UI-168). */
const NOT_WITH_LINK = [
  'uc',
  'to',
  'input',
  'fields',
  'confirm',
  'row',
  'back',
  'repeat',
] as const satisfies readonly (keyof ActionSpec)[];

/**
 * Действие экрана: тексты, подсказка, вход, вызов command UC, переходы,
 * подтверждение и строки списка (действие строки) — или ссылка наружу
 * (действие-ссылка, D-UI-168).
 * Узел графа под экраном; имя — ключ в `actions` спеки. `U` — Def UC
 * действия: по нему типизируются шаги кода (`ActionStep`); `L` — путь
 * ссылки: у ссылки шага кода нет (`ActionSteps`).
 * @see D-UI-168
 */
export class ScreenAction<
  I extends InputSchema | undefined = InputSchema | undefined,
  U extends AnyUseCaseDef | undefined = AnyUseCaseDef | undefined,
  L extends string | undefined = string | undefined,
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
  /** Путь адреса действия-ссылки в `data`; у прочих — `undefined`. */
  readonly link: L;
  /** Действие вместо возврата по пути (UI-48); у прочих — `undefined`. */
  readonly back: true | undefined;
  /** Повтор безвреден (D-UI-292); у прочих — `undefined`. */
  readonly repeat: RepeatSpec | undefined;
  private readonly to: (() => readonly AnyScreenDef[]) | undefined;

  /**
   * `screen` — имя хозяина для текста ошибки спеки `fields` и ссылки:
   * ссылка вместе с исполнением (`uc`, `to`, `input`, `fields`, `confirm`,
   * `row`) или признаком `back` — бросок. `owner` — слово хозяина в тексте: экран или вклад
   * (действие варианта, `PlugAction`).
   */
  constructor(name: string, spec: ActionSpec, screen: string, owner = 'Экран') {
    ScreenAction.checkLink(name, spec, `${owner} ${screen}`);
    if (spec.repeat !== undefined && spec.uc === undefined) {
      throw new Error(
        `${owner} ${screen}, действие ${name}: repeat без uc — повторять нечего`,
      );
    }
    this.name = name;
    this.label = spec.label;
    this.description = spec.description;
    this.visible = spec.visible ?? false;
    this.hint = spec.hint;
    // `I` — `ActionInputOf` спеки: схема из `fields`, `input` или `undefined`
    // без обоих — ровно то, что строит `ActionFields`; TS не связывает ключи
    // спеки с параметром типа.
    this.input = new ActionFields(screen, name, spec, owner).input() as I;
    // То же для `U` (`UcOf`): без `uc` в спеке — `undefined`.
    this.uc = spec.uc as U;
    this.confirm = spec.confirm;
    this.row = spec.row;
    // То же для `L` (`LinkOf`): без `link` в спеке — `undefined`.
    this.link = spec.link as L;
    this.back = spec.back;
    this.repeat = spec.repeat;
    this.to = spec.to;
  }

  /**
   * Ссылка без исполнения: лишний ключ или путь пустой либо с пустым шагом —
   * бросок с хозяином (`Экран <имя>` или `Вклад <имя>`) и именем действия.
   */
  private static checkLink(name: string, spec: ActionSpec, owner: string) {
    if (spec.link === undefined) return;
    const extra = NOT_WITH_LINK.find((key) => spec[key] !== undefined);
    if (extra !== undefined) {
      throw new Error(
        `${owner}, действие ${name}: link и ${extra} вместе — ссылка ведёт наружу и не исполняется`,
      );
    }
    if (DataPath.malformed(spec.link)) {
      throw new Error(
        `${owner}, действие ${name}: путь link «${spec.link}» пустой или с пустым шагом`,
      );
    }
  }

  /**
   * У действия есть форма: оно не действие строки и во входе есть хотя бы
   * одно поле; на ней остаётся отказ `catches` с `form` (D-UI-235).
   */
  get hasForm(): boolean {
    return (
      this.row === undefined &&
      Object.keys(this.input?.entries ?? {}).length > 0
    );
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
      ...(this.link === undefined ? {} : { link: this.link }),
      ...(this.back === undefined ? {} : { back: this.back }),
      ...(this.repeat === undefined ? {} : { repeat: this.repeat }),
    };
  }
}
