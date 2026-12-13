import { F } from 'dmg-core';
import { GetUserUcDef } from 'dmg-core/testing/example';
import { type AnyScreenDef, PlugShow, ScreenDef } from 'dmg-ui';
import * as v from 'valibot';
import { OWNER } from '../../todo/shared/example-tasks';
import { UserCardScreenDef } from '../../users/view-user/user-card.screen';
import { ProfileSectionSocketDef } from './profile-section.socket';

/**
 * Мой профиль (D-UI-119): активна ли учётная запись вызывающего. Адрес без
 * параметров — человек определяется субъектом беседы; данные — ответ `getUser`
 * и разделы других модулей (место «раздел профиля»: профиль их не знает).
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
    card: {
      label: 'Карточка пользователя',
      description: 'Открыть карточку своей учётной записи.',
      // Переход в чужой модуль — на экран `start` его сторис.
      to: (): readonly AnyScreenDef[] => [UserCardScreenDef],
    },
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
  examples: {
    active: {
      label: 'Активная учётная запись',
      description: 'Пользователь активен.',
      params: {},
      data: { userId: OWNER, active: true, sections: [] },
    },
    withTasks: {
      label: 'С разделом задач',
      description: 'Активен, у модуля задач — раздел с двумя открытыми.',
      params: {},
      data: {
        userId: OWNER,
        active: true,
        sections: [
          // Показ — литералом по схеме места: сервис не знает своих
          // потребителей, вклад здесь только данными.
          {
            plug: 'tasksSection',
            key: 'tasks',
            texts: { title: '📋 Мои задачи', lines: ['Открытых задач: 2'] },
            variants: [
              {
                action: 'tasksSection.completeAll',
                label: '✅ Выполнить все',
                effect: 'отметит выполненными открытые задачи: 2',
              },
            ],
            given: { userId: OWNER },
            data: { open: 2 },
          },
        ],
      },
    },
  },
});
