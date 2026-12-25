import type { DefSpec, DefTexts } from 'dmg-core';
import type { HelpCardSpec } from './help-cards.types';
import type { AnyNotificationDef } from './notification-def.types';
import type { AnyPlugDef } from './plug-def.types';
import type { AnyScreenDef } from './screen-def.types';
import type { AnySocketDef } from './socket-def.types';
import type { AnyStoryDef } from './story-def.types';
import type { UiModuleDef } from './ui-module-def';

/**
 * Спека UI-модуля. Экраны принадлежат модулю, сторис на них только
 * ссылаются: один экран входит в несколько сторис без копий. `sockets` —
 * места сервиса, которые модуль ставит на свои экраны; `plugs` — вклады
 * модуля в места других модулей (собирает набор); `help` — карточки справки
 * о модуле, порядок ключей — порядок показа.
 */
export type UiModuleSpec<N extends string = string> = DefSpec<N> & {
  readonly screens: readonly AnyScreenDef[];
  readonly stories: readonly AnyStoryDef[];
  readonly notifications?: readonly AnyNotificationDef[];
  readonly sockets?: readonly AnySocketDef[];
  readonly plugs?: readonly AnyPlugDef[];
  readonly help?: Readonly<Record<string, HelpCardSpec>>;
  /** Пакет, поставляющий модуль: файлов модуля в проекте нет. */
  readonly suppliedBy?: string;
};

/** Любой Def UI-модуля — структурный тип публичных членов. */
export type AnyUiModuleDef = {
  readonly [K in keyof UiModuleDef]: UiModuleDef[K];
};

/** Сериализуемая форма UI-модуля; ссылки — именами. */
export type NormalizedUiModule = DefTexts & {
  readonly dmg: 'uiModule';
  readonly visible: boolean;
  readonly screens: readonly string[];
  readonly stories: readonly string[];
  readonly notifications: readonly string[];
  /** Места модуля; без мест ключа нет. */
  readonly sockets?: readonly string[];
  /** Вклады модуля; без вкладов ключа нет. */
  readonly plugs?: readonly string[];
  /** Ключи карточек справки; без карточек ключа нет. */
  readonly help?: readonly string[];
  /** Пакет модуля; у модуля проекта ключа нет. */
  readonly suppliedBy?: string;
};
