import { WEB_PATHS } from '../../web/common/web.const';
import { WebAppClient } from './web-app-client';

/**
 * Запуск web-приложения: единственное место, где читаются окно, документ и
 * адрес страницы. `telegram` — вход через Telegram вместо учебных кнопок;
 * точку входа выбирает `server/web-app-product.ts`.
 */
export const startWebApp = (telegram: boolean): void => {
  const secure = location.protocol === 'https:';
  const socketUrl = `${secure ? 'wss' : 'ws'}://${location.host}${WEB_PATHS.socket}`;

  void new WebAppClient(
    {
      browser: window,
      root: document.body,
      origin: location.origin,
      connect: () => new WebSocket(socketUrl),
      reload: () => location.reload(),
      log: (text) => console.error(text),
    },
    telegram,
  ).start();
};
