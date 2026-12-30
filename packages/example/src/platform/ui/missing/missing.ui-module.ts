import { UiModuleDef } from 'dmg-ui';
import { MissingScreenDef } from './open-missing/missing.screen';
import { OpenMissingStoryDef } from './open-missing/open-missing.story';

/** Учебный UI-модуль web-приложения: отказ загрузки куска. */
export const MissingUiModuleDef = UiModuleDef.define({
  name: 'missing',
  label: 'Раздел без куска',
  description: 'Учебный модуль: код вида приезжает со второго раза.',
  screens: [MissingScreenDef],
  stories: [OpenMissingStoryDef],
});
