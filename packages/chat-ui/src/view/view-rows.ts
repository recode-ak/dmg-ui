import type { ViewOption } from './view.types';

/**
 * Ряды вариантов экрана в представлении (D-UI-148): однотипные кнопки —
 * одной строкой, например `[◀️ Пред.] [След. ▶️]`. `join` ставит названным
 * вариантам ключ ряда и собирает их подряд на месте первого: мессенджер
 * рисует рядом только соседей с одним ключом (`MessageRows`, D-UI-137).
 * Берёт по имени действия, локальные, отключённые и строки списка (`row` —
 * все строки действия); скрытого действия в вариантах нет — ряд собирается
 * из оставшихся. Исходные варианты не меняются.
 */
export class ViewRows {
  private constructor(readonly options: readonly ViewOption[]) {}

  static of(options: readonly ViewOption[]): ViewRows {
    return new ViewRows(options);
  }

  /** Варианты с именами `names` — ряд `key`, подряд на месте первого из них. */
  join(key: string, names: readonly string[]): ViewRows {
    if (key === '') {
      throw new Error('ViewRows: пустой ключ ряда — дефект представления');
    }
    const named = (option: ViewOption) =>
      (option.kind === 'action' ||
        option.kind === 'local' ||
        option.kind === 'disabled' ||
        option.kind === 'row') &&
      names.includes(option.name);
    const first = this.options.findIndex(named);
    if (first === -1) return this;
    const joined = this.options
      .filter(named)
      .map((option) => ({ ...option, row: key }) as ViewOption);
    const rest = this.options.filter((option) => !named(option));
    return new ViewRows([
      ...rest.slice(0, first),
      ...joined,
      ...rest.slice(first),
    ]);
  }
}
