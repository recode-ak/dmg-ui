import type { Place } from 'dmg-ui';

/** Значение поля, которым мастер заполняется для меры. */
export type WizardWorstValue = string | number | boolean | readonly string[];

/** Пример экрана для меры мастера: `id` из `UiIds`, имя примера и место ввода. */
export type WizardExample = {
  readonly id: string;
  readonly name: string;
  readonly place: Place;
};
