// Модуль `users` web-приложения: вид на React.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { reactModule } from '../../web-app-kit/react-module';
import { linesOf } from '../../web-app-kit/screen-views';
import { storeOf } from '../../web-app-kit/store-of';
import { UsersView } from './UsersView';
import { usersViews } from './users-lines';

export const usersModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  reactModule(UsersView, storeOf(pages, linesOf(usersViews)));
