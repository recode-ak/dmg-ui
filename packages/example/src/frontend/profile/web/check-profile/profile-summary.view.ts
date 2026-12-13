import { ProfileSummaryScreenDef } from '../../../../platform/ui';
import { ExampleScreenView } from '../../../web-kit/example-screen-view';
import { PlugSections } from '../../../web-kit/plug-sections';
import { USER_TEXTS } from '../../../web-kit/view-texts.const';

/**
 * «Мой профиль»: учётная запись, её активность и разделы других модулей —
 * строки, кнопки и формы вариантов (`PlugSections`); своего управления на
 * странице нет.
 */
export const ProfileSummaryView = ExampleScreenView.for(
  ProfileSummaryScreenDef,
  (view, controls) => ({
    kind: 'profile',
    userId: view.data?.userId ?? '',
    status:
      view.data?.active === true ? USER_TEXTS.active : USER_TEXTS.inactive,
    sections: PlugSections.of(view.data?.sections ?? [], controls),
  }),
);
