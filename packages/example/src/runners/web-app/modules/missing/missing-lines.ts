import { ModuleViews } from 'dmg-ui/web-ui';
import { screenShow } from '../../../../frontend/web-app-kit/screen-views';
import { MissingScreenDef, MissingUiModuleDef } from '../../../../platform/ui';
import { MISSING_WORDS } from './missing-texts.const';

export const missingViews = ModuleViews.of(MissingUiModuleDef, [
  screenShow(MissingScreenDef, () => ({
    facts: [{ label: MISSING_WORDS.section, text: 'Код раздела приехал.' }],
  })),
]);
