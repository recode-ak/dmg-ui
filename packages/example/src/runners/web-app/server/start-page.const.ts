import { APP_BRAND } from '../app-brand.const';

/** Очертания и слова с задержками стилей: видны и без скрипта. */
const WAIT = [
  '<div class="dmg-wait" role="status">',
  '<i></i><i></i><i></i>',
  '<p>Загружаем</p>',
  '<p class="dmg-slow">Загружаем дольше обычного <a class="dmg-alt" href="">Повторить</a></p>',
  '</div>',
].join('');

/**
 * Заготовка страницы до клиента — константы без данных запроса. Тема — из
 * системы до первого кадра; клиент заготовку убирает.
 */
export const START_PAGE = {
  head: '<meta name="color-scheme" content="light dark">',
  body: [
    '<div class="app">',
    '<header class="app-top"><span class="app-brand">',
    `<svg class="app-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="${APP_BRAND.mark}"/></svg>`,
    `<span>${APP_BRAND.name}</span></span></header>`,
    `<div class="app-body">${WAIT}</div>`,
    '</div>',
  ].join(''),
} as const;
