// Модуль `users` web-приложения: вид на React.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { reactModule } from '../../web-app-kit/react-module';
import { UsersView } from './UsersView';

export const usersModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  reactModule(UsersView, pages);
