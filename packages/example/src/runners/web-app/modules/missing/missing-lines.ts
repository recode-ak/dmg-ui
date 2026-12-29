import { ModuleViews } from 'dmg-ui/web-ui';
import { SCREEN_WORDS } from '../../../../frontend/web-app-kit/screen-texts.const';
import { screenShow } from '../../../../frontend/web-app-kit/screen-views';
import { MissingScreenDef, MissingUiModuleDef } from '../../../../platform/ui';

export const missingViews = ModuleViews.of(MissingUiModuleDef, [
  screenShow(MissingScreenDef, () => ({
    facts: [{ label: SCREEN_WORDS.section, text: 'Код раздела приехал.' }],
  })),
]);
