import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import type { AnyUiModuleDef } from '../manifest/ui-module-def.types';
import type { PlugCode } from '../screen/plug-code';
import type { ScreenCode } from '../screen/screen-code';
import type { CodeTarget } from './code-loaders.types';
import type { NotificationCode } from './notification-code';
import { PlugUnit } from './plug-unit';
import { ScreenUnit } from './screen-unit';
import type { AnyScreenUnit, UnitBinding } from './screen-unit.types';
import { UiCompleteness } from './ui-completeness';

export type { CodeTarget } from './code-loaders.types';

/**
 * Загрузчик кода одного экрана, уведомления или вклада: обычно
 * `() => import(...)`. Манифест о коде не знает: связь задаётся в корне
 * сборки.
 */
export class CodeLoader {
  readonly target: CodeTarget;

  private constructor(target: CodeTarget) {
    this.target = target;
  }

  /** Код с любым типом субъекта (`never` — верхний тип по субъекту, см. `ScreenUnit`). */
  static screen<D extends AnyScreenDef>(
    def: D,
    load: () => Promise<ScreenCode<D, never>>,
  ): CodeLoader {
    return new CodeLoader({
      kind: 'screen',
      def,
      make: async (binding) => new ScreenUnit(def, await load(), binding),
    });
  }

  /** Код вклада потребителя — с любым типом субъекта, как у экрана. */
  static plug<D extends AnyPlugDef>(
    def: D,
    load: () => Promise<PlugCode<D, never>>,
  ): CodeLoader {
    return new CodeLoader({
      kind: 'plug',
      def,
      // Код вклада `D` исполняет юнит без типа вклада: вход загрузки и
      // `command` он собирает по схемам того же Def.
      make: async () =>
        new PlugUnit(def, (await load()) as PlugCode<AnyPlugDef, never>),
    });
  }

  static notification<D extends AnyNotificationDef>(
    def: D,
    load: () => Promise<NotificationCode<D>>,
  ): CodeLoader {
    return new CodeLoader({
      kind: 'notification',
      def,
      // Код уведомления `D` исполняют без типа уведомления: `done` получает
      // выход UC действия того же Def — его собирает исполнитель действий.
      // Параметр `done` строится по ключам `actions` (`keyof`), и TS не
      // сводит `D` к общему типу даже для метода — расширение через `unknown`.
      make: async () =>
        (await load()) as unknown as NotificationCode<AnyNotificationDef>,
    });
  }
}

/**
 * Реестр кода одного UI-модуля: «Def → загрузчик». Каждому экрану,
 * уведомлению и вкладу модуля — ровно один загрузчик, иначе отказ UI-06. Код
 * грузится при первом обращении; промис общий у всех исполнителей реестра.
 */
export class CodeLoaders {
  /** Проверка полноты реестров кода и их сборок (UI-06); вклады — тоже. */
  static readonly completeness = new UiCompleteness(
    'CodeLoaders',
    'загрузчика',
    { plugs: true },
  );
  readonly module: AnyUiModuleDef;
  private readonly targets: ReadonlyMap<object, CodeTarget>;
  private readonly screens = new Map<object, Promise<AnyScreenUnit>>();
  private readonly notifications = new Map<
    object,
    Promise<NotificationCode<AnyNotificationDef>>
  >();
  private readonly plugs = new Map<object, Promise<PlugUnit>>();

  private constructor(module: AnyUiModuleDef, loaders: readonly CodeLoader[]) {
    CodeLoaders.completeness.module(
      module,
      loaders.map(({ target }) => target.def),
    );
    this.module = module;
    this.targets = new Map(loaders.map(({ target }) => [target.def, target]));
  }

  static of(
    module: AnyUiModuleDef,
    loaders: readonly CodeLoader[],
  ): CodeLoaders {
    return new CodeLoaders(module, loaders);
  }

  /** Юнит экрана модуля; загрузка — при первом вызове, сбой не кэшируется. */
  screen(def: AnyScreenDef): Promise<AnyScreenUnit> {
    return this.cached(this.screens, def, () => this.screenTarget(def).make());
  }

  /**
   * Юнит экрана модуля, связанный со сборкой набора (действия с вариантами
   * вкладов и их юниты). Не кэшируется здесь: связь — у сборки
   * (`AppCodeLoaders`), она и держит юнит.
   */
  bound(def: AnyScreenDef, binding: UnitBinding): Promise<AnyScreenUnit> {
    return this.screenTarget(def).make(binding);
  }

  /** Юнит вклада модуля; так же, как `screen`. */
  plug(def: AnyPlugDef): Promise<PlugUnit> {
    const target = this.targets.get(def);
    if (target?.kind !== 'plug') {
      throw new Error(
        `CodeLoaders: вклад ${def.name} вне модуля ${this.module.name}`,
      );
    }
    return this.cached(this.plugs, def, target.make);
  }

  /** Код уведомления модуля; так же, как `screen`. */
  notification(
    def: AnyNotificationDef,
  ): Promise<NotificationCode<AnyNotificationDef>> {
    const target = this.targets.get(def);
    if (target?.kind !== 'notification') {
      throw new Error(
        `CodeLoaders: уведомление ${def.name} вне модуля ${this.module.name}`,
      );
    }
    return this.cached(this.notifications, def, target.make);
  }

  private screenTarget(def: AnyScreenDef) {
    const target = this.targets.get(def);
    if (target?.kind !== 'screen') {
      throw new Error(
        `CodeLoaders: экран ${def.name} вне модуля ${this.module.name}`,
      );
    }
    return target;
  }

  private cached<T>(
    cache: Map<object, Promise<T>>,
    def: object,
    make: () => Promise<T>,
  ): Promise<T> {
    const hit = cache.get(def);
    if (hit !== undefined) return hit;
    const loading = make();
    cache.set(def, loading);
    loading.catch(() => cache.delete(def));
    return loading;
  }
}
