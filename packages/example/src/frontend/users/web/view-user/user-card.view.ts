import { UserCardScreenDef } from '../../../../platform/ui';
import { ExampleScreenView } from '../../../web-kit/example-screen-view';
import { LinkModels } from '../../../web-kit/link-model';
import { USER_TEXTS } from '../../../web-kit/view-texts.const';
import { UserPage } from '../../logic/shared/user-page';

/**
 * «Пользователь»: учётная запись, её активность и ссылка на страницу
 * пользователя — без управления.
 */
export const UserCardView = ExampleScreenView.for(
  UserCardScreenDef,
  (view) => ({
    kind: 'user',
    userId: view.data?.userId ?? '',
    status:
      view.data?.active === true ? USER_TEXTS.active : USER_TEXTS.inactive,
    ...(view.data === undefined
      ? {}
      : {
          link: LinkModels.of(UserPage.label, UserPage.url(view.data.userId)),
        }),
  }),
);
