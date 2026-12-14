/**
 * Вход `dmg-ui/dmg-core` — виды `dmg-core gen` поставщика `dmg-ui` (D-113
 * `dmg-core`): ядро находит экспорт `gen` у пакетов из `providers` конфига
 * проекта и запускает вид по имени. Экспорт `launch` — листы-заготовки слоя
 * UI для `dmg-core launch`: ядро ставит и сверяет их вместе со своими.
 */
import type { GenProvider, LaunchProvider } from 'dmg-core/gen';
import { LAUNCH_SHEETS } from './launch.const';
import { NotificationKind } from './notification-kind';
import { PlugKind } from './plug-kind';
import { ScreenKind } from './screen-kind';
import { SocketKind } from './socket-kind';
import { StoryKind } from './story-kind';
import { UiModuleKind } from './ui-module-kind';

export const gen: GenProvider = {
  kinds: [
    new UiModuleKind(),
    new StoryKind(),
    new ScreenKind(),
    new NotificationKind(),
    new SocketKind(),
    new PlugKind(),
  ],
};

export const launch: LaunchProvider = { sheets: LAUNCH_SHEETS };
