import {
  type InstanceView,
  type RowCell,
  type RowGroup,
  rowGroups,
} from 'dmg-ui';

/** Действия набора экрана: подпись и строка из Def. */
type DeedActions = Parameters<typeof rowGroups>[1] &
  Readonly<Record<string, { readonly label: string; readonly uc?: unknown }>>;

/** Предел подписи строки в имени, знаков вместе с «…». */
const ROW_MAX = 60;

/**
 * Имя дела для слов об его исходе — «кнопка — строка», берётся из показанного
 * вида в миг нажатия: после удачи строки в списке уже нет. Строку называет
 * своя подпись, а не называет — подпись соседа того же списка без `uc`
 * (открыть, перейти): сосед с операцией — другое дело. Подпись «называет»,
 * когда непустая, не равна подписи своего действия и в списке одна такая; уже
 * содержит подпись действия — имя из неё одной. Набранное в форме в имя не
 * попадает: вход только сравнивается с ключами строк. Строки нет, `rowGroups`
 * бросил — подпись действия. `undefined` — действия нет в наборе.
 * @see ./page-deed.test.ts
 */
export const deedOf = (
  view: InstanceView,
  actions: DeedActions,
  action: string,
  input: unknown,
): string | undefined => {
  if (!Object.hasOwn(actions, action)) return undefined;
  const label = actions[action]?.label ?? '';
  const row = rowName(view, actions, action, input);
  if (row === undefined) return label;
  return says(row, label) ? clipped(row) : `${label} — ${clipped(row)}`;
};

/** Имя строки, которую открывают: действие без операции. */
export const openedRow = (
  view: InstanceView,
  actions: DeedActions,
  action: string,
  input: unknown,
): string | undefined => {
  if (!Object.hasOwn(actions, action) || actions[action]?.uc !== undefined)
    return undefined;
  const row = rowName(view, actions, action, input);
  return row === undefined || says(row, actions[action]?.label ?? '')
    ? undefined
    : clipped(row);
};

const rowName = (
  view: InstanceView,
  actions: DeedActions,
  action: string,
  input: unknown,
): string | undefined => {
  // Вход действия строки — одно поле с ключом строки (UI-38).
  if (typeof input !== 'object' || input === null) return undefined;
  const values = Object.values(input);
  if (values.length !== 1) return undefined;
  const group = groupOf(view, actions, action);
  if (group === undefined) return undefined;
  const cells = group.allRows.find((row) =>
    row.some((cell) => cell.action === action && cell.value === values[0]),
  );
  if (cells === undefined) return undefined;
  const unique = ({ action: name, label }: RowCell): boolean => {
    const text = clipped(label);
    return (
      text !== '' &&
      label !== actions[name]?.label &&
      group.allRows
        .flat()
        .filter((c) => c.action === name && clipped(c.label) === text)
        .length === 1
    );
  };
  const named =
    cells.find((cell) => cell.action === action && unique(cell)) ??
    cells.find(
      (cell) => actions[cell.action]?.uc === undefined && unique(cell),
    );
  return named?.label;
};

/** Подпись действия стоит в подписи строки отдельными словами. */
const says = (row: string, label: string): boolean => {
  const sought = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${sought}(?![\\p{L}\\p{N}])`, 'u').test(
    row,
  );
};

/** Имя не стоит того, чтобы сорвать нажатие: дефект строк скажет отрисовка. */
const groupOf = (
  view: InstanceView,
  actions: DeedActions,
  action: string,
): RowGroup | undefined => {
  try {
    return rowGroups(view, actions).find((g) => g.actions.includes(action));
  } catch {
    return undefined;
  }
};

/** Пробелы и переносы сжаты, длинное обрезано по знакам, а не по половинам пар. */
const clipped = (label: string): string => {
  const text = [...label.replace(/\s+/g, ' ').trim()];
  return text.length > ROW_MAX
    ? `${text
        .slice(0, ROW_MAX - 1)
        .join('')
        .trimEnd()}…`
    : text.join('');
};
