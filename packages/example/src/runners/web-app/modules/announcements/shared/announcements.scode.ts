import { type DomainError, ok, type Result } from 'dmg-core';
import { type ActionSteps, type DataOf, ScreenCode } from 'dmg-ui';
import { AnnouncementsScreenDef } from '../../../../../platform/ui';

type Screen = typeof AnnouncementsScreenDef;

const ITEMS = [
  'Открытых задач может быть не больше трёх: закончи одну и заводи следующую',
  'Выполненная задача в работу не возвращается',
  'Объявления можно читать и без входа',
];

export class AnnouncementsScreenCode extends ScreenCode<Screen> {
  override readonly actions: Partial<ActionSteps<Screen>> = {
    close: { done: () => AnnouncementsScreenDef.exits.closed.with() },
  };

  override async load(): Promise<Result<DataOf<Screen>, DomainError>> {
    return ok({ items: [...ITEMS] });
  }
}
