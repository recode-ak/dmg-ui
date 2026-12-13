import { TaskListScreenDef } from '../../../../platform/ui';
import { ExampleScreenView } from '../../../web-kit/example-screen-view';
import { EMPTY_TEXTS } from '../../../web-kit/view-texts.const';

/**
 * Список задач в данных экрана — `RowSpec.list` действия строки `complete`
 * из Def (тип Def держит `row` необязательным: без него блока нет).
 */
const TASKS_LIST = TaskListScreenDef.actions.complete.row?.list;

/**
 * «Мои задачи»: строки с признаками, действия и форма создания. Пара
 * действий строки «Открыть задачу» и «✅ Выполнить» — в своей строке: открытие
 * — жест строки (кнопка «Открыть», перетаскивание), кнопки блока строк
 * списка (`complete`) — у строки по месту в списке; отдельным блоком список
 * не идёт.
 */
export const TaskListView = ExampleScreenView.for(
  TaskListScreenDef,
  (view, controls) => {
    const tasks = view.data?.tasks ?? [];
    const selected = view.state?.selected ?? [];
    const block = controls.blocks.find((each) => each.list === TASKS_LIST);
    return {
      kind: 'list',
      rows: tasks.map((task, index) => ({
        uuid: task.uuid,
        title: task.title,
        done: task.status === 'done',
        selected: selected.includes(task.uuid),
        selectable: task.status === 'open',
        openable: true,
        buttons: block?.rows[index] ?? [],
      })),
      ...(tasks.length === 0 ? { empty: EMPTY_TEXTS.list } : {}),
      ...controls,
      blocks: controls.blocks.filter((each) => each !== block),
    };
  },
);
