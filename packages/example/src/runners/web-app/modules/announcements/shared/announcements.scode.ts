import { type DomainError, ok, type Result } from 'dmg-core';
import { type ActionSteps, type DataOf, ScreenCode } from 'dmg-ui';
import { AnnouncementsScreenDef } from '../../../../../platform/ui';

type Screen = typeof AnnouncementsScreenDef;

const ITEMS = [
  'Объявления читают все',
  'Чтобы записать своё в задачи, нужно войти',
];

export class AnnouncementsScreenCode extends ScreenCode<Screen> {
  override readonly actions: Partial<ActionSteps<Screen>> = {
    close: { done: () => AnnouncementsScreenDef.exits.closed.with() },
  };

  override async load(): Promise<Result<DataOf<Screen>, DomainError>> {
    return ok({ items: [...ITEMS] });
  }
}
