/** Виджеты по ключу: чем рисовать ключ, решает оболочка канала. */
export type WidgetTable<W> = Readonly<Record<string, W>>;

/** Ключи виджетов по имени поля: привязка по имени сильнее выбора по виду. */
export type WidgetFieldKeys = Readonly<Record<string, string>>;
