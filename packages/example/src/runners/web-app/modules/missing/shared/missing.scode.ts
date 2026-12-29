import { type DomainError, ok, type Result } from 'dmg-core';
import { type ActionSteps, type DataOf, ScreenCode } from 'dmg-ui';
import { MissingScreenDef } from '../../../../../platform/ui';

type Screen = typeof MissingScreenDef;

/** Код учебного раздела: данных нет, действие одно — выход. */
export class MissingScreenCode extends ScreenCode<Screen> {
  override readonly actions: Partial<ActionSteps<Screen>> = {
    close: { done: () => MissingScreenDef.exits.closed.with() },
  };

  override async load(): Promise<Result<DataOf<Screen>, DomainError>> {
    return ok({});
  }
}
