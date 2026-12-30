import type { AnyUiAppDef } from 'dmg-ui';
import { PageNotes } from 'dmg-ui/web-ui';
import { todoNotes } from '../../frontend/todo/web-app';

/** Слова уведомлений приложения; страница берёт файл одним `import()`. */
export const webAppNotes = (app: AnyUiAppDef): PageNotes =>
  PageNotes.of(app, [...todoNotes]);
