import { LostPage } from './lost-page';

// Скрипт страницы «Нет связи»: встроен в неё, собирает `page-install.ts`.

const ASK_MS = 10_000;
const ACK_MS = 500;

/** Сказать worker, что ждать теперь дольше; молчит — всё равно открываем. */
const tellWorker = () =>
  new Promise<void>((done) => {
    const controller = navigator.serviceWorker?.controller;
    if (!controller) return done();
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => done();
    setTimeout(done, ACK_MS);
    controller.postMessage(null, [port2]);
  });

const page = new LostPage({
  // Не страница: она выдаёт пропуск.
  ask: async () =>
    (
      await fetch('/_sw.js', {
        method: 'HEAD',
        cache: 'no-store',
        signal: AbortSignal.timeout(ASK_MS),
      })
    ).status < 500,
  open: async () => {
    await tellWorker();
    location.reload();
  },
  later: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
});

addEventListener('online', () => void page.now());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void page.now();
});
document
  .querySelector('button')
  ?.addEventListener('click', () => void page.now(true));
page.start();
