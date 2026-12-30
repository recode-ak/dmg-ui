// Модуль `profile` web-приложения: вид без фреймворка.

import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { plainModule } from '../../web-app-kit/plain/plain-module';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import { drawsOf } from '../../web-app-kit/screen-views';
import { profileViews } from './profile-lines';

/**
 * Под экраном — свёрнутый номер учётной записи без формы dmg-ui: раскрыт ли он,
 * модуль помнит сам через `keep` и `kept`.
 */
export const profileModule = (
  pages: Pick<ModulePages, 'of'>,
  nameOf: (uuid: string) => string,
  opens: Readonly<Record<string, string>>,
): ModuleCode<HTMLElement> => {
  const screen = plainModule(pages, drawsOf(profileViews(nameOf, opens)));
  return {
    contract: screen.contract,
    show(target, given, host) {
      const document = target.ownerDocument;
      const body = document.createElement('div');
      const about = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = SCREEN_WORDS.supportNumber;
      const number = document.createElement('p');
      number.className = 'app-number';
      about.className = 'dmg-fold';
      about.setAttribute('data-about', '');
      about.append(summary, number);
      about.open = given.kept.about === true;
      about.ontoggle = () => host.keep('about', about.open || undefined);
      // Пока номера нет, раскрывать нечего.
      about.hidden = true;
      target.className = 'app-screen';
      target.append(body, about);
      const stop = pages.of(given).source.subscribe(({ state }) => {
        const data = state.view?.data as
          | { readonly userId?: string }
          | undefined;
        if (data?.userId === undefined) return;
        number.textContent = data.userId;
        about.hidden = false;
      });
      const shown = screen.show(body, given, host);
      return {
        update: shown.update,
        remove: () => {
          stop();
          shown.remove();
        },
      };
    },
  };
};
