import { type AnyScreenDef, type AnyUiModuleDef, UiCompleteness } from 'dmg-ui';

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
 * отказ UI-06. Уведомления показывает каркас, видов у них здесь нет.
 * @see ./module-views.test.ts
 */
export class ModuleViews<V> {
  /** Проверка полноты реестра видов (UI-06). */
  static readonly completeness = new UiCompleteness('ModuleViews', 'вида');

  private constructor(
    readonly module: AnyUiModuleDef,
    private readonly views: ReadonlyMap<AnyScreenDef, V>,
  ) {}

  static of<V>(
    module: AnyUiModuleDef,
    views: readonly ModuleView<V>[],
  ): ModuleViews<V> {
    ModuleViews.completeness.module(module, [
      ...views.map((view) => view.def),
      ...module.notifications,
    ]);
    return new ModuleViews(
      module,
      new Map(views.map((view) => [view.def, view.view])),
    );
  }

  /** Вид экрана модуля; экран вне модуля — бросок программисту. */
  screen(def: AnyScreenDef): V {
    const view = this.views.get(def);
    if (view === undefined) {
      throw new Error(
        `ModuleViews: экран ${def.name} вне модуля ${this.module.name}`,
      );
    }
    return view;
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
