import { CodeLoader, CodeLoaders } from 'dmg-ui';
import { FaultyScreenDef, FaultyUiModuleDef } from '../../../../platform/ui';
import { FaultyScreenCode } from './shared/faulty.scode';

/** Код экрана учебного раздела `faulty` — во входном куске, вид — в своём. */
export const faultyCodes = (): CodeLoaders =>
  CodeLoaders.of(FaultyUiModuleDef, [
    CodeLoader.screen(FaultyScreenDef, async () => new FaultyScreenCode()),
  ]);
