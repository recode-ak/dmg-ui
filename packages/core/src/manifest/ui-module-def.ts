import { Def } from 'dmg-core';
import type { HelpCardSpec } from './help-cards.types';
import type { AnyNotificationDef } from './notification-def.types';
import type { AnyPlugDef } from './plug-def.types';
import type { AnyScreenDef } from './screen-def.types';
import type { AnySocketDef } from './socket-def.types';
import type { AnyStoryDef } from './story-def.types';
import type { NormalizedUiModule, UiModuleSpec } from './ui-module-def.types';

export type {
  AnyUiModuleDef,
  NormalizedUiModule,
  UiModuleSpec,
} from './ui-module-def.types';

/**
 * Манифест UI-модуля: экраны, сторис и уведомления одной области, места
 * сервиса на своих экранах и вклады в места других модулей.
 */
export class UiModuleDef<N extends string = string> extends Def<N> {
  readonly dmg = 'uiModule';
  readonly screens: readonly AnyScreenDef[];
  readonly stories: readonly AnyStoryDef[];
  readonly notifications: readonly AnyNotificationDef[];
  readonly sockets: readonly AnySocketDef[];
  readonly plugs: readonly AnyPlugDef[];
  /** Карточки справки о модуле; сверяет и собирает `HelpCards`. */
  readonly help: Readonly<Record<string, HelpCardSpec>>;
  /** Пакет, поставляющий модуль: файлов модуля в проекте нет. */
  readonly suppliedBy: string | undefined;

  constructor(spec: UiModuleSpec<N>) {
    super(spec);
    this.screens = spec.screens;
    this.stories = spec.stories;
    this.notifications = spec.notifications ?? [];
    this.sockets = spec.sockets ?? [];
    this.plugs = spec.plugs ?? [];
    this.help = spec.help ?? {};
    this.suppliedBy = spec.suppliedBy;
  }

  static define<const N extends string>(spec: UiModuleSpec<N>): UiModuleDef<N> {
    return new UiModuleDef<N>(spec);
  }

  normalize(): NormalizedUiModule {
    return {
      dmg: this.dmg,
      ...this.texts(),
      visible: this.visible,
      screens: this.screens.map((s) => s.name),
      stories: this.stories.map((s) => s.name),
      notifications: this.notifications.map((n) => n.name),
      ...(this.sockets.length === 0
        ? {}
        : { sockets: this.sockets.map((s) => s.name) }),
      ...(this.plugs.length === 0
        ? {}
        : { plugs: this.plugs.map((p) => p.name) }),
      ...(Object.keys(this.help).length === 0
        ? {}
        : { help: Object.keys(this.help) }),
      ...(this.suppliedBy === undefined ? {} : { suppliedBy: this.suppliedBy }),
    };
  }
}
