// Путь через точку по данным экрана (`data`): одно правило обхода для
// действия-ссылки (адрес по `ActionSpec.link`, D-UI-168) и действия строки
// (список по `RowSpec.list`). Шаг — ключ объекта или номер элемента массива.

/**
 * Обход пути: нет поля на шаге — `undefined`, дальше не идём; родитель шага
 * не объект (и `null`) — ответ `misshapen`.
 */
function walk(
  data: unknown,
  path: string,
  misshapen: () => undefined,
): unknown {
  let at: unknown = data;
  for (const step of path.split('.')) {
    if (at === undefined) return undefined;
    if (typeof at !== 'object' || at === null) return misshapen();
    at = (at as Readonly<Record<string, unknown>>)[step];
  }
  return at;
}

/**
 * Значение по пути в данных экрана.
 * @see D-UI-168
 * @see data-path.test.ts
 */
export const DataPath = {
  /** Значение по пути; нет поля или родитель не объект (и `null`) — `undefined`. */
  value(data: unknown, path: string): unknown {
    return walk(data, path, () => undefined);
  },

  /**
   * Заполненная строка по пути — адрес действия-ссылки: непустая строка как
   * есть, иначе (пустая строка, `null`, не строка, нет поля) — `undefined`.
   * Адрес здесь не проверяется — его проверяет край канала.
   */
  filled(data: unknown, path: string): string | undefined {
    const value = DataPath.value(data, path);
    return typeof value === 'string' && value !== '' ? value : undefined;
  },

  /**
   * Строгий обход: родитель шага не объект (и `null`) — бросок `defect()`;
   * у данных, проверенных схемой, так не бывает — это дефект. Нет поля на
   * шаге — `undefined`, как у `value`.
   */
  strict(data: unknown, path: string, defect: () => Error): unknown {
    return walk(data, path, () => {
      throw defect();
    });
  },
} as const;
