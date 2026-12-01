import type { InputForm, ItemTexts } from 'dmg-ui';
import type { FormStepper } from './form-stepper';

/** Условия модели формы области: ключи черновиков и порог шагового режима. */
export type PageFormSpec = {
  /** Генератор ключа черновика; по умолчанию — случайный ключ ядра. */
  readonly requestIds?: () => string;
  /** Полей больше, чем это число, — форма шагами; по умолчанию `PAGE_FORM_LIMITS.stepAfter`. */
  readonly stepAfter?: number;
};

/**
 * Форма действия или локального действия: подписи из Def, доступность из вида
 * и живая форма ядра. У действия без полей формы и степпера нет — остаётся
 * кнопка.
 */
export type PageForm = {
  readonly kind: 'action' | 'local';
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly primary: boolean;
  readonly available: boolean;
  /** Текст отключения из вида; у доступного действия ключа нет (`offline` и ожидание итога причины не дают). */
  readonly reason?: string;
  /** Подтверждение — свойство действия. */
  readonly confirm?: ItemTexts;
  readonly form?: InputForm;
  /** Шаговый режим: есть, только если полей больше порога `stepAfter`. */
  readonly stepper?: FormStepper;
};

/** Формы области: действия в порядке вида, затем локальные действия. */
export type PageFormSet = {
  readonly forms: readonly PageForm[];
};
