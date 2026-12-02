/** Модель ссылки в теле экрана: данные JSON, сборкой DOM занимается клиент. */
export type LinkModel = {
  readonly label: string;
  /** Адрес; ключа нет у небезопасного — подпись рисуется текстом. */
  readonly href?: string;
};
