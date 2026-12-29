export { AnnouncementsUiModuleDef } from './announcements/announcements.ui-module';
export { AnnouncementsScreenDef } from './announcements/read-announcements/announcements.screen';
export { ReadAnnouncementsStoryDef } from './announcements/read-announcements/read-announcements.story';
// Описание учебного проекта: набор UI поверх учебного приложения `dmg-core`;
// его отдаёт вход пакета для учебного проекта (`packages/example/index.ts`).

export { exampleSubject } from './example-subject';
export { ExampleUiSetDef } from './example-ui.set';
export { ExampleWebAppUiSetDef } from './example-web-app-ui.set';
export { FaultyUiModuleDef } from './faulty/faulty.ui-module';
export { FaultyScreenDef } from './faulty/open-faulty/faulty.screen';
export { OpenFaultyStoryDef } from './faulty/open-faulty/open-faulty.story';
export { MissingUiModuleDef } from './missing/missing.ui-module';
export { MissingScreenDef } from './missing/open-missing/missing.screen';
export { OpenMissingStoryDef } from './missing/open-missing/open-missing.story';
export { CheckProfileStoryDef } from './profile/check-profile/check-profile.story';
export { ProfileSectionSocketDef } from './profile/check-profile/profile-section.socket';
export { ProfileSummaryScreenDef } from './profile/check-profile/profile-summary.screen';
export { ProfileUiModuleDef } from './profile/profile.ui-module';
export { FinishTasksStoryDef } from './todo/finish-tasks/finish-tasks.story';
export { TaskCardScreenDef } from './todo/finish-tasks/task-card.screen';
export { AssignedTasksScreenDef } from './todo/follow-assigned/assigned-tasks.screen';
export { FollowAssignedStoryDef } from './todo/follow-assigned/follow-assigned.story';
export { PlanTasksStoryDef } from './todo/plan-tasks/plan-tasks.story';
export {
  ASSIGNED_ID,
  CARD_ID,
  LIST_ID,
  LIST_START,
  OWNER,
  TASK_A,
  TASK_B,
  TASK_PAGE_SIZE,
  type TaskRow,
  taskRow,
} from './todo/shared/example-tasks';
export { TaskAssignedNotificationDef } from './todo/shared/task-assigned.notification';
export { TaskCompletedNotificationDef } from './todo/shared/task-completed.notification';
export { TaskListScreenDef } from './todo/shared/task-list.screen';
export { taskState } from './todo/shared/task-state';
export { TasksSectionPlugDef } from './todo/shared/tasks-section.plug';
export { MainMenuScreenDef } from './todo/start-work/main-menu.screen';
export { StartWorkStoryDef } from './todo/start-work/start-work.story';
export { TodoUiModuleDef } from './todo/todo.ui-module';
export { AccountSectionPlugDef } from './users/shared/account-section.plug';
export { UsersUiModuleDef } from './users/users.ui-module';
export { UserCardScreenDef } from './users/view-user/user-card.screen';
export { ViewUserStoryDef } from './users/view-user/view-user.story';
