import { UiModuleDef } from 'dmg-ui';
import { FaultyScreenDef } from './open-faulty/faulty.screen';
import { OpenFaultyStoryDef } from './open-faulty/open-faulty.story';

/** Учебный UI-модуль web-приложения: сбой вида в своей области. */
export const FaultyUiModuleDef = UiModuleDef.define({
  name: 'faulty',
  label: 'Сломанный раздел',
  description: 'Учебный модуль: вид бросает ошибку.',
  screens: [FaultyScreenDef],
  stories: [OpenFaultyStoryDef],
});
