import { ScreenDef } from 'dmg-ui';
import * as v from 'valibot';

/**
 * Учебный раздел, открытый без входа. Серверных данных в нём нет: тексты
 * объявлений лежат в коде экрана.
 */
export const AnnouncementsScreenDef = ScreenDef.define({
  name: 'announcements',
  label: 'Объявления',
  description:
    'Объявления всем, гостю тоже. Серверных данных нет: тексты лежат в коде экрана.',
  params: v.strictObject({}),
  reads: [],
  data: v.object({
    items: v.pipe(v.array(v.string()), v.description('Тексты объявлений')),
  }),
  actions: {
    close: { label: 'Закрыть', description: 'Закончить читать объявления.' },
  },
  exits: {
    closed: {
      label: 'Объявления закрыты',
      description: 'Пользователь закрыл раздел.',
    },
  },
  examples: {
    board: {
      label: 'Два объявления',
      description: 'Всё, что показывает раздел.',
      params: {},
      data: { items: ['Объявления читают все'] },
    },
  },
});
