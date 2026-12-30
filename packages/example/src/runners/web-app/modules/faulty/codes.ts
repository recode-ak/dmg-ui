import { CodeLoader, CodeLoaders } from 'dmg-ui';
import { FaultyScreenDef, FaultyUiModuleDef } from '../../../../platform/ui';
import { FaultyScreenCode } from './open-faulty/faulty.scode';

/** Код экрана учебного раздела `faulty`. */
export const faultyCodes = (): CodeLoaders =>
  CodeLoaders.of(FaultyUiModuleDef, [
    CodeLoader.screen(FaultyScreenDef, async () => new FaultyScreenCode()),
  ]);
