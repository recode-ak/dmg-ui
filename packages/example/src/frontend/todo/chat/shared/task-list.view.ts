import { TaskErrors } from 'dmg-core/testing/example';
import { ScreenPresenter } from 'dmg-ui/chat-ui';
import { TaskListScreenDef } from '../../../../platform/ui';
import { TaskLines } from '../../logic/shared/task-lines';

/** Подпись кнопки справки беседы в списке — подпись продукта (D-UI-196). */
const TASK_LIST_HELP = '❓ Справка';

/**
 * Список задач в диалоге: задачи с отметкой выбора; свой ответ на предел
 * открытых. Кнопка справки беседы (`help`) — после действий, перед «Назад»:
 * нажатие — как `/help`, Def о ней не знает.
 */
export const TaskListView = ScreenPresenter.of(TaskListScreenDef, {
  render: ({ data, state }, kit) =>
    kit.message(
      [
        TaskListScreenDef.label,
        new TaskLines(data?.tasks ?? [], state?.selected ?? []).text(
          'Задач пока нет. Напиши название — создам задачу.',
        ),
      ].join('\n'),
      [
        ...kit.options.filter((option) => option.kind !== 'back'),
        { kind: 'help', label: TASK_LIST_HELP },
        ...kit.options.filter((option) => option.kind === 'back'),
      ],
    ),
  caught: {
    [TaskErrors.TOO_MANY_OPEN.code]:
      'Открытых задач слишком много — сначала выполни часть.',
  },
});
