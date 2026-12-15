import type { Address } from '../address/address';
import { ExitAddress } from '../address/exit-address';
import { UiIds } from '../address/ui-ids';
import type { AnyScreenDef } from './screen-def.types';
import type { ScreenExit } from './screen-exit';
import type { OutcomeSpec } from './story-def.types';
import type { AnyUiAppDef } from './ui-app-def.types';

/**
 * Куда ведёт выход экрана: назад, во вход «в начало» или на адрес. Назад с
 * `unresolved` — цель исхода по данным выхода (`ScreenDef.atExit`), адрес
 * которой из данных не собрался: канал уходит назад и пишет это в свой лог
 * без данных.
 */
export type ExitTarget =
  | { readonly kind: 'back'; readonly unresolved?: true }
  | { readonly kind: 'home' }
  | { readonly kind: 'at'; readonly address: Address };

/** Объявленная цель выхода: готовая или адрес по данным выхода. */
type DeclaredTarget = ExitTarget | ExitAddress;

const BACK: ExitTarget = { kind: 'back' };
const HOME: ExitTarget = { kind: 'home' };
const UNRESOLVED: ExitTarget = { kind: 'back', unresolved: true };

/**
 * Цели выходов экранов в приложении UI (D-UI-96): по исходам сторис
 * приложения, которые ссылаются на выход. Одно решение для всех каналов —
 * канал цель только исполняет. Нет приложения, сторис или исхода с выходом —
 * `back`. Исходы нескольких сторис с разными целями — нарушение UI-25; здесь
 * берётся первый по порядку сторис приложения. Цель по данным выхода
 * собирается из `data` выхода, которые канал передаёт вместе с выходом. Экран
 * по `id` из внешних данных (вид экземпляра) ищет `find`: экрана нет в
 * наборе — тоже `back`, каналы экран сами не ищут.
 */
export class ExitTargets {
  private constructor(
    private readonly targets: ReadonlyMap<
      AnyScreenDef,
      ReadonlyMap<string, DeclaredTarget>
    >,
    private readonly ids: UiIds | undefined,
  ) {}

  static of(app: AnyUiAppDef | undefined): ExitTargets {
    const targets = new Map<AnyScreenDef, Map<string, DeclaredTarget>>();
    for (const story of app?.stories ?? []) {
      for (const outcome of Object.values<OutcomeSpec>(story.outcomes)) {
        for (const exit of outcome.exits) {
          ExitTargets.put(targets, exit, ExitTargets.targetOf(outcome));
        }
      }
    }
    return new ExitTargets(
      targets,
      app === undefined ? undefined : new UiIds(app.set),
    );
  }

  /**
   * Цель выхода `exit` экрана `screen`; `data` — данные выхода (без схемы
   * данных у выхода — `undefined`). Адрес по данным не собран — `back` с
   * `unresolved`.
   */
  of(screen: AnyScreenDef, exit: string, data: unknown): ExitTarget {
    const target = this.targets.get(screen)?.get(exit) ?? BACK;
    if (!(target instanceof ExitAddress)) return target;
    const address = target.address(data);
    return address === undefined ? UNRESOLVED : { kind: 'at', address };
  }

  /** Цель выхода `exit` экрана с `id` из внешних данных; экрана нет в наборе — `back`. */
  find(screen: string, exit: string, data: unknown): ExitTarget {
    const def = this.ids?.findScreen(screen);
    return def === undefined ? BACK : this.of(def, exit, data);
  }

  private static targetOf(outcome: OutcomeSpec): DeclaredTarget {
    const after = outcome.after ?? 'back';
    if (after === 'back') return BACK;
    if (after === 'home') return HOME;
    if (after instanceof ExitAddress) return after;
    return { kind: 'at', address: after };
  }

  /** Первая цель выхода остаётся: порядок сторис приложения. */
  private static put(
    targets: Map<AnyScreenDef, Map<string, DeclaredTarget>>,
    exit: ScreenExit,
    target: DeclaredTarget,
  ): void {
    const byExit =
      targets.get(exit.screen) ?? new Map<string, DeclaredTarget>();
    if (!byExit.has(exit.name)) byExit.set(exit.name, target);
    targets.set(exit.screen, byExit);
  }
}
