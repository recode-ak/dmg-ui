import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { UiIds } from 'dmg-ui';
import { NOTIFIED_DIR_ENV } from './notification-coverage.const';
import type {
  NotificationCoverage,
  NotificationCoverageSpec,
} from './notification-coverage.types';

/** Подсказка к дырам покрытия: что сделать автору. */
const HINT =
  'Дописать шаг, доставляющий его: тест на мире, после которого уведомление приходит получателю.';

/**
 * Покрытие уведомлений бота (D-UI-212): уведомления приложения `app`, которых
 * не доставил ни один мир прогона, по файлам каталога `dir` (их пишет уборка
 * мира при `DMG_UI_NOTIFIED_DIR`); узлы других приложений не в счёт. Нет
 * каталога, нет файлов, файл не список строк — бросок.
 */
export const notificationCoverage = ({
  app,
  dir,
}: NotificationCoverageSpec): NotificationCoverage => {
  const delivered = readDelivered(dir);
  const ids = new UiIds(app.set);
  const missing = app.notifications.filter(
    (def) => !delivered.has(ids.notification(def)),
  );
  const head = `Покрытие уведомлений «${app.name}»`;
  const total = app.notifications.length;
  if (missing.length === 0) {
    return { missing: [], text: `${head}: доставлены все ${total}.` };
  }
  return {
    missing: missing.map((def) => ids.notification(def)),
    text: [
      `${head}: не доставлено ни одним тестом мира — ${missing.length} из ${total}:`,
      ...missing.map((def) => `- ${ids.notification(def)} «${def.label}»`),
      HINT,
    ].join('\n'),
  };
};

/** id доставленных узлов из всех файлов `*.json` каталога. */
const readDelivered = (dir: string): ReadonlySet<string> => {
  if (!existsSync(dir)) {
    throw new Error(
      `notificationCoverage: каталога «${dir}» нет — тесты шли без ${NOTIFIED_DIR_ENV}?`,
    );
  }
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());
  if (files.length === 0) {
    throw new Error(
      `notificationCoverage: в «${dir}» нет записей мира — тесты шли без ${NOTIFIED_DIR_ENV} или без TelegramWorld`,
    );
  }
  return new Set(files.flatMap((path) => readNodes(path)));
};

/** Файл мира — список строк. */
const readNodes = (path: string): readonly string[] => {
  let nodes: unknown;
  try {
    nodes = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    nodes = undefined;
  }
  if (
    !Array.isArray(nodes) ||
    !nodes.every((node) => typeof node === 'string')
  ) {
    throw new Error(
      `notificationCoverage: «${path}» — не список id уведомлений`,
    );
  }
  return nodes;
};
