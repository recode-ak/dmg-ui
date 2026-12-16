import {
  type AnyPlugDef,
  type AnyUiModuleDef,
  CodeLoader,
  CodeLoaders,
  PlugCode,
} from 'dmg-ui';

/**
 * Код вклада чужого модуля: дела нет — показа нет. Варианту-переходу — `go`
 * заглушкой: юнит вклада требует его у каждого перехода (R-46), а зовут его
 * только по показу — показа нет.
 */
class AbsentPlugCode extends PlugCode<AnyPlugDef, never> {
  override readonly go: PlugCode<AnyPlugDef, never>['go'];

  constructor(plug: AnyPlugDef) {
    super();
    const absent = (): never => {
      throw new Error(
        `ForeignCodes: переход вклада ${plug.name} в этом наборе не нужен`,
      );
    };
    this.go = Object.fromEntries(
      Object.entries(plug.variants)
        .filter(([, variant]) => variant.kind === 'go')
        .map(([name]) => [name, absent]),
    );
  }

  override async load(): Promise<undefined> {
    return undefined;
  }
}

/**
 * Реестр кода модуля, чей код тестовому набору не нужен (D-UI-172): набор из
 * нескольких модулей требует реестр каждого (UI-06), а тест кода экранов
 * открывает только свои. Адрес перехода в чужой модуль строится; загрузка
 * чужого экрана или уведомления — бросок с именем модуля; вклад чужого
 * модуля в место своего экрана — без дела (показа нет), экран открывается;
 * его вариантам-переходам — `go` заглушкой.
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
      ...module.plugs.map((plug) =>
        CodeLoader.plug(plug, async () => new AbsentPlugCode(plug)),
      ),
    ]);
  }
}
