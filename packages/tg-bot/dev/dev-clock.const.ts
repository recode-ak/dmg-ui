/** Тексты ответов `/clock` dev-режима (D-UI-213): видит только dev-аккаунт. */
export const DEV_CLOCK_TEXTS = {
  command: '/clock',
  forms:
    'Формы: /clock +30m, +3h, +2d — вперёд на срок; /clock 09:00 — ближайшие 09:00; /clock 25.12 09:00 или 25.12.2026 09:00 — момент. Назад нельзя.',
  status: (shift: string, at: string, zone: string) =>
    `Часы: ${shift}, сейчас ${at} (${zone}).`,
  noShift: 'сдвига нет',
  shift: (parts: string) => `сдвиг +${parts}`,
  past: (arg: string) => `${arg} — уже прошло. Назад нельзя.`,
  invalid: (arg: string) => `Не понял «${arg}».`,
  failed:
    'Колбэк сдвига не удался: часы сдвинуты, наступившие задания могли не пройти; подробности в логе.',
} as const;
