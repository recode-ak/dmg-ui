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

/**
 * Кнопка-ссылка области: подпись из Def, адрес из вида. Не форма — клиент её
 * не исполняет и на сервер не шлёт, поэтому ни доступности, ни `offline` у
 * неё нет. Адрес не проверен: `href` ставит представление только по
 * безопасному адресу (`ExternalUrl`).
 * @see D-UI-168
 */
export type PageLink = {
  readonly name: string;
  readonly label: string;
  readonly link: string;
};

/**
 * Формы области: действия в порядке вида, затем локальные действия; ссылки —
 * действия-ссылки вида в его порядке.
 */
export type PageFormSet = {
  readonly forms: readonly PageForm[];
  readonly links: readonly PageLink[];
};
