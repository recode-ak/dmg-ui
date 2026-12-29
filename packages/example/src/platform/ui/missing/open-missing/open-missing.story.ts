import { StoryDef } from 'dmg-ui';
import { MissingScreenDef } from './missing.screen';

/** Сторис «Раздел без куска»: один экран, доступный и без входа. */
export const OpenMissingStoryDef = StoryDef.define({
  name: 'openMissing',
  label: 'Раздел без куска',
  description:
    'Пользователь открывает раздел, код которого приезжает не сразу.',
  hint: 'Открой раздел; не открылся — повтори',
  callers: ['guest', 'user'],
  goal: 'чтобы увидеть отказ загрузки и повтор',
  start: MissingScreenDef,
  screens: [MissingScreenDef],
  outcomes: {
    closed: {
      label: 'Раздел закрыт',
      description: 'Пользователь закрыл раздел.',
      exits: [MissingScreenDef.exits.closed],
    },
  },
});
