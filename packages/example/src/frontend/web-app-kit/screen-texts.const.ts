/** Слова действий: в `.svelte` и `.tsx` слов нет. */
export const SCREEN_WORDS = {
  yes: 'Да',
  no: 'Отмена',
  check: 'Проверить',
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
  userId: 'Номер',
  section: 'Раздел',
} as const;
