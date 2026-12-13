import type { RowSpec } from '../manifest/screen-def.types';
import { CodeDefect } from '../screen/code-defect';
import type { RowChoice } from '../screen/screen-code.types';
import type { ActionView, InstanceView } from './outcome.types';
import type { RowCell, RowGroup } from './row-groups.types';

/** Действие набора — достаточно его `row` из Def. */
type RowSource = { readonly row?: RowSpec };

/**
 * Группы действий строки вида по списку — одна точка для всех каналов:
 * действия с равным `row.list` встают у строки вместе, в порядке вида
 * (порядок Def), строки — по месту в списке (данные одни). Скрытого в виде
 * нет — и в группе нет; отключённое — в группе и в `allRows`, но не в
 * `rows`. Список действия берётся из Def (`actions` — `UiSetDef.actionsOf`),
 * строки — из `ActionView.rows`. Группы — в порядке первого действия списка
 * в виде; действий строки нет — пусто. Разное число строк у действий одного
 * списка — дефект, бросок `CodeDefect` без значений. Функция, а не класс:
 * преобразование без состояния (biome `noStaticOnlyClass`).
 * @see row-groups.test.ts
 */
export function rowGroups(
  view: InstanceView,
  actions: Readonly<Record<string, RowSource>>,
): readonly RowGroup[] {
  const byList = new Map<string, ActionView[]>();
  for (const action of view.actions) {
    const list = Object.hasOwn(actions, action.name)
      ? actions[action.name]?.row?.list
      : undefined;
    if (list === undefined || action.rows === undefined) continue;
    byList.set(list, [...(byList.get(list) ?? []), action]);
  }
  return [...byList].map(([list, members]) =>
    group(view.screen, list, members),
  );
}

function group(
  screen: string,
  list: string,
  members: readonly ActionView[],
): RowGroup {
  const counts = new Set(members.map((action) => action.rows?.length ?? 0));
  if (counts.size > 1) {
    const names = members.map((action) => action.name).join(', ');
    throw new CodeDefect(
      `Экран ${screen}: строки ${list} — у действий ${names} разное число строк`,
    );
  }
  const available = members.filter(
    (action) => action.availability.kind === 'available',
  );
  return {
    list,
    actions: members.map((action) => action.name),
    rows: cells(available),
    allRows: cells(members),
  };
}

/** Строки по месту в списке с ячейками действий `members`; действий нет — строк нет. */
function cells(members: readonly ActionView[]): RowCell[][] {
  const [first] = members;
  if (first === undefined) return [];
  return (first.rows ?? []).map((_, index) =>
    members.map((action) => cell(action.name, action.rows?.[index])),
  );
}

function cell(action: string, row: RowChoice | undefined): RowCell {
  // Число строк у действий группы сверено в `group`: строка на месте есть.
  return { action, ...(row as RowChoice) };
}
