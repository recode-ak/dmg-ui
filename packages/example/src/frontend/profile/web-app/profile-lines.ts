import { ModuleViews } from 'dmg-ui/web-ui';
import {
  ProfileSummaryScreenDef,
  ProfileUiModuleDef,
} from '../../../platform/ui';
import { screenLines } from '../../web-app-kit/screen-views';

export const profileViews = ModuleViews.of(ProfileUiModuleDef, [
  screenLines(ProfileSummaryScreenDef, ({ active, sections }) => [
    active ? 'Учётная запись активна' : 'Учётная запись выключена',
    ...sections.map((section) => section.texts.title ?? section.plug),
  ]),
]);
