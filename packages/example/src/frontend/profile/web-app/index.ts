// Модуль `profile` web-приложения: вид без фреймворка.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { plainModule } from '../../web-app-kit/plain-module';
import { linesOf } from '../../web-app-kit/screen-views';
import { storeOf } from '../../web-app-kit/store-of';
import { profileViews } from './profile-lines';

export const profileModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  plainModule(storeOf(pages, linesOf(profileViews)));
