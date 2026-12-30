// Учебный модуль `missing`: сервер отдаёт его кусок не с первого раза.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { plainModule } from '../../../../frontend/web-app-kit/plain/plain-module';
import { drawsOf } from '../../../../frontend/web-app-kit/screen-views';
import { missingViews } from './missing-lines';

export const missingModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  plainModule(pages, drawsOf(missingViews));
