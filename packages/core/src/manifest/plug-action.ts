import type { AnyUseCaseDef } from 'dmg-core';
import type {
  AnyPlugDef,
  NormalizedVariant,
  PlugCatchSpec,
  VariantSpec,
} from './plug-def.types';
import { ScreenAction } from './screen-action';
import type { ActionSpec, InputSchema } from './screen-def.types';
import type { VariantKind } from './socket-def.types';

/** Исход варианта-решения после успеха — ключ текста `done`. */
const DONE = 'done';

/**
 * Действие варианта вклада: исполняется как действие экрана сервиса, на
 * котором стоит место вклада (набор добавляет его к действиям экрана,
 * `UiSetDef.actionsOf`). Имя — `<вклад>.<вариант>`; сверх действия экрана —
 * вклад, имя варианта, «что будет» и тексты заметок исхода (после успеха и
 * при ожидаемом отказе) с подстановками `{путь}` из данных вклада.
 */
export class PlugAction<
  I extends InputSchema | undefined = InputSchema | undefined,
  U extends AnyUseCaseDef | undefined = AnyUseCaseDef | undefined,
> extends ScreenAction<I, U, undefined> {
  readonly plug: AnyPlugDef;
  readonly variant: string;
  /** Вид варианта — по нему сверяется именованный вариант договора места. */
  readonly kind: VariantKind;
  /** «Что будет» после нажатия — с подстановками `{путь}` из данных вклада. */
  readonly effect: string;
  /** Текст заметки после успеха; нет — заметки нет. */
  readonly done: string | undefined;
  /** Ожидаемые отказы варианта: код и текст заметки. */
  readonly catches: readonly PlugCatchSpec[];

  /** Код в `catches` варианта дважды — бросок с именами вклада и варианта. */
  constructor(plug: AnyPlugDef, variant: string, spec: VariantSpec) {
    super(
      `${plug.name}.${variant}`,
      PlugAction.actionSpec(spec),
      plug.name,
      'Вклад',
    );
    this.plug = plug;
    this.variant = variant;
    this.kind = PlugAction.kindOf(spec);
    this.effect = spec.effect;
    this.done = spec.done;
    this.catches = PlugAction.checked(spec.catches ?? [], plug.name, variant);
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

  /** Вид варианта по его спеке; в объединении пока одно решение. */
  private static kindOf(_spec: VariantSpec): VariantKind {
    return 'press';
  }

  /** Спека действия экрана из варианта: без полей варианта. */
  private static actionSpec(spec: VariantSpec): ActionSpec {
    const { effect: _effect, done: _done, catches: _catches, ...action } = spec;
    return action;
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
