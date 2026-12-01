import { TaskErrors } from 'dmg-core/testing/example';
import { ScreenPresenter } from 'dmg-ui/chat-ui';
import { TaskListScreenDef } from '../../../../platform/ui';
import { TaskLines } from '../../logic/shared/task-lines';

/** Список задач в диалоге: задачи с отметкой выбора; свой ответ на предел открытых. */
export const TaskListView = ScreenPresenter.for(
  TaskListScreenDef,
  ({ data, state }) =>
    [
      TaskListScreenDef.label,
      new TaskLines(data?.tasks ?? [], state?.selected ?? []).text(
        'Задач пока нет. Напиши название — создам задачу.',
      ),
    ].join('\n'),
  {
    [TaskErrors.TOO_MANY_OPEN.code]:
      'Открытых задач слишком много — сначала выполни часть.',
  },
);
