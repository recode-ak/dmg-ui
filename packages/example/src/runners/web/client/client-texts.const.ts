/** Тексты страницы: подписи, пометки и подсказки. Строк людей здесь нет. */
export const CLIENT_TEXTS = {
  connecting: 'Подключение…',
  failed: 'Не удалось загрузить страницу',
  reload: 'Обновить',
  close: 'Закрыть',
  closePanel: 'Закрыть панель',
  open: 'Открыть',
  retry: 'Повторить',
  confirm: 'Подтвердить',
  done: 'выполнена',
  statusOpen: 'Статус: открыта',
  statusDone: 'Статус: выполнена',
  optional: ' (необязательно)',
  hotkey: 'Клавиша «/» — к этому полю',
  choose: '— выбери —',
  zoneWaiting: 'Перетащи задачу сюда, чтобы выполнить',
  zoneAccepted: 'Выполнено',
  sidePlaceholder: 'Перетащи задачу из списка сюда или нажми «Открыть»',
  inbox: 'Входящие',
  inboxEmpty: 'Пока ничего нет',
} as const;

/** Метки состояния шага в степпере: перед подписью поля. */
export const STEP_MARKS = {
  current: '🔵',
  filled: '✅',
  empty: '⚪',
  issue: '⚠️',
  changed: '✏️',
} as const;

/** Строка консоли при сбое клиента: фиксированная, без данных и адресов. */
export const CONSOLE_FAULT = 'Сбой клиента страницы';
