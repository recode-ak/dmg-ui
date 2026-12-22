/** Тексты ответов dev-режима персон (D-UI-213): видит только dev-аккаунт. */
export const DEV_PERSONAS_TEXTS = {
  command: '/persona',
  switched: (name: string, key: string) => `Дальше ты — ${name} (${key}).`,
  unknown: (key: string) => `Персоны «${key}» нет.`,
  list: 'Персоны: /persona <номер или ключ>',
  /** Первая строка списка прежних версий: по ней панель узнаёт старого бота. */
  listBefore: 'Персоны: /persona <ключ>',
  line: (key: string, name: string) => `${key} — ${name}`,
  /** Роль после имени в строке списка. */
  role: (role: string) => ` (${role})`,
  noRole: 'без роли',
  /** Предел сообщения Telegram в знаках UTF-16: длиннее — список без ролей. */
  limit: 4096,
} as const;
