import type { FieldBinding } from 'dmg-ui';
import type { PageForm, PageRowButton, PageViewStatus } from 'dmg-ui/web-ui';
import type { ScreenDraw, ScreenShow } from './screen-views';

/** Кнопка действия глазами разметки. */
export type ButtonModel = {
  readonly key: string;
  readonly name: string;
  readonly label: string;
  /** Сейчас не нажать: `aria-disabled`, не `disabled`. */
  readonly idle: boolean;
  /** Ждёт ответа на своё нажатие. */
  readonly busy: boolean;
  /** Почему действие недоступно; у доступного нет. */
  readonly why: string | undefined;
};

export type RowButtonModel = ButtonModel & { readonly source: PageRowButton };

/** Поле формы для разметки; `key` меняется вместе с живой формой. */
export type FieldModel = {
  readonly key: string;
  readonly name: string;
  readonly label: string;
  readonly hint: string | undefined;
  readonly value: string;
  readonly issues: readonly string[];
  /** Ключ виджета (`WidgetKeys`). */
  readonly widget: string;
  /** Варианты и обработчики человека. */
  readonly binding: FieldBinding;
  /** Нельзя не выбрать ничего — у списка без пустого пункта. */
  readonly required: boolean;
  /** Секрет, пока ответ идёт. */
  readonly readonly: boolean;
  /** У формы есть причина, почему нельзя; без связи поле работает. */
  readonly disabled: boolean;
};

export type FormModel = {
  readonly name: string;
  /**
   * Главная — раскрыта, без полей — кнопкой в ряду, прочая — свёрнута;
   * недоступная с причиной, кроме главной, — нигде.
   */
  readonly place: 'primary' | 'action' | 'folded' | 'none';
  /** Действие без полей: контуром или чертой. */
  readonly weight: 'even' | 'alt';
  readonly button: ButtonModel;
  /** `id` причины под кнопкой. */
  readonly whyId: string;
  readonly fields: readonly FieldModel[];
  /** Свёрнутую раскрыть: есть что прочесть у поля. */
  readonly open: boolean;
  readonly source: PageForm;
};

export type PickModel = {
  readonly label: string;
  readonly value: string;
  readonly chosen: boolean;
  readonly idle: boolean;
  /** Ждёт ответа на отметку этой строки. */
  readonly busy: boolean;
  readonly form: PageForm;
  readonly field: string;
};

export type ItemModel = {
  readonly key: string;
  readonly title: string;
  readonly detail: string | undefined;
  /** Кнопка строки, подписанная названием, — стоит на его месте. */
  readonly open: RowButtonModel | undefined;
  readonly actions: readonly RowButtonModel[];
  readonly pick: PickModel | undefined;
  /** Действия экрана в строке; с полями — первыми. */
  readonly forms?: readonly FormModel[];
  /** Название — кнопка этой формы. */
  readonly opens?: FormModel;
};

export type ItemsModel = {
  readonly none: string;
  readonly rows: readonly ItemModel[];
};

export type ConfirmModel = {
  readonly label: string;
  /** Название строки, о которой спрашивают: только у действия строки. */
  readonly about?: string;
  readonly description: string;
  readonly yes: ButtonModel;
  /** «Отмена»: пока «Да» в пути, не нажать. */
  readonly no: Pick<ButtonModel, 'idle'>;
};

/** Область глазами разметки: только то, что она выводит. */
export type ScreenModel = {
  readonly status: PageViewStatus;
  readonly screen: string | undefined;
  readonly params: unknown;
  readonly title: string | undefined;
  /** Строка над заголовком. */
  readonly before: string | undefined;
  /** Строка под заголовком. */
  readonly below: string | undefined;
  readonly hint: string | undefined;
  readonly note: string | undefined;
  /**
   * Кнопка рядом с заметкой: «Проверить» (D-UI-248), а на прежних данных —
   * «Обновить» своей подписью (D-UI-250); ни то, ни другое — нет.
   */
  readonly check:
    | { readonly idle: boolean; readonly label?: string }
    | undefined;
  readonly issues: readonly string[];
  readonly confirm: ConfirmModel | undefined;
  readonly facts: NonNullable<ScreenShow['facts']>;
  readonly items: ItemsModel | undefined;
  readonly forms: readonly FormModel[];
  /** Блоки строк, не занятые `items`. */
  readonly rows: readonly (readonly RowButtonModel[])[];
  readonly links: readonly { readonly label: string; readonly href: string }[];
};

/** Расстановка форм: считает `screenLayout`, разметка только выводит. */
export type ScreenLayout = {
  readonly primary: readonly FormModel[];
  /** Действия без полей: контуром — первым. */
  readonly actions: readonly FormModel[];
  /** Класс их ряда. */
  readonly acts: 'dmg-acts' | 'app-acts';
  readonly folded: readonly FormModel[];
  /** Свёрнутые — колонкой справа. */
  readonly beside: boolean;
};

/** Вид экрана модуля по `id` экрана из вида. */
export type ScreenDraws = (screen: string) => ScreenDraw | undefined;
