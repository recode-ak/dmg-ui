import { FormReadiness } from './form-readiness';
import type {
  RoutePosition,
  RouteStep,
  RouteStepState,
} from './form-route.types';
import { FORM_TEXTS } from './input-form.const';
import type { FormField } from './input-form.types';

export type {
  RoutePosition,
  RouteStep,
  RouteStepState,
} from './form-route.types';

/**
 * Маршрут по видимым полям формы: порядок показа, состояние каждого шага и
 * «Шаг N/M». Текущий шаг знает канал (курсор ввода) — ядро отдаёт только
 * порядок и состояние. Скрытое поле в маршрут не входит. «Поле пусто» берётся
 * у `FormReadiness`, чтобы маршрут и готовность не разошлись.
 */
export class FormRoute {
  private constructor(private readonly visible: readonly FormField[]) {}

  static of(fields: readonly FormField[]): FormRoute {
    return new FormRoute(fields);
  }

  get steps(): readonly RouteStep[] {
    return this.visible.map((field) => ({
      name: field.name,
      label: field.label,
      state: FormRoute.stateOf(field),
      changed: field.changed,
    }));
  }

  get total(): number {
    return this.visible.length;
  }

  /** Номер шага по видимому полю; скрытого или неизвестного поля нет. */
  position(name: string): RoutePosition | undefined {
    const index = this.visible.findIndex((field) => field.name === name);
    return index === -1
      ? undefined
      : { number: index + 1, total: this.visible.length };
  }

  /** Текст «Шаг N/M»; скрытого или неизвестного поля нет. */
  text(name: string): string | undefined {
    const position = this.position(name);
    return position === undefined
      ? undefined
      : FORM_TEXTS.step(position.number, position.total);
  }

  /** Замечание приоритетнее заполненности: шаг с ним не «заполнен». */
  private static stateOf(field: FormField): RouteStepState {
    if (field.issues.length > 0) return 'issue';
    return FormReadiness.empty(field) ? 'empty' : 'filled';
  }
}
