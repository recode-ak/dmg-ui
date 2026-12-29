// Учебный модуль `missing`: сервер отдаёт его кусок не с первого раза.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { plainModule } from '../../../../frontend/web-app-kit/plain-module';
import { linesOf } from '../../../../frontend/web-app-kit/screen-views';
import { storeOf } from '../../../../frontend/web-app-kit/store-of';
import { missingViews } from './missing-lines';

export const missingModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  plainModule(storeOf(pages, linesOf(missingViews)));
