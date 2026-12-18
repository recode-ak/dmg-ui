/** Тексты ответов dev-режима персон (D-UI-213): видит только dev-аккаунт. */
export const DEV_PERSONAS_TEXTS = {
  command: '/persona',
  switched: (name: string, key: string) => `Дальше ты — ${name} (${key}).`,
  unknown: (key: string) => `Персоны «${key}» нет.`,
  list: 'Персоны: /persona <ключ>',
  line: (key: string, name: string) => `${key} — ${name}`,
} as const;
