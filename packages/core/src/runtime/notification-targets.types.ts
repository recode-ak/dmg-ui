/**
 * Действие-ссылка уведомления: имя в `actions` Def и адрес по данным
 * получателя; подпись канал берёт из Def. Адрес не проверен — его
 * проверяет край канала.
 * @see D-UI-168
 */
export type NotificationOutlink = {
  readonly name: string;
  readonly link: string;
};
