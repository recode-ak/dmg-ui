/** Пути служебных адресов примера; все начинаются с `/_`, страницы приложения — прочие. */
export const WEB_PATHS = {
  app: '/_app.js',
  styles: '/_app.css',
  /** Каталог шрифтов: отдаются только названные в сборке. */
  fonts: '/_fonts/',
  socket: '/_socket',
  enter: '/_enter/',
  /** Только у раннера, открытого без входа (`WebProduct.open`). */
  me: '/_me',
  guest: '/_guest',
  leave: '/_leave',
  /**
   * Учебная смена своих прав (только `open`). В продукте так нельзя: человек
   * сам себе выдаёт право администратора.
   */
  rights: '/_rights',
} as const;

/** Имя cookie с пропуском человека. */
export const WEB_COOKIE = 'example_pass';

/** Области страницы по порядку: единственный перечень литералов областей примера. */
export const WEB_REGIONS = ['main', 'side', 'modal'] as const;
