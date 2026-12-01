import type { ExampleUser } from 'dmg-core/testing/example';
import type { AvailabilityFns } from 'dmg-ui';
import { TaskListScreenCode, type TaskListScreenDef } from 'dmg-ui/example';

/**
 * Код «Мои задачи» с ложной доступностью: `availability = {}` открывает все
 * действия списка, даже при трёх открытых. Файл без `.scode`: NM-01 узнаёт
 * только прямых наследников `ScreenCode`. Нужен, чтобы довести до UC
 * `createTask` вход, который домен отвергнет предельным `TOO_MANY_OPEN`:
 * проверить, что отказ ложится на поле `title` (`catches` с полем), а не
 * заметкой области.
 */
export class LiarListScreenCode extends TaskListScreenCode {
  override readonly availability: Partial<
    AvailabilityFns<typeof TaskListScreenDef, ExampleUser>
  > = {};
}
