import { CodeLoader, CodeLoaders } from 'dmg-ui';
import { MissingScreenDef, MissingUiModuleDef } from '../../../../platform/ui';
import { MissingScreenCode } from './shared/missing.scode';

/** Код экрана учебного раздела `missing` — во входном куске, вид — в своём. */
export const missingCodes = (): CodeLoaders =>
  CodeLoaders.of(MissingUiModuleDef, [
    CodeLoader.screen(MissingScreenDef, async () => new MissingScreenCode()),
  ]);
