import type { RowChoice } from '../screen/screen-code.types';

/** Ячейка строки группы: строка одного доступного действия списка. */
export type RowCell = RowChoice & {
  /** Имя действия строки, которое исполняет нажатие ячейки. */
  readonly action: string;
};

/**
 * Действия строки одного списка (`RowSpec.list`) в виде экземпляра. Каналы
 * ставят их у строки вместе — парой, если действий больше одного.
 */
export type RowGroup = {
  /** Путь списка в данных экрана — как в `RowSpec.list`. */
  readonly list: string;
  /** Действия строки списка в виде, в порядке вида (порядок Def): доступные и отключённые. */
  readonly actions: readonly string[];
  /**
   * Строки по месту в списке; в каждой — ячейки доступных действий в порядке
   * вида. Доступных действий нет — строк нет.
   */
  readonly rows: readonly (readonly RowCell[])[];
};
