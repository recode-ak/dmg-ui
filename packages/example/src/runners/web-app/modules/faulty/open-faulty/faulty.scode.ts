import { type DomainError, ok, type Result } from 'dmg-core';
import { type ActionSteps, type DataOf, ScreenCode } from 'dmg-ui';
import { FaultyScreenDef } from '../../../../../platform/ui';

type Screen = typeof FaultyScreenDef;

/** Код учебного раздела: данных нет, действие одно — выход. */
export class FaultyScreenCode extends ScreenCode<Screen> {
  override readonly actions: Partial<ActionSteps<Screen>> = {
    close: { done: () => FaultyScreenDef.exits.closed.with() },
  };

  override async load(): Promise<Result<DataOf<Screen>, DomainError>> {
    return ok({});
  }
}
