import { type AnyUiAppDef, AppCodeLoaders, ModuleRegistries } from 'dmg-ui';
import { profileCodes } from '../../frontend/profile/logic';
import { todoCodes } from '../../frontend/todo/logic';
import { usersCodes } from '../../frontend/users/logic';
import { faultyCodes } from './modules/faulty/codes';
import { missingCodes } from './modules/missing/codes';

/** Код web-приложения — реестры модулей, которые требует приложение. */
export const webAppCodes = (app: AnyUiAppDef): AppCodeLoaders => {
  const required = ModuleRegistries.required(app);
  return AppCodeLoaders.of(
    app,
    [
      todoCodes(),
      usersCodes(),
      profileCodes(),
      faultyCodes(),
      missingCodes(),
    ].filter(({ module }) => required.includes(module)),
  );
};
