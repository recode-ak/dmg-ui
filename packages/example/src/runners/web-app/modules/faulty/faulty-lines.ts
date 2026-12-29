import { ModuleViews } from 'dmg-ui/web-ui';
import { screenLines } from '../../../../frontend/web-app-kit/screen-views';
import { FaultyScreenDef, FaultyUiModuleDef } from '../../../../platform/ui';

export const faultyViews = ModuleViews.of(FaultyUiModuleDef, [
  screenLines(FaultyScreenDef, () => []),
]);
