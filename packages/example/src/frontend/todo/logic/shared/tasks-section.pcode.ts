import { type ExampleUser, ListTasksUcDef } from 'dmg-core/testing/example';
import {
  PlugCode,
  type PlugCommands,
  type PlugLoadContext,
  type PlugLoaded,
} from 'dmg-ui';
import type { TasksSectionPlugDef } from '../../../../platform/ui';

type Section = typeof TasksSectionPlugDef;

/**
 * Код раздела задач в профиле: открытые задачи владельца профиля; нет
 * открытых — раздела нет (дело ушло), отказ чтения — бросок (дефект).
 * «Выполнить все» отправляет открытые задачи показа.
 */
export class TasksSectionPlugCode extends PlugCode<Section, ExampleUser> {
  override readonly commands: Partial<PlugCommands<Section, ExampleUser>> = {
    completeAll: ({ data }) => ({ taskIds: data.ids }),
  };

  override async load({
    given,
    read,
  }: PlugLoadContext<Section, ExampleUser>): Promise<
    PlugLoaded<Section> | undefined
  > {
    const listed = await read(ListTasksUcDef, {});
    // Дело ушло — пустой итог: `listTasks` не объявляет `TASK_NOT_FOUND`.
    // Любой отказ чтения — дефект кода вклада: сервис не откроется, а не
    // покажет профиль без раздела молча.
    if (!listed.ok) {
      throw new Error(`tasksSection: отказ чтения ${listed.error.code}`);
    }
    const ids = listed.value
      .filter((task) => task.ownerId === given.userId && task.status === 'open')
      .map((task) => task.uuid);
    return ids.length === 0 ? undefined : { data: { open: ids.length, ids } };
  }
}
