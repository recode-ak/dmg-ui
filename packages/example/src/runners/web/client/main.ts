import { WEB_PATHS } from '../common/web.const';
import { RunnerClient } from './runner-client';

// Точка входа клиента: единственное место, где читаются окно, документ и
// адрес страницы. Корень — `<body>`: шапка и навигация страницы остаются
// на месте, раскладку областей строит клиент.

const secure = location.protocol === 'https:';
const socketUrl = `${secure ? 'wss' : 'ws'}://${location.host}${WEB_PATHS.socket}`;

void new RunnerClient({
  browser: window,
  root: document.body,
  origin: location.origin,
  connect: () => new WebSocket(socketUrl),
  reload: () => location.reload(),
  log: (text) => console.error(text),
}).start();
