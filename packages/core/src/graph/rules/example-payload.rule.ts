import type { GraphRule } from 'dmg-core/graph';
import { UiIds } from '../../address/ui-ids';
import type { AnyUiSetDef } from '../../manifest/ui-set-def.types';

/**
 * UI-51 (R-41, D-UI-206): у уведомления с переходами (`links()` не пуст)
 * каждый пример задаёт `payload` события. Без него превью не зовёт код
 * `links` (D-UI-183), и снимок молча выходит без переходов. Правило
 * по Def, как UI-20: в графе есть имена примеров, но не наличие `payload`.
 * По схеме `payload` сверяет UI-20.
 */
export class ExamplePayloadRule implements GraphRule {
  readonly id = 'UI-51';

  constructor(private readonly set: AnyUiSetDef) {}

  check(): readonly string[] {
    const ids = new UiIds(this.set);
    return this.set.modules.flatMap((module) =>
      (module.notifications ?? []).flatMap((def) =>
        def.links().length === 0
          ? []
          : Object.entries(def.examples)
              .filter(([, example]) => example.payload === undefined)
              .map(
                ([name]) =>
                  `${ids.notification(def)}: пример ${name} без payload — переходы links() в превью не видны`,
              ),
      ),
    );
  }
}
