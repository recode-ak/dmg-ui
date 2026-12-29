/** Слова действий: в `.svelte` и `.tsx` слов нет. */
export const SCREEN_WORDS = {
  yes: 'Да',
  no: 'Отмена',
  check: 'Проверить',
  /** Рядом с «обновить не удалось»: прочитать экран ещё раз. */
  update: 'Обновить',
  sending: 'Отправляем',
  late: 'Ответа пока нет, ждём',
  choose: '— выбери —',
  /** Подпись отмеченной строки, как её отдаёт пакет. */
  marked: (title: string) => `✅ ${title}`,
  pick: (title: string) => `Отметить: ${title}`,
  open: 'Открыта',
  done: 'Выполнена',
  archived: 'В архиве',
  noTasks: 'Задач пока нет',
  title: 'Название',
  state: 'Состояние',
  account: 'Учётная запись',
  active: 'Активна',
  off: 'Выключена',
  accountActive: 'Учётная запись активна',
  accountOff: 'Учётная запись выключена',
  supportNumber: 'Номер для поддержки',
  section: 'Раздел',
} as const;
