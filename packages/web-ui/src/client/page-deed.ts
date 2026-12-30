import {
  type InstanceView,
  type RowCell,
  type RowGroup,
  rowGroups,
} from 'dmg-ui';

/** Действия набора экрана: подпись и строка из Def. */
type DeedActions = Parameters<typeof rowGroups>[1] &
  Readonly<Record<string, { readonly label: string }>>;

/** Предел подписи строки в имени, знаков вместе с «…». */
const ROW_MAX = 60;

/**
 * Имя дела для слов об его исходе — «кнопка — строка», берётся из показанного
 * вида в миг нажатия: после удачи строки в списке уже нет. Строку называет
 * своя подпись, а не различает — подпись соседнего действия того же списка.
 * Набранное в форме в имя не попадает: вход только сравнивается с ключами
 * строк. Строки нет, `rowGroups` бросил — подпись действия. `undefined` —
 * действия нет в наборе.
 * @see ./page-deed.test.ts
 */
export const deedOf = (
  view: InstanceView,
  actions: DeedActions,
  action: string,
  input: unknown,
): string | undefined => {
  if (!Object.hasOwn(actions, action)) return undefined;
  const label = actions[action]?.label;
  const row = rowName(view, actions, action, input);
  return row === undefined ? label : `${label} — ${row}`;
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
  const distinct = (cell: RowCell): boolean =>
    cell.label.trim() !== '' &&
    cell.label !== actions[cell.action]?.label &&
    (group.allRows.length === 1 ||
      group.allRows.some((row) =>
        row.some(
          (other) => other.action === cell.action && other.label !== cell.label,
        ),
      ));
  const own = cells.find((cell) => cell.action === action);
  const named = own !== undefined && distinct(own) ? own : cells.find(distinct);
  return named === undefined ? undefined : clipped(named.label);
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
