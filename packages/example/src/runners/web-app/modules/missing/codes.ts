import { CodeLoader, CodeLoaders } from 'dmg-ui';
import { MissingScreenDef, MissingUiModuleDef } from '../../../../platform/ui';
import { MissingScreenCode } from './open-missing/missing.scode';

/** Код экрана учебного раздела `missing`. */
export const missingCodes = (): CodeLoaders =>
  CodeLoaders.of(MissingUiModuleDef, [
    CodeLoader.screen(MissingScreenDef, async () => new MissingScreenCode()),
  ]);
