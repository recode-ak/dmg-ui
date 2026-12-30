/** Слова главного экрана задач и карточки: в `.svelte` слов нет. */

const RULES = new Intl.PluralRules('ru');

/** «задачу», «задачи», «задач» — по числу. */
const tasks = (count: number): string => {
  const form = RULES.select(count);
  if (form === 'one') return `${count}\u00a0задачу`;
  return `${count}\u00a0${form === 'few' ? 'задачи' : 'задач'}`;
};

const DAY = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });

export const TODO_WORDS = {
  now: 'Сейчас',
  later: 'Потом',
  several: 'Выполнить несколько',
  add: 'Новая задача',
  plan: 'Запланировать',
  open: 'Открыть',
  nothingOpen: 'Открытых задач нет',
  what: 'Что нужно сделать?',
  done: 'Сделано',
  planTitle: 'Запланировать задачу',
  planNote: 'Пример сохранит только название',
  already: 'Уже открыты',
  whatDone: 'Что уже сделано?',
  added: 'Добавлена',
  assigned: 'Поручена',
  day: (at: number) => DAY.format(at),
  waiting: (at: number) => `Ждёт с ${DAY.format(at)}`,
  assignedTo: (name: string) => `Поручена: ${name}`,
  status: { open: 'Открыта', done: 'Выполнена', archived: 'В архиве' },
  noTasks: 'Задач пока нет',
  state: 'Состояние',
  doneAt: (at: number) => `Сделана ${DAY.format(at)}`,
  complete: (count: number) => `Выполнить ${tasks(count)}`,
  completeAsk: (count: number) => `Выполнить ${tasks(count)}?`,
  noWayBack: (count: number) =>
    `Вернуть ${count === 1 ? 'её' : 'их'} в работу не получится`,
} as const;
