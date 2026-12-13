import type { AnyPlugDef } from './plug-def.types';
import type { ScreenAction } from './screen-action';
import type { AnyScreenDef } from './screen-def.types';
import type { AnySocketDef, SocketAtSpec } from './socket-def.types';
import type { AnyUiModuleDef } from './ui-module-def.types';

/** Хозяин мест — экран или уведомление. */
export type PlugHost = { readonly sockets: readonly SocketAtSpec[] };

/** Сборка одного экрана с местами: действия с вариантами и вклады мест. */
type ScreenBinding = {
  readonly actions: Readonly<Record<string, ScreenAction>>;
  readonly plugs: readonly AnyPlugDef[];
};

/**
 * Сборка вкладов набора по местам: вклады модулей набора — к местам на
 * экранах и уведомлениях модулей набора. Def не меняются: набор держит
 * «экран → действия экрана и варианты вкладов его мест» и «место → вклады по
 * ключам»; у уведомления действий-вариантов нет (D-UI-147). Вклад, чьё место
 * никто не ставит, — не ошибка сборки (его ловит граф).
 * Два вклада одного места с одним ключом и имя действия варианта, уже
 * занятое на экране, — бросок с именами.
 * @see ui-set-def.test.ts
 */
export class PlugBindings {
  private readonly bySocket = new Map<object, Map<string, AnyPlugDef>>();
  private readonly screens = new Map<object, ScreenBinding>();
  private readonly notifications = new Map<object, readonly AnyPlugDef[]>();

  constructor(set: string, modules: readonly AnyUiModuleDef[]) {
    for (const plug of modules.flatMap((module) => module.plugs)) {
      const keys = this.bySocket.get(plug.socket) ?? new Map();
      const twin = keys.get(plug.key);
      if (twin !== undefined) {
        throw new Error(
          `Набор ${set}: место ${plug.socket.name} — два вклада с ключом ${plug.key} (${twin.name}, ${plug.name})`,
        );
      }
      keys.set(plug.key, plug);
      this.bySocket.set(plug.socket, keys);
    }
    for (const screen of modules.flatMap((module) => module.screens)) {
      const plugs = this.hostPlugs(screen);
      if (plugs.length === 0) continue;
      this.screens.set(screen, {
        actions: PlugBindings.actions(set, screen, plugs),
        plugs,
      });
    }
    for (const note of modules.flatMap((module) => module.notifications)) {
      const plugs = this.hostPlugs(note);
      if (plugs.length > 0) this.notifications.set(note, plugs);
    }
  }

  /** Действия экрана: свои и варианты вкладов его мест; без вкладов — `def.actions`. */
  actionsOf(screen: AnyScreenDef): Readonly<Record<string, ScreenAction>> {
    return this.screens.get(screen)?.actions ?? screen.actions;
  }

  /**
   * Вклады мест экрана или уведомления набора в порядке мест, затем модулей
   * набора; хозяин вне набора или без вкладов — пусто.
   */
  plugsOf(host: PlugHost): readonly AnyPlugDef[] {
    return this.screens.get(host)?.plugs ?? this.notifications.get(host) ?? [];
  }

  /** Вклад места по ключу; нет — `undefined`. */
  plug(socket: AnySocketDef, key: string): AnyPlugDef | undefined {
    return this.bySocket.get(socket)?.get(key);
  }

  /** Ключи вкладов места в порядке модулей набора. */
  keys(socket: AnySocketDef): readonly string[] {
    return [...(this.bySocket.get(socket)?.keys() ?? [])];
  }

  /** Вклады мест хозяина в порядке мест, затем модулей набора. */
  private hostPlugs(host: PlugHost): readonly AnyPlugDef[] {
    return host.sockets.flatMap(({ socket }) => [
      ...(this.bySocket.get(socket)?.values() ?? []),
    ]);
  }

  private static actions(
    set: string,
    screen: AnyScreenDef,
    plugs: readonly AnyPlugDef[],
  ): Readonly<Record<string, ScreenAction>> {
    const actions: Record<string, ScreenAction> = { ...screen.actions };
    for (const plug of plugs) {
      for (const action of Object.values(plug.variants)) {
        if (Object.hasOwn(actions, action.name)) {
          throw new Error(
            `Набор ${set}, экран ${screen.name}: действие ${action.name} вклада ${plug.name} — имя уже занято`,
          );
        }
        actions[action.name] = action;
      }
    }
    return actions;
  }
}
