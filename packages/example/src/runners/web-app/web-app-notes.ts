import type { AnyUiAppDef } from 'dmg-ui';
import { PageNotePresenter, PageNotes } from 'dmg-ui/web-ui';
import {
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
} from '../../platform/ui';

// Слова уведомлений приложения; страница берёт файл одним `import()`. Пишутся
// здесь, а не в модуле: вход модуля тянет его вид, и кусок слов вырос бы на
// код раздела.

/** Подпись уведомления рядом ставит каркас. */
export const webAppNotes = (app: AnyUiAppDef): PageNotes =>
  PageNotes.of(app, [
    PageNotePresenter.for(TaskAssignedNotificationDef, ({ title }) => title),
    PageNotePresenter.for(TaskCompletedNotificationDef, ({ title }) => title),
  ]);
