/**
 * Учебные задачи пустого каталога, по порядку создания. `added` и `done` —
 * сколько дней назад: даты эскиза стоят от сегодняшней. У Бориса три открытые —
 * на нём виден предел.
 */
export const DEMO_TASKS = [
  { by: 'anna', title: 'Отвезти куртку в химчистку', added: 14, done: 11 },
  { by: 'anna', title: 'Продлить страховку', added: 12, done: 9 },
  { by: 'boris', title: 'Заплатить за квартиру', added: 8, done: 6 },
  { by: 'anna', title: 'Записаться к врачу', added: 7 },
  { by: 'anna', title: 'Купить подарок маме', added: 6, done: 5 },
  { by: 'boris', title: 'Вызвать сантехника на кухню', added: 4 },
  { by: 'anna', title: 'Забрать посылку на почте', added: 3, to: 'boris' },
  { by: 'anna', title: 'Оплатить интернет', added: 2.5, done: 2 },
  { by: 'boris', title: 'Купить корм коту', added: 2 },
  { by: 'boris', title: 'Полить цветы', added: 1 },
] as const;
