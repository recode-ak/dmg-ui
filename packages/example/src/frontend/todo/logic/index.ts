// Реестр кода модуля `todo` учебного проекта: сборка кода модуля и подмена
// кода экранов и уведомлений (UI-34).

// Классы — для статического подключения: сборка кусками держит код экранов
// во входном куске.
export { TaskCardScreenCode } from './finish-tasks/task-card.scode';
export { AssignedTasksScreenCode } from './follow-assigned/assigned-tasks.scode';
export { TaskAssignedNotificationCode } from './shared/task-assigned.ncode';
export { TaskCompletedNotificationCode } from './shared/task-completed.ncode';
export { TaskListScreenCode } from './shared/task-list.scode';
export { TasksSectionPlugCode } from './shared/tasks-section.pcode';
export { MainMenuScreenCode } from './start-work/main-menu.scode';
export { todoCodes } from './todo-codes';
export type { TodoCodeOverrides } from './todo-codes.types';
