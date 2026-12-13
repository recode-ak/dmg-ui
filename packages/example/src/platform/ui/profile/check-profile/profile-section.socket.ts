import { F } from 'dmg-core';
import { SocketDef } from 'dmg-ui';
import * as v from 'valibot';

/**
 * Место «раздел профиля» (сервисный модуль): другой модуль добавляет в
 * «Мой профиль» свой раздел, профиль его не знает. Профиль даёт вкладу
 * владельца профиля; договор — заголовок раздела (обязателен) и строки
 * сведений списком; варианты — любые.
 */
export const ProfileSectionSocketDef = SocketDef.define({
  name: 'profileSection',
  label: 'Раздел профиля',
  description: 'Раздел другого модуля в сводке своей учётной записи.',
  given: v.object({ userId: F.uuid('владельца профиля') }),
  texts: {
    title: {
      label: 'Заголовок',
      description: 'Первая строка раздела: о чём он.',
      required: true,
    },
    lines: {
      label: 'Сведения',
      description: 'Строки раздела под заголовком.',
      many: true,
    },
  },
  variants: 'any',
});
