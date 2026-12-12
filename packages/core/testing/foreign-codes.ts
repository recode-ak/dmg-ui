import { type AnyUiModuleDef, CodeLoader, CodeLoaders } from 'dmg-ui';

/**
 * Реестр кода модуля, чей код тестовому набору не нужен (D-UI-172): набор из
 * нескольких модулей требует реестр каждого (UI-06), а тест кода экранов
 * открывает только свои. Адрес перехода в чужой модуль строится; загрузка
 * чужого экрана или уведомления — бросок с именем модуля.
 * @see packages/core/testing/foreign-codes.test.ts
 */
export class ForeignCodes {
  private constructor() {}

  static of(module: AnyUiModuleDef): CodeLoaders {
    const absent = async (): Promise<never> => {
      throw new Error(
        `ForeignCodes: код модуля ${module.name} в этом наборе не нужен`,
      );
    };
    return CodeLoaders.of(module, [
      ...module.screens.map((screen) => CodeLoader.screen(screen, absent)),
      ...module.notifications.map((notification) =>
        CodeLoader.notification(notification, absent),
      ),
    ]);
  }
}
