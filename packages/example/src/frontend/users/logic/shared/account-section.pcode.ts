import type { ExampleUser } from 'dmg-core/testing/example';
import {
  PlugCode,
  type PlugGoes,
  type PlugLoadContext,
  type PlugLoaded,
} from 'dmg-ui';
import type { AccountSectionPlugDef } from '../../../../platform/ui';
import { UserCardScreenDef } from '../../../../platform/ui';
import { UserPage } from './user-page';

type Section = typeof AccountSectionPlugDef;

/**
 * Код раздела учётной записи в профиле: данные — владелец, которого дал
 * профиль, и адрес его страницы (чтений нет); «Карточка» ведёт на карточку
 * владельца.
 */
export class AccountSectionPlugCode extends PlugCode<Section, ExampleUser> {
  override readonly go: Partial<PlugGoes<Section, ExampleUser>> = {
    card: ({ data }) => UserCardScreenDef.at({ userId: data.userId }),
  };

  override async load({
    given,
  }: PlugLoadContext<Section, ExampleUser>): Promise<PlugLoaded<Section>> {
    return {
      data: { userId: given.userId, pageUrl: UserPage.url(given.userId) },
    };
  }
}
