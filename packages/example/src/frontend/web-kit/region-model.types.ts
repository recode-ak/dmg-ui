import type { BoundChoice } from 'dmg-ui';
import type { PageConfirm, PageViewStatus, StepChip } from 'dmg-ui/web-ui';
import type { LinkModel } from './link-model.types';

/** Пометка области: короткий текст («Загрузка…», «Нет связи — переподключаемся»). */
export type RegionMark = string;

/** Действие без полей — кнопка; недоступное остаётся в списке с `enabled: false`. */
export type ActionModel = {
  readonly name: string;
  readonly label: string;
  readonly enabled: boolean;
  /** Причина отключения из вида; ключа нет у доступного и у приглушённого без причины. */
  readonly reason?: string;
};

/**
 * Кнопка строки: действие строки с готовым входом ключа своей строки.
 * Отключённое видом — с причиной; приглушённое без причины — `enabled: false`.
 */
export type RowButtonModel = {
  readonly action: string;
  readonly label: string;
  /**
   * Ключ строки строкой — значение единственного поля входа: по нему ключ
   * фокуса кнопки, чтобы при сдвиге строк фокус оставался у своей строки.
   */
  readonly key: string;
  /** Вход действия `{ <поле входа>: ключ строки }` — уходит жестом как есть. */
  readonly input: Readonly<Record<string, unknown>>;
  readonly enabled: boolean;
  readonly reason?: string;
};

/**
 * Блок строк списка: строки по месту в списке, у строки — кнопки её действий
 * в порядке Def. Действия-жесты примера (`open`) в кнопки не идут.
 */
export type RowBlockModel = {
  readonly list: string;
  readonly rows: readonly (readonly RowButtonModel[])[];
};

/** Границы числового поля: `step` — 1 у целого, иначе `'any'`. */
export type FieldBounds = {
  readonly min?: number;
  readonly max?: number;
  readonly step: number | 'any';
};

/**
 * Поле формы — данные JSON: ключ виджета из реестра, значение текстового
 * ввода из привязки ядра, варианты как их отдаёт привязка. Значения секрета
 * здесь нет: `value` у него всегда пустой, состояние — `secretState`.
 */
export type FieldModel = {
  readonly name: string;
  readonly label: string;
  readonly optional: boolean;
  /** Ключ виджета: `WidgetRegistry.keyOf(binding)`; чем рисовать, решает оболочка. */
  readonly widget: string;
  readonly value: string;
  readonly choices?: readonly BoundChoice[];
  /** Подсказка, пример, пределы и формат одной строкой. */
  readonly help?: string;
  readonly bounds?: FieldBounds;
  /** Клавиша перехода к полю: у первого поля основной формы — «/». */
  readonly hotkey?: string;
  /** Счётчик: длина длинного текста против предела или «выбрано k из m». */
  readonly counter?: string;
  /** «задано» или «не задано» — только у секрета. */
  readonly secretState?: string;
  /** Замечания к показу: из привязки, раскрытые уходом с поля или отправкой. */
  readonly issues: readonly string[];
};

/** Шаговый режим формы: текущий шаг, чипы и положение на маршруте. */
export type StepperModel = {
  readonly current: string;
  /** «Шаг N/M» текущего шага. */
  readonly text: string;
  readonly chips: readonly StepChip[];
  readonly first: boolean;
  readonly last: boolean;
  /** Почему с текущего шага нельзя идти дальше; у шага без причины ключа нет. */
  readonly reason?: string;
};

/**
 * Форма действия: поля, замечания к форме и признак основной. `available` —
 * вид разрешает ввод (от него вводимость полей и фокус экрана), `enabled` —
 * ворота «Отправить» (доступна по виду и готова), `reason` — причина ворот.
 * `shape` — строка структуры: пока она та же, DOM форму не пересобирает.
 */
export type FormModel = {
  readonly kind: 'action' | 'local';
  readonly name: string;
  readonly label: string;
  readonly available: boolean;
  readonly enabled: boolean;
  readonly reason?: string;
  readonly primary: boolean;
  readonly fields: readonly FieldModel[];
  readonly issues: readonly string[];
  readonly shape: string;
  readonly stepper?: StepperModel;
};

/**
 * Строка задачи: что с ней можно сделать — решает модель, не DOM. `buttons`
 * — кнопки действий строки из блока строк списка (у «Мои задачи» —
 * «✅ Выполнить»); открытие — жест строки, не кнопка блока.
 */
