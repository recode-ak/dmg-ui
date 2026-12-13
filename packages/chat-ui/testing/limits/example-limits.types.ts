/** Ссылка уведомления при мере: `id` экрана-цели и подпись — своя из `links` или экрана. */
export type NoticeLink = { readonly screen: string; readonly label: string };

/** Действие уведомления при мере: имя, подпись кнопки и ответ на нажатие из Def. */
export type NoticeButton = {
  readonly name: string;
  readonly label: string;
  readonly reply: string;
};

/** Кнопка-ссылка уведомления при мере (D-UI-168): имя, подпись из Def и адрес из данных примера. */
export type NoticeOutlink = {
  readonly name: string;
  readonly label: string;
  readonly link: string;
};
