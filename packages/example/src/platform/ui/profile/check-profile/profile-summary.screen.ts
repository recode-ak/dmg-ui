import { F } from 'dmg-core';
import { GetUserUcDef, UserEvents } from 'dmg-core/testing/example';
import { PlugShow, ScreenDef } from 'dmg-ui';
import * as v from 'valibot';
import { ProfileSectionSocketDef } from './profile-section.socket';

/** Владелец профиля в примерах Def. */
const EXAMPLE_USER = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';

/**
 * Мой профиль (D-UI-119): активна ли учётная запись вызывающего. Адрес без
 * параметров — человек определяется субъектом беседы; данные — ответ `getUser`
 * и разделы других модулей (место «раздел профиля»). Профиль — сервис: о
 * модулях-потребителях не знает, своих переходов в них нет — их дают
 * варианты вкладов.
 */
export const ProfileSummaryScreenDef = ScreenDef.define({
  name: 'profileSummary',
  label: 'Мой профиль',
  description: 'Сводка своей учётной записи: активна ли она.',
  reads: [GetUserUcDef],
  data: v.object({
    userId: F.uuid('пользователя'),
    active: F.boolean('Учётная запись активна'),
    sections: v.pipe(
      v.array(PlugShow.schema(ProfileSectionSocketDef)),
      v.description('Разделы других модулей'),
    ),
  }),
  sockets: [{ socket: ProfileSectionSocketDef, at: 'sections' }],
  actions: {
    close: {
      label: 'Закрыть',
      description: 'Закончить просмотр профиля.',
    },
  },
  exits: {
    closed: {
      label: 'Профиль просмотрен',
      description: 'Пользователь закрыл профиль.',
    },
  },
  // Адрес без параметров: своё удаление человек узнаёт по субъекту.
  refresh: [{ event: UserEvents.removed, subject: 'userId' }],
  examples: {
    active: {
      label: 'Активная учётная запись',
      description: 'Пользователь активен.',
      params: {},
      data: { userId: EXAMPLE_USER, active: true, sections: [] },
    },
    withSection: {
      label: 'С разделом другого модуля',
      description: 'Активен, у условного модуля — раздел с вариантом.',
      params: {},
      data: {
        userId: EXAMPLE_USER,
        active: true,
        sections: [
          // Показ условного вклада — литералом по схеме места: сервис не
          // знает своих потребителей, их имён в его Def нет.
          {
            plug: 'sampleSection',
            key: 'sample',
            texts: {
              title: 'Раздел модуля',
              lines: ['Первая строка сведений', 'Вторая строка сведений'],
            },
            variants: [
              {
                action: 'sampleSection.act',
                label: 'Вариант раздела',
                effect: 'что сделает вариант',
              },
            ],
            given: { userId: EXAMPLE_USER },
            data: {},
          },
        ],
      },
    },
  },
});
