import { UiModuleDef } from 'dmg-ui';
import { MissingScreenDef } from './shared/missing.screen';

/** Учебный UI-модуль web-приложения: отказ загрузки куска. */
export const MissingUiModuleDef = UiModuleDef.define({
  name: 'missing',
  label: 'Раздел без куска',
  description: 'Учебный модуль: код вида приезжает со второго раза.',
  screens: [MissingScreenDef],
  stories: [],
});
