// Модуль `profile` web-приложения: вид без фреймворка.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { plainModule } from '../../web-app-kit/plain-module';
import { linesOf } from '../../web-app-kit/screen-views';
import { profileViews } from './profile-lines';

/**
 * Под экраном — свёрнутый блок без формы dmg-ui: раскрыт ли он, модуль помнит
 * сам через `keep` и `kept`.
 */
export const profileModule = (pages: ModulePages): ModuleCode<HTMLElement> => {
  const screen = plainModule(pages, linesOf(profileViews));
  return {
    contract: screen.contract,
    show(target, given, host) {
      const document = target.ownerDocument;
      const body = document.createElement('div');
      const about = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'О профиле';
      const text = document.createElement('p');
      text.textContent = 'Сводка учётной записи и подключённых разделов.';
      about.append(summary, text);
      about.open = given.kept.about === true;
      about.ontoggle = () => host.keep('about', about.open || undefined);
      target.append(body, about);
      return screen.show(body, given, host);
    },
  };
};
