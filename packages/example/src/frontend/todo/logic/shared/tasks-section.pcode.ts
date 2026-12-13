import {
  type ExampleUser,
  ListTasksUcDef,
  TaskAr,
  TaskRules,
} from 'dmg-core/testing/example';
import {
  Availability,
  type PlugAvailabilityFns,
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
 * «Выполнить все» отправляет открытые задачи показа; «Добавить задачу»
 * доступна по правилу предела открытых (`withinOpenLimit`, как создание в
 * списке) над задачами показа.
 */
export class TasksSectionPlugCode extends PlugCode<Section, ExampleUser> {
  override readonly commands: Partial<PlugCommands<Section, ExampleUser>> = {
    completeAll: ({ data }) => ({
      taskIds: data.owned.map((task) => task.uuid),
    }),
  };

  override readonly availability: Partial<PlugAvailabilityFns<Section>> = {
    add: ({ data }) =>
      Availability.rule(TaskRules.rules.withinOpenLimit, {
        ownerTasks: data.owned.map((task) => TaskAr.readonly(task)),
      }),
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
    const owned = listed.value.filter(
      (task) => task.ownerId === given.userId && task.status === 'open',
    );
    return owned.length === 0
      ? undefined
      : { data: { open: owned.length, owned } };
  }
}
