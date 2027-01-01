import type { AnyUseCaseDef } from 'dmg-core';
import type {
  AnyPlugDef,
  NormalizedVariant,
  PlugCatchSpec,
  VariantSpec,
} from './plug-def.types';
import { ScreenAction } from './screen-action';
import type { ActionSpec, AnyScreenDef, InputSchema } from './screen-def.types';
import type { VariantKind } from './socket-def.types';

/** Ключи решения, несовместимые с переходом и ссылкой. */
const PRESS_ONLY = ['uc', 'fields', 'done', 'catches', 'repeat'] as const;

/** Исход варианта-решения после успеха — ключ текста `done`. */
const DONE = 'done';

/**
 * Действие варианта вклада: исполняется как действие экрана сервиса, на
 * котором стоит место вклада (набор добавляет его к действиям экрана,
 * `UiSetDef.actionsOf`). Имя — `<вклад>.<вариант>`; сверх действия экрана —
 * вклад, имя варианта, вид, «что будет» и тексты заметок исхода решения
 * (после успеха и при ожидаемом отказе) с подстановками `{путь}` из данных
 * вклада. `K` — вид варианта, `T` — экраны `to` перехода: по ним
 * типизируется адрес кода вклада (`PlugCode.go`); путь ссылки — в данных
 * вклада, а не экрана.
 */
export class PlugAction<
  I extends InputSchema | undefined = InputSchema | undefined,
  U extends AnyUseCaseDef | undefined = AnyUseCaseDef | undefined,
  K extends VariantKind = VariantKind,
  T extends AnyScreenDef = AnyScreenDef,
> extends ScreenAction<I, U, K extends 'link' ? string : undefined> {
  readonly plug: AnyPlugDef;
  readonly variant: string;
  /** Вид варианта — по нему сверяется именованный вариант договора места. */
  readonly kind: K;
  /** «Что будет» после нажатия — с подстановками `{путь}` из данных вклада. */
  readonly effect: string;
  /** Текст заметки после успеха; нет — заметки нет. */
  readonly done: string | undefined;
  /** Ожидаемые отказы варианта: код и текст заметки. */
  readonly catches: readonly PlugCatchSpec[];

  /**
   * Код в `catches` варианта дважды, ключи решения у перехода или ссылки,
   * вариант без `uc`, `to` и `link` — бросок с именами вклада и варианта.
   */
  constructor(plug: AnyPlugDef, variant: string, spec: VariantSpec) {
    super(
      `${plug.name}.${variant}`,
      PlugAction.actionSpec(spec),
      plug.name,
      'Вклад',
    );
    this.plug = plug;
    this.variant = variant;
    // `K` — `VariantKindOf` спеки: ровно то, что выводит `kindOf` по её
    // ключам; TS не связывает ключи спеки с параметром типа.
    this.kind = PlugAction.kindOf(
      spec,
      `Вклад ${plug.name}, вариант ${variant}`,
    ) as K;
    this.effect = spec.effect;
    this.done = spec.done;
    this.catches = PlugAction.checked(spec.catches ?? [], plug.name, variant);
  }

  /** Экраны `to` варианта-перехода; у прочих — пусто. */
  override targets(): readonly T[] {
    // `T` — `GoTargetOf` спеки: экраны её `to`, их и раскрывает база.
    return super.targets() as readonly T[];
  }

  /**
   * Текст заметки исхода: `'done'` — после успеха, код ошибки — при отказе
   * с кодом из `catches`; иначе — `undefined`.
   */
  noteOf(outcome: string): string | undefined {
    if (outcome === DONE) return this.done;
    return this.catches.find((c) => c.error.code === outcome)?.note;
  }

  override normalize(): NormalizedVariant {
    return {
      ...super.normalize(),
      variant: this.variant,
      kind: this.kind,
      effect: this.effect,
      ...(this.done === undefined ? {} : { done: this.done }),
      ...(this.catches.length === 0
        ? {}
        : {
            catches: this.catches.map((c) => ({
              error: c.error.code,
              note: c.note,
            })),
          }),
    };
  }

  /**
   * Вид варианта по ключам спеки: `to` — переход, `link` — ссылка, `uc` —
   * решение. Ключ решения у перехода или ссылки и вариант без всех трёх —
   * бросок; ссылку с `to`, входом и подтверждением бросает база.
   */
  private static kindOf(spec: VariantSpec, where: string): VariantKind {
    const kind =
      spec.to !== undefined ? 'go' : spec.link !== undefined ? 'link' : 'press';
    if (kind === 'press') {
      if (spec.uc === undefined) {
        throw new Error(`${where}: нет uc, to или link — вид не задан`);
      }
      return kind;
    }
    const extra = PRESS_ONLY.find((key) => spec[key] !== undefined);
    if (extra !== undefined) {
      throw new Error(
        `${where}: ${kind === 'go' ? 'to' : 'link'} и ${extra} вместе — UC и заметки только у решения`,
      );
    }
    return kind;
  }

  /**
   * Спека действия экрана из варианта: без полей варианта. `repeat` у
   * варианта без `uc` не идёт: его бросок — в `kindOf`, с видом варианта.
   */
  private static actionSpec(spec: VariantSpec): ActionSpec {
    const { effect: _effect, done: _done, catches: _catches, ...action } = spec;
    if (action.uc !== undefined) return action;
    const { repeat: _repeat, ...rest } = action;
    return rest;
  }

  private static checked(
    catches: readonly PlugCatchSpec[],
    plug: string,
    variant: string,
  ): readonly PlugCatchSpec[] {
    const seen = new Set<string>();
    for (const { error } of catches) {
      if (seen.has(error.code)) {
        throw new Error(
          `Вклад ${plug}, вариант ${variant}: ошибка ${error.code} объявлена в catches дважды`,
        );
      }
      seen.add(error.code);
    }
    return catches;
  }
}
