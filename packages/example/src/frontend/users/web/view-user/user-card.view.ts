import { UserCardScreenDef } from '../../../../platform/ui';
import { ExampleScreenView } from '../../../web-kit/example-screen-view';
import { USER_TEXTS } from '../../../web-kit/view-texts.const';

/**
 * «Пользователь»: учётная запись и её активность. Ссылку «Страница
 * пользователя» даёт действие-ссылка `page` вида — через `controls.links`
 * (D-UI-168); кнопок и форм у тела нет.
 */
export const UserCardView = ExampleScreenView.for(
  UserCardScreenDef,
  (view, controls) => ({
    kind: 'user',
    userId: view.data?.userId ?? '',
    status:
      view.data?.active === true ? USER_TEXTS.active : USER_TEXTS.inactive,
    links: controls.links,
  }),
);
