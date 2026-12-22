import { notificationCoverage } from 'dmg-ui/tg-bot/testing';
import { ExampleDialogUiAppDef } from '../dialog/example-dialog.ui-app';

// Сверка покрытия уведомлений учебного бота (D-UI-212): `bun
// packages/example/src/runners/tg-bot/runner-coverage.ts <каталог>` — после
// `bun test` с `DMG_UI_NOTIFIED_DIR=<каталог>` (скрипт `test:notified`).
// Всё доставлено — итог в вывод, код 0; дыры — итог с подсказкой в поток
// ошибок, код 1; без каталога — код 2.

const dir = process.argv[2];
if (dir === undefined || dir === '') {
  console.error('runner-coverage: каталог — первым аргументом');
  process.exit(2);
}
const { missing, text } = notificationCoverage({
  app: ExampleDialogUiAppDef,
  dir,
});
if (missing.length > 0) {
  console.error(text);
  process.exitCode = 1;
} else {
  console.log(text);
}
