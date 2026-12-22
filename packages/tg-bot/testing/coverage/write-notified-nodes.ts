import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { UiRecord } from 'dmg-ui';
import { NOTIFIED_DIR_ENV } from './notification-coverage.const';

/**
 * Запись доставленных узлов мира (D-UI-212): каталог — из переменной
 * `DMG_UI_NOTIFIED_DIR`, файл на мир — id узлов записей `notified` без
 * повторов, по порядку. Переменной нет или она пуста — ничего не пишет.
 */
export const writeNotifiedNodes = (
  records: readonly UiRecord[],
  env: Readonly<Record<string, string | undefined>>,
): void => {
  const dir = env[NOTIFIED_DIR_ENV];
  if (dir === undefined || dir === '') return;
  const nodes = [
    ...new Set(
      records.flatMap((record) =>
        record.kind === 'notified' ? [record.node] : [],
      ),
    ),
  ].sort();
  mkdirSync(dir, { recursive: true });
  // Файл на мир: воркеры `bun test` и миры одного файла не делят имя.
  const name = `${process.pid}-${crypto.randomUUID()}.json`;
  writeFileSync(join(dir, name), JSON.stringify(nodes));
};
