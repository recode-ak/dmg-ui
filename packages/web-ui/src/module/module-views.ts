import {
  type AnyScreenDef,
  type AnyUiAppDef,
  type AnyUiModuleDef,
  AppScreens,
  UiCompleteness,
} from 'dmg-ui';

/** Вид экрана модуля: что именно рисует, знает адаптер модуля. */
export class ModuleView<V> {
  private constructor(
    readonly def: AnyScreenDef,
    readonly view: V,
  ) {}

  static for<D extends AnyScreenDef, V>(def: D, view: V): ModuleView<V> {
    return new ModuleView(def, view);
  }
}

/**
 * Реестр «экран → вид» одного модуля: каждому экрану — ровно один вид, иначе
 * отказ UI-06. С приложением вид обязателен только его экранам
 * (`AppScreens`), остальным экранам модуля разрешён (D-UI-284). Уведомления
 * показывает каркас, видов у них здесь нет.
 * @see ./module-views.test.ts
 */
export class ModuleViews<V> {
  /** Проверка полноты реестра видов (UI-06). */
  static readonly completeness = new UiCompleteness('ModuleViews', 'вида');

  private constructor(
    readonly module: AnyUiModuleDef,
    private readonly views: ReadonlyMap<AnyScreenDef, V>,
  ) {}

  /**
   * Без `app` — все экраны модуля. С `app` бросок, если модуля нет в его
   * наборе или у приложения нет ни одного экрана модуля: такой модуль страница
   * не загружает и видов ему не нужно — и взятому только ради вкладов, их
   * данные рисует экран-хозяин. Чужое приложение того же набора, берущее
   * экраны этого модуля (бота вместо сайта), так не поймать: вид тогда не
   * потребуется экрану, который есть только у сайта.
   */
  static of<V>(
    module: AnyUiModuleDef,
    views: readonly ModuleView<V>[],
    app?: AnyUiAppDef,
  ): ModuleViews<V> {
    const viewed = views.map((view) => view.def);
    ModuleViews.completeness.module(module, [
      ...viewed,
      ...module.notifications,
      ...(app === undefined ? [] : ModuleViews.foreign(module, viewed, app)),
    ]);
    return new ModuleViews(
      module,
      new Map(views.map((view) => [view.def, view.view])),
    );
  }

  /**
   * Экраны модуля вне приложения без вида: полноте они засчитываются как
   * покрытые. Модуль без экранов приложения прошёл бы проверку молча.
   */
  private static foreign(
    module: AnyUiModuleDef,
    viewed: readonly AnyScreenDef[],
    app: AnyUiAppDef,
  ): readonly AnyScreenDef[] {
    if (!app.set.modules.includes(module)) {
      throw new Error(
        `ModuleViews: модуля ${module.name} нет в наборе приложения ${app.name}`,
      );
    }
    const own = new Set(AppScreens.of(app));
    if (!module.screens.some((screen) => own.has(screen))) {
      throw new Error(
        `ModuleViews: у приложения ${app.name} нет ни одного экрана модуля ${module.name}`,
      );
    }
    return module.screens.filter(
      (screen) => !own.has(screen) && !viewed.includes(screen),
    );
  }

  /** Вид по `id` экрана из вида области; чужой `id` — `undefined`. */
  find(id: string): V | undefined {
    const [, module, name] = id.split('/');
    if (module !== this.module.name) return undefined;
    for (const [def, view] of this.views) {
      if (def.name === name) return view;
    }
    return undefined;
  }
}
