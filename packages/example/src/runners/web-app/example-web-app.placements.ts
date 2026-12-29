import type { PagePlacement } from 'dmg-ui/web-ui';
import { TaskCardScreenDef, UserCardScreenDef } from '../../platform/ui';

/** Карточки человека и задачи открываются рядом с тем, что уже в основной области. */
export const exampleWebAppPlacements: readonly PagePlacement[] = [
  { screen: UserCardScreenDef, region: 'side' },
  { screen: TaskCardScreenDef, region: 'side' },
];
