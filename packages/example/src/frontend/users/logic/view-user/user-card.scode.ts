import { type DomainError, ok, type Result } from 'dmg-core';
import { GetUserUcDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type DataOf,
  type LoadContext,
  ScreenCode,
} from 'dmg-ui';
import { TaskListScreenDef, UserCardScreenDef } from '../../../../platform/ui';
import { UserPage } from '../shared/user-page';

type Card = typeof UserCardScreenDef;

/**
 * Код карточки пользователя: данные — ответ `getUser` по `params.userId` и
 * адрес страницы пользователя для ссылки `page` (D-UI-168).
 */
export class UserCardScreenCode extends ScreenCode<Card> {
  override readonly actions: Partial<ActionSteps<Card>> = {
    tasks: { done: () => TaskListScreenDef.at({ page: 0 }) },
    close: { done: () => UserCardScreenDef.exits.closed.with() },
  };

  override async load({
    params,
    read,
  }: LoadContext<Card>): Promise<Result<DataOf<Card>, DomainError>> {
    const user = await read(GetUserUcDef, { userId: params.userId });
    if (!user.ok) return user;
    return ok({ ...user.value, pageUrl: UserPage.url(user.value.userId) });
  }
}
