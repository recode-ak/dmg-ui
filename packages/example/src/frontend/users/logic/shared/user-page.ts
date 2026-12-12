/**
 * Адрес страницы пользователя в учебном приложении (D-UI-142): адрес — данные
 * примера, а не домена. Его кладёт в данные код карточки (поле `pageUrl` для
 * действия-ссылки `page`, D-UI-168); подпись — в Def.
 */
export const UserPage = {
  /** Адрес страницы пользователя по uuid. */
  url(userId: string): string {
    return `https://example.org/users/${userId}`;
  },
} as const;
