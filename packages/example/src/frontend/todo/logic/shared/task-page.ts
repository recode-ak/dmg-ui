/**
 * Адрес задачи в учебном приложении: данные примера, а не домена. Адрес
 * кладёт в данные код уведомления «назначена задача» (поле `taskUrl` для
 * ссылки `details`, D-UI-168).
 */
export const TaskPage = {
  /** Адрес задачи по uuid. */
  url(taskId: string): string {
    return `https://example.org/tasks/${taskId}`;
  },
} as const;
