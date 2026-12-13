import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { GetUserUcDef } from 'dmg-core/testing/example';
import type { PlugShow } from 'dmg-ui';
import { RuntimeKit, requestTrace } from 'dmg-ui/testing/fixtures';
import { OWNER, ProfileSummaryScreenDef } from '../../../../platform/ui';

// Раздел учётной записи в «Моём профиле» (вклад модуля пользователей в место
// профиля): переход на карточку владельца и ссылка на его страницу — адрес
// из данных вклада. Разделы других модулей тест не смотрит.

const me = { uuid: OWNER, hasRole: () => false };
const trace = requestTrace('r-account');
const PAGE = `https://example.org/users/${OWNER}`;

const openProfile = async () => {
  const kit = new RuntimeKit();
  kit.ucs.answer(GetUserUcDef, ok({ userId: OWNER, active: true }));
  return kit.runtime.open(
    ProfileSummaryScreenDef.at({}),
    RuntimeKit.options({ subject: me }),
  );
};

/** Раздел учётной записи в данных вида профиля. */
const accountOf = (view: { readonly data?: unknown }) =>
  (view.data as { readonly sections: readonly PlugShow[] }).sections.find(
    (section) => section.plug === 'accountSection',
  );

describe('раздел учётной записи в профиле', () => {
  test('показ: заголовок, «Карточка» — что будет, «Страница» — с адресом владельца', async () => {
    const profile = await openProfile();

    expect(accountOf(profile.view())).toEqual({
      plug: 'accountSection',
      key: 'account',
      texts: { title: '👤 Учётная запись' },
      variants: [
        {
          action: 'accountSection.card',
          label: '👤 Карточка',
          effect: 'откроет карточку учётной записи',
        },
        {
          action: 'accountSection.page',
          label: '🔗 Страница',
          effect: 'откроет страницу пользователя',
          link: PAGE,
        },
      ],
      given: { userId: OWNER },
      data: { userId: OWNER, pageUrl: PAGE },
    });
    expect(
      profile
        .view()
        .actions.find((action) => action.name === 'accountSection.page'),
    ).toMatchObject({ link: PAGE });
  });

  test('«Карточка» — переход на карточку владельца, UC не зовётся', async () => {
    const profile = await openProfile();

    expect(
      await profile.act({ action: 'accountSection.card', revision: 1, trace }),
    ).toEqual({
      kind: 'moved',
      address: {
        screen: 'exampleUi/users/userCard',
        params: { userId: OWNER },
      },
    });
  });
});