export type TaskRowModel = {
  readonly uuid: string;
  readonly title: string;
  readonly done: boolean;
  readonly selected: boolean;
  readonly selectable: boolean;
  readonly openable: boolean;
  readonly buttons: readonly RowButtonModel[];
};

/**
 * Действия, формы, ссылки и блоки строк экрана — из модели формы пакета, без
 * жестов примера. Ссылки — действия-ссылки вида: на сервер не идут, поэтому
 * ни обрыв, ни ожидание итога их не гасят (D-UI-168). Действия строки —
 * блоками строк, их формы выбора в `forms` не идут.
 */
export type ScreenControls = {
  readonly actions: readonly ActionModel[];
  readonly forms: readonly FormModel[];
  readonly links: readonly LinkModel[];
  readonly blocks: readonly RowBlockModel[];
};

/** Тело «Мои задачи». */
export type ListBody = ScreenControls & {
  readonly kind: 'list';
  readonly rows: readonly TaskRowModel[];
  readonly empty?: string;
};

/** Тело «Задача»: зона «Выполнено» ждёт или приняла задачу. */
export type CardBody = ScreenControls & {
  readonly kind: 'card';
  readonly uuid: string;
  readonly title: string;
  readonly done: boolean;
  readonly draggable: boolean;
  readonly zone: 'waiting' | 'accepted';
  readonly dropEnabled: boolean;
};

/**
 * Тело «Назначенные мне»: строки с галочкой у открытых, действия и ссылки
 * экрана, без форм.
 */
export type AssignedBody = Pick<ScreenControls, 'actions' | 'links'> & {
  readonly kind: 'assigned';
  readonly rows: readonly TaskRowModel[];
  readonly empty?: string;
};

/**
 * Тело «Пользователь»: учётная запись, текст её активности и ссылки экрана,
 * без кнопок и форм.
 */
export type UserBody = Pick<ScreenControls, 'links'> & {
  readonly kind: 'user';
  readonly userId: string;
  readonly status: string;
};

/**
 * Раздел другого модуля в теле экрана (показ вклада): строки — тексты показа
 * и «подпись — что будет» вариантов; кнопки и формы — варианты вклада из
 * управления экрана; ссылки — варианты-ссылки с адресом из показа.
 */
export type SectionModel = {
  readonly plug: string;
  readonly lines: readonly string[];
  readonly actions: readonly ActionModel[];
  readonly forms: readonly FormModel[];
  readonly links: readonly LinkModel[];
};

/**
 * Тело «Мой профиль»: учётная запись, текст её активности и разделы других
 * модулей; своих кнопок, форм и ссылок у профиля на странице нет.
 */
export type ProfileBody = {
  readonly kind: 'profile';
  readonly userId: string;
  readonly status: string;
  readonly sections: readonly SectionModel[];
};

/** Тело «Начать работу»: кнопки переходов меню. */
export type MenuBody = ScreenControls & {
  readonly kind: 'menu';
};

/** Тело экрана по виду. */
export type ScreenBody =
  | ListBody
  | CardBody
  | AssignedBody
  | UserBody
  | ProfileBody
  | MenuBody;

/** Раздел справки: заголовок и строки. */
export type HelpSection = {
  readonly heading: string;
  readonly lines: readonly string[];
};

/**
 * Справка области: открыта ли, заголовок экрана, его подсказка и разделы
 * строк. Строки готовы — DOM только кладёт их текстом.
 */
export type HelpModel = {
  readonly open: boolean;
  readonly title: string;
  readonly hint?: string;
  readonly sections: readonly HelpSection[];
};

/**
 * Модель области — то, что видит человек; данные JSON. `busy` — область
 * приглушена, всё управление отключено.
 */
export type RegionModel = {
  readonly status: PageViewStatus;
  readonly screen?: string;
  readonly title: string;
  readonly marks: readonly RegionMark[];
  readonly busy: boolean;
  readonly note?: string;
  readonly confirm?: PageConfirm;
  readonly retry: boolean;
  readonly refusal?: string;
  readonly revision?: number;
  readonly body?: ScreenBody;
  /** Справка: у готового вида и у удерживаемого при переходе; у пустой области и отказа ключа нет. */
  readonly help?: HelpModel;
  /**
   * Ключ фокуса (`data-focus-key`), куда поставить курсор: первое поле
   * доступной основной формы на первом неприглушённом кадре нового экрана.
   */
  readonly focus?: string;
};
