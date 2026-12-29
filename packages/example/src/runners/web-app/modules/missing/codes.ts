import { CodeLoader, CodeLoaders } from 'dmg-ui';
import { MissingScreenDef, MissingUiModuleDef } from '../../../../platform/ui';

/** Код экрана учебного раздела `missing` и вид — в своих кусках. */
export const missingCodes = (): CodeLoaders =>
  CodeLoaders.of(MissingUiModuleDef, [
    CodeLoader.screen(
      MissingScreenDef,
      async () =>
        new (await import('./shared/missing.scode')).MissingScreenCode(),
    ),
  ]);
