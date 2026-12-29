import { CodeLoader, CodeLoaders } from 'dmg-ui';
import { FaultyScreenDef, FaultyUiModuleDef } from '../../../../platform/ui';

/** Код экрана учебного раздела `faulty` и вид — в своих кусках. */
export const faultyCodes = (): CodeLoaders =>
  CodeLoaders.of(FaultyUiModuleDef, [
    CodeLoader.screen(
      FaultyScreenDef,
      async () =>
        new (await import('./shared/faulty.scode')).FaultyScreenCode(),
    ),
  ]);
