import { StoryDef } from 'dmg-ui';
import { FaultyScreenDef } from './faulty.screen';

/** Сторис «Сломанный раздел»: один экран, доступный и без входа. */
export const OpenFaultyStoryDef = StoryDef.define({
  name: 'openFaulty',
  label: 'Сломанный раздел',
  description: 'Пользователь открывает раздел, вид которого падает.',
  hint: 'Открой раздел и посмотри на отказ',
  callers: ['guest', 'user'],
  goal: 'чтобы увидеть, что сбой остаётся в своей области',
  start: FaultyScreenDef,
  screens: [FaultyScreenDef],
  outcomes: {
    closed: {
      label: 'Раздел закрыт',
      description: 'Пользователь закрыл раздел.',
      exits: [FaultyScreenDef.exits.closed],
    },
  },
});
