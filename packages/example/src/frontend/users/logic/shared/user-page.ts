/**
 * Адрес страницы пользователя в учебном приложении (D-UI-142): подпись и
 * адрес — данные примера, а не домена, поэтому их берут оба канала модуля.
 */
export const UserPage = {
  label: 'Страница пользователя',

  /** Адрес страницы пользователя по uuid. */
  url(userId: string): string {
    return `https://example.org/users/${userId}`;
  },
} as const;
