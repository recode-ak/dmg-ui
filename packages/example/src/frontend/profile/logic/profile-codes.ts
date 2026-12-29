import { CodeLoader, CodeLoaders } from 'dmg-ui';
import {
  ProfileSummaryScreenDef,
  ProfileUiModuleDef,
} from '../../../platform/ui';
import { ProfileSummaryScreenCode } from './check-profile/profile-summary.scode';
import type { ProfileCodeOverrides } from './profile-codes.types';

/**
 * Реестр кода модуля `profile` примера; `over` подменяет код профиля.
 *
 * Класс подключён статически, а не `import()`: web-приложение собирается
 * кусками и держит код экранов во входе. Отдельный экспорт класса из входа
 * модуля разошёлся бы с образцом генератора.
 */
export const profileCodes = (over: ProfileCodeOverrides = {}): CodeLoaders =>
  CodeLoaders.of(ProfileUiModuleDef, [
    CodeLoader.screen(
      ProfileSummaryScreenDef,
      async () => over.profile ?? new ProfileSummaryScreenCode(),
    ),
  ]);
