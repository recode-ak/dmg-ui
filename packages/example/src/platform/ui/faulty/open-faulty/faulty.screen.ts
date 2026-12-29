import { ScreenDef } from 'dmg-ui';
import * as v from 'valibot';

/**
 * Учебный раздел без домена, вид которого бросает: при показе или после него.
 * Данных и чтений нет — нужен только повод упасть.
 */
export const FaultyScreenDef = ScreenDef.define({
  name: 'faulty',
  label: 'Сломанный раздел',
  description: 'Учебный раздел: его вид бросает ошибку.',
  params: v.strictObject({
    when: v.pipe(
      v.picklist(['show', 'later']),
      v.description('Когда ломается: при показе или после нажатия'),
    ),
  }),
  reads: [],
  data: v.object({}),
  actions: {
    close: { label: 'Закрыть', description: 'Закончить работу с разделом.' },
  },
  exits: {
    closed: {
      label: 'Раздел закрыт',
      description: 'Пользователь закрыл раздел.',
    },
  },
  examples: {
    show: {
      label: 'Ломается при показе',
      description: 'Вид бросает при первой отрисовке.',
      params: { when: 'show' },
      data: {},
    },
  },
});
