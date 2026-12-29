import type { PagePlacement } from 'dmg-ui/web-ui';
import { UserCardScreenDef } from '../../platform/ui';

/** Карточка человека открывается рядом с тем, что уже в основной области. */
export const exampleWebAppPlacements: readonly PagePlacement[] = [
  { screen: UserCardScreenDef, region: 'side' },
];
