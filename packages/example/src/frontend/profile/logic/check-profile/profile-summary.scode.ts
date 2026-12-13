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
  UserCardScreenDef,
} from '../../../../platform/ui';

type Summary = typeof ProfileSummaryScreenDef;

/**
 * Код профиля: данные — ответ `getUser` по субъекту беседы и разделы других
 * модулей (показы вкладов места «раздел профиля» по ключам набора; вклад без
 * дела — без раздела); карточка открывается по `userId` из данных. Вход в
 * экран скрыт без субъекта, поэтому загрузка без него — дефект кода, а не
 * штатный путь.
 */
export class ProfileSummaryScreenCode extends ScreenCode<Summary, ExampleUser> {
  override readonly actions: Partial<ActionSteps<Summary, ExampleUser>> = {
    card: { done: ({ data }) => UserCardScreenDef.at({ userId: data.userId }) },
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
