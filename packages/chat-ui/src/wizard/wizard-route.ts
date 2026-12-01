import type { InputForm, RouteStep } from 'dmg-ui';
import type { WizardCursor } from './wizard.types';

/**
 * Движение курсора по маршруту формы: видимые поля в порядке маршрута,
 * скрытое поле курсора заменяется ближайшим следующим видимым. Курсор —
 * данные; его читает и переставляет мастер, маршрут только отвечает, куда
 * можно двинуться.
 * @see wizard.test.ts
 */
export class WizardRoute {
  constructor(private readonly form: InputForm) {}

  /** Шаги маршрута на текущем состоянии формы. */
  steps(): readonly RouteStep[] {
    return this.form.route().steps;
  }

  /** Курсор: видимое поле — как есть, скрытое — следующее видимое, иначе итог. */
  normalize(cursor: WizardCursor): WizardCursor {
    if (cursor.kind !== 'field') return cursor;
    if (this.steps().some((step) => step.name === cursor.name)) return cursor;
    const next = this.afterHidden(cursor.name);
    return next === undefined
      ? { kind: 'summary' }
      : { kind: 'field', name: next };
  }

  /** Имя видимого шага за `name`; последний — `undefined`. */
  after(name: string): string | undefined {
    return this.neighbour(name, 1);
  }

  /** Имя видимого шага перед `name`; первый — `undefined`. */
  before(name: string): string | undefined {
    return this.neighbour(name, -1);
  }

  /** Имя первого видимого поля; полей нет — `undefined`. */
  first(): string | undefined {
    return this.steps()[0]?.name;
  }

  /** Имя последнего видимого поля; полей нет — `undefined`. */
  last(): string | undefined {
    return this.steps().at(-1)?.name;
  }

  /** Сосед `name` по маршруту в сторону `shift`; нет такого — `undefined`. */
  private neighbour(name: string, shift: 1 | -1): string | undefined {
    const steps = this.steps();
    const index = steps.findIndex((step) => step.name === name);
    return index === -1 ? undefined : steps[index + shift]?.name;
  }

  /**
   * Ближайшее следующее видимое поле после скрытого `name` — по порядку
   * полей формы: в маршруте скрытого шага нет, а порядок полей состояния
   * неизменен.
   */
  private afterHidden(name: string): string | undefined {
    const fields = this.form.fields();
    const index = fields.findIndex((field) => field.name === name);
    if (index === -1) return undefined;
    return fields.slice(index + 1).find((field) => field.visible)?.name;
  }
}
