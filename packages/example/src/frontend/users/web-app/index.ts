// Модуль `users` web-приложения: вид на React.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { createElement } from 'react';
import { reactModule } from '../../web-app-kit/react/react-module';
import { UsersView } from './UsersView';

export const usersModule = (
  pages: ModulePages,
  nameOf: (uuid: string) => string,
): ModuleCode<HTMLElement> =>
  reactModule((props) => createElement(UsersView, { ...props, nameOf }), pages);
