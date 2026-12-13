import { StoryDef } from 'dmg-ui';
import { ProfileSummaryScreenDef } from './profile-summary.screen';

/** Сторис «Мой профиль»: человек проверяет свою учётную запись. */
export const CheckProfileStoryDef = StoryDef.define({
  name: 'checkProfile',
  label: 'Мой профиль',
  description: 'Пользователь проверяет, активна ли его учётная запись.',
  hint: 'Проверь, активна ли твоя учётная запись',
  callers: ['user'],
  goal: 'чтобы убедиться, что учётная запись активна',
  start: ProfileSummaryScreenDef,
  screens: [ProfileSummaryScreenDef],
  outcomes: {
    done: {
      label: 'Профиль просмотрен',
      description: 'Пользователь закрыл профиль.',
      exits: [ProfileSummaryScreenDef.exits.closed],
    },
  },
});
