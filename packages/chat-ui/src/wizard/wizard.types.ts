import type { AddressJson, InputForm } from 'dmg-ui';

/**
 * Курсор мастера: поле по имени или итог. Ключ — имя поля, а не номер шага:
 * маршрут меняется с ответами (условные поля), имя переживает это.
 */
export type WizardCursor =
  | { readonly kind: 'field'; readonly name: string }
  | { readonly kind: 'summary' };

/** Цель мастера: действие или локальное действие экрана на ревизии показа. */
export type WizardTarget =
  | {
      readonly kind: 'action';
      readonly action: string;
      readonly revision: number;
    }
  | {
      readonly kind: 'local';
      readonly local: string;
      readonly revision: number;
    };

/**
 * Ход мастера: перешли, отдали на отправку, отказали с причиной или не
 * поняли текст; ходы не бросают.
 */
export type WizardMove =
  | { readonly kind: 'moved' }
  | { readonly kind: 'send' }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'unclear' };

/** Почему отправка не состоялась: текст причины готовности ядра. */
export type WizardRefusal = { readonly reason: string };

/**
 * Построитель формы по снимку: адрес и цель экрана, данные формы;
 * `undefined` — форма не восстановлена.
 */
export type WizardFormFactory = {
  fromJson(
    address: AddressJson,
    target: WizardTarget,
    json: unknown,
  ): InputForm | undefined;
};

/** Сохраняемое состояние мастера: данные, форма, курсор и страница вариантов. */
export type WizardJson = {
  readonly serial: number;
  readonly screen: number;
  readonly address: AddressJson;
  readonly target: WizardTarget;
  readonly form: unknown;
  readonly cursor: WizardCursor;
  readonly page: number;
};

/**
 * Кнопка мастера: шаг назад и вперёд, очистка, отправка, отмена со
 * подтверждением, продолжение отложенного ввода и справка об оформлении.
 */
export type WizardAct =
  | 'prev'
  | 'next'
  | 'clear'
  | 'send'
  | 'cancel'
  | 'cancelYes'
  | 'cancelNo'
  | 'resume'
  | 'restart'
  | 'format';

/** Итог разбора текста полем: значение принято ядром или текст не понят. */
export type WizardEntry =
  | { readonly kind: 'entered' }
  | { readonly kind: 'unclear' };
