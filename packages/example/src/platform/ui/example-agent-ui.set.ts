import {
  AgentExampleAppDef,
  AgentExampleManifest,
} from 'dmg-core/testing/example-agent';
import { UiSetDef } from 'dmg-ui';
import { AgentUi } from 'dmg-ui/agent';
import { ProfileUiModuleDef } from './profile/profile.ui-module';
import { PlanTasksStoryDef } from './todo/plan-tasks/plan-tasks.story';
import { TaskListScreenDef } from './todo/shared/task-list.screen';
import { TodoUiModuleDef } from './todo/todo.ui-module';
import { UsersUiModuleDef } from './users/users.ui-module';

/** Разговор с агентом: ответ ведёт к списку своих задач. */
export const ExampleAgentUi = AgentUi.define({
  agent: AgentExampleManifest,
  places: {
    tasks: {
      label: 'Мои задачи',
      story: () => PlanTasksStoryDef,
      address: () => TaskListScreenDef.at({ page: 0 }),
    },
  },
});

/** Набор UI примера с агентом: учебные модули и модуль агента из пакета. */
export const ExampleAgentUiSetDef = UiSetDef.define({
  name: 'exampleAgentUi',
  label: 'UI приложения с агентом',
  description: 'Учебные модули и разговор с агентом.',
  app: AgentExampleAppDef,
  modules: [
    TodoUiModuleDef,
    UsersUiModuleDef,
    ProfileUiModuleDef,
    ExampleAgentUi.module,
  ],
});
