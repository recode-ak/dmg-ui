import { type AnyUiAppDef, AppCodeLoaders, ModuleRegistries } from 'dmg-ui';
import { profileCodes } from '../../frontend/profile/logic';
import { todoCodes } from '../../frontend/todo/logic';
import { usersCodes } from '../../frontend/users/logic';
import { announcementsCodes } from './modules/announcements/codes';
import { faultyCodes } from './modules/faulty/codes';
import { missingCodes } from './modules/missing/codes';

/**
 * Код web-приложения — реестры модулей, которые требует приложение. Реестры
 * импортируют классы статически; страница берёт весь этот файл одним
 * `import()` — отдельным куском.
 */
export const webAppCodes = (app: AnyUiAppDef): AppCodeLoaders => {
  const required = ModuleRegistries.required(app);
  return AppCodeLoaders.of(
    app,
    [
      todoCodes({ listPage: true }),
      usersCodes(),
      profileCodes(),
      announcementsCodes(),
      faultyCodes(),
      missingCodes(),
    ].filter(({ module }) => required.includes(module)),
  );
};
