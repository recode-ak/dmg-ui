import { type DomainError, ok, type Result } from 'dmg-core';
import { type ExampleUser, GetUserUcDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type DataOf,
  type LoadContext,
  ScreenCode,
} from 'dmg-ui';
import {
  ProfileSectionSocketDef,
  ProfileSummaryScreenDef,
} from '../../../../platform/ui';

type Summary = typeof ProfileSummaryScreenDef;

/**
 * Код профиля: данные — ответ `getUser` по субъекту беседы и разделы других
 * модулей (показы вкладов места «раздел профиля»; вклад без дела — без
 * раздела). Порядок разделов — порядок ключей набора (`plugs.keys`, по
 * модулям набора): в нём же идут и кнопки вариантов, поэтому профиль его не
 * меняет. Своих переходов в модули-потребители у профиля нет: их дают
 * варианты вкладов. Вход в экран скрыт без субъекта, поэтому загрузка без
 * него — дефект кода, а не штатный путь.
 */
export class ProfileSummaryScreenCode extends ScreenCode<Summary, ExampleUser> {
  override readonly actions: Partial<ActionSteps<Summary, ExampleUser>> = {
    close: { done: () => ProfileSummaryScreenDef.exits.closed.with() },
  };

  override async load({
    read,
    plugs,
    context,
  }: LoadContext<Summary, ExampleUser>): Promise<
    Result<DataOf<Summary>, DomainError>
  > {
    if (context.subject === undefined) {
      throw new Error('profileSummary без субъекта');
    }
    const user = await read(GetUserUcDef, { userId: context.subject.uuid });
    if (!user.ok) return user;
    const given = { userId: user.value.userId };
    const shows = await Promise.all(
      plugs
        .keys(ProfileSectionSocketDef)
        .map((key) => plugs.show(ProfileSectionSocketDef, key, given)),
    );
    return ok({
      ...user.value,
      sections: shows.filter((show) => show !== undefined),
    });
  }
}
