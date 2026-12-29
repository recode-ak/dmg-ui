import type { InputForm, ItemTexts } from 'dmg-ui';
import type { PageForm, PageRowButton, PageViewStatus } from 'dmg-ui/web-ui';

/** Поле формы для разметки; `key` меняется вместе с живой формой. */
export type FieldModel = {
  readonly key: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly issues: readonly string[];
  readonly form: InputForm;
};

export type FormModel = {
  readonly name: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly reason: string | undefined;
  readonly fields: readonly FieldModel[];
  readonly source: PageForm;
};

/** Область глазами разметки: только то, что она выводит. */
export type ScreenModel = {
  readonly status: PageViewStatus;
  readonly screen: string | undefined;
  readonly params: unknown;
  readonly note: string | undefined;
  readonly issues: readonly string[];
  readonly confirm: ItemTexts | undefined;
  readonly lines: readonly string[];
  readonly forms: readonly FormModel[];
  readonly rows: readonly (readonly PageRowButton[])[];
  readonly links: readonly { readonly label: string; readonly href: string }[];
};

/** Строки данных экрана модуля по `id` экрана из вида. */
export type ScreenLines = (screen: string, data: unknown) => readonly string[];
