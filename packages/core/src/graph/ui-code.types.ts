/** Слот кода узла ядра UI: слой, суффикс файла и условия поиска. */
export type UiCodeSlot = {
  /** Имя слоя `layers` проекта. */
  readonly layer: string;
  /** Суффикс файла без точек: `story`, `screen`, `scode`, `view`, `ui-module`. */
  readonly suffix: string;
  /** Искать только под папкой модуля: у каталога слоя `ui` нет `{m}`. */
  readonly inModule?: boolean;
  /** Отсутствие файла — не промах: представление канала на базе — перекрытие. */
  readonly optional?: boolean;
};

/** Ответ на вопрос «модуль и имя узла» для запроса слота. */
export type UiCodeTarget = {
  /** Сегмент 1 `id`: подставляется в `{m}` и в `within`. */
  readonly module: string;
  /** Последний сегмент `id`; у UI-модуля совпадает с модулем. */
  readonly name: string;
};
