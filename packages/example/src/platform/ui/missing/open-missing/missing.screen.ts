import { ScreenDef } from 'dmg-ui';
import * as v from 'valibot';

/**
 * Учебный раздел без домена, код вида которого сервер отдаёт не с первого
 * раза: повод показать отказ загрузки.
 */
export const MissingScreenDef = ScreenDef.define({
  name: 'missing',
  label: 'Раздел без куска',
  description: 'Учебный раздел: его код не загружается с первого раза.',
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
    open: {
      label: 'Раздел открыт',
      description: 'Данных нет.',
      params: {},
      data: {},
    },
  },
});
