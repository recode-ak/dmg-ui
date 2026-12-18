import { F } from 'dmg-core';
import { type AnyScreenDef, PlugDef } from 'dmg-ui';
import * as v from 'valibot';
import { ProfileSectionSocketDef } from '../../profile/check-profile/profile-section.socket';
import { OWNER } from '../../todo/shared/example-tasks';
import { UserCardScreenDef } from '../view-user/user-card.screen';

/**
 * Вклад модуля пользователей в «Мой профиль» (место «раздел профиля»):
 * учётная запись владельца — переход на карточку пользователя (экран старта
 * сторис модуля) и ссылка на страницу пользователя (D-UI-168).
 */
export const AccountSectionPlugDef = PlugDef.define({
  name: 'accountSection',
  label: 'Учётная запись',
  description: 'Раздел профиля: карточка и страница учётной записи.',
  socket: ProfileSectionSocketDef,
  key: 'account',
  reads: [],
  data: v.object({
    userId: F.uuid('владельца профиля'),
    pageUrl: F.string('Адрес страницы пользователя'),
  }),
  texts: { title: '👤 Учётная запись' },
  variants: {
    card: {
      label: '👤 Карточка',
      description: 'Открывает карточку своей учётной записи.',
      effect: 'откроет карточку учётной записи',
      // Переход в свой модуль — на экран `start` его сторис.
      to: (): readonly AnyScreenDef[] => [UserCardScreenDef],
    },
    page: {
      label: '🔗 Страница',
      description: 'Ссылка на страницу пользователя в учебном приложении.',
      effect: 'откроет страницу пользователя',
      link: 'pageUrl',
    },
  },
  examples: {
    own: {
      label: 'Своя учётная запись',
      description: 'Карточка и страница владельца профиля.',
      given: { userId: OWNER },
      data: { userId: OWNER, pageUrl: `https://example.org/users/${OWNER}` },
    },
  },
});
