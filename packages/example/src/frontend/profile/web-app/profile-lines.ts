import { ModuleViews } from 'dmg-ui/web-ui';
import {
  ProfileSummaryScreenDef,
  ProfileUiModuleDef,
} from '../../../platform/ui';
import { pageLabel } from '../../web-app-kit/screen-model';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { screenShow } from '../../web-app-kit/screen-views';

export const profileViews = ModuleViews.of(ProfileUiModuleDef, [
  screenShow(ProfileSummaryScreenDef, ({ active, sections }) => ({
    facts: [
      {
        label: SCREEN_WORDS.account,
        text: active ? SCREEN_WORDS.active : SCREEN_WORDS.off,
      },
    ],
    items: {
      list: 'sections',
      none: '',
      rows: sections.map((section) => ({
        title: pageLabel(section.texts.title ?? section.plug),
      })),
    },
    // «Закрыть» — каркаса.
    omit: ['close'],
  })),
]);
