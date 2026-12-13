import {
  type ActionView,
  type InstanceView,
  type RowCell,
  type RowSpec,
  rowGroups,
} from 'dmg-ui';
import { PageAvailability } from './page-availability';
import { PAGE_ROW_MARKS } from './page-form.const';
import type { PageRowBlock, PageRowButton } from './page-form.types';

/**
 * Блоки строк вида — одна точка страницы для модели формы и текстового
 * рендера: группы — `rowGroups` ядра (строки со всеми действиями списка,
 * `allRows`), у ячейки — кнопка с подписью строки (у отмеченной — метка
 * перед ней, как в беседе), входом `{ <поле входа>: ключ }`, доступностью
 * (`PageAvailability`, `paused` — `offline` или ожидание итога) и
 * подтверждением действия. Список без строк блока не даёт. Объект без
 * состояния (biome `noStaticOnlyClass`).
 * @see ./page-form-model.test.ts
 */
export const PageRowBlocks = {
  of(
    view: InstanceView,
    actions: Readonly<Record<string, { readonly row?: RowSpec }>>,
    paused: boolean,
  ): readonly PageRowBlock[] {
    const byName = new Map(view.actions.map((action) => [action.name, action]));
    return rowGroups(view, actions).flatMap((group) =>
      group.allRows.length === 0
        ? []
        : [
            {
              list: group.list,
              rows: group.allRows.map((row) =>
                row.map((cell) =>
                  button(cell, byName.get(cell.action), paused),
                ),
              ),
            },
          ],
    );
  },
} as const;

/** Кнопка ячейки; действие ячейки в виде есть всегда — группы из него. */
function button(
  cell: RowCell,
  action: ActionView | undefined,
  paused: boolean,
): PageRowButton {
  // Во входе действия строки одно поле (UI-38) — его имя из полей вида.
  const field = action?.fields[0]?.name;
  return {
    action: cell.action,
    label:
      cell.chosen === true
        ? `${PAGE_ROW_MARKS.chosen} ${cell.label}`
        : cell.label,
    input: field === undefined ? {} : { [field]: cell.value },
    ...PageAvailability.of(
      action?.availability ?? { kind: 'available' },
      paused,
    ),
    ...(action?.confirm === undefined ? {} : { confirm: action.confirm }),
  };
}
