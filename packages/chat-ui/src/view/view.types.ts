import type {
  ActionName,
  AnyNotificationDef,
  AnyScreenDef,
  Choice,
  InstanceView,
  NotificationDataOf,
  ScreenViewOf,
} from 'dmg-ui';
import type {
  Accent,
  FormattedText,
  MessageLink,
} from '../message/message.types';
import type { ViewKit } from './view-kit';

// Вывод представления беседы (D-UI-50): сообщения с вариантами-намерениями
// — ссылку на запись беседы ставит она сама; кнопки-ссылки ставит сборщик
// показа из действий-ссылок вида (D-UI-168), а не представление; формы
// представлений экрана и уведомления.

/**
 * Вариант представления — намерение без ссылки; ссылку ставит беседа.
 * Необязательный `row` — ключ ряда (D-UI-148): соседние варианты с одним
 * ключом мессенджер рисует одной строкой (`MessageOption.row`, D-UI-137);
 * ставит его представление (`ViewRows`); есть у любого вида, включая
 * строку списка (`row`-вариант). Строкам пары действий строки ключ ставит
 * сборщик показа (`ScreenComposer.pairRow`); ряд представления его
 * переписывает.
 */
export type ViewOption =
  | {
      readonly kind: 'action';
      readonly name: string;
      readonly label: string;
      readonly accent?: Accent;
      readonly row?: string;
    }
  | {
      readonly kind: 'local';
      readonly name: string;
      readonly label: string;
      readonly accent?: Accent;
      readonly row?: string;
    }
  /**
   * Строка действия строки (D-UI-129): нажатие исполняет действие `name` со
   * входом из ключа строки `value`; на экране уникальна парой имени и
   * значения, подпись — из строки.
   */
  | {
      readonly kind: 'row';
      readonly name: string;
      readonly value: Choice['value'];
      readonly label: string;
      readonly row?: string;
    }
  /**
   * Отключённое действие или локальное действие (D-UI-105): имя уникально на
   * экране, подпись уже с пометкой; причины нет — её отвечает беседа на
   * нажатие по живому виду.
   */
  | {
      readonly kind: 'disabled';
      readonly name: string;
      readonly label: string;
      readonly row?: string;
    }
  | { readonly kind: 'back'; readonly label: string; readonly row?: string }
  | { readonly kind: 'retry'; readonly label: string; readonly row?: string }
  | { readonly kind: 'home'; readonly label: string; readonly row?: string }
  /**
   * Кнопка справки беседы (D-UI-196): нажатие — как `/help` (D-UI-233): на
   * экране входа home — карточки, на другом — справка этого экрана. Кнопка канала, как «Назад» и «В начало»: ставит
   * представление, Def и ядро её не знают (D-UI-50, D-UI-31); подпись — продукта.
   */
  | { readonly kind: 'help'; readonly label: string; readonly row?: string };

/** Сообщение представления: текст и варианты-намерения; вид — как у `Message`. */
export type ViewMessage = {
  readonly kind: 'text';
  readonly text: FormattedText;
  readonly options: readonly ViewOption[];
};

/**
 * Сообщение показа после сборщика (`ScreenComposer`): сообщение
 * представления и кнопки-ссылки (D-UI-142) — из действий-ссылок вида с
 * подписью из Def (D-UI-168), только у последнего сообщения; ключа нет,
 * когда ссылок нет.
 * @see D-UI-168
 */
export type ComposedMessage = ViewMessage & {
  readonly links?: readonly MessageLink[];
};

/** Вывод представления экрана: одно сообщение или несколько; варианты — только у последнего. */
export type ViewOutput = ViewMessage | readonly ViewMessage[];

/** Полное представление экрана: вид в типах экрана и набор показа. */
export type ScreenRender<D extends AnyScreenDef> = (
  view: ScreenViewOf<D>,
  kit: ViewKit,
) => ViewOutput;

/** Текст тела по виду — короткая форма: одно сообщение с вариантами по умолчанию. */
export type ScreenText<D extends AnyScreenDef> = (
  view: ScreenViewOf<D>,
) => string;

/** След в истории: ключ — адрес экрана или значение из вида (шаг урока). */
export type HistoryKey<D extends AnyScreenDef> =
  | 'address'
  | ((view: ScreenViewOf<D>) => string);

/** Полная форма представления экрана: вывод, свои тексты отказов, след в истории. */
export type ScreenPresenterSpec<D extends AnyScreenDef> = {
  readonly render: ScreenRender<D>;
  /**
   * Показ строк действий выбора (D-UI-159): `numbers` — номер на кнопке и
   * блок «`N. строка`» в тексте, набранный номер — нажатие; без записи —
   * кнопки с подписью.
   */
  readonly choices?: ChoiceShows<D>;
  /** Свои тексты отказов по коду из `catches`. */
  readonly caught?: CaughtTexts;
  /** Есть — экран остаётся в беседе следом в истории. */
  readonly history?: HistoryKey<D>;
};

/**
 * Текст уведомления по его данным: строка — буквально, без стилей; с
 * оформлением — `TextBuilder`.
 */
export type NotificationRender<D extends AnyNotificationDef> = (
  data: NotificationDataOf<D>,
) => string | FormattedText;

/** Показ строк действия выбора в беседе: номерами (D-UI-159). */
export type ChoiceShow = 'numbers';

/** Показ строк по именам действий экрана. */
export type ChoiceShows<D extends AnyScreenDef> = Readonly<
  Partial<Record<ActionName<D>, ChoiceShow>>
>;

/** Свои тексты отказов экрана по коду ошибки из `catches`. */
export type CaughtTexts = Readonly<Record<string, string>>;

/** Представление экрана без генерика — так его хранит реестр. */
export type AnyScreenPresenter = {
  readonly def: AnyScreenDef;
  render(view: InstanceView, kit: ViewKit): ViewOutput;
  caught(code: string): string | undefined;
  /** Ключ истории вида; экран без следа — `undefined`. */
  history(view: InstanceView): string | undefined;
  /** Показ строк действия выбора `action`; без записи — `undefined`. */
  choice(action: string): ChoiceShow | undefined;
};

/** Представление уведомления без генерика — так его хранит реестр. */
export type AnyNotificationPresenter = {
  readonly def: AnyNotificationDef;
  /** Видимые слова без оформления — для сравнения в тестах. */
  text(data: unknown): string;
  /** Текст с оформлением — его показывает канал. */
  formatted(data: unknown): FormattedText;
};
