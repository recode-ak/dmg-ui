import type { InputForm, ItemTexts } from 'dmg-ui';
import type { FormStepper } from './form-stepper';
import type { PageDrafts } from './page-drafts.types';
import type { PageViewState } from './page-view-state.types';

/** Условия модели формы области: ключи черновиков и порог шагового режима. */
export type PageFormSpec = {
  /** Генератор ключа черновика; по умолчанию — случайный ключ ядра. */
  readonly requestIds?: () => string;
  /** Полей больше, чем это число, — форма шагами; по умолчанию `PAGE_FORM_LIMITS.stepAfter`. */
  readonly stepAfter?: number;
  /** Где пережить уходу и перезагрузке набранному; нет — только в памяти формы. */
  readonly drafts?: PageDrafts;
};

/**
 * Форма действия или локального действия: подписи из Def, доступность из вида
 * и живая форма ядра. У действия без полей формы и степпера нет — остаётся
 * кнопка.
 */
export type PageForm = {
  readonly kind: 'action' | 'local';
  readonly name: string;
  /**
   * Различает заполнения на экране: сменился — форма новая, разметка заводит
   * поля заново. Начинается с `requestId` живой формы, у действия без полей —
   * вид и имя. С `requestId` не равен: дописанное, пока ответ был в пути,
   * получает новый `requestId` при прежнем `key`.
   */
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly primary: boolean;
  readonly available: boolean;
  /** Текст отключения из вида; у доступного действия ключа нет (`offline` и ожидание итога причины не дают). */
  readonly reason?: string;
  /** Подтверждение — свойство действия. */
  readonly confirm?: ItemTexts;
  /**
   * Действие строки (`RowSpec`): его кнопки — в блоке строк
   * (`PageFormSet.rows`), форма выбора — для своей раскладки проекта; у
   * прочих ключа нет.
   */
  readonly row?: true;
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
 * Кнопка строки: действие строки над ключом своей строки. Нажатие — жест
 * `PageClient.submitInput` с `input` и ревизией показанного вида:
 * подтверждение и устаревшую ревизию решает ядро, исход — по общей таблице.
 */
export type PageRowButton = {
  /** Имя действия строки. */
  readonly action: string;
  /** Подпись строки из вида; у отмеченной (`chosen`) — «✅ » перед ней. */
  readonly label: string;
  /** Вход действия: единственное поле входа — значение ключа строки. */
  readonly input: Readonly<Record<string, unknown>>;
  /** Как у формы: вид решает, `offline` и ожидание итога только гасят. */
  readonly available: boolean;
  /** Текст отключения из вида; у доступного действия ключа нет. */
  readonly reason?: string;
  /** Подтверждение — свойство действия. */
  readonly confirm?: ItemTexts;
};

/**
 * Блок строк списка (`RowSpec.list`): строки по месту в списке, у строки —
 * кнопки всех действий строки этого списка в порядке вида (порядок Def),
 * отключённые — с причиной. Пара у строки — по `rowGroups` ядра.
 */
export type PageRowBlock = {
  /** Путь списка в данных экрана — как в `RowSpec.list`. */
  readonly list: string;
  readonly rows: readonly (readonly PageRowButton[])[];
};

/**
 * Формы области: действия в порядке вида, затем локальные действия; ссылки —
 * действия-ссылки вида в его порядке; блоки строк — по спискам действий
 * строки в порядке первого действия списка в виде, список без строк блока не
 * даёт.
 */
export type PageFormSet = {
  readonly forms: readonly PageForm[];
  readonly links: readonly PageLink[];
  readonly rows: readonly PageRowBlock[];
};

/** Что видно в одной области: состояние и его формы — значение источника модели. */
export type ModuleRegion = {
  readonly state: PageViewState;
  readonly forms: PageFormSet;
};
