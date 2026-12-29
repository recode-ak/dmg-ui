import { ModuleViews } from 'dmg-ui/web-ui';
import { screenLines } from '../../../../frontend/web-app-kit/screen-views';
import { MissingScreenDef, MissingUiModuleDef } from '../../../../platform/ui';

export const missingViews = ModuleViews.of(MissingUiModuleDef, [
  screenLines(MissingScreenDef, () => ['Код раздела приехал.']),
]);
