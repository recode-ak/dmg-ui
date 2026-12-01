import { FORM_TEXTS, type InputForm, type RouteStep } from 'dmg-ui';
import type {
  StepChip,
  StepChipState,
  StepNextResult,
} from './form-stepper.types';

/**
 * Шаговый режим формы: хранит имя текущего шага, порядок и состояния шагов
 * читает из снимка ядра при каждом вызове — подписки нет, оболочка
 * перерисовывает чипы сама. Скрытое поле шагом не становится; скрывшееся
 * текущее заменяется ближайшим видимым.
 * @see ./form-stepper.test.ts
 */
export class FormStepper {
  private constructor(
    private readonly form: InputForm,
    private currentName: string | undefined,
  ) {}

  static of(form: InputForm, current?: string): FormStepper {
    return new FormStepper(form, current);
  }

  current(): string | undefined {
    return this.name();
  }

  /** Чипы видимых шагов по порядку: у каждого состояние и «Шаг N/M: подпись». */
  chips(): readonly StepChip[] {
    const current = this.name();
    const steps = this.form.snapshot().steps;
    return steps.map((step, index) => ({
      name: step.name,
      label: step.label,
      state: FormStepper.stateOf(step, step.name === current),
      text: `${FORM_TEXTS.step(index + 1, steps.length)}: ${step.label}`,
    }));
  }

  /** «Шаг N/M» текущего шага; видимых шагов нет — `undefined`. */
  text(): string | undefined {
    const current = this.name();
    return current === undefined ? undefined : this.form.route().text(current);
  }

  /** Свободный переход к видимому полю; скрытое и чужое шаг не меняют. */
  go(name: string): void {
    const visible = this.form
      .snapshot()
      .steps.some((step) => step.name === name);
    if (visible) this.currentName = name;
  }

  /**
   * Шаг вперёд: поле с причиной держит шаг и возвращает текст причины
   * (`form.blockOf`) — человек узнаёт, что ждёт; на последнем видимом шаге
   * `last: true`, шаг на месте.
   */
  next(): StepNextResult {
    const current = this.name();
    if (current === undefined) return { ok: true, last: true };
    const reason = this.form.blockOf(current);
    if (reason !== undefined) {
      this.form.leave(current);
      return { ok: false, reason };
    }
    const steps = this.form.snapshot().steps;
    const next = steps.findIndex((step) => step.name === current) + 1;
    const step = steps[next];
    if (step === undefined) return { ok: true, last: true };
    this.currentName = step.name;
    return { ok: true, last: false };
  }

  /** Шаг назад к предыдущему видимому; на первом шаге остаётся. */
  prev(): void {
    const current = this.name();
    if (current === undefined) return;
    const steps = this.form.snapshot().steps;
    const previous =
      steps[steps.findIndex((step) => step.name === current) - 1];
    if (previous !== undefined) this.currentName = previous.name;
  }

  /** К первому видимому полю с причиной; причин нет — шаг прежний, ответ пуст. */
  toIssue(): string | undefined {
    const found = this.form
      .snapshot()
      .steps.find((step) => this.form.blockOf(step.name) !== undefined);
    if (found === undefined) return undefined;
    this.currentName = found.name;
    return found.name;
  }

  /**
   * Текущее имя: без имени — первый видимый шаг; скрывшееся — ближайший
   * следующий видимый по порядку полей, иначе предыдущий.
   */
  private name(): string | undefined {
    const snapshot = this.form.snapshot();
    const steps = snapshot.steps;
    const first = steps[0];
    if (first === undefined) return undefined;
    const current = this.currentName;
    if (current === undefined) return first.name;
    if (steps.some((step) => step.name === current)) return current;
    const { fields } = snapshot;
    const index = fields.findIndex((field) => field.name === current);
    const positionOf = (step: RouteStep): number =>
      fields.findIndex((field) => field.name === step.name);
    const next = steps.find((step) => positionOf(step) > index);
    if (next !== undefined) return next.name;
    const previous = [...steps]
      .reverse()
      .find((step) => positionOf(step) < index);
    return previous?.name ?? first.name;
  }

  private static stateOf(step: RouteStep, current: boolean): StepChipState {
    if (step.state === 'issue') return 'issue';
    if (current) return 'current';
    if (step.changed) return 'changed';
    return step.state;
  }
}
