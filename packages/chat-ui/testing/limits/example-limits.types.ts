/** Ссылка уведомления при мере: `id` экрана-цели и его подпись из Def. */
export type NoticeLink = { readonly screen: string; readonly label: string };

/** Действие уведомления при мере: имя, подпись кнопки и ответ на нажатие из Def. */
export type NoticeButton = {
  readonly name: string;
  readonly label: string;
  readonly reply: string;
};
