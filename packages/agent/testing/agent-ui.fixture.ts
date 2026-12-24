import {
  CoreErrors,
  ErrorDef,
  err,
  type OutputOf,
  ok,
  type SerializedResult,
} from 'dmg-core';
import { AgentManifest, GetAnswerUcDef } from 'dmg-core/agent';
import { AgentExampleAppDef } from 'dmg-core/testing/example-agent';
import { AppCodeLoaders, UiSetDef } from 'dmg-ui';
import {
  OWNER,
  PlanTasksStoryDef,
  ProfileUiModuleDef,
  profileCodes,
  TaskListScreenDef,
  TodoUiModuleDef,
  todoCodes,
  UserCardScreenDef,
  UsersUiModuleDef,
  usersCodes,
  ViewUserStoryDef,
} from 'dmg-ui/example';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import { AgentUi, agentCodes } from '../src';

// Набор тестов агента: учебные модули `todo`, `users`, `profile` и UI-модуль
// агента поверх учебного приложения с агентом.

/** Два места: видимость кнопки различает ключи. */
export const TwoPlacesManifest = AgentManifest.define({
  operations: [],
  places: { tasks: 'Список задач', people: 'Карточка человека' },
});

export const twoPlaces = () => ({
  tasks: {
    label: 'Мои задачи',
    story: () => PlanTasksStoryDef,
    address: () => TaskListScreenDef.at({ page: 0 }),
  },
  people: {
    label: 'Моя карточка',
    story: () => ViewUserStoryDef,
    address: () => UserCardScreenDef.at({ userId: OWNER }),
  },
});

export const AgentExampleUi = AgentUi.define({
  agent: TwoPlacesManifest,
  places: twoPlaces(),
});

export const agentSetOf = (ui: AgentUi) =>
  UiSetDef.define({
    name: 'agentUi',
    label: 'UI приложения с агентом',
    description: 'Учебные модули и агент.',
    app: AgentExampleAppDef,
    modules: [TodoUiModuleDef, UsersUiModuleDef, ProfileUiModuleDef, ui.module],
  });

/** Исполнитель на заглушках с набором агента. */
export const agentKit = (ui: AgentUi = AgentExampleUi) => {
  const set = agentSetOf(ui);
  const codes = AppCodeLoaders.ofSet(set, [
    todoCodes(),
    usersCodes(),
    profileCodes(),
    agentCodes(ui),
  ]);
  return new RuntimeKit(codes);
};

export type Reply = SerializedResult<OutputOf<typeof GetAnswerUcDef>>;

/** Ответ `getAnswer`; без `text` — разговора нет. */
export const answered = (text?: string, place?: string): Reply =>
  ok(
    text === undefined
      ? {}
      : { answer: { text, ...(place === undefined ? {} : { place }) } },
  );

export const conflict = () =>
  err(
    ErrorDef.serialize(
      CoreErrors.VERSION_CONFLICT.make({ aggregate: 'talk', uuid: OWNER }),
    ),
  );

export { GetAnswerUcDef };
