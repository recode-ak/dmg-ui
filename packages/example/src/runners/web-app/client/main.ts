import { WEB_PATHS } from '../../web/common/web.const';
import { WebAppClient } from './web-app-client';

// Точка входа web-приложения: единственное место, где читаются окно, документ
// и адрес страницы.

const secure = location.protocol === 'https:';
const socketUrl = `${secure ? 'wss' : 'ws'}://${location.host}${WEB_PATHS.socket}`;

void new WebAppClient({
  browser: window,
  root: document.body,
  origin: location.origin,
  locale: navigator.language,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  connect: () => new WebSocket(socketUrl),
  reload: () => location.reload(),
  log: (text) => console.error(text),
}).start();
